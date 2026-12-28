-- +goose Up
-- Migration 00289 (owner decision D-84, 2026-12-28; amends D-48; IMP-413): a provisional privacy
-- notice supplied with the product, for each company to review and edit later.
--   1. The legal area's default source names the provisional notice, so the settings screen and
--      the first version say where the text came from.
--   2. Every company whose privacy text is still empty gets the notice; a company's own text is
--      never touched. The acceptable use text stays the company's to supply.
--   3. A new company starts with the same notice (app.add_legal_texts).
-- The notice describes what ACUBE HRMS holds and does; the company's own details (its name,
-- contacts, recipients, retention periods) are left in square brackets. It is not legal advice
-- and claims no compliance: the company reviews it before relying on it. The org admin edits or
-- replaces it in Settings › Privacy and acceptable use, as before (versioned, lockable, audited).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
UPDATE app.policy_setting_areas
   SET default_source = 'Provisional privacy notice supplied with ACUBE HRMS (D-84, 2026-12-28), for the company to review and edit; acceptable use to be supplied by the company'
 WHERE key = 'legal';

-- 2. and 3. The text is held once here, for the backfill and the new-company trigger.
-- +goose StatementBegin
DO $do$
DECLARE
  v_notice text := $notice$Privacy notice

This is a provisional notice supplied with ACUBE HRMS. Your company will review it and fill in the parts in square brackets. Until then, ask your HR team if anything here is unclear.

Who is responsible for your data
Your employer, [company legal name], decides why and how your personal data is used in ACUBE HRMS, and is responsible for it. ACUBE HRMS is the software your employer uses for its HR, attendance, leave, timesheet and payroll work.
For any question about this notice or your data, contact [name or role, email address].

What we hold about you
- Identity and contact details: your name, gender, date of birth, work and personal email, mobile number, addresses and emergency contact.
- Employment details: your employee ID, position, department, branch, manager, grade, employment type, dates of joining and leaving, documents, qualifications, previous employment, skills, certifications, passport and visa details, appraisals, and your exit and final settlement.
- Family and nominee details you give, for nominations such as provident fund and gratuity.
- Pay and tax details: your salary, bank account, PAN, UAN and other statutory numbers, tax declarations and proofs, loans, advances, reimbursements and payslips.
- Aadhaar: only the last four digits, and only after you have read the purpose notice and given your consent. The full number is never stored.
- Time records: attendance punches, shifts, leave, work from home, on duty, overtime and timesheets. Where your company turns on a branch geofence, a punch records only whether you were inside or outside it, never your coordinates.
- What you raise in the system, such as help desk tickets, asset requests, claims and approvals.
- Sign-in and security records: your sign-ins, the IP address and browser of each session, your two-step verification set-up, and an audit trail of actions taken in the system.

Why we use it
- To manage your employment: keeping your records, running attendance, leave and timesheets, paying your salary and reimbursements, providing equipment and support, and handling your exit.
- To meet legal obligations, such as income tax, provident fund, ESI, professional tax and labour law.
- To keep the system and your data secure, and to look into misuse.
We do not sell your data, and we do not use it for advertising.

Who can see it
Inside the company, people see your data only as far as their role allows, and only for the branches they look after: for example your manager, HR, payroll and IT administrators. Colleagues can see your directory details, such as your name, position and work contact details.
No other company using ACUBE HRMS can see your data.
Outside the company, we share it only as the purposes above need: with banks to pay you, with government authorities for tax and statutory filings, with the providers who host the system and send its email for us, and where the law requires. [List any other recipients, such as insurers or benefit providers.]

How long we keep it
We keep your data while you work here, and afterwards for as long as the law requires or a genuine need remains, following the retention periods your company sets in ACUBE HRMS. After that it is erased. [State the main retention periods.]

Your rights
You can see much of your own data in ACUBE HRMS under My profile, and ask for corrections there.
You may also ask your company for a summary of the personal data it holds about you and how it is used, to correct, complete or update it, or to erase data it no longer needs, subject to what the law requires it to keep.
Where you gave consent, as for Aadhaar, you may withdraw it at any time; this does not undo what was done before.
You may nominate someone to exercise these rights for you if you cannot.
[Say how to make a request and when to expect a reply.]

Concerns and complaints
Contact [grievance officer: name, email address]. If you are not satisfied with the answer, you may complain to the Data Protection Board of India.

Security
Each company's data is kept apart from every other company's. Access is limited by role and branch, sign-in can require two-step verification, and important actions are recorded in an audit trail.

Cookies
ACUBE HRMS uses only the cookies it needs to keep you signed in and secure. It uses no advertising or tracking cookies.

Changes to this notice
When this notice changes, the new version appears on this page with the date it comes into force.$notice$;
BEGIN
  UPDATE public.legal_texts SET privacy_text = v_notice WHERE privacy_text IS NULL;
  EXECUTE format($fn$
CREATE OR REPLACE FUNCTION app.add_legal_texts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $body$
BEGIN
  -- D-84: a new company starts with the provisional privacy notice (00289).
  INSERT INTO public.legal_texts (tenant_id, privacy_text) VALUES (NEW.id, %L);
  RETURN NEW;
END
$body$$fn$, v_notice);
END
$do$;
-- +goose StatementEnd
COMMENT ON TABLE legal_texts IS 'Per company: its Privacy and Acceptable use texts (Z-92f, D-48, IMP-377), area legal. The privacy text starts as the provisional notice supplied with the product (D-84, 00289), for the company to edit; the acceptable use text is null until the company supplies it.';
COMMENT ON COLUMN legal_texts.privacy_text IS 'The company''s privacy notice as plain text (paragraphs separated by blank lines), at most 20,000 characters; starts as the provisional notice (D-84); null: cleared by the company.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00289 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.add_legal_texts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.legal_texts (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
UPDATE public.legal_texts SET privacy_text = NULL WHERE privacy_text LIKE 'Privacy notice' || chr(10) || chr(10) || 'This is a provisional notice supplied with ACUBE HRMS.%';
UPDATE app.policy_setting_areas SET default_source = 'No text yet: to be supplied by the company (owner decision D-48, IMP-377)' WHERE key = 'legal';
COMMENT ON TABLE legal_texts IS 'Per company: its Privacy and Acceptable use texts (Z-92f, D-48, IMP-377), area legal; null until the company supplies them.';
COMMENT ON COLUMN legal_texts.privacy_text IS 'The company''s privacy notice as plain text (paragraphs separated by blank lines), at most 20,000 characters; null: to be supplied by the company.';
