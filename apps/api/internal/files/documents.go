package files

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const documentSelect = `SELECT d.id, d.employee_id, d.document_type, d.status, d.review_note, d.verified_at, d.created_at,
	  d.uploaded_by, uu.display_name, d.verified_by, vu.display_name,
	  f.id, f.purpose, f.original_name, f.content_type, f.status, f.size_bytes, f.checksum_sha256, f.rejection_reason, f.uploaded_by_user_id, f.created_at
	FROM employee_documents d
	JOIN files f ON f.tenant_id = d.tenant_id AND f.id = d.file_id
	LEFT JOIN users uu ON uu.tenant_id = d.tenant_id AND uu.id = d.uploaded_by
	LEFT JOIN users vu ON vu.tenant_id = d.tenant_id AND vu.id = d.verified_by`

func person(id *openapi_types.UUID, name *string) api.DocumentPerson {
	p := api.DocumentPerson{Name: "Former user"}
	if id != nil {
		p.UserId = *id
	}
	if name != nil {
		p.Name = *name
	}
	return p
}

// loadDocuments reads documents in the caller's view. canReview adds the review actions to
// documents pending review.
func loadDocuments(ctx context.Context, tx db.Tx, where string, canReview bool, args ...any) ([]api.EmployeeDocument, error) {
	rows, err := tx.Query(ctx, documentSelect+` WHERE `+where+` ORDER BY d.created_at DESC, d.id DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.EmployeeDocument{}
	for rows.Next() {
		var d api.EmployeeDocument
		var f row
		var docType, status string
		var uploader, reviewer *openapi_types.UUID
		var uploaderName, reviewerName *string
		var reviewedAt *time.Time
		if err := rows.Scan(&d.Id, &d.EmployeeId, &docType, &status, &d.ReviewNote, &reviewedAt, &d.CreatedAt,
			&uploader, &uploaderName, &reviewer, &reviewerName,
			&f.id, &f.purpose, &f.name, &f.contentType, &f.status, &f.size, &f.checksum, &f.reason, &f.uploader, &f.createdAt); err != nil {
			return nil, err
		}
		d.DocumentType, d.Status, d.File = api.DocumentType(docType), api.DocumentStatus(status), f.info()
		d.UploadedBy = person(uploader, uploaderName)
		if reviewer != nil {
			p := person(reviewer, reviewerName)
			d.ReviewedBy, d.ReviewedAt = &p, reviewedAt
		}
		d.Actions = []api.EmployeeDocumentActions{}
		if canReview && status == "pending_review" {
			d.Actions = append(d.Actions, "verify", "reject")
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func loadDocument(ctx context.Context, tx db.Tx, id openapi_types.UUID, canReview bool) (api.EmployeeDocument, error) {
	list, err := loadDocuments(ctx, tx, `d.id = $1`, canReview, id)
	if err != nil {
		return api.EmployeeDocument{}, err
	}
	if len(list) == 0 {
		return api.EmployeeDocument{}, module.NotFound()
	}
	return list[0], nil
}

// covers reports whether the bound user holds the code for the employee's branch.
func covers(ctx context.Context, tx db.Tx, code string, employee openapi_types.UUID) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_employee($1, $2)`, code, employee).Scan(&ok)
	return ok, err
}

// isOwn reports whether the employee record is the bound user's.
func isOwn(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, employee).Scan(&ok)
	return ok, err
}

