// My profile (01-11-c1). Only the Security tab is served so far: the Overview
// and Bank & IDs tabs arrive with the employee records slice (S6), so this
// address opens Security until then (IMP-056).
import { redirect } from "next/navigation";

export default function MyProfilePage() {
  redirect("/me/profile/security");
}
