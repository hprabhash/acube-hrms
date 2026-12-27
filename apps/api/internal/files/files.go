// Package files serves private file uploads and employee documents (IMP-119; SEC-003, ADR-010,
// D8 approved as A20). A client registers a file (createUpload) and gets a pre-signed PUT bound
// to the declared type, exact size and SHA-256 checksum; it uploads straight to private storage,
// under the quarantine key; then completeUpload checks the object (size, checksum, the signature
// of its first bytes against the declared type) and scans it, synchronously: there is no worker.
// Clean files are copied to their final key and become ready; mismatched or infected ones are
// rejected and their object deleted; when the scanner is unavailable the file stays pending (409
// scan_pending) and the call is retried. Downloads are short pre-signed GETs for whoever may see
// the record the file is attached to, audited per link. The limits per purpose are Policies; the
// database keeps who may write and read (migration 00056).
//
// Employee documents (documents.go): an employee attaches their own upload, pending review; a
// holder of employees.documents.manage covering the employee attaches one verified at once (not
// on their own record) and verifies or rejects pending ones, never their own.
package files

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Handlers serves the file and employee document operations.
type Handlers struct {
	module.Base
	Store   storage.Storage
	Scanner scan.Scanner
}

type problem struct{ module.Problem }

func (x problem) VisitCreateUploadResponse(w http.ResponseWriter) error           { return x.Write(w) }
func (x problem) VisitCompleteUploadResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitGetDownloadLinkResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitListEmployeeDocumentsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitAttachEmployeeDocumentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitVerifyEmployeeDocumentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRejectEmployeeDocumentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListMyDocumentsResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitAttachMyDocumentResponse(w http.ResponseWriter) error       { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

const (
	documentsView   = "employees.documents.view"
	documentsManage = "employees.documents.manage"
)

// upload runs fn bound to the caller's session in a read-write transaction under the upload
// rate limit (A18: 30 an hour per session), after the CSRF check.
func (h *Handlers) upload(ctx context.Context, fn func(context.Context, db.Tx, db.Binding) error) error {
	if h.Store == nil || h.Scanner == nil {
		return module.Refuse(httpx.Unavailable())
	}
	return module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Upload, fn))
}

func (h *Handlers) log() *slog.Logger {
	if h.Auth != nil && h.Auth.Log != nil {
		return h.Auth.Log
	}
	return slog.Default()
}

// mayUpload is the purpose's permission. employee_document: employees.documents.manage, or an
// employee record of the caller's own (an employee uploads their own documents). tax_proof: an
// employee record of the caller's own (only the employee proves their declaration, IMP-137).
// claim_bill: an employee record of the caller's own (only the claimant attaches bills, IMP-166).
// leave_document: an employee record of the caller's own (only the employee attaches to their leave, Z-30a2).
// policy_document: policies.manage for all branches (HR publishes the company's policies, IMP-176).
// letterhead_image: organization.settings.manage for all branches (the org admin's logo and signature, Z-27e).
// ticket_attachment: anyone signed in, as anyone may raise a ticket; attaching checks the ticket (Z-44b).
// tax_certificate: payroll.filings.export for all branches (payroll issues the portal's certificates, UX-D-014).
func mayUpload(ctx context.Context, tx db.Tx, b db.Binding, purpose string) error {
	switch purpose {
	case "ticket_attachment":
		return nil
	case "policy_document":
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope('policies.manage')`).Scan(&ok); err != nil || ok {
			return err
		}
	case "tax_certificate":
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope('payroll.filings.export')`).Scan(&ok); err != nil || ok {
			return err
		}
	case "letterhead_image":
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope('organization.settings.manage')`).Scan(&ok); err != nil || ok {
			return err
		}
	case "employee_document", "tax_proof", "claim_bill", "leave_document":
		if purpose == "employee_document" {
			ok, err := db.HasPermission(ctx, tx, documentsManage)
			if err != nil || ok {
				return err
			}
		}
		var own bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE user_id = $1)`, b.UserID).Scan(&own); err != nil {
			return err
		}
		if own {
			return nil
		}
	}
	return module.Refuse(httpx.Forbidden())
}

