package jobs

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	// PurgeInterval is how often the maintenance purge runs. An operational DEFAULT
	// (IMP-046), not a business rule: the purges only remove rows that can never be used again.
	PurgeInterval = 15 * time.Minute
	// purgeBatch bounds one purge call (the functions accept 1 to 100000).
	purgeBatch = 10000
	// DefaultConcurrency and maintenanceConcurrency are the per-queue limits (D-6), DEFAULTs.
	DefaultConcurrency     = 4
	maintenanceConcurrency = 1
)

// purgeArgs is the maintenance job (D-3). It takes no company and binds nothing.
type purgeArgs struct{}

func (purgeArgs) Kind() string { return "maintenance.purge" }

func (purgeArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type purgeWorker struct {
	river.WorkerDefaults[purgeArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

// The owner-defined purges granted to acube_worker alone (00010, 00012), the durable close of
// expired second-admin requests (00111, KL-16: counts companies) and the deletion of expired export
// files (00112, Z-09a, D-08: 24 hours; it also closes exports that never ran).
var purges = []string{"app.rate_limit_purge", "app.assertion_purge", "app.job_token_purge", "app.second_admin_expiry_purge", "app.export_expiry_purge"}

func (w *purgeWorker) Work(ctx context.Context, _ *river.Job[purgeArgs]) error {
	counts, err := Purge(ctx, w.pool)
	if err != nil {
		return err
	}
	w.log.Info("maintenance purge", "rate_limit_windows", counts[0], "consumed_assertions", counts[1], "job_tokens", counts[2],
		"second_admin_companies", counts[3], "expired_exports", counts[4])
	return nil
}

// Purge runs each purge until a call removes less than a full batch, and returns how many
// rows each removed.
func Purge(ctx context.Context, pool *pgxpool.Pool) ([5]int, error) {
	var counts [5]int
	for i, fn := range purges {
		for {
			var n int
			if err := pool.QueryRow(ctx, "SELECT "+fn+"($1)", purgeBatch).Scan(&n); err != nil {
				return counts, fmt.Errorf("jobs: %s failed: %w", fn, err)
			}
			counts[i] += n
			if n < purgeBatch {
				break
			}
		}
	}
	return counts, nil
}

// ApprovalReminderInterval is how often the approval reminder job runs (IMP-158 spec: each hour). An
// operational DEFAULT: the day counts themselves are the companies' settings.
const ApprovalReminderInterval = time.Hour

// approvalRemindersArgs is the approval reminder and escalation job (IMP-158). It takes no company:
// app.approval_reminders_run, granted to acube_worker alone, walks every active company's pending
// steps and writes each reminder and escalation once, as in-app notifications.
type approvalRemindersArgs struct{}

func (approvalRemindersArgs) Kind() string { return "approvals.reminders" }

func (approvalRemindersArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type approvalRemindersWorker struct {
	river.WorkerDefaults[approvalRemindersArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *approvalRemindersWorker) Work(ctx context.Context, _ *river.Job[approvalRemindersArgs]) error {
	r, x, err := ApprovalReminders(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("approval reminders", "reminded", r, "escalated", x)
	return nil
}

// ApprovalReminders runs app.approval_reminders_run at now, as acube_worker, and returns how many
// steps were reminded and escalated. Running it again changes nothing for the same steps.
func ApprovalReminders(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, int, error) {
	var r, x int
	if err := pool.QueryRow(ctx, `SELECT reminded, escalated FROM app.approval_reminders_run($1)`, now).Scan(&r, &x); err != nil {
		return 0, 0, fmt.Errorf("jobs: approval reminders failed: %w", err)
	}
	return r, x, nil
}

// TimesheetReminderInterval is how often the timesheet reminder job runs (IMP-160). An operational
// DEFAULT, short enough that a reminder lands within a quarter hour of the company's set time; the
// days and times themselves are the companies' settings.
const TimesheetReminderInterval = 15 * time.Minute

// timesheetRemindersArgs is the timesheet reminder job (IMP-160), as the approval job: no company;
// app.timesheet_reminders_run, granted to acube_worker alone, walks every active company and writes
// each week's reminder once per person, as in-app notifications.
type timesheetRemindersArgs struct{}

func (timesheetRemindersArgs) Kind() string { return "timesheets.reminders" }

func (timesheetRemindersArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type timesheetRemindersWorker struct {
	river.WorkerDefaults[timesheetRemindersArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *timesheetRemindersWorker) Work(ctx context.Context, _ *river.Job[timesheetRemindersArgs]) error {
	wk, due, err := TimesheetReminders(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("timesheet reminders", "week", wk, "due", due)
	return nil
}

// TimesheetReminders runs app.timesheet_reminders_run at now, as acube_worker, and returns how many
// people were reminded of this week and of last week before its deadline. Running it again changes
// nothing for the same weeks.
func TimesheetReminders(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, int, error) {
	var wk, due int
	if err := pool.QueryRow(ctx, `SELECT week_reminders, due_reminders FROM app.timesheet_reminders_run($1)`, now).Scan(&wk, &due); err != nil {
		return 0, 0, fmt.Errorf("jobs: timesheet reminders failed: %w", err)
	}
	return wk, due, nil
}

// FlagReviewInterval is how often the attendance flag review job runs (Z-32e, KL-126). An
// operational DEFAULT: each company's reminder lands within the hour after midnight of its review day.
const FlagReviewInterval = time.Hour

// flagReviewsArgs is the monthly attendance flag review reminder (Z-32e, KL-126), as the reminder
// jobs: no company; app.attendance_flag_reviews_run, granted to acube_worker alone, tells each
// active company's attendance managers once a month to decide last month's flags.
type flagReviewsArgs struct{}

func (flagReviewsArgs) Kind() string { return "attendance.flag_reviews" }

func (flagReviewsArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type flagReviewsWorker struct {
	river.WorkerDefaults[flagReviewsArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *flagReviewsWorker) Work(ctx context.Context, _ *river.Job[flagReviewsArgs]) error {
	n, err := AttendanceFlagReviews(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("attendance flag reviews", "companies", n)
	return nil
}

// AttendanceFlagReviews runs app.attendance_flag_reviews_run at now, as acube_worker, and returns how
// many companies were reminded. Running it again changes nothing for the same month.
func AttendanceFlagReviews(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	if err := pool.QueryRow(ctx, `SELECT app.attendance_flag_reviews_run($1)`, now).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: attendance flag reviews failed: %w", err)
	}
	return n, nil
}

// AnnouncementInterval is how often the scheduled announcement job runs (Z-45b). An operational
// DEFAULT: a post that comes out on its own is notified within five minutes of its time.
const AnnouncementInterval = 5 * time.Minute

// announcementsDueArgs is the scheduled announcement job (Z-45b, KL-108), as the reminder jobs: no
// company; app.announcements_due_run, granted to acube_worker alone, tells each due post's audience once.
type announcementsDueArgs struct{}

func (announcementsDueArgs) Kind() string { return "announcements.due" }

func (announcementsDueArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type announcementsDueWorker struct {
	river.WorkerDefaults[announcementsDueArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *announcementsDueWorker) Work(ctx context.Context, _ *river.Job[announcementsDueArgs]) error {
	n, err := AnnouncementsDue(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("scheduled announcements notified", "posts", n)
	return nil
}

// AnnouncementsDue runs app.announcements_due_run at now, as acube_worker, and returns how many
// scheduled posts had their audience told. Running it again changes nothing for the same posts.
func AnnouncementsDue(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	if err := pool.QueryRow(ctx, `SELECT app.announcements_due_run($1)`, now).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: scheduled announcements failed: %w", err)
	}
	return n, nil
}

// SettlementDueInterval is how often the settlement due-date job runs (Z-27a). An operational
// DEFAULT: a warning goes within the hour after the day it is due on begins.
const SettlementDueInterval = time.Hour

// indiaTime is the companies' calendar (IST): a settlement's due day is an Indian date.
var indiaTime = time.FixedZone("IST", 5*3600+1800)

// settlementDueArgs warns payroll once when a settlement's wages fall due by the next working day and
// once when the date passes unpaid (Z-27a; owner decision D-14 (2)), through
// app.settlement_due_warnings_run, granted to acube_worker alone.
type settlementDueArgs struct{}

func (settlementDueArgs) Kind() string { return "settlements.due" }

func (settlementDueArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type settlementDueWorker struct {
	river.WorkerDefaults[settlementDueArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *settlementDueWorker) Work(ctx context.Context, _ *river.Job[settlementDueArgs]) error {
	n, err := SettlementDue(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("settlement due warnings sent", "warnings", n)
	return nil
}

// SettlementDue runs app.settlement_due_warnings_run for the Indian date of now and returns how many
// warnings went. Running it again the same day sends none.
func SettlementDue(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.settlement_due_warnings_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: settlement due warnings failed: %w", err)
	}
	return n, nil
}

// AssetDueInterval is how often the asset due-back job runs (Z-37a). An operational DEFAULT: the
// holder hears within the hour after the day the device is due back begins.
const AssetDueInterval = time.Hour

// assetDueArgs tells a holder once when a device is due back to IT (Z-37a; owner decision D-27 (4)),
// through app.asset_returns_due_run, granted to acube_worker alone.
type assetDueArgs struct{}

func (assetDueArgs) Kind() string { return "assets.due" }

func (assetDueArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type assetDueWorker struct {
	river.WorkerDefaults[assetDueArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *assetDueWorker) Work(ctx context.Context, _ *river.Job[assetDueArgs]) error {
	n, err := AssetsDue(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("asset due-back notices sent", "notices", n)
	return nil
}

// AssetsDue runs app.asset_returns_due_run for the Indian date of now and returns how many holders
// were told. Running it again sends none for the same handovers.
func AssetsDue(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.asset_returns_due_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: asset due-back notices failed: %w", err)
	}
	return n, nil
}

// licenceExpiryArgs warns the asset managers of a licence's branch once when its expiry is within
// the company's warning days (Z-37b; owner decision D-27 (6)), through app.licence_expiry_run,
// granted to acube_worker alone. Hourly, with the due-back job's interval.
type licenceExpiryArgs struct{}

func (licenceExpiryArgs) Kind() string { return "licences.expiring" }

func (licenceExpiryArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type licenceExpiryWorker struct {
	river.WorkerDefaults[licenceExpiryArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *licenceExpiryWorker) Work(ctx context.Context, _ *river.Job[licenceExpiryArgs]) error {
	n, err := LicencesExpiring(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("licence expiry warnings sent", "licences", n)
	return nil
}

// LicencesExpiring runs app.licence_expiry_run for the Indian date of now and returns how many
// licences were warned about. Running it again warns about none until an expiry date changes.
func LicencesExpiring(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.licence_expiry_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: licence expiry warnings failed: %w", err)
	}
	return n, nil
}

// certificationExpiryArgs reminds an employee once when a certification of theirs expires within the
// employee records settings' reminder days (Z-41c2, IMP-342; 60 by default, from the design),
// through app.certification_expiry_run, granted to acube_worker alone. Hourly, with the due-back
// job's interval.
type certificationExpiryArgs struct{}

func (certificationExpiryArgs) Kind() string { return "certifications.expiring" }

func (certificationExpiryArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type certificationExpiryWorker struct {
	river.WorkerDefaults[certificationExpiryArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *certificationExpiryWorker) Work(ctx context.Context, _ *river.Job[certificationExpiryArgs]) error {
	n, err := CertificationsExpiring(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("certification expiry reminders sent", "certifications", n)
	return nil
}

// CertificationsExpiring runs app.certification_expiry_run for the Indian date of now and returns how
// many certifications were reminded about. Running it again reminds about none until a date changes.
func CertificationsExpiring(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.certification_expiry_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: certification expiry reminders failed: %w", err)
	}
	return n, nil
}

// scheduledPolicyArgs applies the policy settings changes dated ahead whose day has come (Z-52a,
// KL-121; IMP-361), through app.apply_policy_setting_changes, granted to acube_worker alone: each
// becomes the area's next version from its day (or the day after a closed period), or is blocked
// with a reason when the area is locked or the values no longer fit. Hourly, so a change applies
// within the hour of its day starting; a run applies only pending changes, so it never repeats one.
type scheduledPolicyArgs struct{}

func (scheduledPolicyArgs) Kind() string { return "policy_settings.scheduled" }

func (scheduledPolicyArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type scheduledPolicyWorker struct {
	river.WorkerDefaults[scheduledPolicyArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *scheduledPolicyWorker) Work(ctx context.Context, _ *river.Job[scheduledPolicyArgs]) error {
	n, err := ScheduledPolicyChanges(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("scheduled policy settings changes decided", "changes", n)
	return nil
}

// ScheduledPolicyChanges runs app.apply_policy_setting_changes for the Indian date of now and
// returns how many changes were applied or blocked.
func ScheduledPolicyChanges(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.apply_policy_setting_changes($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: scheduled policy settings changes failed: %w", err)
	}
	return n, nil
}

// travelExpiryArgs reminds an employee once when their passport or a visa expires within the
// employee records settings' travel reminder days (Z-41d, IMP-343; 60 by default, from the
// design), through app.travel_expiry_run, granted to acube_worker alone. Hourly.
type travelExpiryArgs struct{}

func (travelExpiryArgs) Kind() string { return "travel_documents.expiring" }

func (travelExpiryArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type travelExpiryWorker struct {
	river.WorkerDefaults[travelExpiryArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *travelExpiryWorker) Work(ctx context.Context, _ *river.Job[travelExpiryArgs]) error {
	n, err := TravelDocumentsExpiring(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("passport and visa expiry reminders sent", "documents", n)
	return nil
}

// TravelDocumentsExpiring runs app.travel_expiry_run for the Indian date of now and returns how
// many passports and visas were reminded about. Running it again reminds about none until a date changes.
func TravelDocumentsExpiring(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.travel_expiry_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: passport and visa expiry reminders failed: %w", err)
	}
	return n, nil
}

// policyReminderArgs sends the automatic policy reminders and overdue notices (Z-38a; owner
// decision D-29 (2)) through app.policy_reminder_run, granted to acube_worker alone: the people
// still waiting are reminded on the policies settings' reminder days, and on the due date their
// managers and HR are told; each once per version. Hourly, with the due-back job's interval.
type policyReminderArgs struct{}

func (policyReminderArgs) Kind() string { return "policies.reminders" }

func (policyReminderArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type policyReminderWorker struct {
	river.WorkerDefaults[policyReminderArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *policyReminderWorker) Work(ctx context.Context, _ *river.Job[policyReminderArgs]) error {
	n, err := PolicyReminders(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("policy reminders sent", "rounds", n)
	return nil
}

// PolicyReminders runs app.policy_reminder_run for the Indian date of now and returns how many
// reminder or overdue rounds it sent. Running it again the same day sends none.
func PolicyReminders(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.policy_reminder_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: policy reminders failed: %w", err)
	}
	return n, nil
}

// appraisalDailyArgs keeps open appraisal cycles current (Z-39a; owner decision D-31 (4), (5))
// through app.appraisal_daily_run, granted to acube_worker alone: an appraisal not yet rated moves
// to the employee's new reporting manager unless HR named the appraiser, and a person who joined
// after the cycle opened is added once they reach the minimum service, up to the self-review due
// date. Hourly, with the due-back job's interval; a second run the same day changes nothing.
type appraisalDailyArgs struct{}

func (appraisalDailyArgs) Kind() string { return "appraisals.daily" }

func (appraisalDailyArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type appraisalDailyWorker struct {
	river.WorkerDefaults[appraisalDailyArgs]
	pool *pgxpool.Pool
	log  *slog.Logger
}

func (w *appraisalDailyWorker) Work(ctx context.Context, _ *river.Job[appraisalDailyArgs]) error {
	n, err := AppraisalDaily(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("appraisal cycles kept current", "changes", n)
	return nil
}

// AppraisalDaily runs app.appraisal_daily_run and then app.appraisal_reminder_run (Z-39b: the
// settings' days before each due date, those the cycle waits for are reminded, each kind once per
// cycle) for the Indian date of now, and returns how many appraisals it moved or added plus how many
// reminder rounds it sent.
func AppraisalDaily(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n, sent int
	today := now.In(indiaTime).Format(time.DateOnly)
	if err := pool.QueryRow(ctx, `SELECT app.appraisal_daily_run($1::date)`, today).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: appraisal run failed: %w", err)
	}
	if err := pool.QueryRow(ctx, `SELECT app.appraisal_reminder_run($1::date)`, today).Scan(&sent); err != nil {
		return n, fmt.Errorf("jobs: appraisal reminders failed: %w", err)
	}
	return n + sent, nil
}

// ReportScheduleInterval is how often the scheduled report job runs (IMP-180). An operational
// DEFAULT, short enough that a schedule goes within a quarter hour of its set time; how often and
// when are each schedule's own.
const ReportScheduleInterval = 15 * time.Minute

// reportSchedulesArgs is the scheduled report job (IMP-180), as the reminder jobs: no company;
// app.report_schedules_run, granted to acube_worker alone, walks every active company that sends
// email and tells each due schedule's recipients once, with a link and never the figures.
type reportSchedulesArgs struct{}

func (reportSchedulesArgs) Kind() string { return "reports.schedules" }

func (reportSchedulesArgs) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Maintenance, MaxAttempts: MaxAttempts}
}

type reportSchedulesWorker struct {
	river.WorkerDefaults[reportSchedulesArgs]
	pool    *pgxpool.Pool
	log     *slog.Logger
	deliver *ReportDelivery
}

func (w *reportSchedulesWorker) Work(ctx context.Context, _ *river.Job[reportSchedulesArgs]) error {
	sent, notified, waiting, err := ReportSchedules(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	w.log.Info("report schedules", "sent", sent, "notified", notified, "waiting_for_email", waiting)
	// UX-D-032 (D-81 (2)): the payroll report emails, a sign-in link to their owners.
	payroll, err := PayrollReportSchedules(ctx, w.pool, time.Now())
	if err != nil {
		return err
	}
	if payroll > 0 {
		w.log.Info("payroll report schedules", "sent", payroll)
	}
	// Z-92a2 (D-40, ADR-014): the files of the recipients who need no two-step verification.
	files, links, err := ReportDeliveries(ctx, w.pool, w.deliver, w.log)
	if err != nil {
		return err
	}
	if files+links > 0 {
		w.log.Info("report files", "files", files, "links_instead", links)
	}
	return nil
}

// ReportSchedules runs app.report_schedules_run at now, as acube_worker, and returns how many
// schedules went, how many people were told and how many due schedules wait for their company to
// send email. Running it again changes nothing for the same day.
func ReportSchedules(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, int, int, error) {
	var sent, notified, waiting int
	if err := pool.QueryRow(ctx, `SELECT sent, notified, waiting FROM app.report_schedules_run($1)`, now).Scan(&sent, &notified, &waiting); err != nil {
		return 0, 0, 0, fmt.Errorf("jobs: report schedules failed: %w", err)
	}
	return sent, notified, waiting, nil
}

// PayrollReportSchedules runs app.payroll_report_schedules_run at now, as acube_worker (UX-D-032;
// D-81 (2)), and returns how many payroll report emails went. Running it again sends nothing more.
func PayrollReportSchedules(ctx context.Context, pool *pgxpool.Pool, now time.Time) (int, error) {
	var n int
	if err := pool.QueryRow(ctx, `SELECT app.payroll_report_schedules_run($1)`, now).Scan(&n); err != nil {
		return 0, fmt.Errorf("jobs: payroll report schedules failed: %w", err)
	}
	return n, nil
}

// WorkerOptions are the worker's optional providers.
type WorkerOptions struct {
	// Storage, when set, runs the storage sweeper (IMP-185): the stored objects of deleted files
	// are removed. Without it they wait in file_object_purges.
	Storage storage.Storage
	// Deliver, when set, builds scheduled report files under each recipient's access (Z-92a2,
	// ADR-014). Without it every delivery goes as the link.
	Deliver *ReportDelivery
}

// NewWorkerClient builds the River client for the worker command, over an acube_worker pool,
// without the storage sweeper.
func NewWorkerClient(pool *pgxpool.Pool, log *slog.Logger, handlers ...queue.Handler) (*river.Client[pgx.Tx], error) {
	return NewWorkerClientWith(pool, log, WorkerOptions{}, handlers...)
}

// NewWorkerClientWith builds the River client for the worker command with its optional providers.
func NewWorkerClientWith(pool *pgxpool.Pool, log *slog.Logger, opts WorkerOptions, handlers ...queue.Handler) (*river.Client[pgx.Tx], error) {
	cfg := BaseConfig(log)
	workers := river.NewWorkers()
	for _, h := range handlers {
		Register(workers, h)
	}
	river.AddWorker(workers, &purgeWorker{pool: pool, log: log})
	river.AddWorker(workers, &approvalRemindersWorker{pool: pool, log: log})
	river.AddWorker(workers, &timesheetRemindersWorker{pool: pool, log: log})
	river.AddWorker(workers, &flagReviewsWorker{pool: pool, log: log})
	river.AddWorker(workers, &announcementsDueWorker{pool: pool, log: log})
	river.AddWorker(workers, &settlementDueWorker{pool: pool, log: log})
	river.AddWorker(workers, &assetDueWorker{pool: pool, log: log})
	river.AddWorker(workers, &licenceExpiryWorker{pool: pool, log: log})
	river.AddWorker(workers, &certificationExpiryWorker{pool: pool, log: log})
	river.AddWorker(workers, &scheduledPolicyWorker{pool: pool, log: log})
	river.AddWorker(workers, &travelExpiryWorker{pool: pool, log: log})
	river.AddWorker(workers, &policyReminderWorker{pool: pool, log: log})
	river.AddWorker(workers, &appraisalDailyWorker{pool: pool, log: log})
	river.AddWorker(workers, &reportSchedulesWorker{pool: pool, log: log, deliver: opts.Deliver})
	river.AddWorker(workers, &retentionWorker{pool: pool, log: log})
	if opts.Storage != nil {
		river.AddWorker(workers, &sweepWorker{pool: pool, store: opts.Storage, log: log})
	}
	cfg.Workers = workers
	cfg.Queues = map[string]river.QueueConfig{
		DefaultQueue: {MaxWorkers: DefaultConcurrency},
		Maintenance:  {MaxWorkers: maintenanceConcurrency},
	}
	cfg.PeriodicJobs = []*river.PeriodicJob{
		river.NewPeriodicJob(river.PeriodicInterval(PurgeInterval),
			func() (river.JobArgs, *river.InsertOpts) { return purgeArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(ApprovalReminderInterval),
			func() (river.JobArgs, *river.InsertOpts) { return approvalRemindersArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(TimesheetReminderInterval),
			func() (river.JobArgs, *river.InsertOpts) { return timesheetRemindersArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(FlagReviewInterval),
			func() (river.JobArgs, *river.InsertOpts) { return flagReviewsArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AnnouncementInterval),
			func() (river.JobArgs, *river.InsertOpts) { return announcementsDueArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(SettlementDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return settlementDueArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return assetDueArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return licenceExpiryArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return certificationExpiryArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return scheduledPolicyArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return travelExpiryArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return policyReminderArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(AssetDueInterval),
			func() (river.JobArgs, *river.InsertOpts) { return appraisalDailyArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(ReportScheduleInterval),
			func() (river.JobArgs, *river.InsertOpts) { return reportSchedulesArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
		river.NewPeriodicJob(river.PeriodicInterval(RetentionInterval),
			func() (river.JobArgs, *river.InsertOpts) { return retentionArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}),
	}
	if opts.Storage != nil {
		cfg.PeriodicJobs = append(cfg.PeriodicJobs, river.NewPeriodicJob(river.PeriodicInterval(SweepInterval),
			func() (river.JobArgs, *river.InsertOpts) { return sweepArgs{}, nil }, &river.PeriodicJobOpts{RunOnStart: true}))
	}
	return river.NewClient(riverpgxv5.New(pool), cfg)
}

// NewHandlerClient builds a River client over an acube_worker pool that runs only the given handlers on
// the default queue: no maintenance purge and no periodic job. The served demo and the browser tests
// use it, so their exports finish (Z-09a) without the periodic jobs changing their seeded data.
func NewHandlerClient(pool *pgxpool.Pool, log *slog.Logger, handlers ...queue.Handler) (*river.Client[pgx.Tx], error) {
	cfg := BaseConfig(log)
	workers := river.NewWorkers()
	for _, h := range handlers {
		Register(workers, h)
	}
	cfg.Workers = workers
	cfg.Queues = map[string]river.QueueConfig{DefaultQueue: {MaxWorkers: DefaultConcurrency}}
	return river.NewClient(riverpgxv5.New(pool), cfg)
}

// Stats is the queue's health (D-6, ADR-011): jobs per state, the oldest due job's wait,
// and jobs that will not run again.
type Stats struct {
	Available, Scheduled, Retryable, Running, Discarded, Cancelled int64
	// OldestDueWait is how long the oldest available job has waited (queue lag).
	OldestDueWait time.Duration
}

// ReadStats reads the statistics as acube_worker.
func ReadStats(ctx context.Context, pool *pgxpool.Pool) (Stats, error) {
	var s Stats
	var lag float64
	err := pool.QueryRow(ctx, `SELECT
  count(*) FILTER (WHERE state = 'available'), count(*) FILTER (WHERE state = 'scheduled'),
  count(*) FILTER (WHERE state = 'retryable'), count(*) FILTER (WHERE state = 'running'),
  count(*) FILTER (WHERE state = 'discarded'), count(*) FILTER (WHERE state = 'cancelled'),
  coalesce(extract(epoch FROM now() - min(scheduled_at) FILTER (WHERE state = 'available')), 0)
FROM river.river_job`).Scan(&s.Available, &s.Scheduled, &s.Retryable, &s.Running, &s.Discarded, &s.Cancelled, &lag)
	if err != nil {
		return Stats{}, fmt.Errorf("jobs: cannot read queue statistics: %w", err)
	}
	if lag > 0 {
		s.OldestDueWait = time.Duration(lag * float64(time.Second))
	}
	return s, nil
}

// LogStats writes the statistics as one structured line (counts and lag only).
func LogStats(log *slog.Logger, s Stats) {
	log.Info("queue stats", "available", s.Available, "scheduled", s.Scheduled, "retryable", s.Retryable,
		"running", s.Running, "discarded", s.Discarded, "cancelled", s.Cancelled, "oldest_due_wait_seconds", int64(s.OldestDueWait.Seconds()))
}
