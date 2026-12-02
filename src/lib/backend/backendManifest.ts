export interface BackendManifestField {
  name: string;
  source: string;
  storageType: "json";
}

export interface BackendManifestCollection {
  name: string;
  displayName: string;
  fields: BackendManifestField[];
  relationships: string[];
}

/**
 * A planning contract only. This manifest is not a database schema and must
 * never be treated as proof that a generated app has provisioned backend
 * resources. Shared mode currently stores JSON records in generated_app_data.
 */
export interface BackendManifest {
  version: 1;
  target: "shared_generated_app_data";
  collections: BackendManifestCollection[];
  requested: {
    authentication: boolean;
    storage: boolean;
    realtime: boolean;
    edgeFunctions: boolean;
    payments: boolean;
  };
  provisioned: false;
  limitations: string[];
}

const safeIdentifier = (value: string, fallback: string) => {
  const normalized = value.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return /^[a-z][a-z0-9_]*$/.test(normalized) ? normalized : fallback;
};

interface ProductSpecificationBackendInput {
  domainEntities: Array<{ name: string; fields: string[]; relationships: string[] }>;
  externalIntegrations: Array<{ kind: "auth" | "database" | "storage" | "realtime" | "payments" | "api" | "analytics" | "other"; required: boolean }>;
  authentication: { required: boolean };
  backendRequirements: string[];
}

export function createBackendManifest(specification: ProductSpecificationBackendInput): BackendManifest {
  const usedCollectionNames = new Set<string>();
  const collections = specification.domainEntities.map((entity, index) => {
    const baseName = safeIdentifier(entity.name, `collection_${index + 1}`);
    let name = baseName;
    let suffix = 2;
    while (usedCollectionNames.has(name)) name = `${baseName.slice(0, 40)}_${suffix++}`;
    usedCollectionNames.add(name);

    const usedFieldNames = new Set(["id", "owner_id", "generated_app_id", "created_at", "updated_at"]);
    const fields = entity.fields.flatMap((field) => {
      const source = field.trim().slice(0, 120);
      const fieldName = safeIdentifier(source, "");
      if (!fieldName || usedFieldNames.has(fieldName)) return [];
      usedFieldNames.add(fieldName);
      return [{ name: fieldName, source, storageType: "json" as const }];
    });

    return {
      name,
      displayName: entity.name.trim().slice(0, 80) || `Collection ${index + 1}`,
      fields,
      relationships: entity.relationships.map((relationship) => relationship.trim().slice(0, 160)).filter(Boolean).slice(0, 20),
    };
  }).slice(0, 30);

  const integrationRequested = (kind: ProductSpecificationBackendInput["externalIntegrations"][number]["kind"]) =>
    specification.externalIntegrations.some((integration) => integration.kind === kind && integration.required);
  const requested = {
    authentication: specification.authentication.required || integrationRequested("auth"),
    storage: integrationRequested("storage"),
    realtime: integrationRequested("realtime"),
    edgeFunctions: specification.backendRequirements.some((requirement) => /edge\s*function|serverless function|server-side function/i.test(requirement)),
    payments: integrationRequested("payments"),
  };
  const limitations = [
    "Planning manifest only; no per-app schema, Auth tenant, Storage bucket, Realtime publication, or Edge Function has been provisioned.",
    "Shared records use the generic generated_app_data JSON table and require the signed-in AppiGen owner context.",
  ];

  return { version: 1, target: "shared_generated_app_data", collections, requested, provisioned: false, limitations };
}

/** Validate untrusted manifests before persisting or handing them to another service. */
export function validateBackendManifest(value: unknown): value is BackendManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const manifest = value as Partial<BackendManifest>;
  if (manifest.version !== 1 || manifest.target !== "shared_generated_app_data" || manifest.provisioned !== false) return false;
  if (!Array.isArray(manifest.collections) || manifest.collections.length > 30) return false;
  if (!manifest.requested || typeof manifest.requested !== "object") return false;
  if (!Array.isArray(manifest.limitations) || manifest.limitations.some((item) => typeof item !== "string")) return false;
  const collectionNames = new Set<string>();
  for (const collection of manifest.collections) {
    if (!collection || !/^[a-z][a-z0-9_]{0,47}$/.test(collection.name) || collectionNames.has(collection.name)) return false;
    collectionNames.add(collection.name);
    if (typeof collection.displayName !== "string" || collection.displayName.length > 80 || !Array.isArray(collection.fields) || collection.fields.length > 60 || !Array.isArray(collection.relationships) || collection.relationships.length > 20) return false;
    const fieldNames = new Set<string>();
    for (const field of collection.fields) {
      if (!field || !/^[a-z][a-z0-9_]{0,47}$/.test(field.name) || field.storageType !== "json" || fieldNames.has(field.name)) return false;
      if (["id", "owner_id", "generated_app_id", "created_at", "updated_at"].includes(field.name)) return false;
      if (typeof field.source !== "string" || field.source.length > 120) return false;
      fieldNames.add(field.name);
    }
    if (collection.relationships.some((relationship) => typeof relationship !== "string" || relationship.length > 160)) return false;
  }
  return ["authentication", "storage", "realtime", "edgeFunctions", "payments"].every((key) => typeof manifest.requested?.[key as keyof BackendManifest["requested"]] === "boolean");
}
