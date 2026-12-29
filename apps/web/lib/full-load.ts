/**
 * Leaves the page with a full document load, not a client-side transition.
 *
 * Used where the server must render the destination afresh: after signing in or out, when a
 * request finds the session gone, after a security change, and after creating a record whose page
 * the server has not rendered yet. A new document also gets a new CSP nonce and drops every piece
 * of client state that belonged to the old session.
 */
export function fullLoad(url: string) {
  window.location.assign(url);
}
