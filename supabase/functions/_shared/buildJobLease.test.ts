import { describe, expect, it } from "vitest";
import { isBuildJobLeaseCurrent } from "./buildJobLease";

describe("build job lease fencing", () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const currentLease = {
    status: "running",
    lease_token: "lease-a",
    lease_until: "2026-12-02T00:03:00.000Z",
  };

  it("accepts only the current running lease before its expiration", () => {
    expect(isBuildJobLeaseCurrent(currentLease, "lease-a", now)).toBe(true);
    expect(isBuildJobLeaseCurrent(currentLease, "lease-b", now)).toBe(false);
  });

  it("rejects expired, terminal, missing, and malformed leases", () => {
    expect(isBuildJobLeaseCurrent(
      { ...currentLease, lease_until: "2026-12-02T00:00:00.000Z" },
      "lease-a",
      now,
    )).toBe(false);
    expect(isBuildJobLeaseCurrent({ ...currentLease, status: "completed" }, "lease-a", now)).toBe(false);
    expect(isBuildJobLeaseCurrent({ ...currentLease, lease_until: "not-a-date" }, "lease-a", now)).toBe(false);
    expect(isBuildJobLeaseCurrent(null, "lease-a", now)).toBe(false);
  });
});
