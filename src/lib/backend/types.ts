import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database as GeneratedDatabase, Json } from "@/integrations/supabase/types";

type RuntimeTable<
  Row extends Record<string, unknown>,
  Insert extends Record<string, unknown>,
> = {
  Row: Row;
  Insert: Insert;
  Update: Partial<Row>;
  Relationships: [];
};

type AppigenRuntimeTables = {
  build_jobs: RuntimeTable<
    {
      id: string;
      user_id: string;
      project_id: string;
      status: string;
      request_payload: Json | null;
      implementation_plan: Json | null;
      build_files: Json | null;
      build_timeline: Json | null;
      working_code: string | null;
      result_code: string | null;
      result_messages: Json | null;
      current_stage: string | null;
      progress: number;
      attempt_count: number;
      max_attempts: number;
      lease_token: string | null;
      lease_until: string | null;
      heartbeat_at: string | null;
      next_run_at: string;
      started_at: string | null;
      completed_at: string | null;
      error: string | null;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      user_id: string;
      project_id: string;
      request_payload: Json;
      implementation_plan?: Json | null;
      build_files?: Json | null;
      build_timeline?: Json | null;
      working_code?: string | null;
      result_code?: string | null;
      result_messages?: Json | null;
      status?: string;
      current_stage?: string | null;
      progress?: number;
      attempt_count?: number;
      max_attempts?: number;
      lease_token?: string | null;
      lease_until?: string | null;
      heartbeat_at?: string | null;
      next_run_at?: string;
      started_at?: string | null;
      completed_at?: string | null;
      error?: string | null;
      created_at?: string;
      updated_at?: string;
    }
  >;
  studio_sessions: RuntimeTable<
    {
      user_id: string;
      project_id: string | null;
      title: string;
      prompt: string;
      messages: Json;
      active_build_job_id: string | null;
      updated_at: string;
    },
    {
      user_id: string;
      project_id?: string | null;
      title?: string;
      prompt?: string;
      messages?: Json;
      active_build_job_id?: string | null;
      updated_at?: string;
    }
  >;
  user_activity: RuntimeTable<
    {
      id: string;
      user_id: string;
      kind: "build" | "edit" | "github" | "prompt";
      title: string;
      detail: string;
      duration_ms: number | null;
      prompt_characters: number | null;
      created_at: string;
    },
    {
      id?: string;
      user_id: string;
      kind: "build" | "edit" | "github" | "prompt";
      title: string;
      detail: string;
      duration_ms?: number | null;
      prompt_characters?: number | null;
      created_at?: string;
    }
  >;
  anonymous_telemetry: RuntimeTable<
    {
      id: string;
      event_name: "build_completed" | "project_pushed";
      created_at: string;
    },
    {
      id?: string;
      event_name: "build_completed" | "project_pushed";
      created_at?: string;
    }
  >;
  generated_apps: RuntimeTable<
    { id: string; owner_id: string; appigen_project_id: string | null; name: string; backend_mode: string; status: string; created_at: string; updated_at: string },
    { id?: string; owner_id: string; appigen_project_id: string | null; name?: string; backend_mode: string; status?: string; created_at?: string; updated_at?: string }
  >;
  generated_app_backend_configs: RuntimeTable<
    { id: string; generated_app_id: string; owner_id: string; mode: string; dedicated_project_ref: string | null; dedicated_project_url: string | null; dedicated_anon_key_hint: string | null; provisioning_status: string; provisioning_error: string | null; last_health_status: string | null; last_health_checked_at: string | null; config: Json; created_at: string; updated_at: string },
    { id?: string; generated_app_id: string; owner_id: string; mode: string; dedicated_project_ref?: string | null; dedicated_project_url?: string | null; dedicated_anon_key_hint?: string | null; provisioning_status?: string; provisioning_error?: string | null; last_health_status?: string | null; last_health_checked_at?: string | null; config?: Json; created_at?: string; updated_at?: string }
  >;
  generated_app_env_vars: RuntimeTable<
    { id: string; generated_app_id: string; owner_id: string; key: string; is_secret: boolean; public_value: string | null; secret_ref: string | null; target: string; created_at: string; updated_at: string },
    { id?: string; generated_app_id: string; owner_id: string; key: string; is_secret: boolean; public_value?: string | null; secret_ref?: string | null; target: string; created_at?: string; updated_at?: string }
  >;
  generated_app_deployments: RuntimeTable<
    { id: string; generated_app_id: string; owner_id: string; provider: string; status: string; repo_full_name: string | null; deployment_url: string | null; provider_deployment_id: string | null; logs: string | null; error: string | null; metadata: Json; created_at: string; updated_at: string },
    { id?: string; generated_app_id: string; owner_id: string; provider: string; status: string; repo_full_name?: string | null; deployment_url?: string | null; provider_deployment_id?: string | null; logs?: string | null; error?: string | null; metadata?: Json; created_at?: string; updated_at?: string }
  >;
  generated_app_data: RuntimeTable<
    { id: string; generated_app_id: string; owner_id: string; collection: string; record: Json; created_at: string; updated_at: string },
    { id?: string; generated_app_id: string; owner_id: string; collection: string; record?: Json; created_at?: string; updated_at?: string }
  >;
  user_settings: RuntimeTable<
    { user_id: string; app_preferences: Json; generation_settings: Json; accent_color: string | null; updated_at: string },
    { user_id: string; app_preferences: Json; generation_settings: Json; accent_color?: string | null; updated_at?: string }
  >;
  appigen_memory_messages: RuntimeTable<
    { id: string; user_id: string; conversation_key: string; project_id: string | null; source_table: "projects" | "studio_sessions"; source_record_id: string; source_message_id: string; message_ordinal: number; role: "user" | "assistant" | "system" | "tool"; content: string; message_timestamp: string | null; source_hash: string; source_metadata: Json; indexed_at: string },
    { id?: string; user_id: string; conversation_key: string; project_id?: string | null; source_table: "projects" | "studio_sessions"; source_record_id: string; source_message_id: string; message_ordinal: number; role: "user" | "assistant" | "system" | "tool"; content: string; message_timestamp?: string | null; source_hash: string; source_metadata?: Json; indexed_at?: string }
  >;
  
  appigen_memory_embeddings: RuntimeTable<
    {
      id: string;
      message_id: string;
      user_id: string;
      model_key: string;
      source_hash: string;
      embedding: string;
      created_at: string;
      updated_at: string;
    },
    {
      id?: string;
      message_id: string;
      user_id: string;
      model_key: string;
      source_hash: string;
      embedding: string;
      created_at?: string;
      updated_at?: string;
    }
  >;

  appigen_conversation_summaries: RuntimeTable<
    { id: string; user_id: string; conversation_key: string; project_id: string | null; summary: string; key_decisions: Json; unresolved_items: Json; referenced_entities: Json; source_message_count: number; source_watermark: string | null; summary_version: number; created_at: string; updated_at: string },
    { id?: string; user_id: string; conversation_key: string; project_id?: string | null; summary?: string; key_decisions?: Json; unresolved_items?: Json; referenced_entities?: Json; source_message_count?: number; source_watermark?: string | null; summary_version?: number; created_at?: string; updated_at?: string }
  >;
  appigen_user_memories: RuntimeTable<
    { id: string; user_id: string; category: string; memory_key: string; memory_value: string; confidence: number; status: "active" | "superseded"; source_refs: Json; last_confirmed_at: string | null; created_at: string; updated_at: string },
    { id?: string; user_id: string; category: string; memory_key: string; memory_value: string; confidence?: number; status?: "active" | "superseded"; source_refs?: Json; last_confirmed_at?: string | null; created_at?: string; updated_at?: string }
  >;
  appigen_project_knowledge: RuntimeTable<
    { id: string; user_id: string; project_id: string; project_updated_at: string | null; indexed_project_updated_at: string | null; indexed_code_hash: string | null; summary: string; inventory: Json; source_refs: Json; index_status: "pending" | "processing" | "ready" | "stale" | "failed"; last_error: string | null; indexed_at: string | null; created_at: string; updated_at: string },
    { id?: string; user_id: string; project_id: string; project_updated_at?: string | null; indexed_project_updated_at?: string | null; indexed_code_hash?: string | null; summary?: string; inventory?: Json; source_refs?: Json; index_status?: "pending" | "processing" | "ready" | "stale" | "failed"; last_error?: string | null; indexed_at?: string | null; created_at?: string; updated_at?: string }
  >;
  appigen_product_knowledge: RuntimeTable<
    { id: string; product_key: string; version: string; content: string; source_paths: Json; source_hash: string; verified_at: string; is_active: boolean; created_at: string },
    { id?: string; product_key: string; version: string; content: string; source_paths?: Json; source_hash: string; verified_at?: string; is_active?: boolean; created_at?: string }
  >;
  appigen_memory_jobs: RuntimeTable<
    { id: string; user_id: string; job_type: string; conversation_key: string | null; project_id: string | null; idempotency_key: string; payload: Json; status: string; attempts: number; max_attempts: number; next_run_at: string; last_error: string | null; created_at: string; updated_at: string; processed_at: string | null; lease_token: string | null; lease_until: string | null; heartbeat_at: string | null },
    { id?: string; user_id: string; job_type: string; conversation_key?: string | null; project_id?: string | null; idempotency_key: string; payload?: Json; status?: string; attempts?: number; max_attempts?: number; next_run_at?: string; last_error?: string | null; created_at?: string; updated_at?: string; processed_at?: string | null; lease_token?: string | null; lease_until?: string | null; heartbeat_at?: string | null }
  >;
};

