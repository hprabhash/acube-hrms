-- Migration 00053 (IMP-117, HELP-001): the help desk. Anyone signed in raises a ticket to IT, HR,
-- Payroll or Facilities and follows it; the queue's handlers pick it up, ask, reply and resolve;
-- the requester replies, closes and reopens. The design (Tickets.dc.html) leaves gaps; each is
-- filled with the recommended default of IMPLEMENTATION_DECISIONS "IMP-117 and IMP-118" and
-- BR-HELP-001 (provisional, owner directive 2026-12-13). Notifications, attachments, paging,
-- ratings, inbound email and internal notes are not built (KL-109).
--
-- 1. One handling code per queue: helpdesk.it.handle, helpdesk.hr.handle, helpdesk.payroll.handle
--    and helpdesk.facilities.handle (tenant, admin-assignable; HR and Payroll sensitive). it_admin
--    handles IT and Facilities, hr HR, payroll Payroll; org_admin may assign each; existing
--    companies' system roles get the same. A handler covers the tickets of requesters in the
--    branches the grant covers (app.bound_user_handles_ticket); a requester with no branch only
--    by an all-branch grant. A handler never handles their own ticket.
-- 2. helpdesk_tickets: number HD-{yyyy}-{nnnn} from a per-company yearly sequence
--    (helpdesk_ticket_sequences, taken under the row's lock, so concurrent raises never share
--    one), category, priority, subject (3 to 150 characters), details (1 to 5000), the requester
--    stamped from the session with their employee and branch then, the assignee, the status
--    (open, in_progress, waiting, resolved, closed) and the times of first response,
--    resolution and closing, how it was closed, the reopen count and the version.
-- 3. The lifecycle, checked by the guard (who may write; fired first, triggers fire by name) and
--    the checks: raised open; a handler takes it for themselves (open moves to in_progress;
--    taking over is allowed); a handler asks (open or in_progress to waiting, with a question in
--    the same transaction); a requester's reply moves waiting to in_progress; a handler's moves
--    open to in_progress; a handler resolves anything active; the requester closes anything not
--    closed; the requester (to open) or a handler (to in_progress, assigned) reopens a resolved
--    ticket within the window, or one the requester closed while it was active within the
--    window after closing. A resolved ticket past the window reads as closed
--    (app.helpdesk_ticket_state, computed when read: there is no scheduler). The first handler
--    message stamps first_response_at.
-- 4. helpdesk_messages: reply (requester or handler), question and resolution (handler only),
--    1 to 5000 characters, on an active ticket; the author and time stamped. Not changed or
--    removed by the application.
-- 5. helpdesk_ticket_events: who raised, took, took over and moved a ticket, and when, written
--    by the database only (the activity a ticket shows; a project addition).
-- 6. helpdesk_settings: targets per priority in calendar hours, the reopen window and the
--    due-soon threshold; written by all-branch holders of organization.settings.manage, read by
--    the company. No row means the provisional defaults (urgent 4, high 8, normal 24, low 72
--    hours; 7 days; 85%), held once, in app.helpdesk_policy.
-- 7. Reading: the requester and the queue's handlers; nobody else, so HR and Payroll tickets stay
--    confidential. Messages and events follow their ticket.
-- 8. Nothing is deleted.
-- 9. Audit actions helpdesk.ticket_raised, .ticket_assigned, .ticket_taken_over,
--    .question_asked, .reply_added, .ticket_resolved, .ticket_closed, .ticket_reopened and
--    .settings_updated.

-- +goose Up
-- Rule 1.
INSERT INTO app.permission_codes (code, scope, delegation_policy, sensitive) VALUES
  ('helpdesk.it.handle', 'tenant', 'admin_assignable', false),
  ('helpdesk.hr.handle', 'tenant', 'admin_assignable', true),
  ('helpdesk.payroll.handle', 'tenant', 'admin_assignable', true),
  ('helpdesk.facilities.handle', 'tenant', 'admin_assignable', false);
