package demodata

import (
	"fmt"
	"net/http"
	"strings"
	"time"
)

// deciders are those who may hold an approval step, tried in turn.
var deciders = []string{"arun", "meera", "karthik", "hema", "pradeep", "imran"}

// decide decides a request: every step of it that is in a demo user's inbox, in order.
func (r *run) decide(subject, decision, comment string) {
	done := r.keep("decided "+subject, func() string {
		n := 0
		for range 4 {
			before := n
			for _, k := range deciders {
				u := r.as(k)
				q := find(u.rows("/approvals/inbox?limit=100"), "subjectId", subject)
				if q == nil {
					continue
				}
				s := find(q.list("steps"), "status", "pending")
				if s == nil {
					continue
				}
				body := obj{"decision": decision}
				if comment != "" {
					body["comment"] = comment
				}
				u.post("/approvals/requests/"+q.id()+"/steps/"+s.id()+"/decision", body)
				n++
			}
			if n == before || decision == "reject" {
				break
			}
		}
		return fmt.Sprint(n)
	})
	// A load started again may find a step decided before it stopped.
	if done == "0" && len(r.answers) == 0 {
		stopf("a request waits in no demo user's inbox")
	}
}

func shifts(r *run) {
	hr := r.as("hema")
	hr.put("/attendance-settings/night-safeguards", obj{"items": []string{"transport", "gps", "verified_drivers", "guards", "cctv", "lighting", "emergency_numbers"}})
	r.set("shift General", hr.post("/shifts", obj{"name": "Office hours", "kind": "fixed", "startTime": "09:30", "endTime": "18:30", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5}}).id())
	r.set("shift Flexi", hr.post("/shifts", obj{"name": "Flexi", "kind": "flexi", "startTime": "08:00", "endTime": "19:00", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5},
		"coreStart": "11:00", "coreEnd": "16:00", "netMinutes": 480}).id())
	r.set("shift Evening", hr.post("/shifts", obj{"name": "Evening", "kind": "fixed", "startTime": "14:00", "endTime": "22:30", "breakMinutes": 45, "weekdays": []int{1, 2, 3, 4, 5}}).id())
	for _, b := range []string{"BLR", "MUM"} {
		hr.put("/branches/"+r.get("branch "+b)+"/default-shift", obj{"shiftId": r.get("shift General")})
	}
	for _, m := range everyone() {
		shift := "General"
		if m.dept == "Engineering" {
			shift = "Flexi"
		}
		hr.post("/employees/"+r.get("emp "+m.key)+"/shift-assignments", obj{"shiftId": r.get("shift " + shift), "effectiveFrom": r.day(-100)})
	}
	emp := func(k string) string { return "/employees/" + r.get("emp "+k) }
	monday := r.today.AddDate(0, 0, 7-(int(r.today.Weekday())+6)%7)
	week := func(shift string) []any {
		w := make([]any, 7)
		for d := range 5 {
			w[d] = r.get("shift " + shift)
		}
		return w
	}
	hr.post(emp("manoj")+"/rosters", obj{"startsOn": iso(monday), "weeks": [][]any{week("General"), week("Evening")}})
	hr.post(emp("kavya")+"/night-consent", obj{"action": "give", "date": r.day(-60)})
	hr.post(emp("kavya")+"/overtime-eligibility", obj{"action": "mark", "date": r.day(-80), "consentOn": r.day(-80)})
	hr.post(emp("esha")+"/overtime-eligibility", obj{"action": "mark", "date": r.day(-80), "consentOn": r.day(-80)})
	hr.put("/attendance/geofences/"+r.get("branch BLR"), obj{"enabled": false, "latitude": 12.9716, "longitude": 77.5946, "radiusMetres": 200})
	hr.settings("/attendance-settings", []string{"devicesEnabled", "graceMinutes", "halfDayMinutes", "absentFlagEnabled", "earlyLeaveMinutes", "missedCheckOutFlagDays", "correctionDays",
		"flagReviewDay", "overtimeWeeklyMinutes", "overtimeRatePercent", "overtimeDayDivisor", "overtimeDailyMinutes"},
		obj{"devicesEnabled": true, "absentFlagEnabled": true, "missedCheckOutFlagDays": 1, "correctionDays": 45})
}

// away are the days a person is on leave or works elsewhere, so no punches are sent for them.
func (r *run) away(key string, d time.Time) bool {
	for _, a := range r.absences() {
		if a.key == key && !d.Before(a.from) && !d.After(a.to) {
			return true
		}
	}
	return false
}

