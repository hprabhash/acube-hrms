// Why an export was refused or did not finish, in words (owner decision D-08). `rows` names what
// an export of this kind counts ("events", "rows") for the row limit.
export function exportRefusal(code: string | undefined, rows: string): string {
  switch (code) {
    case "export_running":
      return "Another export is running in your company. Try again when it finishes.";
    case "export_limit":
      return "You have reached today's export limit. Try again tomorrow.";
    case "too_many_rows":
      // A run's bank advice cannot be split: the limit (export_max_rows) is a platform setting.
      if (rows === "payments")
        return "This run has more than 100,000 payments, over the export row limit. Ask the platform operator to raise the limit, then export again.";
      // A payroll table (Z-09b3b) is a run's or a day's: it has no shorter period to choose.
      if (rows === "lines")
        return "This table has more than 100,000 lines, over the export row limit. Ask the platform operator to raise the limit, then export again.";
      return `This ${rows === "events" ? "period" : "report"} has more than 100,000 ${rows}. Choose a shorter period and export again.`;
    default:
      return "The export could not be made. Export again.";
  }
}