// row is a file as stored.
type row struct {
	id                                 openapi_types.UUID
	purpose, name, contentType, status string
	size                               int64
	checksum                           []byte
	reason                             *string
	uploader                           *openapi_types.UUID
	createdAt                          time.Time
}

const fileSelect = `SELECT f.id, f.purpose, f.original_name, f.content_type, f.status, f.size_bytes, f.checksum_sha256, f.rejection_reason, f.uploaded_by_user_id, f.created_at FROM files f`

// InfoColumns are the columns ScanInfo reads, for a query over files aliased f (other modules show
// the files attached to their records, IMP-137).
const InfoColumns = `f.id, f.purpose, f.original_name, f.content_type, f.status, f.size_bytes, f.checksum_sha256, f.rejection_reason, f.uploaded_by_user_id, f.created_at`

// ScanInfo reads InfoColumns into the contract's FileInfo, preceded by any extra targets.
func ScanInfo(r interface{ Scan(...any) error }, extra ...any) (api.FileInfo, error) {
	var f row
	err := r.Scan(append(extra, &f.id, &f.purpose, &f.name, &f.contentType, &f.status, &f.size, &f.checksum, &f.reason, &f.uploader, &f.createdAt)...)
	return f.info(), err
}

func scanRow(r interface{ Scan(...any) error }) (row, error) {
	var f row
	err := r.Scan(&f.id, &f.purpose, &f.name, &f.contentType, &f.status, &f.size, &f.checksum, &f.reason, &f.uploader, &f.createdAt)
	return f, err
}

func (f row) info() api.FileInfo {
	out := api.FileInfo{Id: f.id, Purpose: api.FilePurpose(f.purpose), OriginalName: f.name, ContentType: f.contentType,
		SizeBytes: int(f.size), Status: api.FileInfoStatus(f.status), CreatedAt: f.createdAt}
	if f.reason != nil {
		r := api.FileInfoRejectionReason(*f.reason)
		out.RejectionReason = &r
	}
	return out
}

// ---- Uploads ----

func (h *Handlers) CreateUpload(ctx context.Context, req api.CreateUploadRequestObject) (api.CreateUploadResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("files: no body")
	}
	in := *req.Body
	var out api.UploadTicket
	err := h.upload(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		purpose := string(in.Purpose)
		pol, ok := Policies[purpose]
		if !ok {
			return module.Invalid("/purpose", "unknown", "This purpose is not accepted.")
		}
		if err := mayUpload(ctx, tx, b, purpose); err != nil {
			return err
		}
		if _, ok := pol.Types[in.ContentType]; !ok {
			return module.Invalid("/contentType", "type_not_allowed", "Upload a "+pol.Hint+".")
		}
		if !CheckName(in.OriginalName) {
			return module.Invalid("/originalName", "invalid", "Rename the file: no slashes or control characters, up to 255 characters.")
		}
		if !pol.ExtensionFits(in.OriginalName, in.ContentType) {
			return module.Invalid("/originalName", "extension_mismatch", "The file name's extension does not match its type.")
		}
		if in.SizeBytes < 1 || int64(in.SizeBytes) > pol.MaxBytes {
			return module.Invalid("/sizeBytes", "too_large", "Upload a "+pol.Hint+".")
		}
		raw, err := hex.DecodeString(in.ChecksumSha256)
		if err != nil || len(raw) != sha256.Size {
			return module.Invalid("/checksumSha256", "format", "Send the file's SHA-256 as 64 hexadecimal characters.")
		}
		var sum [32]byte
		copy(sum[:], raw)
		id, err := uuid.NewV7()
		if err != nil {
			return err
		}
		final, err := storage.FileKey(b.TenantID, purpose, id.String())
		if err != nil {
			return err
		}
		quarantine, err := storage.QuarantineKey(b.TenantID, purpose, id.String())
		if err != nil {
			return err
		}
		f, err := scanRow(tx.QueryRow(ctx, `INSERT INTO files (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			RETURNING id, purpose, original_name, content_type, status, size_bytes, checksum_sha256, rejection_reason, uploaded_by_user_id, created_at`,
			id, b.TenantID, final.String(), purpose, in.OriginalName, in.ContentType, in.SizeBytes, raw))
		if err != nil {
			return err
		}
		put, err := h.Store.PresignPut(ctx, storage.PutRequest{Key: quarantine, ContentType: in.ContentType, Size: int64(in.SizeBytes), SHA256: sum, TTL: pol.UploadTTL})
		if err != nil {
			return storageRefusal(err)
		}
		out.File = f.info()
		out.Upload.Method = "PUT"
		out.Upload.Url = put.URL
		out.Upload.Headers = put.Headers
		if out.Upload.Headers == nil {
			out.Upload.Headers = map[string]string{}
		}
		out.Upload.ExpiresAt = put.ExpiresAt
		return db.RecordAudit(ctx, tx, b, "file.upload_started", "file", id.String(), httpx.RequestIDFrom(ctx))
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateUpload201JSONResponse{Body: out, Headers: api.CreateUpload201ResponseHeaders{
		Location: module.Location("/files/%s/download-link", out.File.Id)}}, nil
}

