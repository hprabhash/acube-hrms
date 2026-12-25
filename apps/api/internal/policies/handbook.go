package policies

// The HTML, versioned handbook (D-66) and an employee's own chapter reads (D-67). Every version a
// caller may read is listed with its status today (current, upcoming or superseded, derived from
// app.policy_version_in_force, never stored); its chapters come with the caller's own reads, which
// nobody else ever sees (the database serves policy_chapter_reads to the employee alone, and no
// operation returns another person's). HR (all-branch policies.manage) prepares the next version as
// a draft, one per document, published by publishPolicyVersion.

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitListPolicyVersionsResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitGetPolicyVersionTextResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRecordPolicyChapterReadResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitDownloadPolicyVersionPdfResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetPolicyDraftResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitSavePolicyDraftResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitDiscardPolicyDraftResponse(w http.ResponseWriter) error { return x.Write(w) }

// labelTaken is the 409 for a label the document already published.
func labelTaken() error {
	return module.Conflict("version_label_taken", "This document already has a version with this label")
}

// labelFree refuses a label a published version of the document already has.
func labelFree(ctx context.Context, tx db.Tx, document openapi_types.UUID, label *string) error {
	if label == nil {
		return nil
	}
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM policy_document_versions v
		WHERE v.tenant_id = app.current_tenant_id() AND v.document_id = $1 AND v.version_label = $2)`, document, *label).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return labelTaken()
	}
	return nil
}

// changedUnread counts the version's changed chapters the employee has not read (D-67).
func changedUnread(ctx context.Context, tx db.Tx, version, employee openapi_types.UUID) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `SELECT count(*) FROM policy_version_chapters c
		WHERE c.tenant_id = app.current_tenant_id() AND c.version_id = $1 AND c.changed
		  AND NOT EXISTS (SELECT 1 FROM policy_chapter_reads r WHERE r.tenant_id = c.tenant_id AND r.chapter_id = c.id AND r.employee_id = $2)`,
		version, employee).Scan(&n)
	return n, err
}

// withStatus is a version with its status today.
func withStatus(v api.PolicyVersion, s api.PolicyVersionStatus) api.PolicyVersionEntry {
	return api.PolicyVersionEntry{Id: v.Id, VersionNumber: v.VersionNumber, Label: v.Label, Title: v.Title, EffectiveFrom: v.EffectiveFrom,
		DueOn: v.DueOn, Audience: v.Audience, ChangeSummary: v.ChangeSummary, PublishedAt: v.PublishedAt, PublishedBy: v.PublishedBy,
		File: v.File, ChapterCount: v.ChapterCount, Acknowledgements: v.Acknowledgements, Status: s}
}

// readableDocument is a document whose versions the caller reads.
type readableDocument struct {
	title    string
	required bool
	versions []api.PolicyVersionEntry
}

// readVersions reads the document's versions the caller may read, newest first (only the one given,
// when only is set): as the feed shows them, a document not archived whose latest version asks
// everyone or the caller, then each version asking everyone or the caller; all-branch
// policies.manage reads every version. Anything else is 404.
func readVersions(ctx context.Context, tx db.Tx, document openapi_types.UUID, only *openapi_types.UUID) (readableDocument, error) {
	var out readableDocument
	var manage, archived bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeManage).Scan(&manage); err != nil {
		return out, err
	}
	var latest *openapi_types.UUID
	var latestAsks *bool
	err := tx.QueryRow(ctx, `SELECT d.title, d.acknowledgement_required, d.archived, l.id, l.audience = 'everyone' OR app.bound_user_in_policy_audience(l.id)
		FROM policy_documents d
		LEFT JOIN LATERAL (SELECT x.id, x.audience FROM policy_document_versions x WHERE x.tenant_id = d.tenant_id AND x.document_id = d.id
		                   ORDER BY x.version_number DESC LIMIT 1) l ON true
		WHERE d.tenant_id = app.current_tenant_id() AND d.id = $1`, document).Scan(&out.title, &out.required, &archived, &latest, &latestAsks)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, module.NotFound()
	} else if err != nil {
		return out, err
	}
	if !manage && (archived || latest == nil || latestAsks == nil || !*latestAsks) {
		return out, module.NotFound()
	}
	rows, err := tx.Query(ctx, `SELECT `+versionCols+` FROM policy_document_versions v`+versionJoins+`
		WHERE v.tenant_id = app.current_tenant_id() AND v.document_id = $1
		  AND ($2 OR v.audience = 'everyone' OR app.bound_user_in_policy_audience(v.id))
		  AND ($3::uuid IS NULL OR v.id = $3)
		ORDER BY v.version_number DESC`, document, manage, only)
	if err != nil {
		return out, err
	}
	var list []api.PolicyVersion
	for rows.Next() {
		v, err := scanVersion(rows)
		if err != nil {
			rows.Close()
			return out, err
		}
		list = append(list, v)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, err
	}
	if only != nil && len(list) == 0 {
		return out, module.NotFound()
	}
	out.versions = []api.PolicyVersionEntry{}
	if len(list) == 0 {
		return out, nil
	}
	today, err := companyToday(ctx, tx)
	if err != nil {
		return out, err
	}
	var inForce openapi_types.UUID
	var inForceNumber int
	if err := tx.QueryRow(ctx, `SELECT id, version_number FROM app.policy_version_in_force($1, $2)`, document, today).Scan(&inForce, &inForceNumber); err != nil {
		return out, err
	}
	for _, v := range list {
		s := api.PolicyVersionStatusSuperseded
		switch {
		case v.Id == inForce:
			s = api.PolicyVersionStatusCurrent
		case v.VersionNumber > inForceNumber:
			s = api.PolicyVersionStatusUpcoming
		}
		out.versions = append(out.versions, withStatus(v, s))
	}
	return out, nil
}

// ListPolicyVersions lists a document's versions the caller may read, newest first (D-66).
func (h *Handlers) ListPolicyVersions(ctx context.Context, req api.ListPolicyVersionsRequestObject) (api.ListPolicyVersionsResponseObject, error) {
	var out api.PolicyVersionList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		d, err := readVersions(ctx, tx, req.DocumentId, nil)
		if err != nil {
			return err
		}
		out = api.PolicyVersionList{DocumentId: req.DocumentId, Title: d.title, Data: d.versions}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListPolicyVersions200JSONResponse{Body: out}, nil
}

// GetPolicyVersionText is a version's chapters with the caller's own progress (D-66, D-67).
func (h *Handlers) GetPolicyVersionText(ctx context.Context, req api.GetPolicyVersionTextRequestObject) (api.GetPolicyVersionTextResponseObject, error) {
	var out api.PolicyVersionText
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		d, err := readVersions(ctx, tx, req.DocumentId, &req.VersionId)
		if err != nil {
			return err
		}
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out = api.PolicyVersionText{DocumentId: req.DocumentId, DocumentTitle: d.title, AcknowledgementRequired: d.required, Version: d.versions[0], Chapters: []api.PolicyChapter{}}
		// Only the caller's own reads: the employee filter here, and the database's row security.
		rows, err := tx.Query(ctx, `SELECT c.id, c.ordinal, c.title, c.body, c.changed, c.change_note,
			$2::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM policy_chapter_reads r WHERE r.tenant_id = c.tenant_id AND r.chapter_id = c.id AND r.employee_id = $2)
			FROM policy_version_chapters c WHERE c.tenant_id = app.current_tenant_id() AND c.version_id = $1 ORDER BY c.ordinal`, req.VersionId, me)
		if err != nil {
			return err
		}
		for rows.Next() {
			var c api.PolicyChapter
			if err := rows.Scan(&c.Id, &c.Ordinal, &c.Title, &c.Body, &c.Changed, &c.ChangeNote, &c.Read); err != nil {
				rows.Close()
				return err
			}
			if c.Read {
				out.ReadCount++
			}
			if c.Changed && !c.Read {
				out.ChangedUnread++
			}
			out.Chapters = append(out.Chapters, c)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if me == nil {
			return nil
		}
		err = tx.QueryRow(ctx, `SELECT acknowledged_at FROM policy_acknowledgements WHERE tenant_id = app.current_tenant_id() AND version_id = $1 AND employee_id = $2`,
			req.VersionId, *me).Scan(&out.AcknowledgedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetPolicyVersionText200JSONResponse{Body: out}, nil
}

// RecordPolicyChapterRead records, once, that the caller opened a chapter (D-67). Not audited:
// reading is the employee's own business, and HR never sees it.
func (h *Handlers) RecordPolicyChapterRead(ctx context.Context, req api.RecordPolicyChapterReadRequestObject) (api.RecordPolicyChapterReadResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if me == nil {
			return module.NotFound()
		}
		if _, err := readVersions(ctx, tx, req.DocumentId, &req.VersionId); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `INSERT INTO policy_chapter_reads (tenant_id, chapter_id, employee_id)
			SELECT c.tenant_id, c.id, $3 FROM policy_version_chapters c
			 WHERE c.tenant_id = app.current_tenant_id() AND c.id = $1 AND c.version_id = $2
			ON CONFLICT DO NOTHING`, req.ChapterId, req.VersionId, *me)
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 {
			return nil
		}
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM policy_version_chapters c WHERE c.tenant_id = app.current_tenant_id() AND c.id = $1 AND c.version_id = $2)`,
			req.ChapterId, req.VersionId).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return module.NotFound()
		}
		return nil // read before: nothing more to record
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RecordPolicyChapterRead204Response{}, nil
}

