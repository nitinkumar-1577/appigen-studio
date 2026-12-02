import { describe, expect, it } from "vitest";
import { createImplementationPlan } from "@/lib/projects/implementationPlan";
import { validateBackendManifest } from "./backendManifest";

describe("backend planning manifest", () => {
  it("tracks requested data and integrations without claiming resources are provisioned", () => {
    const { implementationPlan } = createImplementationPlan({
      prompt: "Create a patient booking app with receptionist login, patient appointments, visit notes, and live appointment updates.",
    });
    const manifest = implementationPlan.backendManifest;

    expect(manifest.version).toBe(1);
    expect(manifest.target).toBe("shared_generated_app_data");
    expect(manifest.provisioned).toBe(false);
    expect(manifest.requested.authentication).toBe(true);
    expect(manifest.requested.realtime).toBe(true);
    expect(manifest.collections.length).toBeGreaterThan(0);
    expect(validateBackendManifest(manifest)).toBe(true);
  });

  it("normalizes unsafe names and rejects reserved ownership fields", () => {
    const { implementationPlan } = createImplementationPlan({
      prompt: "Create a patient appointments app with patient records and appointment status.",
    });
    const manifest = implementationPlan.backendManifest;
    expect(manifest.collections.every((collection) => /^[a-z][a-z0-9_]*$/.test(collection.name))).toBe(true);
    expect(manifest.collections.flatMap((collection) => collection.fields).some((field) => field.name === "owner_id")).toBe(false);
    expect(validateBackendManifest({ ...manifest, provisioned: true })).toBe(false);
    expect(validateBackendManifest({
      ...manifest,
      collections: [{ name: "patients;drop_table", displayName: "bad", fields: [], relationships: [] }],
    })).toBe(false);
  });
});