// devicePunches sends ten weeks of attendance from each branch's device, as a device would.
func devicePunches(r *run) {
	hr := r.as("hema")
	for _, b := range []struct{ code, name string }{{"BLR", "Reception, Bengaluru"}, {"MUM", "Main door, Mumbai"}} {
		serial := "DEMO" + b.code + "01"
		dev := hr.post("/attendance/devices", obj{"name": b.name, "serial": serial, "branchId": r.get("branch " + b.code)})
		people := []member{}
		for i, m := range everyone() {
			if m.branch == b.code {
				hr.put("/attendance/devices/"+dev.obj("device").id()+"/users/"+fmt.Sprint(101+i), obj{"employeeId": r.get("emp " + m.key)})
				people = append(people, m)
			}
		}
		number := map[string]int{}
		for i, m := range everyone() {
			number[m.key] = 101 + i
		}
		var lines []string
		punch := func(m member, d time.Time, minutes int) {
			lines = append(lines, fmt.Sprintf("%d\t%s %02d:%02d:00", number[m.key], iso(d), minutes/60, minutes%60))
		}
		for d := r.today.AddDate(0, 0, -70); d.Before(r.today); d = d.AddDate(0, 0, 1) {
			if saturdayWorked := d.Equal(r.saturday()); saturdayWorked && b.code == "BLR" {
				for _, m := range people {
					if m.key == "esha" || m.key == "kavya" {
						punch(m, d, 10*60)
						punch(m, d, 18*60+45)
					}
				}
			}
			if !r.working(d) {
				continue
			}
			for i, m := range people {
				if r.away(m.key, d) || (m.key == "sameer" && d.Equal(r.work(-6))) || (m.key == "vikram" && d.Equal(r.work(-4))) {
					continue // no record: an absence HR reviews
				}
				seed := (i*37 + d.YearDay()*17) % 47
				in, out := 9*60+5+seed%30, 18*60+32+seed
				switch {
				case m.key == "kavya" && d.Weekday() == time.Thursday:
					out = 21*60 + 10 // overtime
				case m.key == "gaurav" && d.Equal(r.work(-5)):
					out = 12*60 + 40 // half a day
				case m.key == "esha" && d.Equal(r.work(-3)):
					in = 11*60 + 45 // a missed punch, corrected below
				}
				punch(m, d, in)
				if (m.key == "pooja" && d.Equal(r.work(-7))) || (m.key == "karthik" && d.Equal(r.work(-3))) {
					continue // forgot to check out
				}
				punch(m, d, out)
			}
		}
		for start, part := 0, 0; start < len(lines); start, part = start+900, part+1 {
			chunk := strings.Join(lines[start:min(start+900, len(lines))], "\n")
			r.keep(fmt.Sprintf("punches %s %d", b.code, part), func() string {
				w := r.serve(http.MethodPost, "/api/devices/"+dev.str("secret")+"/iclock/cdata?SN="+serial+"&table=ATTLOG", []byte(chunk), http.Header{"Content-Type": {"text/plain"}})
				if w.code != http.StatusOK {
					stopf("the attendance device of %s was refused: %d", b.code, w.code)
				}
				return "sent"
			})
		}
	}
}

// saturday is a Saturday two to three weeks back, worked for a release.
func (r *run) saturday() time.Time {
	d := r.today.AddDate(0, 0, -14)
	for d.Weekday() != time.Saturday {
		d = d.AddDate(0, 0, -1)
	}
	return d
}

func attendanceRequests(r *run) {
	esha, karthik, farida := r.as("esha"), r.as("karthik"), r.as("farida")
	fixed := esha.post("/me/attendance/corrections", obj{"workDate": iso(r.work(-3)), "checkIn": "09:15", "checkOut": "18:45", "reason": "The door reader did not take my card in the morning"})
	r.decide(fixed.id(), "approve", "")
	karthik.post("/me/attendance/corrections", obj{"workDate": iso(r.work(-3)), "checkIn": "09:30", "checkOut": "19:00", "reason": "Forgot to check out after the client call"})
	esha.post("/me/attendance/punches", obj{"direction": "in"})
	duty := farida.post("/me/on-duty", obj{"startDate": iso(r.work(-9)), "endDate": iso(r.work(-9)), "place": "Client office, Pune", "reason": "Quarterly review with the client's finance team"})
	r.decide(duty.id(), "approve", "")
	esha.post("/me/on-duty", obj{"startDate": iso(r.work(4)), "endDate": iso(r.work(4)), "fromTime": "10:00", "toTime": "13:00", "place": "Vendor office, Whitefield", "reason": "Integration workshop"})
	home := esha.post("/me/work-from-home", obj{"startDate": iso(r.work(5)), "endDate": iso(r.work(5)), "reason": "Waiting in for a broadband installation"})
	r.decide(home.id(), "approve", "")
	karthik.post("/me/work-from-home", obj{"startDate": iso(r.work(8)), "endDate": iso(r.work(8)), "reason": "A quiet day for the design document"})
	comp := esha.post("/me/comp-off", obj{"workDate": iso(r.saturday()), "reason": "Release support on Saturday"})
	r.decide(comp.id(), "approve", "")
	month := r.saturday().Format("2006-01")
	minutes := r.keep("overtime of esha", func() string {
		for _, o := range r.as("meera").rows("/attendance/team/overtime?month=" + month) {
			if n, ok := o["payableMinutes"].(float64); ok && o.obj("employee").id() == r.get("emp esha") {
				return fmt.Sprint(int(n))
			}
		}
		return "0"
	})
	if minutes != "0" {
		r.as("meera").put("/attendance/team/overtime/"+r.get("emp esha")+"?month="+month, obj{"minutes": jsonNumber(minutes)})
	}
}
