-- The salary register of a locked payroll run (PAY-010, IMP-087): reading every employee's
-- pay at once is audited under its own action, so it stands apart from looking at a run.
-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES ('payroll_run.register_viewed');

-- +goose Down
DELETE FROM app.application_audit_actions WHERE action = 'payroll_run.register_viewed';