type AppigenRuntimeFunctions = {
  get_appigen_usage_metrics: {
    Args: Record<PropertyKey, never>;
    Returns: { apps_created: number; prompt_characters: number; average_build_time_ms: number | null; completed_builds: number }[];
  };
  cancel_appigen_build_job: {
    Args: { p_job_id: string };
    Returns: boolean;
  };
  submit_appigen_build_prompt_update: {
    Args: { p_job_id: string; p_prompt: string; p_messages: Json };
    Returns: Json;
  };
  
  get_appigen_memory_embedding_batch: {
    Args: { p_model_key?: string; p_limit?: number };
    Returns: Array<{
      message_id: string;
      source_hash: string;
      content: string;
      role: string;
      project_id: string | null;
      conversation_key: string;
      message_timestamp: string | null;
      source_message_id: string;
    }>;
  };
  upsert_appigen_memory_embedding: {
    Args: {
      p_message_id: string;
      p_source_hash: string;
      p_model_key: string;
      p_embedding: string;
    };
    Returns: undefined;
  };
  search_appigen_memory_embeddings: {
    Args: {
      p_query_embedding: string;
      p_project_id: string | null;
      p_limit: number;
      p_model_key: string;
    };
    Returns: Array<{
      message_id: string;
      project_id: string | null;
      conversation_key: string;
      source_table: string;
      source_record_id: string;
      source_message_id: string;
      message_ordinal: number;
      role: string;
      content: string;
      message_timestamp: string | null;
      similarity: number;
    }>;
  };

  search_appigen_memory_messages: {
    Args: { p_query: string; p_project_id: string | null; p_limit: number };
    Returns: Array<{ id: string; project_id: string | null; conversation_key: string; role: string; content: string; message_timestamp: string | null; source_table: string; source_message_id: string; relevance: number }>;
  };
};

