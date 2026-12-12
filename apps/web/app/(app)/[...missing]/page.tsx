// Any URL no page matches, for a signed-in user: the 404 renders inside the shell
// (app/(app)/not-found.tsx). Signed-out visitors go to sign-in first, as for every
// page here, so the answer says nothing about which pages exist (ADM-003, IMP-085).
import { notFound } from "next/navigation";

export default function MissingPage() {
  notFound();
}