INSERT INTO app.default_role_permissions (role_key, permission_code, grant_kind) VALUES
  ('it_admin', 'helpdesk.it.handle', 'use'), ('it_admin', 'helpdesk.facilities.handle', 'use'),
  ('hr', 'helpdesk.hr.handle', 'use'), ('payroll', 'helpdesk.payroll.handle', 'use'),
  ('org_admin', 'helpdesk.it.handle', 'may_assign'), ('org_admin', 'helpdesk.hr.handle', 'may_assign'),
  ('org_admin', 'helpdesk.payroll.handle', 'may_assign'), ('org_admin', 'helpdesk.facilities.handle', 'may_assign');
INSERT INTO public.role_permissions (tenant_id, role_id, permission_code, grant_kind)
SELECT r.tenant_id, r.id, d.permission_code, d.grant_kind
  FROM public.roles r JOIN app.default_role_permissions d ON d.role_key = r.key
 WHERE r.is_system AND d.permission_code LIKE 'helpdesk.%'
ON CONFLICT DO NOTHING;

-- Rule 9.
INSERT INTO app.application_audit_actions (action) VALUES
  ('helpdesk.ticket_raised'), ('helpdesk.ticket_assigned'), ('helpdesk.ticket_taken_over'), ('helpdesk.question_asked'),
  ('helpdesk.reply_added'), ('helpdesk.ticket_resolved'), ('helpdesk.ticket_closed'), ('helpdesk.ticket_reopened'),
  ('helpdesk.settings_updated');

-- Rule 6.
CREATE TABLE helpdesk_settings (
  tenant_id        uuid PRIMARY KEY REFERENCES tenants (id),
  urgent_hours     integer NOT NULL CHECK (urgent_hours BETWEEN 1 AND 720),
  high_hours       integer NOT NULL CHECK (high_hours BETWEEN 1 AND 720),
  normal_hours     integer NOT NULL CHECK (normal_hours BETWEEN 1 AND 720),
  low_hours        integer NOT NULL CHECK (low_hours BETWEEN 1 AND 720),
  reopen_days      integer NOT NULL CHECK (reopen_days BETWEEN 1 AND 90),
  due_soon_percent integer NOT NULL CHECK (due_soon_percent BETWEEN 1 AND 100),
  updated_by       uuid NOT NULL,
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE helpdesk_settings IS 'A company''s help desk settings: SLA targets per priority (calendar hours), the reopen window and the due-soon threshold (IMP-117; BR-HELP-001 provisional defaults when absent).';
SELECT app.apply_tenant_policy('helpdesk_settings');

-- Who and when are stamped; each change counts a version. The owner may record history.
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_settings_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW;
  END IF;
  NEW.updated_by := app.current_user_id();
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1; NEW.updated_at := now();
  ELSE
    NEW.tenant_id := OLD.tenant_id; NEW.version := OLD.version + 1; NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_settings_guard() FROM PUBLIC;
CREATE TRIGGER helpdesk_settings_guard BEFORE INSERT OR UPDATE ON helpdesk_settings FOR EACH ROW EXECUTE FUNCTION app.helpdesk_settings_guard();
CREATE TRIGGER helpdesk_settings_no_delete BEFORE DELETE ON helpdesk_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER helpdesk_settings_no_truncate BEFORE TRUNCATE ON helpdesk_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON helpdesk_settings FROM acube_app;
GRANT SELECT ON helpdesk_settings TO acube_app;
GRANT INSERT (tenant_id, urgent_hours, high_hours, normal_hours, low_hours, reopen_days, due_soon_percent),
  UPDATE (urgent_hours, high_hours, normal_hours, low_hours, reopen_days, due_soon_percent)
  ON helpdesk_settings TO acube_app;
CREATE POLICY helpdesk_settings_insert ON helpdesk_settings AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));
CREATE POLICY helpdesk_settings_update ON helpdesk_settings AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));

