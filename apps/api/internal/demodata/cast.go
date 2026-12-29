package demodata

import "strings"

// member is a person of the demo company. Everyone is fictional. Emails are under .example, a
// name no mail is ever delivered to (RFC 2606).
type member struct {
	key, first, last, gender, birth string
	joined                          int    // days before the load's first day
	branch, dept, title, manager    string // the manager's key
	ctc                             string
	// The demo users only.
	role, roleName string
	twoStep        bool
}

func (m member) email(slug string) string {
	return strings.ToLower(m.first+"."+m.last) + "@" + slug + ".example"
}

// cast are the demo users: one a standard role, and a second organization admin, since a grant of a
// sensitive permission needs another admin's approval. The organization admin is first: the others' roles
// are recorded as granted by them (00291).
var cast = []member{
	{key: "arun", first: "Arun", last: "Mehta", gender: "male", birth: "1978-04-12", joined: 2900, branch: "BLR", dept: "Administration", title: "Director", ctc: "4200000.00",
		role: "org_admin", roleName: "Organization admin", twoStep: true},
	{key: "anita", first: "Anita", last: "Rao", gender: "female", birth: "1981-08-19", joined: 2600, branch: "MUM", dept: "Administration", title: "Senior Manager", manager: "arun", ctc: "2800000.00",
		role: "org_admin", roleName: "Organization admin", twoStep: true},
	{key: "hema", first: "Hema", last: "Raghavan", gender: "female", birth: "1984-09-03", joined: 2400, branch: "BLR", dept: "Human Resources", title: "Senior Manager", manager: "arun", ctc: "2400000.00",
		role: "hr", roleName: "HR", twoStep: true},
	{key: "pradeep", first: "Pradeep", last: "Kulkarni", gender: "male", birth: "1986-01-22", joined: 2100, branch: "BLR", dept: "Finance", title: "Manager", manager: "arun", ctc: "1800000.00",
		role: "payroll", roleName: "Payroll", twoStep: true},
	{key: "farida", first: "Farida", last: "Shaikh", gender: "female", birth: "1980-11-30", joined: 2300, branch: "MUM", dept: "Finance", title: "Senior Manager", manager: "arun", ctc: "2600000.00",
		role: "finance_viewer", roleName: "Finance viewer"},
	{key: "imran", first: "Imran", last: "Qureshi", gender: "male", birth: "1988-06-17", joined: 1700, branch: "BLR", dept: "Information Technology", title: "Manager", manager: "arun", ctc: "1700000.00",
		role: "it_admin", roleName: "IT admin"},
	{key: "meera", first: "Meera", last: "Iyer", gender: "female", birth: "1985-02-08", joined: 2000, branch: "BLR", dept: "Engineering", title: "Engineering Manager", manager: "arun", ctc: "3000000.00",
		role: "people_manager", roleName: "People manager"},
	{key: "karthik", first: "Karthik", last: "Subramanian", gender: "male", birth: "1987-12-19", joined: 1600, branch: "BLR", dept: "Engineering", title: "Tech Lead", manager: "meera", ctc: "2200000.00",
		role: "project_manager", roleName: "Project manager"},
	{key: "esha", first: "Esha", last: "Banerjee", gender: "female", birth: "1995-07-25", joined: 1100, branch: "BLR", dept: "Engineering", title: "Senior Software Engineer", manager: "meera", ctc: "1200000.00",
		role: "employee", roleName: "Employee"},
}

// staff are the rest of the company: employee records without a sign-in of their own.
var staff = []member{
	{key: "rohit", first: "Rohit", last: "Deshpande", gender: "male", birth: "1993-03-14", joined: 900, branch: "BLR", dept: "Engineering", title: "Senior Software Engineer", manager: "meera", ctc: "1150000.00"},
	{key: "ananya", first: "Ananya", last: "Krishnan", gender: "female", birth: "1997-10-05", joined: 620, branch: "BLR", dept: "Engineering", title: "Software Engineer", manager: "karthik", ctc: "850000.00"},
	{key: "vikram", first: "Vikram", last: "Chauhan", gender: "male", birth: "1996-05-21", joined: 540, branch: "BLR", dept: "Engineering", title: "Software Engineer", manager: "karthik", ctc: "820000.00"},
	{key: "sneha", first: "Sneha", last: "Pillai", gender: "female", birth: "1994-08-11", joined: 760, branch: "BLR", dept: "Engineering", title: "Software Engineer", manager: "karthik", ctc: "900000.00"},
	{key: "nikhil", first: "Nikhil", last: "Joshi", gender: "male", birth: "1991-12-02", joined: 1300, branch: "MUM", dept: "Sales", title: "Team Lead", manager: "farida", ctc: "1400000.00"},
	{key: "pooja", first: "Pooja", last: "Agarwal", gender: "female", birth: "1996-01-28", joined: 480, branch: "MUM", dept: "Sales", title: "Senior Executive", manager: "nikhil", ctc: "650000.00"},
	{key: "sameer", first: "Sameer", last: "Patil", gender: "male", birth: "1998-04-09", joined: 400, branch: "MUM", dept: "Sales", title: "Executive", manager: "nikhil", ctc: "480000.00"},
	{key: "divya", first: "Divya", last: "Menon", gender: "female", birth: "1992-06-30", joined: 1000, branch: "MUM", dept: "Marketing", title: "Team Lead", manager: "farida", ctc: "1300000.00"},
	{key: "gaurav", first: "Gaurav", last: "Bansal", gender: "male", birth: "1995-09-16", joined: 450, branch: "MUM", dept: "Marketing", title: "Executive", manager: "divya", ctc: "560000.00"},
	{key: "lakshmi", first: "Lakshmi", last: "Narayan", gender: "female", birth: "1990-02-14", joined: 1450, branch: "BLR", dept: "Human Resources", title: "HR Business Partner", manager: "hema", ctc: "1100000.00"},
	{key: "suresh", first: "Suresh", last: "Yadav", gender: "male", birth: "1989-07-07", joined: 1250, branch: "BLR", dept: "Operations", title: "Senior Executive", manager: "arun", ctc: "600000.00"},
	{key: "kavya", first: "Kavya", last: "Reddy", gender: "female", birth: "1999-11-18", joined: 300, branch: "BLR", dept: "Operations", title: "Associate", manager: "suresh", ctc: "216000.00"},
	{key: "manoj", first: "Manoj", last: "Verma", gender: "male", birth: "1997-03-27", joined: 350, branch: "BLR", dept: "Information Technology", title: "Associate", manager: "imran", ctc: "420000.00"},
	{key: "rekha", first: "Rekha", last: "Nambiar", gender: "female", birth: "1983-05-04", joined: 2050, branch: "BLR", dept: "Finance", title: "Senior Executive", manager: "pradeep", ctc: "900000.00"},
	{key: "tarun", first: "Tarun", last: "Sethi", gender: "male", birth: "1993-10-23", joined: 2020, branch: "MUM", dept: "Sales", title: "Senior Executive", manager: "nikhil", ctc: "720000.00"},
	{key: "zoya", first: "Zoya", last: "Fernandes", gender: "female", birth: "2000-08-01", joined: 200, branch: "MUM", dept: "Marketing", title: "Associate", manager: "divya", ctc: "360000.00"},
}

// everyone is the cast and the staff, managers before those who report to them.
func everyone() []member { return append(append([]member{}, cast...), staff...) }
