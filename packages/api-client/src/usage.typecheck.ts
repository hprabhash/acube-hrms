// Compile-time checks that the generated types work with openapi-fetch under
// the repository's TypeScript 7. Never imported at runtime.
import { createApiClient, type operations, type Schemas } from "./index";

type EmployeeQuery = NonNullable<
  operations["listEmployees"]["parameters"]["query"]
>;

const api = createApiClient({ getCsrfToken: () => "token" });

export async function typeChecks(): Promise<void> {
  const session = await api.GET("/auth/session");
  if (session.data) {
    const code: string | undefined = session.data.employee?.employeeCode;
    void code;
  }
  const project = await api.POST("/projects", {
    body: {
      clientId: "00000000-0000-7000-8000-0000000000a7",
      code: "P1",
      name: "P",
      startDate: "2026-05-01",
    },
  });
  if (project.data) {
    // Billing rates never appear on projects (BR-PRJ-001).
    // @ts-expect-error hourlyRate is not a Project field
    void project.data.hourlyRate;
  }
  const rate: Schemas["Money"] = { amount: "1500.00", currency: "INR" };
  void rate;
  await api.PATCH("/projects/{projectId}", {
    params: {
      path: { projectId: "00000000-0000-7000-8000-0000000000a8" },
      header: { "If-Match": "etag" },
    },
    body: { status: "on_hold" },
  });
  // @ts-expect-error status values are active, on_hold and closed
  const badStatus: Schemas["ProjectPatch"] = { status: "archived" };
  void badStatus;
  // @ts-expect-error the company never comes from a request
  const badQuery: EmployeeQuery = { tenantId: "x" };
  void badQuery;
}