// storageRefusal answers an unavailable store with 503; anything else is an internal error.
func storageRefusal(err error) error {
	if errors.Is(err, storage.ErrUnavailable) {
		return module.Refuse(httpx.Unavailable())
	}
	return err
}

// outcome is what completing a file decided.
type outcome struct {
	status, reason, signature string
}

// check reads the quarantined object and decides: ready, rejected with a reason, or pending
// when the scanner gives no verdict. A missing object is 409 upload_missing.
func (h *Handlers) check(ctx context.Context, f row, quarantine storage.Key) (outcome, error) {
	info, err := h.Store.Head(ctx, quarantine)
	if errors.Is(err, storage.ErrNotFound) {
		return outcome{}, module.Conflict("upload_missing", "Upload the file before completing it")
	} else if err != nil {
		return outcome{}, storageRefusal(err)
	}
	if info.Size != f.size {
		return outcome{status: "rejected", reason: "size_mismatch"}, nil
	}
	r, err := h.Store.Open(ctx, quarantine)
	if err != nil {
		return outcome{}, storageRefusal(err)
	}
	defer r.Close()
	body, err := scan.ReadExactly(r, f.size)
	if err != nil {
		return outcome{status: "rejected", reason: "size_mismatch"}, nil
	}
	sum := sha256.Sum256(body)
	if !bytes.Equal(sum[:], f.checksum) || !bytes.Equal(info.SHA256[:], f.checksum) {
		return outcome{status: "rejected", reason: "checksum_mismatch"}, nil
	}
	if info.ContentType != f.contentType || !ContentMatches(f.contentType, body) {
		return outcome{status: "rejected", reason: "type_mismatch"}, nil
	}
	res, err := h.Scanner.Scan(ctx, bytes.NewReader(body), f.size)
	switch {
	case err != nil:
		// An error, a timeout or a cancellation is never a verdict: the file stays quarantined.
		return outcome{status: "pending"}, nil
	case res.Verdict == scan.Infected:
		return outcome{status: "rejected", reason: "infected", signature: res.Signature}, nil
	case res.Verdict == scan.Clean:
		return outcome{status: "ready"}, nil
	}
	return outcome{status: "pending"}, nil
}

