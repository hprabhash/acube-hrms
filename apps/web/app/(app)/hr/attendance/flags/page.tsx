// Z-32e (KL-126): the monthly flag review reminder links here (a notification link carries no
// query), and this opens the Flags for HR tab; the attendance page checks access as usual.
import { redirect } from "next/navigation";

export default function AttendanceFlagsLink() {
  redirect("/hr/attendance?tab=flags");
}