export type AppigenRuntimeDatabase = Omit<GeneratedDatabase, "public"> & {
  public: Omit<GeneratedDatabase["public"], "Tables" | "Functions"> & {
    Tables: GeneratedDatabase["public"]["Tables"] & AppigenRuntimeTables;
    Functions: GeneratedDatabase["public"]["Functions"] & AppigenRuntimeFunctions;
  };
};

export const asAppigenRuntimeClient = (
  client: SupabaseClient<GeneratedDatabase>,
): SupabaseClient<AppigenRuntimeDatabase> =>
  client as unknown as SupabaseClient<AppigenRuntimeDatabase>;

export type BackendMode = "shared" | "dedicated";

export type ProvisioningStatus =
  | "not_configured"
  | "configured"
  | "provisioning"
  | "ready"
  | "error"
  | "deleting";

export interface GeneratedAppBackendConfig {
  generatedAppId: string;
  ownerId: string;
  mode: BackendMode;
  provisioningStatus: ProvisioningStatus;
  dedicatedProjectRef?: string | null;
  dedicatedProjectUrl?: string | null;
  dedicatedAnonKeyHint?: string | null;
  lastHealthStatus?: string | null;
  lastHealthCheckedAt?: string | null;
  provisioningError?: string | null;
  config: Record<string, unknown>;
  updatedAt?: string | null;
}

export interface EnvVarEntry {
  id?: string;
  key: string;
  isSecret: boolean;
  target: "runtime" | "build" | "both";
  publicValue?: string | null;
  secretRef?: string | null;
}

export interface DeploymentRecord {
  id: string;
  generatedAppId: string;
  provider: "vercel" | "github";
  status: string;
  repoFullName?: string | null;
  deploymentUrl?: string | null;
  providerDeploymentId?: string | null;
  logs?: string | null;
  error?: string | null;
  createdAt: string;
}

export interface BackendCapabilities {
  database: boolean;
  auth: boolean;
  storage: boolean;
  realtime: boolean;
  edgeFunctions: boolean;
}

export interface BackendOperationResult<T = unknown> {
  ok: boolean;
  status: string;
  message: string;
  data?: T;
  prerequisites?: string[];
}

export interface GeneratedBackendContext {
  mode: BackendMode;
  // Shared: tenant key used with AppiGen shared tables/functions (app-scoped). Dedicated: project connection metadata (no secrets).
  generatedAppId: string;
  projectUrl?: string;
  anonKeyHint?: string;
  projectRef?: string;
  capabilities: BackendCapabilities;
}

export interface ProvisioningRequest {
  generatedAppId: string;
  ownerId: string;
  mode: BackendMode;
  // Dedicated mode inputs (provided by user/operator) - never persisted as plaintext secrets in frontend DB rows.
  supabaseAccessTokenRef?: string;
  organizationId?: string;
  region?: string;
  projectName?: string;
  confirmDestructive?: boolean;
}

export interface DeployRequest {
  generatedAppId: string;
  ownerId: string;
  provider: "vercel";
  repoFullName?: string;
  branch?: string;
  envKeys?: string[];
  redeploy?: boolean;
}
