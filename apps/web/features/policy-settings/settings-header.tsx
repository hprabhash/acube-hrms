// The Settings header card for a section page (Settings.dc.html L1069-1087 `st-head`; UX-B-035):
// the title and the section's description, the figures shared by every section for a settings
// manager (SettingsGlanceScreen), and the Audit log action for an all-branch audit reader.
import Link from "next/link";
import { FileText } from "lucide-react";
import { PageHeader } from "@/components/app/kit";
import { buttonClass } from "@/components/app/classes";
import { SettingsGlanceScreen } from "./settings-glance";

export function SettingsHeader({
  description,
  csrfToken,
  timeZone,
  glance,
  auditLog,
}: {
  description: string;
  csrfToken: string;
  timeZone: string;
  /** The figures, for an all-branch settings manager (who may read every area). */
  glance: boolean;
  auditLog: boolean;
}) {
  return (
    <PageHeader
      title="Settings"
      description={description}
      actions={
        auditLog ? (
          <Link href="/audit" className={buttonClass}>
            <FileText aria-hidden="true" className="size-4" />
            Audit log
          </Link>
        ) : undefined
      }
      stats={glance ? <SettingsGlanceScreen csrfToken={csrfToken} timeZone={timeZone} /> : undefined}
    />
  );
}
