// The reset page reads the link's token once, even when React runs effects
// twice (StrictMode in development), and removes it from the address bar.
import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ResetPasswordClient } from "./password-reset-client";

afterEach(() => history.replaceState(null, "", "/"));

describe("ResetPasswordClient", () => {
  it("keeps a valid token under StrictMode and strips it from the URL", async () => {
    history.replaceState(null, "", `/reset-password#token=${"A".repeat(43)}`);
    render(
      <StrictMode>
        <ResetPasswordClient />
      </StrictMode>,
    );
    expect(await screen.findByLabelText("New password")).toBeTruthy();
    expect(window.location.hash).toBe("");
  });
});