func (h *Handlers) CompleteUpload(ctx context.Context, req api.CompleteUploadRequestObject) (api.CompleteUploadResponseObject, error) {
	var out api.FileInfo
	var pending bool
	var drop storage.Key
	err := h.upload(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		f, err := scanRow(tx.QueryRow(ctx, fileSelect+` WHERE f.id = $1 AND f.uploaded_by_user_id = $2 FOR NO KEY UPDATE OF f`, req.FileId, b.UserID))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if f.status != "pending" {
			out = f.info() // completed before: the same answer again
			return nil
		}
		quarantine, err := storage.QuarantineKey(b.TenantID, f.purpose, f.id.String())
		if err != nil {
			return err
		}
		o, err := h.check(ctx, f, quarantine)
		if err != nil {
			return err
		}
		id := f.id.String()
		switch o.status {
		case "pending":
			pending = true
			return db.RecordAudit(ctx, tx, b, "file.scan_pending", "file", id, httpx.RequestIDFrom(ctx))
		case "ready":
			final, err := storage.FileKey(b.TenantID, f.purpose, id)
			if err != nil {
				return err
			}
			if err := h.Store.Copy(ctx, quarantine, final); err != nil {
				return storageRefusal(err)
			}
			if f, err = scanRow(tx.QueryRow(ctx, `UPDATE files f SET status = 'ready' WHERE f.id = $1
				RETURNING f.id, f.purpose, f.original_name, f.content_type, f.status, f.size_bytes, f.checksum_sha256, f.rejection_reason, f.uploaded_by_user_id, f.created_at`, f.id)); err != nil {
				return err
			}
			out, drop = f.info(), quarantine
			return db.RecordAudit(ctx, tx, b, "file.upload_completed", "file", id, httpx.RequestIDFrom(ctx))
		}
		if f, err = scanRow(tx.QueryRow(ctx, `UPDATE files f SET status = 'rejected', rejection_reason = $2 WHERE f.id = $1
			RETURNING f.id, f.purpose, f.original_name, f.content_type, f.status, f.size_bytes, f.checksum_sha256, f.rejection_reason, f.uploaded_by_user_id, f.created_at`, f.id, o.reason)); err != nil {
			return err
		}
		out, drop = f.info(), quarantine
		details := map[string]string{"reason": o.reason}
		if o.signature != "" {
			details["signature"] = o.signature
		}
		return db.RecordAuditDetails(ctx, tx, b, "file.upload_rejected", "file", id, httpx.RequestIDFrom(ctx), details)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	if drop.Valid() {
		// The quarantined copy goes once the outcome is committed: a ready file lives at its final
		// key, and a rejected object is deleted (A20). A failure leaves only an orphan in
		// quarantine, which no URL reaches.
		if err := h.Store.Delete(context.WithoutCancel(ctx), drop); err != nil {
			h.log().WarnContext(ctx, "quarantine_delete_failed", "request_id", httpx.RequestIDFrom(ctx))
		}
	}
	if pending {
		pr, _, err := answer(ctx, module.Conflict("scan_pending", "The file is waiting for its malware scan; try again shortly"))
		return pr, err
	}
	return api.CompleteUpload200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetDownloadLink(ctx context.Context, req api.GetDownloadLinkRequestObject) (api.GetDownloadLinkResponseObject, error) {
	var out api.DownloadLink
	if h.Store == nil {
		pr, _, err := answer(ctx, module.Refuse(httpx.Unavailable()))
		return pr, err
	}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// A file is downloaded only through the record it is attached to (migration 00057): row
		// security also shows an uploader their own file, attached or not, so the definer check
		// decides. A file attached to nothing, one the caller may not read, and one not ready
		// look absent.
		f, err := scanRow(tx.QueryRow(ctx, fileSelect+` WHERE f.id = $1 AND f.status = 'ready' AND app.bound_user_downloads_file(f.id)`, req.FileId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		ttl, ok := DownloadTTL(f.purpose)
		if !ok {
			return module.NotFound()
		}
		key, err := storage.FileKey(b.TenantID, f.purpose, f.id.String())
		if err != nil {
			return err
		}
		link, err := h.Store.PresignGet(ctx, key, ttl, f.name)
		if err != nil {
			return storageRefusal(err)
		}
		out = api.DownloadLink{Url: link.URL, ExpiresAt: link.ExpiresAt}
		if f.purpose != string(api.FilePurposeEmployeeDocument) {
			return db.RecordAudit(ctx, tx, b, "file.download_link_issued", "file", f.id.String(), httpx.RequestIDFrom(ctx))
		}
		// D-80 (4): a person's document downloaded by someone else is a sensitive view. People read
		// their own documents, so a document whose row the reader cannot see is someone else's.
		var owner *string
		if err := tx.QueryRow(ctx, `SELECT employee_id::text FROM employee_documents WHERE file_id = $1`, f.id).Scan(&owner); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		subject := ""
		if owner != nil {
			subject = *owner
		}
		return db.RecordSensitiveRead(ctx, tx, b, "file.download_link_issued", "file", f.id.String(), httpx.RequestIDFrom(ctx), "document", subject, nil)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetDownloadLink200JSONResponse{Body: out}, nil
}
