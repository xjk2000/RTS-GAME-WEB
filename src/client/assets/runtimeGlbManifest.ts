import type { DefinitionId } from "../../simulation/types";
import { assetRegistry } from "./assetRegistry";
import { buildingVisualSpecRows } from "./buildingVisualSpecs";
import { unitVisualSpecRows } from "./unitVisualSpecs";

export type RuntimeGlbAssetScope = "building" | "unit" | "terrain";
export type RuntimeGlbAvailability = "bundled" | "missing-source";

const discoveredBuildingRuntimeGlbUrls = import.meta.glob("./buildings/*.glb", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const discoveredUnitRuntimeGlbUrls = import.meta.glob("./units/*.glb", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

const discoveredTerrainRuntimeGlbUrls = import.meta.glob("./terrain/*.glb", {
  eager: true,
  import: "default",
  query: "?url",
}) as Record<string, string>;

export type RuntimeGlbManifestItem = {
  assetId: string;
  url: string | null;
  scope: RuntimeGlbAssetScope;
  definitionId?: DefinitionId;
  blenderObjectPrefix?: string;
  expectedRootName?: string;
  source: "project-original-blender";
  availability: RuntimeGlbAvailability;
  sourcePath?: string;
  scale: number;
  yOffset: number;
  castShadow: boolean;
  receiveShadow: boolean;
  maxFileSizeKb: number;
};

export type RuntimeGlbManifest = {
  version: 1;
  generatedFrom: string;
  assets: RuntimeGlbManifestItem[];
};

export type RuntimeGlbManifestValidation = {
  ok: boolean;
  errors: string[];
};

export const DEFAULT_RUNTIME_GLB_MANIFEST_URL = "/assets/runtime-glb-manifest.json";
export const RUNTIME_BUILDING_GLB_SOURCE_DIRECTORY = "src/client/assets/buildings";
export const RUNTIME_UNIT_GLB_SOURCE_DIRECTORY = "src/client/assets/units";
export const RUNTIME_TERRAIN_GLB_SOURCE_DIRECTORY = "src/client/assets/terrain";

const terrainRuntimeGlbSpecs = [
  {
    assetId: "terrain_silt_vein",
    blenderObjectPrefix: "DA_TERRAIN_silt_vein",
    maxFileSizeKb: 384,
  },
  {
    assetId: "terrain_ridge",
    blenderObjectPrefix: "DA_TERRAIN_ridge",
    maxFileSizeKb: 384,
  },
] as const;

export const prototypeRuntimeGlbManifest: RuntimeGlbManifest = {
  version: 1,
  generatedFrom: "src/client/assets/buildingVisualSpecs.ts; src/client/assets/unitVisualSpecs.ts; src/client/assets/assetRegistry.ts",
  assets: [
    ...buildingVisualSpecRows().map((spec) => {
      const sourcePath = `${RUNTIME_BUILDING_GLB_SOURCE_DIRECTORY}/${spec.assetId}.glb`;
      const url = discoveredBuildingRuntimeGlbUrls[`./buildings/${spec.assetId}.glb`] ?? null;
      return {
        assetId: spec.assetId,
        url,
        scope: "building" as const,
        definitionId: spec.id,
        blenderObjectPrefix: spec.blenderObjectPrefix,
        expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
        source: "project-original-blender" as const,
        availability: url ? "bundled" as const : "missing-source" as const,
        sourcePath,
        scale: 1,
        yOffset: 0,
        castShadow: false,
        receiveShadow: true,
        maxFileSizeKb: 768,
      };
    }),
    ...unitVisualSpecRows().map((spec) => {
      const sourcePath = `${RUNTIME_UNIT_GLB_SOURCE_DIRECTORY}/${spec.assetId}.glb`;
      const url = discoveredUnitRuntimeGlbUrls[`./units/${spec.assetId}.glb`] ?? null;
      return {
        assetId: spec.assetId,
        url,
        scope: "unit" as const,
        definitionId: spec.id,
        blenderObjectPrefix: spec.blenderObjectPrefix,
        expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
        source: "project-original-blender" as const,
        availability: url ? "bundled" as const : "missing-source" as const,
        sourcePath,
        scale: 1,
        yOffset: 0,
        castShadow: true,
        receiveShadow: true,
        maxFileSizeKb: 512,
      };
    }),
    ...terrainRuntimeGlbSpecs.map((spec) => {
      const sourcePath = `${RUNTIME_TERRAIN_GLB_SOURCE_DIRECTORY}/${spec.assetId}.glb`;
      const url = discoveredTerrainRuntimeGlbUrls[`./terrain/${spec.assetId}.glb`] ?? null;
      return {
        assetId: spec.assetId,
        url,
        scope: "terrain" as const,
        blenderObjectPrefix: spec.blenderObjectPrefix,
        expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
        source: "project-original-blender" as const,
        availability: url ? "bundled" as const : "missing-source" as const,
        sourcePath,
        scale: 1,
        yOffset: 0,
        castShadow: false,
        receiveShadow: true,
        maxFileSizeKb: spec.maxFileSizeKb,
      };
    }),
  ],
};

export function validateRuntimeGlbManifest(input: RuntimeGlbManifest, registry = assetRegistry): RuntimeGlbManifestValidation {
  const errors: string[] = [];
  if (input.version !== 1) {
    errors.push(`Unsupported runtime GLB manifest version ${input.version}`);
  }
  if (!input.generatedFrom) {
    errors.push("Runtime GLB manifest is missing generatedFrom");
  }

  const registryById = new Map(registry.map((asset) => [asset.id, asset]));
  const seen = new Set<string>();
  for (const [index, item] of input.assets.entries()) {
    const prefix = `assets[${index}] ${item.assetId || "<missing>"}`;
    if (!item.assetId) errors.push(`${prefix}: missing assetId`);
    if (seen.has(item.assetId)) errors.push(`${prefix}: duplicate assetId`);
    seen.add(item.assetId);

    const registered = registryById.get(item.assetId);
    if (!registered) {
      errors.push(`${prefix}: assetId is not registered`);
    } else {
      if (!registered.blenderReady) errors.push(`${prefix}: registered asset is not Blender-ready`);
      if (registered.scope !== item.scope) errors.push(`${prefix}: scope mismatch registry=${registered.scope} manifest=${item.scope}`);
      if (item.definitionId && registered.definitionId !== item.definitionId) {
        errors.push(`${prefix}: definitionId mismatch registry=${registered.definitionId ?? "none"} manifest=${item.definitionId}`);
      }
      if (registered.blenderObjectPrefix && item.blenderObjectPrefix && registered.blenderObjectPrefix !== item.blenderObjectPrefix) {
        errors.push(`${prefix}: Blender object prefix mismatch`);
      }
    }

    if (item.availability !== "bundled" && item.availability !== "missing-source") {
      errors.push(`${prefix}: availability must be bundled or missing-source`);
    }
    if (item.availability === "bundled" && !item.url) {
      errors.push(`${prefix}: bundled asset must provide url`);
    }
    if (item.availability === "missing-source" && item.url) {
      errors.push(`${prefix}: missing-source asset must not provide url`);
    }
    if (item.url && (!item.url.startsWith("/") || !/\.glb($|\?)/.test(item.url))) {
      errors.push(`${prefix}: url must point to an app-served .glb file`);
    }
    if (item.source !== "project-original-blender") {
      errors.push(`${prefix}: source must be project-original-blender`);
    }
    if (!Number.isFinite(item.scale) || item.scale <= 0 || item.scale > 10) {
      errors.push(`${prefix}: scale must be > 0 and <= 10`);
    }
    if (!Number.isFinite(item.yOffset) || Math.abs(item.yOffset) > 10) {
      errors.push(`${prefix}: yOffset must be finite and within +/-10`);
    }
    if (!Number.isInteger(item.maxFileSizeKb) || item.maxFileSizeKb <= 0 || item.maxFileSizeKb > 4096) {
      errors.push(`${prefix}: maxFileSizeKb must be an integer from 1 to 4096`);
    }
  }

  return { ok: errors.length === 0, errors };
}
