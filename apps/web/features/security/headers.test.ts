// Z-57 (SECURITY_CONTROLS section 13): the web app's security headers, as designed.
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { contentSecurityPolicy, newNonce, securityHeaders } from "./headers";
import { proxy } from "../../proxy";

function directives(csp: string) {
  return Object.fromEntries(
    csp.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
      const [name, ...values] = d.split(/\s+/);
      return [name, values.join(" ")];
    }),
  );
}

describe("the content security policy", () => {
  it("is nonce-based and strict in production", () => {
    const d = directives(contentSecurityPolicy("abc123", { dev: false }));
    expect(d["default-src"]).toBe("'self'");
    expect(d["script-src"]).toBe("'self' 'nonce-abc123' 'strict-dynamic'");
    expect(d["style-src-elem"]).toBe("'self' 'nonce-abc123'");
    // React's style attributes (55 in the app) are attributes, which a nonce cannot cover.
    expect(d["style-src-attr"]).toBe("'unsafe-inline'");
    expect(d["img-src"]).toBe("'self' data: blob:");
    expect(d["connect-src"]).toBe("'self'");
    expect(d["object-src"]).toBe("'none'");
    expect(d["base-uri"]).toBe("'none'");
    expect(d["frame-ancestors"]).toBe("'none'");
    expect(d["form-action"]).toBe("'self'");
    expect(d["script-src"]).not.toContain("unsafe-eval");
    expect(d["script-src"]).not.toContain("unsafe-inline");
  });

  it("adds the storage origin to connect-src and img-src only when storage is configured", () => {
    const d = directives(contentSecurityPolicy("n", { dev: false, storageOrigin: "https://files.s3.ap-south-1.amazonaws.com" }));
    expect(d["connect-src"]).toBe("'self' https://files.s3.ap-south-1.amazonaws.com");
    expect(d["img-src"]).toBe("'self' data: blob: https://files.s3.ap-south-1.amazonaws.com");
  });

  it("refuses a storage origin that is not a bare https origin", () => {
    for (const bad of ["http://files.example", "https://files.example/path", "https://a.example; script-src *", "*"]) {
      expect(() => contentSecurityPolicy("n", { dev: false, storageOrigin: bad })).toThrow();
    }
  });

  it("allows eval and the hot-reload socket only in development", () => {
    const d = directives(contentSecurityPolicy("n", { dev: true }));
    expect(d["script-src"]).toContain("'unsafe-eval'");
    expect(d["connect-src"]).toContain("ws:");
  });

  it("uses a fresh, unguessable nonce each time", () => {
    const a = newNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22,}={0,2}$/);
    expect(newNonce()).not.toBe(a);
  });
});

describe("the other headers", () => {
  it("sets the designed headers, and HSTS only in production", () => {
    const h = securityHeaders({ production: true });
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(h["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=(), payment=()");
    expect(h["Strict-Transport-Security"]).toBe("max-age=31536000; includeSubDomains");
    expect(securityHeaders({ production: false })["Strict-Transport-Security"]).toBeUndefined();
  });
});

describe("the proxy", () => {
  it("gives a page its policy and passes the nonce to the render", () => {
    const res = proxy(new NextRequest("http://web.test/sign-in"));
    const csp = res.headers.get("content-security-policy") ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    // NextResponse.next({ request }) forwards the request headers to the render.
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });

  it("still forwards the API without a page policy", () => {
    process.env.ACUBE_API_INTERNAL_URL = "http://api.internal:8080";
    const res = proxy(new NextRequest("http://web.test/api/v1/me"));
    expect(res.headers.get("x-middleware-rewrite")).toContain("http://api.internal:8080/api/v1/me");
    expect(res.headers.get("content-security-policy")).toBeNull();
  });
});
