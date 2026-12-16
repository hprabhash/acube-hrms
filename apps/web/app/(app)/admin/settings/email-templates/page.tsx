// The email templates moved to Admin › Integrations (IMP-151); the old address still works.
import { redirect } from "next/navigation";

export default function EmailTemplatesMoved() {
  redirect("/admin/integrations/email-templates");
}