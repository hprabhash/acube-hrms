// The browser talks only to the web origin; /api/v1/* is forwarded to the Go
// API on the private network (ADR-007). The mapping keeps the path and query,
// never lets a request choose the host, and forwards nothing else.
import { describe, expect, it } from "vitest";
import { apiTarget, zoneCookies } from "./api-forward";

const API = "http://api.internal:8080";

describe("apiTarget", () => {
  it("forwards an API path and its query to the API origin", () => {
    expect(apiTarget("/api/v1/auth/sign-in", "", API)?.href).toBe(
      "http://api.internal:8080/api/v1/auth/sign-in",
    );
    expect(apiTarget("/api/v1/me/sessions", "?limit=5", `${API}/`)?.href).toBe(
      "http://api.internal:8080/api/v1/me/sessions?limit=5",
    );
  });

  it("forwards nothing outside /api/v1/", () => {
    for (const p of ["/api", "/api/v2/x", "/apiv1/x", "/sign-in", "/api/v1"])
      expect(apiTarget(p, "", API), p).toBeNull();
  });

  it("forwards the local storage adapter's signed URL, and nothing beside it (IMP-120)", () => {
    expect(apiTarget("/api/storage/local", "?k=a&sig=b", API)?.href).toBe(
      "http://api.internal:8080/api/storage/local?k=a&sig=b",
    );
    for (const p of ["/api/storage", "/api/storage/local/x", "/api/storage/locals", "/api/storage/s3"])
      expect(apiTarget(p, "", API), p).toBeNull();
  });

  it("never lets the path choose another host", () => {
    for (const p of ["//evil.example/api/v1/x", "/api/v1/..//evil.example", "/api/v1/\\evil.example"])
      expect(apiTarget(p, "", API)?.host ?? "api.internal:8080", p).toBe("api.internal:8080");
  });

  it("refuses without an API origin", () => {
    expect(apiTarget("/api/v1/auth/session", "", undefined)).toBeNull();
    expect(apiTarget("/api/v1/auth/session", "", "")).toBeNull();
  });
});

// IMP-130: a browser can hold both sessions (path /, __Host-). Each zone's requests carry only
// that zone's session cookie, so a platform call never carries a company session and the reverse
// (X-14, ADR-008); the API also reads only its own zone's cookie.
describe("zoneCookies", () => {
  const both = "theme=dark; __Host-acube_session=t1; __Host-acube_platform_session=p1; sidebar_state=true";

  it("drops the company session from platform calls", () => {
    expect(zoneCookies("/api/v1/platform/tenants", both)).toBe("theme=dark; __Host-acube_platform_session=p1; sidebar_state=true");
    expect(zoneCookies("/api/v1/platform/auth/sign-in", "__Host-acube_session=t1")).toBe("");
  });

  it("drops the platform session from every other call", () => {
    for (const p of ["/api/v1/auth/session", "/api/v1/me/sessions", "/api/v1/platformx", "/api/storage/local"])
      expect(zoneCookies(p, both), p).toBe("theme=dark; __Host-acube_session=t1; sidebar_state=true");
  });

  it("matches cookie names exactly, with any spacing", () => {
    expect(zoneCookies("/api/v1/me", "__Host-acube_platform_session=p1;__Host-acube_session=t1;x__Host-acube_platform_session=k")).toBe(
      "__Host-acube_session=t1; x__Host-acube_platform_session=k",
    );
  });

  it("keeps an empty or missing header empty", () => {
    expect(zoneCookies("/api/v1/me", undefined)).toBe("");
    expect(zoneCookies("/api/v1/platform/overview", "")).toBe("");
  });
});