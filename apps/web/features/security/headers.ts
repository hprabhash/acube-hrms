// The web app's security headers (Z-57; docs/security/SECURITY_CONTROLS.md section 13): a
// nonce-based, strict Content-Security-Policy made fresh for every page request, and the other
// designed headers. proxy.ts sets them; the root layout renders dynamically so Next.js can put the
// nonce on its own scripts (Next.js 16 guide "Content Security Policy").

export type PolicyOptions = { dev: boolean; storageOrigin?: string };

// A bare https origin only: anything else could widen the policy.
const ORIGIN = /^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/;

export function newNonce(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export function contentSecurityPolicy(nonce: string, { dev, storageOrigin }: PolicyOptions): string {
  if (storageOrigin !== undefined && !ORIGIN.test(storageOrigin)) {
    throw new Error("ACUBE_STORAGE_ORIGIN must be a bare https origin");
  }
  const storage = storageOrigin ? ` ${storageOrigin}` : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `style-src-elem 'self' 'nonce-${nonce}'`,
    // React's style={...} attributes cannot carry a nonce; attributes cannot run script.
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' data: blob:${storage}`,
    "font-src 'self'",
    `connect-src 'self'${storage}${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function securityHeaders({ production }: { production: boolean }): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    ...(production ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}),
  };
}