// mayReview: a documents manager covering the employee, who is not the employee.
func mayReview(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (bool, error) {
	ok, err := covers(ctx, tx, documentsManage, employee)
	if err != nil || !ok {
		return false, err
	}
	own, err := isOwn(ctx, tx, employee)
	return !own, err
}

// attach links the caller's ready upload to the employee's record; the database decides its
// status (verified for a manager on someone else's record, pending review otherwise).
func attach(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, in api.EmployeeDocumentCreate, canReview bool) (api.EmployeeDocument, error) {
	var ready bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files WHERE id = $1 AND uploaded_by_user_id = $2 AND purpose = 'employee_document' AND status = 'ready')`,
		in.FileId, b.UserID).Scan(&ready); err != nil {
		return api.EmployeeDocument{}, err
	}
	if !ready {
		return api.EmployeeDocument{}, module.Invalid("/fileId", "not_ready", "Upload and complete the file first.")
	}
	var attached bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_documents WHERE file_id = $1)`, in.FileId).Scan(&attached); err != nil {
		return api.EmployeeDocument{}, err
	}
	if attached {
		return api.EmployeeDocument{}, module.Conflict("already_attached", "This file is already attached")
	}
	var id openapi_types.UUID
	if err := tx.QueryRow(ctx, `INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type) VALUES ($1, $2, $3, $4) RETURNING id`,
		b.TenantID, employee, in.FileId, string(in.DocumentType)).Scan(&id); err != nil {
		return api.EmployeeDocument{}, err
	}
	d, err := loadDocument(ctx, tx, id, canReview)
	if err != nil {
		return d, err
	}
	return d, db.RecordAudit(ctx, tx, b, "employee.document_attached", "employee_document", id.String(), httpx.RequestIDFrom(ctx))
}

// ---- My documents ----

