-- IMP-223 (KL-71, HR-015): HR corrects or removes a holiday in a draft calendar. Row-level
-- security already limits holiday changes to draft calendars and to holders of
-- holidays.calendar.manage (00012); this adds the two audit names.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('holiday.changed'), ('holiday.removed');

-- +goose Down
DELETE FROM app.application_audit_actions WHERE action IN ('holiday.changed', 'holiday.removed');