// DownloadPolicyVersionPdf renders the version's chapters as a PDF (D-66). The fonts are the
// standard WinAnsi ones (platform/pdf): characters outside them print as "?"; see handbook_pdf.go.
// A version without chapters has only its uploaded file: 409 use_file_download.
func (h *Handlers) DownloadPolicyVersionPdf(ctx context.Context, req api.DownloadPolicyVersionPdfRequestObject) (api.DownloadPolicyVersionPdfResponseObject, error) {
	var body []byte
	var name string
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		d, err := readVersions(ctx, tx, req.DocumentId, &req.VersionId)
		if err != nil {
			return err
		}
		v := d.versions[0]
		if v.ChapterCount == 0 {
			return module.Conflict("use_file_download", "This version is a PDF upload: download its file instead.")
		}
		title := d.title
		if v.Title != nil {
			title = *v.Title
		}
		doc := handbookPDF{document: title, label: v.Label, number: v.VersionNumber, effective: v.EffectiveFrom.Time, published: v.PublishedAt, publisher: v.PublishedBy}
		rows, err := tx.Query(ctx, `SELECT ordinal, title, body, changed, change_note FROM policy_version_chapters
			WHERE tenant_id = app.current_tenant_id() AND version_id = $1 ORDER BY ordinal`, req.VersionId)
		if err != nil {
			return err
		}
		for rows.Next() {
			var c pdfChapter
			if err := rows.Scan(&c.ordinal, &c.title, &c.body, &c.changed, &c.note); err != nil {
				rows.Close()
				return err
			}
			doc.chapters = append(doc.chapters, c)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		body, name = renderHandbook(doc), pdfFileName(title, doc)
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DownloadPolicyVersionPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.DownloadPolicyVersionPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// ---- HR's drafts ----

// draftSummary is the document's draft in short, or nil.
func draftSummary(ctx context.Context, tx db.Tx, document openapi_types.UUID) (*api.PolicyDraftSummary, error) {
	var s api.PolicyDraftSummary
	err := tx.QueryRow(ctx, `SELECT dr.version_label, dr.updated_at, u.display_name,
		(SELECT count(*) FROM policy_draft_chapters c WHERE c.tenant_id = dr.tenant_id AND c.draft_id = dr.id)
		FROM policy_version_drafts dr LEFT JOIN users u ON u.tenant_id = dr.tenant_id AND u.id = dr.updated_by
		WHERE dr.tenant_id = app.current_tenant_id() AND dr.document_id = $1`, document).Scan(&s.VersionLabel, &s.UpdatedAt, &s.UpdatedBy, &s.ChapterCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &s, nil
}

// readDraft reads the document's draft; 404 when there is none.
func readDraft(ctx context.Context, tx db.Tx, document openapi_types.UUID) (api.PolicyDraft, error) {
	out := api.PolicyDraft{DocumentId: document, Chapters: []api.PolicyDraftChapter{}}
	var id openapi_types.UUID
	var version int
	err := tx.QueryRow(ctx, `SELECT dr.id, dr.version_label, dr.change_summary, dr.updated_at, u.display_name, dr.version
		FROM policy_version_drafts dr LEFT JOIN users u ON u.tenant_id = dr.tenant_id AND u.id = dr.updated_by
		WHERE dr.tenant_id = app.current_tenant_id() AND dr.document_id = $1`, document).Scan(&id, &out.VersionLabel, &out.ChangeSummary, &out.UpdatedAt, &out.UpdatedBy, &version)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, module.NotFound()
	} else if err != nil {
		return out, err
	}
	out.Version = etag(version)
	rows, err := tx.Query(ctx, `SELECT ordinal, title, body, changed, change_note FROM policy_draft_chapters
		WHERE tenant_id = app.current_tenant_id() AND draft_id = $1 ORDER BY ordinal`, id)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var c api.PolicyDraftChapter
		if err := rows.Scan(&c.Ordinal, &c.Title, &c.Body, &c.Changed, &c.ChangeNote); err != nil {
			return out, err
		}
		out.Chapters = append(out.Chapters, c)
	}
	return out, rows.Err()
}

func (h *Handlers) GetPolicyDraft(ctx context.Context, req api.GetPolicyDraftRequestObject) (api.GetPolicyDraftResponseObject, error) {
	var out api.PolicyDraft
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = readDraft(ctx, tx, req.DocumentId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetPolicyDraft200JSONResponse{Body: out, Headers: api.GetPolicyDraft200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// SavePolicyDraft creates the document's draft or replaces it as a whole (If-Match once it exists).
func (h *Handlers) SavePolicyDraft(ctx context.Context, req api.SavePolicyDraftRequestObject) (api.SavePolicyDraftResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("policies: no body")
	}
	in := *req.Body
	var out api.PolicyDraft
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		// The document's row lock keeps two first saves from racing.
		var archived bool
		err := tx.QueryRow(ctx, `SELECT archived FROM policy_documents WHERE tenant_id = app.current_tenant_id() AND id = $1 FOR UPDATE`, req.DocumentId).Scan(&archived)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if archived {
			return module.Conflict("document_archived", "This document is archived. Restore it before preparing a new version.")
		}
		label, err := checkLabel(in.VersionLabel)
		if err != nil {
			return err
		}
		summary, err := optionalText(in.ChangeSummary, "/changeSummary", "Keep the summary of changes to 500 characters.")
		if err != nil {
			return err
		}
		chapters, err := checkChapters(in.Chapters)
		if err != nil {
			return err
		}
		if err := labelFree(ctx, tx, req.DocumentId, label); err != nil {
			return err
		}
		var id openapi_types.UUID
		var current int
		err = tx.QueryRow(ctx, `SELECT id, version FROM policy_version_drafts WHERE tenant_id = app.current_tenant_id() AND document_id = $1 FOR UPDATE`,
			req.DocumentId).Scan(&id, &current)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			if req.Params.IfMatch != nil {
				return module.Refuse(httpx.StaleVersion()) // the draft read is gone (published or discarded)
			}
			if err := tx.QueryRow(ctx, `INSERT INTO policy_version_drafts (tenant_id, document_id, version_label, change_summary, updated_by)
				VALUES ($1, $2, $3, $4, $5) RETURNING id`, b.TenantID, req.DocumentId, label, summary, b.UserID).Scan(&id); err != nil {
				return err
			}
		case err != nil:
			return err
		default:
			if req.Params.IfMatch == nil {
				return module.Refuse(httpx.IfMatchRequired())
			}
			version, err := parseVersion(*req.Params.IfMatch)
			if err != nil {
				return err
			}
			if version != current {
				return module.Refuse(httpx.StaleVersion())
			}
			if _, err := tx.Exec(ctx, `UPDATE policy_version_drafts SET version_label = $2, change_summary = $3, updated_by = $4, updated_at = now(), version = version + 1
				WHERE tenant_id = app.current_tenant_id() AND id = $1`, id, label, summary, b.UserID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `DELETE FROM policy_draft_chapters WHERE tenant_id = app.current_tenant_id() AND draft_id = $1`, id); err != nil {
				return err
			}
		}
		for i, c := range chapters {
			if _, err := tx.Exec(ctx, `INSERT INTO policy_draft_chapters (tenant_id, draft_id, ordinal, title, body, changed, change_note)
				VALUES ($1, $2, $3, $4, $5, $6, $7)`, b.TenantID, id, i+1, c.title, c.body, c.changed, c.note); err != nil {
				return err
			}
		}
		if out, err = readDraft(ctx, tx, req.DocumentId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "policy.draft_saved", req.DocumentId.String(), map[string]string{"chapters": strconv.Itoa(len(chapters))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SavePolicyDraft200JSONResponse{Body: out, Headers: api.SavePolicyDraft200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) DiscardPolicyDraft(ctx context.Context, req api.DiscardPolicyDraftRequestObject) (api.DiscardPolicyDraftResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM policy_version_drafts WHERE tenant_id = app.current_tenant_id() AND document_id = $1`, req.DocumentId)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		return audit(ctx, tx, b, "policy.draft_discarded", req.DocumentId.String(), map[string]string{})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DiscardPolicyDraft204Response{}, nil
}

// settleDraft removes the document's draft as this version is published, but only the draft the
// publisher saw: with a draft pending, the publish names its current version (409 draft_pending
// otherwise, 409 draft_changed when stale or gone), so nobody's draft is dropped unseen.
func settleDraft(ctx context.Context, tx db.Tx, documentID openapi_types.UUID, seen *string) error {
	var version int
	err := tx.QueryRow(ctx, `SELECT version FROM policy_version_drafts WHERE tenant_id = app.current_tenant_id() AND document_id = $1 FOR UPDATE`, documentID).Scan(&version)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		if seen != nil && *seen != "" {
			return module.Conflict("draft_changed", "The draft you were publishing was discarded or published meanwhile. Reload the page.")
		}
		return nil
	case err != nil:
		return err
	}
	if seen == nil || *seen == "" {
		return module.Conflict("draft_pending", "This document has a draft. Publish it from the draft, or discard the draft first.")
	}
	if *seen != etag(version) {
		return module.Conflict("draft_changed", "The draft changed since you opened it. Reload it before publishing.")
	}
	_, err = tx.Exec(ctx, `DELETE FROM policy_version_drafts WHERE tenant_id = app.current_tenant_id() AND document_id = $1`, documentID)
	return err
}
