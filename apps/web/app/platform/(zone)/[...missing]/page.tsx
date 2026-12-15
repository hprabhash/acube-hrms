// Any platform URL no page matches, for a verified platform admin: the 404 (signed-out visitors go
// to the platform sign-in first, so the answer says nothing about which pages exist).
import { notFound } from "next/navigation";

export default function MissingPlatformPage() {
  notFound();
}