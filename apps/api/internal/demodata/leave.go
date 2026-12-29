package demodata

import (
	"time"
)

type absence struct {
	key, kind string
	from, to  time.Time
	reason    string
	outcome   string // approve, reject or "" for waiting
}

// absences are the demo users' leave. HR's opening balances cover the staff without a sign-in.
func (r *run) absences() []absence {
	return []absence{
		{"esha", "CL", r.work(-12), r.work(-11), "Family function", "approve"},
		{"karthik", "SL", r.work(-8), r.work(-8), "Fever", "approve"},
		{"meera", "EL", r.work(-22), r.work(-18), "Trip home", "approve"},
		{"esha", "EL", r.work(14), r.work(18), "Trek in the Western Ghats", ""},
		{"karthik", "EL", r.work(6), r.work(6), "Bank work", "reject"},
		{"imran", "EL", r.work(10), r.work(12), "Visiting parents", "approve"},
	}
}

func leave(r *run) {
	hr := r.as("hema")
	// Balances brought from the system before this one, then a correction. HR adds none for itself.
	for _, m := range everyone() {
		if m.key == "hema" {
			continue
		}
		hr.post("/employees/"+r.get("emp "+m.key)+"/leave/adjustments", obj{"leaveTypeId": r.get("leave EL"), "year": r.closedYear(), "days": "12", "reason": "Opening balance from the earlier system"})
	}
	hr.post("/employees/"+r.get("emp esha")+"/leave/adjustments", obj{"leaveTypeId": r.get("leave CL"), "year": r.today.Year(), "days": "1", "reason": "A day worked on the founders' day"})
	for _, a := range r.absences() {
		q := r.as(a.key).post("/me/leave/requests", obj{"leaveTypeId": r.get("leave " + a.kind), "startDate": iso(a.from), "endDate": iso(a.to), "reason": a.reason})
		if a.kind == "SL" {
			u := r.as(a.key)
			u.post("/me/leave/requests/"+q.id()+"/documents", obj{"fileId": u.upload("leave_document", "medical-note.pdf", "application/pdf", r.samplePDF("Medical note"))})
		}
		switch a.outcome {
		case "approve":
			r.decide(q.id(), "approve", "")
		case "reject":
			r.decide(q.id(), "reject", "The release is that week; could you take the week after?")
		}
	}
	r.as("meera").post("/me/approval-delegations", obj{"toUserId": r.users["karthik"].id, "startDate": iso(r.work(20)), "endDate": iso(r.work(24)), "reason": "On leave that week"})
}

// closedYear is the leave year the load closes: the last one no leave of the load falls in, so in
// January and February the year before last.
func (r *run) closedYear() int { return r.today.AddDate(0, -2, 0).Year() - 1 }

func leaveYear(r *run) {
	hr := r.as("hema")
	hr.post("/leave/year-closings", obj{"year": r.closedYear(), "confirm": true})
	ask := r.as("esha").post("/me/leave/encashments", obj{"leaveTypeId": r.get("leave EL"), "days": "3", "reason": "For a course fee"})
	hr.post("/leave/encashments/"+ask.id()+"/decision", obj{"decision": "approve"})
	r.as("karthik").post("/me/leave/encashments", obj{"leaveTypeId": r.get("leave EL"), "days": "2"})
}
