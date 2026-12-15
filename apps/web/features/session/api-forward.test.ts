// The browser talks only to the web origin; /api/v1/* is forwarded to the Go
// API on the private network (ADR-007). The mapping keeps the path and query,
// never lets a request choose the host, and forwards nothing else.
import { describe, expect, it } from "vitest";
import { apiTarget } from "./api-forward";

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