-- The policy in force: the company's settings, or the provisional defaults of BR-HELP-001 (the
-- only place they are held; version 0 means the defaults). Read under the caller's row security.
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_policy(p_tenant uuid)
RETURNS TABLE (urgent_hours integer, high_hours integer, normal_hours integer, low_hours integer, reopen_days integer,
               due_soon_percent integer, version integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(s.urgent_hours, 4), coalesce(s.high_hours, 8), coalesce(s.normal_hours, 24), coalesce(s.low_hours, 72),
         coalesce(s.reopen_days, 7), coalesce(s.due_soon_percent, 85), coalesce(s.version, 0)
    FROM (SELECT 1) one LEFT JOIN public.helpdesk_settings s ON s.tenant_id = p_tenant
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.helpdesk_policy(uuid) TO acube_app;

-- The state a ticket is in now: a resolved ticket past the reopen window is closed (rule 3).
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_state(p_tenant uuid, p_status text, p_resolved_at timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_status = 'resolved'
                   AND p_resolved_at + make_interval(days => (SELECT p.reopen_days FROM app.helpdesk_policy(p_tenant) p)) <= now()
              THEN 'closed' ELSE p_status END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_ticket_state(uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.helpdesk_ticket_state(uuid, text, timestamptz) TO acube_app;

-- Rule 1. The bound user handles the queue's tickets from this branch: the queue's code (with
-- the 11.5 two-step rule) for all branches, or for the branch. False when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_handles_ticket(p_category text, p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN app.current_user_id() IS NULL OR p_category IS NULL OR p_category NOT IN ('it', 'hr', 'payroll', 'facilities') THEN false
    ELSE app.current_user_has_permission('helpdesk.' || p_category || '.handle')
         AND app.current_user_code_covers('helpdesk.' || p_category || '.handle', p_branch) END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_handles_ticket(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_handles_ticket(text, uuid) TO acube_app;

-- Rule 2. The yearly sequences, written only by the numbering trigger.
CREATE TABLE helpdesk_ticket_sequences (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  year       integer NOT NULL CHECK (year BETWEEN 2000 AND 9999),
  next_value integer NOT NULL CHECK (next_value >= 1),
  PRIMARY KEY (tenant_id, year)
);
COMMENT ON TABLE helpdesk_ticket_sequences IS 'The next help desk ticket number of each company and year (IMP-117); written by the database only.';
SELECT app.apply_tenant_policy('helpdesk_ticket_sequences');
REVOKE ALL ON helpdesk_ticket_sequences FROM acube_app;

CREATE TABLE helpdesk_tickets (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL REFERENCES tenants (id),
  ticket_number         text NOT NULL CHECK (ticket_number ~ '^HD-[0-9]{4}-[0-9]{4,}$'),
  category              text NOT NULL CHECK (category IN ('it', 'hr', 'payroll', 'facilities')),
  priority              text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  subject               text NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 150),
  details               text NOT NULL CHECK (length(btrim(details)) BETWEEN 1 AND 5000),
  requester_user_id     uuid NOT NULL,
  requester_employee_id uuid,
  branch_id             uuid,
  assignee_user_id      uuid,
  status                text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  first_response_at     timestamptz,
  resolved_at           timestamptz,
  closed_at             timestamptz,
  closed_from           text CHECK (closed_from IN ('open', 'in_progress', 'waiting', 'resolved')),
  reopened_count        integer NOT NULL DEFAULT 0 CHECK (reopened_count >= 0),
  version               integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, ticket_number),
  FOREIGN KEY (tenant_id, requester_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, requester_employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_user_id) REFERENCES users (tenant_id, id),
  CHECK (assignee_user_id IS DISTINCT FROM requester_user_id),
  CHECK (status NOT IN ('in_progress', 'waiting') OR assignee_user_id IS NOT NULL),
  CHECK (status <> 'resolved' OR resolved_at IS NOT NULL),
  CHECK (status IN ('resolved', 'closed') OR resolved_at IS NULL),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closed_from IS NOT NULL)),
  CHECK (closed_from IS DISTINCT FROM 'resolved' OR resolved_at IS NOT NULL)
);
COMMENT ON TABLE helpdesk_tickets IS 'A help desk ticket to IT, HR, Payroll or Facilities: requester, assignee, status and SLA times (IMP-117, HELP-001; BR-HELP-001 provisional).';
CREATE INDEX helpdesk_tickets_by_requester ON helpdesk_tickets (tenant_id, requester_user_id, created_at);
CREATE INDEX helpdesk_tickets_by_queue ON helpdesk_tickets (tenant_id, category, status);
SELECT app.apply_tenant_policy('helpdesk_tickets');

-- Rule 4 (the checks below read it).
CREATE TABLE helpdesk_messages (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  ticket_id      uuid NOT NULL,
  author_user_id uuid NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('reply', 'question', 'resolution')),
  body           text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 5000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_tickets (tenant_id, id),
  FOREIGN KEY (tenant_id, author_user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE helpdesk_messages IS 'A ticket''s conversation: replies, the handlers'' questions and resolution notes (IMP-117; a project addition to the design).';
CREATE INDEX helpdesk_messages_by_ticket ON helpdesk_messages (tenant_id, ticket_id, created_at);
SELECT app.apply_tenant_policy('helpdesk_messages');

-- Rule 5.
CREATE TABLE helpdesk_ticket_events (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL REFERENCES tenants (id),
  ticket_id        uuid NOT NULL,
  actor_user_id    uuid,
  kind             text NOT NULL CHECK (kind IN ('raised', 'assigned', 'taken_over', 'status')),
  from_status      text CHECK (from_status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  to_status        text CHECK (to_status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  assignee_user_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_tickets (tenant_id, id),
  FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_user_id) REFERENCES users (tenant_id, id),
  CHECK ((kind IN ('assigned', 'taken_over')) = (assignee_user_id IS NOT NULL)),
  CHECK (kind <> 'status' OR (from_status IS NOT NULL AND to_status IS NOT NULL))
);
COMMENT ON TABLE helpdesk_ticket_events IS 'What happened to a ticket, by whom and when: raised, taken, taken over and status changes (IMP-117); written by the database only.';
CREATE INDEX helpdesk_ticket_events_by_ticket ON helpdesk_ticket_events (tenant_id, ticket_id, created_at);
SELECT app.apply_tenant_policy('helpdesk_ticket_events');

-- The guard: anyone bound raises a ticket, as its requester; only the requester or the queue's
-- handlers change one; who and when are stamped, never typed in; what was asked never changes;
-- each change counts a version. An owner or maintenance connection binds nobody and may record
-- history (seeds).
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.requester_user_id := v_user; NEW.version := 1; NEW.created_at := now(); NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF NOT (OLD.requester_user_id = v_user OR app.bound_user_handles_ticket(OLD.category, OLD.branch_id)) THEN
    RAISE EXCEPTION 'only the requester or the queue''s handlers change a ticket' USING ERRCODE = '42501';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.ticket_number := OLD.ticket_number; NEW.category := OLD.category;
  NEW.priority := OLD.priority; NEW.subject := OLD.subject; NEW.details := OLD.details;
  NEW.requester_user_id := OLD.requester_user_id; NEW.requester_employee_id := OLD.requester_employee_id; NEW.branch_id := OLD.branch_id;
  NEW.first_response_at := OLD.first_response_at; NEW.resolved_at := OLD.resolved_at; NEW.closed_at := OLD.closed_at;
  NEW.closed_from := OLD.closed_from; NEW.reopened_count := OLD.reopened_count; NEW.created_at := OLD.created_at;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Rule 2: the number, and the requester's employee and branch then (definer: it reads employees
-- and positions and takes the sequence). The owner may give history its own number.
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_number() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_year integer;
  v_n integer;
BEGIN
  IF app.current_user_id() IS NOT NULL THEN
    NEW.requester_employee_id := (SELECT e.id FROM public.employees e
                                   WHERE e.tenant_id = NEW.tenant_id AND e.user_id = NEW.requester_user_id ORDER BY e.id LIMIT 1);
    NEW.branch_id := app.user_employee_branch(NEW.tenant_id, NEW.requester_user_id);
    NEW.ticket_number := NULL;
  END IF;
  IF NEW.ticket_number IS NULL THEN
    SELECT extract(year FROM coalesce(NEW.created_at, now()) AT TIME ZONE t.timezone)::integer INTO v_year
      FROM public.tenants t WHERE t.id = NEW.tenant_id;
    INSERT INTO public.helpdesk_ticket_sequences AS s (tenant_id, year, next_value) VALUES (NEW.tenant_id, v_year, 2)
      ON CONFLICT (tenant_id, year) DO UPDATE SET next_value = s.next_value + 1
      RETURNING s.next_value - 1 INTO v_n;
    NEW.ticket_number := 'HD-' || v_year || '-' || lpad(v_n::text, 4, '0');
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- The checks, for a bound user (rule 3). Times are stamped here.
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_req boolean;
  v_h boolean;
  v_old text;
  v_window integer;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'a ticket starts open' USING ERRCODE = '23514';
    END IF;
    NEW.assignee_user_id := NULL; NEW.first_response_at := NULL; NEW.resolved_at := NULL; NEW.closed_at := NULL;
    NEW.closed_from := NULL; NEW.reopened_count := 0;
    RETURN NEW;
  END IF;

  v_req := OLD.requester_user_id = v_user;
  v_h := NOT v_req AND app.bound_user_handles_ticket(OLD.category, OLD.branch_id);
  v_old := app.helpdesk_ticket_state(OLD.tenant_id, OLD.status, OLD.resolved_at);
  SELECT p.reopen_days INTO v_window FROM app.helpdesk_policy(OLD.tenant_id) p;

  IF NEW.assignee_user_id IS DISTINCT FROM OLD.assignee_user_id AND NOT (v_h AND NEW.assignee_user_id = v_user) THEN
    RAISE EXCEPTION 'a handler takes a ticket only for themselves, never their own' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    IF v_old NOT IN ('open', 'in_progress', 'waiting') THEN
      RAISE EXCEPTION 'ticket % is %', OLD.ticket_number, v_old USING ERRCODE = '23514';
    END IF;
  ELSIF v_old = 'open' AND NEW.status = 'in_progress' AND v_h THEN
    NULL; -- taken, or a handler's reply
  ELSIF v_old = 'waiting' AND NEW.status = 'in_progress' AND v_req
        AND EXISTS (SELECT 1 FROM public.helpdesk_messages m WHERE m.tenant_id = OLD.tenant_id AND m.ticket_id = OLD.id
                      AND m.author_user_id = v_user AND m.kind = 'reply' AND m.created_at = now()) THEN
    NULL; -- the requester's reply
  ELSIF v_old IN ('open', 'in_progress') AND NEW.status = 'waiting' AND v_h
        AND EXISTS (SELECT 1 FROM public.helpdesk_messages m WHERE m.tenant_id = OLD.tenant_id AND m.ticket_id = OLD.id
                      AND m.author_user_id = v_user AND m.kind = 'question' AND m.created_at = now()) THEN
    NULL; -- asked
  ELSIF v_old IN ('open', 'in_progress', 'waiting') AND NEW.status = 'resolved' AND v_h THEN
    NEW.resolved_at := now();
  ELSIF v_old IN ('open', 'in_progress', 'waiting', 'resolved') AND NEW.status = 'closed' AND v_req THEN
    NEW.closed_at := now(); NEW.closed_from := v_old;
  ELSIF (v_old = 'resolved'
         OR (OLD.status = 'closed' AND OLD.closed_from IN ('open', 'in_progress', 'waiting')
             AND OLD.closed_at + make_interval(days => v_window) > now()))
        AND ((NEW.status = 'open' AND v_req) OR (NEW.status = 'in_progress' AND v_h)) THEN
    NEW.resolved_at := NULL; NEW.closed_at := NULL; NEW.closed_from := NULL; NEW.reopened_count := OLD.reopened_count + 1;
  ELSE
    RAISE EXCEPTION 'ticket % cannot go from % to % by this caller', OLD.ticket_number, v_old, NEW.status USING ERRCODE = '23514';
  END IF;

  IF OLD.first_response_at IS NULL AND v_h
     AND EXISTS (SELECT 1 FROM public.helpdesk_messages m WHERE m.tenant_id = OLD.tenant_id AND m.ticket_id = OLD.id
                   AND m.author_user_id = v_user AND m.created_at = now()) THEN
    NEW.first_response_at := now();
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Rule 5: the event log (definer: the application never writes it).
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_ticket_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.helpdesk_ticket_events (tenant_id, ticket_id, actor_user_id, kind, to_status, created_at)
    VALUES (NEW.tenant_id, NEW.id, coalesce(app.current_user_id(), NEW.requester_user_id), 'raised', NEW.status, NEW.created_at);
    RETURN NULL;
  END IF;
  IF NEW.assignee_user_id IS DISTINCT FROM OLD.assignee_user_id AND NEW.assignee_user_id IS NOT NULL THEN
    INSERT INTO public.helpdesk_ticket_events (tenant_id, ticket_id, actor_user_id, kind, assignee_user_id)
    VALUES (NEW.tenant_id, NEW.id, app.current_user_id(), CASE WHEN OLD.assignee_user_id IS NULL THEN 'assigned' ELSE 'taken_over' END, NEW.assignee_user_id);
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.helpdesk_ticket_events (tenant_id, ticket_id, actor_user_id, kind, from_status, to_status)
    VALUES (NEW.tenant_id, NEW.id, app.current_user_id(), 'status', app.helpdesk_ticket_state(OLD.tenant_id, OLD.status, OLD.resolved_at), NEW.status);
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_ticket_guard(), app.helpdesk_ticket_number(), app.helpdesk_ticket_check(), app.helpdesk_ticket_log() FROM PUBLIC;
-- The guard is named to fire before the numbering and the checks (triggers fire by name), so
-- permission is told before state.
CREATE TRIGGER helpdesk_tickets_guard BEFORE INSERT OR UPDATE ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_guard();
CREATE TRIGGER helpdesk_tickets_number BEFORE INSERT ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_number();
CREATE TRIGGER helpdesk_tickets_verify BEFORE INSERT OR UPDATE ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_check();
CREATE TRIGGER helpdesk_tickets_log AFTER INSERT OR UPDATE OF status, assignee_user_id ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_log();
CREATE TRIGGER helpdesk_tickets_no_delete BEFORE DELETE ON helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER helpdesk_tickets_no_truncate BEFORE TRUNCATE ON helpdesk_tickets FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON helpdesk_tickets FROM acube_app;
GRANT SELECT ON helpdesk_tickets TO acube_app;
GRANT INSERT (tenant_id, category, priority, subject, details), UPDATE (status, assignee_user_id) ON helpdesk_tickets TO acube_app;
-- Rule 7 and the writers.
CREATE POLICY helpdesk_tickets_select ON helpdesk_tickets AS RESTRICTIVE FOR SELECT TO acube_app
  USING (requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(category, branch_id));
CREATE POLICY helpdesk_tickets_insert ON helpdesk_tickets AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (requester_user_id = app.current_user_id());
CREATE POLICY helpdesk_tickets_update ON helpdesk_tickets AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(category, branch_id))
  WITH CHECK (requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(category, branch_id));

-- Rule 4: the author and time are stamped; replies by the requester or a handler, questions and
-- resolution notes by a handler only, on an active ticket the caller can read.
-- +goose StatementBegin
CREATE FUNCTION app.helpdesk_message_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  t record;
  v_req boolean;
  v_h boolean;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  NEW.author_user_id := v_user; NEW.created_at := now();
  SELECT x.requester_user_id, x.category, x.branch_id, app.helpdesk_ticket_state(x.tenant_id, x.status, x.resolved_at) AS state INTO t
    FROM public.helpdesk_tickets x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.ticket_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no such ticket for this caller' USING ERRCODE = '42501';
  END IF;
  v_req := t.requester_user_id = v_user;
  v_h := NOT v_req AND app.bound_user_handles_ticket(t.category, t.branch_id);
  IF NOT (v_req OR v_h) OR (NEW.kind <> 'reply' AND NOT v_h) THEN
    RAISE EXCEPTION 'only a handler asks or resolves; only the requester and the handlers reply' USING ERRCODE = '42501';
  END IF;
  IF t.state NOT IN ('open', 'in_progress', 'waiting') THEN
    RAISE EXCEPTION 'the ticket is %', t.state USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.helpdesk_message_guard() FROM PUBLIC;
CREATE TRIGGER helpdesk_messages_guard BEFORE INSERT ON helpdesk_messages FOR EACH ROW EXECUTE FUNCTION app.helpdesk_message_guard();
CREATE TRIGGER helpdesk_messages_no_delete BEFORE DELETE ON helpdesk_messages FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER helpdesk_messages_no_truncate BEFORE TRUNCATE ON helpdesk_messages FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON helpdesk_messages FROM acube_app;
GRANT SELECT ON helpdesk_messages TO acube_app;
GRANT INSERT (tenant_id, ticket_id, kind, body) ON helpdesk_messages TO acube_app;
CREATE POLICY helpdesk_messages_select ON helpdesk_messages AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.helpdesk_tickets t WHERE t.tenant_id = helpdesk_messages.tenant_id AND t.id = helpdesk_messages.ticket_id));
CREATE POLICY helpdesk_messages_insert ON helpdesk_messages AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (author_user_id = app.current_user_id()
              AND EXISTS (SELECT 1 FROM public.helpdesk_tickets t WHERE t.tenant_id = helpdesk_messages.tenant_id AND t.id = helpdesk_messages.ticket_id));

