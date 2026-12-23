-- +goose Up
-- Z-44a (KL-109; IMP-357): the help desk's internal notes and the requester's rating.
--
-- 1. A note is a message of kind 'note' that only the ticket's handlers write and read, and never
--    on their own ticket: the requester never sees one, whatever the API asks. Restrictive policies
--    on top of the existing ones.
-- 2. The requester rates a resolved or closed ticket once, from 1 to 5 with an optional comment,
--    through app.rate_ticket (a definer: the app writes no rating itself). Ratings have a table of
--    their own, so a ticket's status rules (00053's check trigger) stay as they are; the
--    requester and the ticket's handlers read them.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.
ALTER TABLE helpdesk_messages DROP CONSTRAINT helpdesk_messages_kind_check;
ALTER TABLE helpdesk_messages ADD CONSTRAINT helpdesk_messages_kind_check CHECK (kind IN ('reply', 'question', 'resolution', 'note'));
CREATE POLICY helpdesk_messages_note_select ON helpdesk_messages AS RESTRICTIVE FOR SELECT TO acube_app
  USING (kind <> 'note' OR EXISTS (SELECT 1 FROM helpdesk_tickets t WHERE t.tenant_id = helpdesk_messages.tenant_id AND t.id = helpdesk_messages.ticket_id
         AND t.requester_user_id IS DISTINCT FROM app.current_user_id() AND app.bound_user_handles_ticket(t.category, t.branch_id)));
CREATE POLICY helpdesk_messages_note_insert ON helpdesk_messages AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (kind <> 'note' OR EXISTS (SELECT 1 FROM helpdesk_tickets t WHERE t.tenant_id = helpdesk_messages.tenant_id AND t.id = helpdesk_messages.ticket_id
              AND t.requester_user_id IS DISTINCT FROM app.current_user_id() AND app.bound_user_handles_ticket(t.category, t.branch_id)));

CREATE TABLE helpdesk_ticket_ratings (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  ticket_id  uuid NOT NULL,
  score      smallint NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment    text CHECK (comment IS NULL OR length(btrim(comment)) BETWEEN 1 AND 1000),
  rated_by   uuid NOT NULL,
  rated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, ticket_id),
  -- The retention purge (app.delete_helpdesk_tickets, 00089) removes a ticket with its rating.
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_tickets (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, rated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE helpdesk_ticket_ratings IS 'Z-44a (IMP-357): the requester''s rating of the help, 1 to 5, once the ticket is resolved or closed; written once by app.rate_ticket.';
SELECT app.apply_tenant_policy('helpdesk_ticket_ratings');
CREATE TRIGGER helpdesk_ticket_ratings_no_update BEFORE UPDATE ON helpdesk_ticket_ratings FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER helpdesk_ticket_ratings_no_delete BEFORE DELETE ON helpdesk_ticket_ratings FOR EACH ROW EXECUTE FUNCTION app.reject_delete_unless_purging();
CREATE TRIGGER helpdesk_ticket_ratings_no_truncate BEFORE TRUNCATE ON helpdesk_ticket_ratings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON helpdesk_ticket_ratings FROM PUBLIC;
GRANT SELECT ON helpdesk_ticket_ratings TO acube_app;
CREATE POLICY helpdesk_ticket_ratings_select ON helpdesk_ticket_ratings AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM helpdesk_tickets t WHERE t.tenant_id = helpdesk_ticket_ratings.tenant_id AND t.id = helpdesk_ticket_ratings.ticket_id
         AND (t.requester_user_id = app.current_user_id() OR app.bound_user_handles_ticket(t.category, t.branch_id))));

-- Returns ok, not_found (no such ticket of the caller's), not_rateable (not resolved or closed),
-- already_rated or invalid.
-- +goose StatementBegin
CREATE FUNCTION app.rate_ticket(p_ticket uuid, p_score integer, p_comment text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  t public.helpdesk_tickets%ROWTYPE;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
BEGIN
  IF app.current_user_id() IS NULL OR app.current_tenant_id() IS NULL THEN
    RETURN 'not_found';
  END IF;
  SELECT * INTO t FROM public.helpdesk_tickets WHERE tenant_id = app.current_tenant_id() AND id = p_ticket FOR UPDATE;
  IF NOT FOUND OR t.requester_user_id IS DISTINCT FROM app.current_user_id() THEN
    RETURN 'not_found';
  END IF;
  IF p_score IS NULL OR p_score NOT BETWEEN 1 AND 5 OR length(coalesce(v_comment, '')) > 1000 THEN
    RETURN 'invalid';
  END IF;
  IF t.status NOT IN ('resolved', 'closed') THEN
    RETURN 'not_rateable';
  END IF;
  IF EXISTS (SELECT 1 FROM public.helpdesk_ticket_ratings r WHERE r.tenant_id = t.tenant_id AND r.ticket_id = t.id) THEN
    RETURN 'already_rated';
  END IF;
  INSERT INTO public.helpdesk_ticket_ratings (tenant_id, ticket_id, score, comment, rated_by)
  VALUES (t.tenant_id, t.id, p_score, v_comment, app.current_user_id());
  RETURN 'ok';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.rate_ticket(uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.rate_ticket(uuid, integer, text) TO acube_app;
INSERT INTO app.application_audit_actions (action) VALUES ('helpdesk.note_added'), ('helpdesk.ticket_rated');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00222 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('helpdesk.note_added', 'helpdesk.ticket_rated');
DROP FUNCTION app.rate_ticket(uuid, integer, text);
DROP TABLE helpdesk_ticket_ratings;
DROP POLICY helpdesk_messages_note_insert ON helpdesk_messages;
DROP POLICY helpdesk_messages_note_select ON helpdesk_messages;
DELETE FROM helpdesk_messages WHERE kind = 'note';
ALTER TABLE helpdesk_messages DROP CONSTRAINT helpdesk_messages_kind_check;
ALTER TABLE helpdesk_messages ADD CONSTRAINT helpdesk_messages_kind_check CHECK (kind IN ('reply', 'question', 'resolution'));
