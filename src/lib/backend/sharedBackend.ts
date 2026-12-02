import type { BackendCapabilities, BackendOperationResult, GeneratedBackendContext, ProvisioningRequest } from "./types";

export const SHARED_CAPABILITIES: BackendCapabilities = {
  database: true,
  auth: false,
  storage: false,
  realtime: false,
  edgeFunctions: false,
};

export function sharedBackendContext(generatedAppId: string): GeneratedBackendContext {
  return {
    mode: "shared",
    generatedAppId,
    capabilities: SHARED_CAPABILITIES,
  };
}

export async function provisionSharedBackend(req: ProvisioningRequest): Promise<BackendOperationResult> {
  // Shared backend uses AppiGen's existing Supabase project and tenant-isolated tables (generated_app_data + RLS).
  // Actual DB connectivity depends on environment/project configuration; no external project is created.
  if (req.mode !== "shared") {
    return { ok: false, status: "invalid_mode", message: "Shared provisioning requested for non-shared mode." };
  }
  return {
    ok: true,
    status: "configured",
    message: "Shared data mode is configured to use AppiGen's owner-scoped JSON records. This does not provision a generated app Auth tenant, Storage, Realtime, or Edge Functions, and live database connectivity has not been checked.",
    data: sharedBackendContext(req.generatedAppId),
  };
}

export async function healthCheckShared(generatedAppId: string): Promise<BackendOperationResult> {
  return {
    ok: false,
    status: "unverified",
    message: "Shared backend metadata is configured, but live connectivity and CRUD have not been checked. Sign-in and the generated-app data migration are required.",
    data: { generatedAppId, mode: "shared", capabilities: SHARED_CAPABILITIES },
  };
}