-- Rule 5: read with the ticket; written by the database only. The owner may move times (seeds).
CREATE TRIGGER helpdesk_ticket_events_no_delete BEFORE DELETE ON helpdesk_ticket_events FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER helpdesk_ticket_events_no_truncate BEFORE TRUNCATE ON helpdesk_ticket_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON helpdesk_ticket_events FROM acube_app;
GRANT SELECT ON helpdesk_ticket_events TO acube_app;
CREATE POLICY helpdesk_ticket_events_select ON helpdesk_ticket_events AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM public.helpdesk_tickets t WHERE t.tenant_id = helpdesk_ticket_events.tenant_id AND t.id = helpdesk_ticket_events.ticket_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00053 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE helpdesk_ticket_events;
DROP TABLE helpdesk_messages;
DROP FUNCTION app.helpdesk_message_guard();
DROP TABLE helpdesk_tickets;
DROP FUNCTION app.helpdesk_ticket_log();
DROP FUNCTION app.helpdesk_ticket_check();
DROP FUNCTION app.helpdesk_ticket_number();
DROP FUNCTION app.helpdesk_ticket_guard();
DROP TABLE helpdesk_ticket_sequences;
DROP FUNCTION app.bound_user_handles_ticket(text, uuid);
DROP FUNCTION app.helpdesk_ticket_state(uuid, text, timestamptz);
DROP FUNCTION app.helpdesk_policy(uuid);
DROP TABLE helpdesk_settings;
DROP FUNCTION app.helpdesk_settings_guard();
DELETE FROM app.application_audit_actions WHERE action LIKE 'helpdesk.%';
DELETE FROM public.role_permissions WHERE permission_code LIKE 'helpdesk.%';
DELETE FROM app.default_role_permissions WHERE permission_code LIKE 'helpdesk.%';
DELETE FROM app.permission_codes WHERE code LIKE 'helpdesk.%';
