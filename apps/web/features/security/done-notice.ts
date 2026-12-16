// The success message after a security change that reloads the page (a new
// session cookie, or a changed two-step state). Only known values show text.
import type { SecurityDone } from "./security-settings";

const NOTICES: Record<SecurityDone, string> = {
  password: "Password changed. Your other sessions were signed out.",
  "two-step-on": "Two-step verification is on.",
  "two-step-off": "Two-step verification is off.",
  "google-off": "Google account unlinked. Your other sessions were signed out.",
};

export function doneNotice(done: string | undefined): string | undefined {
  return done && Object.hasOwn(NOTICES, done) ? NOTICES[done as SecurityDone] : undefined;
}