// ownEmployee is the caller's employee record, or nil.
func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (*openapi_types.UUID, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1 ORDER BY id LIMIT 1`, b.UserID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func (h *Handlers) ListMyDocuments(ctx context.Context, _ api.ListMyDocumentsRequestObject) (api.ListMyDocumentsResponseObject, error) {
	out := api.EmployeeDocumentList{Data: []api.EmployeeDocument{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		emp, err := ownEmployee(ctx, tx, b)
		if err != nil || emp == nil {
			return err
		}
		out.Data, err = loadDocuments(ctx, tx, `d.employee_id = $1`, false, *emp)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyDocuments200JSONResponse{Body: out}, nil
}

func (h *Handlers) AttachMyDocument(ctx context.Context, req api.AttachMyDocumentRequestObject) (api.AttachMyDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("files: no body")
	}
	var out api.EmployeeDocument
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		emp, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if emp == nil {
			return module.NotFound()
		}
		if req.Body.DocumentType == api.DocumentTypeAadhaarCard {
			// IMP-170 (F6): the card is HR's restricted document (migration 00081 refuses it too).
			return module.Invalid("/documentType", "hr_only", "Only HR adds an Aadhaar card. Give the last 4 digits on Bank & IDs instead.")
		}
		out, err = attach(ctx, tx, b, *emp, *req.Body, false)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AttachMyDocument201JSONResponse{Body: out, Headers: api.AttachMyDocument201ResponseHeaders{Location: module.Location("/me/documents")}}, nil
}

// ---- An employee's documents (HR) ----

func (h *Handlers) ListEmployeeDocuments(ctx context.Context, req api.ListEmployeeDocumentsRequestObject) (api.ListEmployeeDocumentsResponseObject, error) {
	out := api.EmployeeDocumentList{Data: []api.EmployeeDocument{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		view, err := db.HasPermission(ctx, tx, documentsView)
		if err != nil {
			return err
		}
		manage, err := db.HasPermission(ctx, tx, documentsManage)
		if err != nil {
			return err
		}
		if !view && !manage {
			return module.Refuse(httpx.Forbidden())
		}
		seeView, err := covers(ctx, tx, documentsView, req.EmployeeId)
		if err != nil {
			return err
		}
		seeManage, err := covers(ctx, tx, documentsManage, req.EmployeeId)
		if err != nil {
			return err
		}
		if !seeView && !seeManage {
			return module.NotFound()
		}
		canReview, err := mayReview(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		out.Data, err = loadDocuments(ctx, tx, `d.employee_id = $1`, canReview, req.EmployeeId)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListEmployeeDocuments200JSONResponse{Body: out}, nil
}

// managing runs fn for a documents manager covering the employee (403 without the code, 404
// outside its branches).
func (h *Handlers) managing(ctx context.Context, employee openapi_types.UUID, fn func(context.Context, db.Tx, db.Binding) error) error {
	return h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, documentsManage); err != nil {
			return err
		}
		ok, err := covers(ctx, tx, documentsManage, employee)
		if err != nil {
			return err
		}
		if !ok {
			return module.NotFound()
		}
		return fn(ctx, tx, b)
	})
}

func (h *Handlers) AttachEmployeeDocument(ctx context.Context, req api.AttachEmployeeDocumentRequestObject) (api.AttachEmployeeDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("files: no body")
	}
	var out api.EmployeeDocument
	err := h.managing(ctx, req.EmployeeId, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if req.Body.DocumentType == api.DocumentTypeAadhaarCard {
			if err := aadhaarCardAllowed(ctx, tx, req.EmployeeId); err != nil {
				return err
			}
		}
		canReview, err := mayReview(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		out, err = attach(ctx, tx, b, req.EmployeeId, *req.Body, canReview)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AttachEmployeeDocument201JSONResponse{Body: out, Headers: api.AttachEmployeeDocument201ResponseHeaders{
		Location: module.Location("/employees/%s/documents", req.EmployeeId)}}, nil
}

// aadhaarCardAllowed: an Aadhaar card (IMP-170, F6) is attached by HR holding employee records
// management covering the employee, never on their own record, once the employee's consent to the
// Aadhaar notice is on file, and only one (migration 00081 checks each again).
func aadhaarCardAllowed(ctx context.Context, tx db.Tx, employee openapi_types.UUID) error {
	records, err := covers(ctx, tx, "employees.records.manage", employee)
	if err != nil {
		return err
	}
	own, err := isOwn(ctx, tx, employee)
	if err != nil {
		return err
	}
	if !records || own {
		return module.Refuse(httpx.Forbidden())
	}
	var consent bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_aadhaar WHERE employee_id = $1)`, employee).Scan(&consent); err != nil {
		return err
	}
	if !consent {
		return module.Invalid("/documentType", "consent_missing", "Record the employee's consent to the Aadhaar notice (with the last 4 digits) before adding the card.")
	}
	// One card per employee (a unique index checks again): to replace it, remove the digits (the card
	// goes with them) and record them again with consent.
	var onFile bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_documents WHERE employee_id = $1 AND document_type = 'aadhaar_card')`, employee).Scan(&onFile); err != nil {
		return err
	}
	if onFile {
		return module.Conflict("aadhaar_card_on_file", "An Aadhaar card is already on file. Remove the Aadhaar digits (the card goes with them) to replace it.")
	}
	return nil
}

// review verifies or rejects a document pending review: never the reviewer's own (403), once
// (409 already_reviewed).
func (h *Handlers) review(ctx context.Context, employee, document openapi_types.UUID, status string, note *string) (api.EmployeeDocument, error) {
	var out api.EmployeeDocument
	err := h.managing(ctx, employee, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if note != nil {
			*note = strings.TrimSpace(*note)
			if n := len([]rune(*note)); n < 1 || n > 1000 {
				return module.Invalid("/note", "length", "Tell the employee what to fix, in up to 1000 characters.")
			}
		}
		var current string
		err := tx.QueryRow(ctx, `SELECT status FROM employee_documents WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`, document, employee).Scan(&current)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		own, err := isOwn(ctx, tx, employee)
		if err != nil {
			return err
		}
		if own {
			return module.Refuse(httpx.Forbidden())
		}
		if current != "pending_review" {
			return module.Conflict("already_reviewed", "This document has already been reviewed")
		}
		if _, err := tx.Exec(ctx, `UPDATE employee_documents SET status = $2, review_note = $3 WHERE id = $1`, document, status, note); err != nil {
			return err
		}
		if out, err = loadDocument(ctx, tx, document, true); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.document_"+status, "employee_document", document.String(), httpx.RequestIDFrom(ctx))
	})
	return out, err
}

func (h *Handlers) VerifyEmployeeDocument(ctx context.Context, req api.VerifyEmployeeDocumentRequestObject) (api.VerifyEmployeeDocumentResponseObject, error) {
	out, err := h.review(ctx, req.EmployeeId, req.DocumentId, "verified", nil)
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.VerifyEmployeeDocument200JSONResponse{Body: out}, nil
}

func (h *Handlers) RejectEmployeeDocument(ctx context.Context, req api.RejectEmployeeDocumentRequestObject) (api.RejectEmployeeDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("files: no body")
	}
	note := req.Body.Note
	out, err := h.review(ctx, req.EmployeeId, req.DocumentId, "rejected", &note)
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RejectEmployeeDocument200JSONResponse{Body: out}, nil
}
