//go:build integration

package apitest

import "strings"

// SeedDemo adds the demo's organization data to Tenant A (Acubetech-style fictional company):
// Asha A becomes the organization administrator. Synthetic data only; each module adds its
// records here as it is built (docs/development/DEMO_DATA.md).
func SeedDemo(e *Env) {
	e.T.Helper()
	// Asha administers with a non-privileged demo role (no two-step needed) and holds the
	// Employee role; the default roles are there to grant (Users & roles).
	e.DefaultRoles(TenantA)
	e.DefaultRoles(TenantB)
	e.accessAdmin(UserA1)
	e.GrantRoleKey(UserA1, "employee")
	e.owner(TenantA, "owner@tenant-a.example")
	e.Exec(`UPDATE tenants SET name = 'Acubetech Solutions Pvt Ltd' WHERE id = $1`, TenantA)
	e.Exec(`UPDATE branches SET name = 'Chennai head office', city = 'Chennai', state = 'Tamil Nadu' WHERE id = '00000000-0000-7000-8000-0000000000a2'`)
	e.Exec(`INSERT INTO branches (tenant_id, code, name, city, state) VALUES
	  ($1, 'CBE', 'Coimbatore', 'Coimbatore', 'Tamil Nadu'),
	  ($1, 'BLR', 'Bengaluru', 'Bengaluru', 'Karnataka'),
	  ($1, 'PUN', 'Pune', 'Pune', 'Maharashtra')`, TenantA)
	e.Exec(`INSERT INTO departments (tenant_id, name) VALUES ($1, 'Human Resources'), ($1, 'Finance'), ($1, 'Sales'), ($1, 'Delivery'), ($1, 'IT Support')`, TenantA)
	e.Exec(`INSERT INTO departments (tenant_id, name, parent_department_id)
	        SELECT $1, n, (SELECT id FROM departments WHERE tenant_id = $1 AND name = 'Engineering') FROM unnest(ARRAY['Platform', 'Quality Assurance']) n`, TenantA)
	// Asha works at the Chennai head office, so My holidays shows its branch calendar too.
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	        VALUES ($1, '00000000-0000-7000-8000-0000000000a5', '2026-01-05', '00000000-0000-7000-8000-0000000000a2',
	                '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, TenantA)
	e.Exec(`INSERT INTO designations (tenant_id, name) VALUES ($1, 'Senior Engineer'), ($1, 'Lead Engineer'), ($1, 'Engineering Manager'),
	  ($1, 'HR Executive'), ($1, 'HR Manager'), ($1, 'Accountant'), ($1, 'Sales Executive'), ($1, 'QA Engineer'), ($1, 'Intern')`, TenantA)
	// A published 2026 calendar for the demo. Holidays are company policy; these dates are
	// illustrative demo data, not a copy of any government notification.
	e.Exec(`WITH c AS (INSERT INTO holiday_calendars (tenant_id, year, status, published_at) VALUES ($1, 2026, 'published', now()) RETURNING id)
	  INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name)
	  SELECT $1, c.id, d::date, n FROM c, (VALUES
	    ('2026-01-01', 'New Year''s Day'), ('2026-01-15', 'Pongal'), ('2026-01-16', 'Thiruvalluvar Day'),
	    ('2026-01-26', 'Republic Day'), ('2026-04-14', 'Tamil New Year'), ('2026-05-01', 'May Day'),
	    ('2026-08-15', 'Independence Day'), ('2026-10-02', 'Gandhi Jayanti'), ('2026-10-20', 'Ayudha Pooja'),
	    ('2026-11-08', 'Deepavali'), ('2026-12-25', 'Christmas')) h(d, n)`, TenantA)
	e.Exec(`INSERT INTO holiday_calendars (tenant_id, year) VALUES ($1, 2027)`, TenantA)
}

// OrgAdminCodes are the permissions of the organisation administrator the demo and the
// browser journeys sign in as (structure, settings and holiday calendars).
var OrgAdminCodes = []string{"organization.structure.view", "organization.structure.manage", "organization.settings.view",
	"organization.settings.manage", "holidays.calendar.manage", "holidays.view"}

// AccessAdminCodes are the users and roles permissions of the browser journeys' administrator.
var AccessAdminCodes = []string{"users.view", "users.manage", "access.roles.view", "access.roles.assign"}

// SeedBrowser adds, for each fixture company, the default roles and an organisation
// administrator (orgadmin@tenant-a.example and orgadmin@tenant-b.example, the test password)
// for the browser journeys, and a colleague with the Employee role (chitra@...) whose access
// the journeys change. The administrator's test role is not privileged, so no two-step sign-in
// is needed; it may assign the Employee and Project manager codes, which makes it dominate
// the colleague (v16 11.7). A company owner (owner@..., the real Organization admin role)
// keeps an active administrator in the company, without which every revoke and disable is
// refused (delegation_last_admin). Synthetic data only.
func SeedBrowser(e *Env) {
	e.T.Helper()
	for _, t := range []struct{ tenant, email, name, colleague string }{
		{TenantA, "orgadmin@tenant-a.example", "Org Admin A", "chitra@tenant-a.example"},
		{TenantB, "orgadmin@tenant-b.example", "Org Admin B", "chitra@tenant-b.example"},
	} {
		e.DefaultRoles(t.tenant)
		e.owner(t.tenant, strings.Replace(t.email, "orgadmin@", "owner@", 1))
		e.accessAdmin(e.User(t.tenant, t.email, t.name))
		e.GrantRoleKey(e.User(t.tenant, t.colleague, "Chitra C"), "employee")
	}
}

// accessAdmin gives a user a test role with the organisation administrator's and the users
// and roles codes, and may assign for the Employee and Project manager codes.
func (e *Env) accessAdmin(userID string) {
	e.T.Helper()
	e.Grant(userID, append(append([]string{}, OrgAdminCodes...), AccessAdminCodes...)...)
	e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind)
	        SELECT DISTINCT ur.tenant_id, ur.role_id, d.permission_code, 'may_assign'
	          FROM user_roles ur JOIN roles r ON r.id = ur.role_id AND NOT r.is_system
	          JOIN app.default_role_permissions d ON d.role_key IN ('employee', 'project_manager') AND d.grant_kind = 'use'
	         WHERE ur.user_id = $1`, userID)
}

// owner adds, once, a company owner holding the default Employee and Organization admin
// roles: the company's active administrator (v16 11.17). Signing in as them needs two-step.
func (e *Env) owner(tenantID, email string) {
	e.T.Helper()
	if e.Count(`SELECT count(*) FROM users WHERE email = $1`, email) > 0 {
		return
	}
	id := e.User(tenantID, email, "Company Owner")
	e.GrantRoleKey(id, "employee")
	e.GrantRoleKey(id, "org_admin")
}
