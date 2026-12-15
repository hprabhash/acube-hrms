//go:build integration

package apitest

import (
	"net/http"
	"strings"
)

// seedDemoDocuments (IMP-119) gives the demo company employee documents in every state, made
// through the API as people would: Asha's PAN card (verified by Priya), her current address
// proof (pending review) and her degree certificate (rejected, with Priya's note); Arjun's offer
// letter, uploaded by Priya (verified at once), and his relieving letter (pending review); and
// Meena's passport, a PNG scan (pending review). Priya Venkatesh (HR) holds the documents codes
// for all branches through a test role. Every file is a small generated PDF or PNG labelled as
// fictional sample data: never a real ID. Synthetic data only.
func seedDemoDocuments(e *Env) {
	e.T.Helper()
	var priyaUser string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'`).Scan(&priyaUser); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(priyaUser, "employees.documents.view", "employees.documents.manage")
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	asha := e.SignIn("asha@tenant-a.example")
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	meena := e.SignIn("meena.krishnan@acubetech.example")

	type doc struct{ ID string }
	mine := func(s Session, name, ct string, body []byte, docType string) string {
		e.T.Helper()
		id := e.Upload(s, name, ct, body)
		return JSON[doc](e.T, e.Do(http.MethodPost, "/api/v1/me/documents", s, map[string]any{"fileId": id, "documentType": docType},
			"Idempotency-Key", "demo-document-"+strings.NewReplacer(" ", "-", ",", "").Replace(name)), 201).ID
	}
	const ashaDocs = "/api/v1/employees/00000000-0000-7000-8000-0000000000a5/documents/"

	pan := mine(asha, "PAN card.pdf", "application/pdf", SamplePDF("PAN card (sample)"), "pan_card")
	mine(asha, "Address proof (current).pdf", "application/pdf", SamplePDF("Address proof (sample)"), "address_proof")
	degree := mine(asha, "Degree certificate.pdf", "application/pdf", SamplePDF("Degree certificate (sample)"), "degree_certificate")
	Status(e.T, e.Do(http.MethodPost, ashaDocs+pan+"/verify", priya, nil), 200, "demo documents: verify")
	Status(e.T, e.Do(http.MethodPost, ashaDocs+degree+"/reject", priya, map[string]any{"note": "The scan is cut off at the bottom; upload all pages."}), 200, "demo documents: reject")

	offer := e.Upload(priya, "Offer letter, Arjun Subramanian.pdf", "application/pdf", SamplePDF("Offer letter (sample)"))
	Status(e.T, e.Do(http.MethodPost, "/api/v1/employees/00000000-0000-7000-8000-0000000d0103/documents", priya,
		map[string]any{"fileId": offer, "documentType": "offer_letter"}, "Idempotency-Key", "demo-document-offer"), 201, "demo documents: HR upload")
	mine(arjun, "Relieving letter.pdf", "application/pdf", SamplePDF("Relieving letter (sample)"), "relieving_letter")
	mine(meena, "Passport scan.png", "image/png", SamplePNG(), "passport")
}
