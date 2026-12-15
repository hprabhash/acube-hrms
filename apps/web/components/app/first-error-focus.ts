"use client";
// First-error focus (the frontend UI engineering standard): when a form is refused, by its own
// checks or by the API's 422, focus moves to the first invalid field in form order, so a
// keyboard or screen reader user lands on what needs fixing. A field is invalid when it carries
// aria-invalid="true"; a radio group marked so gets its tab stop focused.
import { useEffect, useState, type RefObject } from "react";

/** Focuses the first field under `root` marked aria-invalid="true"; false when there is none. */
export function focusFirstInvalid(root: HTMLElement | null): boolean {
  const field = root?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!field) return false;
  const target =
    field.getAttribute("role") === "radiogroup"
      ? (Array.from(field.querySelectorAll<HTMLElement>('[role="radio"]')).find((r) => r.tabIndex === 0) ?? field.querySelector<HTMLElement>('[role="radio"]'))
      : field;
  if (!target) return false;
  target.focus();
  return true;
}

/**
 * Returns a request to focus the first invalid field under `root` once the errors are on screen:
 * call it where the submit is refused; the move happens after React has drawn the errors.
 */
export function useFirstErrorFocus(root: RefObject<HTMLElement | null>) {
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (request) focusFirstInvalid(root.current);
  }, [request, root]);
  return () => setRequest((n) => n + 1);
}
