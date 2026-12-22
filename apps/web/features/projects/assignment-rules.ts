// Z-36 (owner decision D-26 (1) to (3)): the API's assignment refusals, in words.
const CONFLICTS: Record<string, string> = {
  overlapping_assignment: "This person already has an assignment on this project for some of these dates.",
  project_closed: "This project is closed. It takes no new assignments.",
  employee_left: "This person has left the company.",
};
const FIELDS: Record<string, string> = {
  before_project_start: "Start on or after the project's start date.",
  after_last_day: "Use a date on or before this person's last working day.",
};

/** A 409 from creating or changing an assignment, in words. */
export const assignmentConflict = (code?: string): string | undefined => (code ? CONFLICTS[code] : undefined);
/** A field refusal of D-26 in words; other codes keep their form's own words. */
export const assignmentFieldText = (code: string): string | undefined => FIELDS[code];
