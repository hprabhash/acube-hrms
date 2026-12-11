//go:build integration

package apitest

// SeedDemo adds the demo's organization data to Tenant A (Acubetech-style fictional company):
// Asha A becomes the organization administrator. Synthetic data only; each module adds its
// records here as it is built (docs/development/DEMO_DATA.md).
func SeedDemo(e *Env) {
	e.T.Helper()
	e.Grant(UserA1, OrgAdminCodes...)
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

// SeedBrowser adds, for each fixture company, an organisation administrator
// (orgadmin@tenant-a.example and orgadmin@tenant-b.example, the test password), for the
// browser journeys. Synthetic data only.
func SeedBrowser(e *Env) {
	e.T.Helper()
	for _, t := range []struct{ tenant, email, name string }{
		{TenantA, "orgadmin@tenant-a.example", "Org Admin A"},
		{TenantB, "orgadmin@tenant-b.example", "Org Admin B"},
	} {
		e.Grant(e.User(t.tenant, t.email, t.name), OrgAdminCodes...)
	}
}
