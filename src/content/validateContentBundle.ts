import { z } from "zod";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { assetRegistry } from "../client/assets/assetRegistry";
import { buildingVisualSpecRows } from "../client/assets/buildingVisualSpecs";
import { prototypeRuntimeGlbManifest, validateRuntimeGlbManifest } from "../client/assets/runtimeGlbManifest";
import { unitVisualSpecRows } from "../client/assets/unitVisualSpecs";
import { buildingCatalogOrder } from "../client/buildingCatalog";
import licenses from "./licenses/licenses.json";
import { validateContent } from "../simulation/content";
import { makeDusklineMap, validateMap } from "../simulation/map";

const licenseSchema = z.object({
  asset_id: z.string().min(1),
  source: z.string().min(1),
  author: z.string().min(1),
  license: z.string().min(1),
  version: z.string().min(1),
  acquired_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  allowed_use: z.string().min(1),
  modifications: z.string().min(1),
  evidence_path: z.string().min(1),
  file_hash: z.string().min(1),
  reviewer: z.string().min(1),
  status: z.union([z.literal("approved-for-prototype"), z.literal("approved"), z.literal("blocked")]),
});

export function validateContentBundle() {
  validateContent();
  validateMap(makeDusklineMap());

  const parsedLicenses = z.array(licenseSchema).parse(licenses);
  const licenseByAsset = new Map(parsedLicenses.map((license) => [license.asset_id, license]));
  const runtimeGlbByAsset = new Map(prototypeRuntimeGlbManifest.assets.map((item) => [item.assetId, item]));
  const errors: string[] = [];
  const runtimeGlbValidation = validateRuntimeGlbManifest(prototypeRuntimeGlbManifest, assetRegistry);
  if (!runtimeGlbValidation.ok) {
    errors.push(...runtimeGlbValidation.errors.map((error) => `Runtime GLB manifest: ${error}`));
  }

  for (const asset of assetRegistry) {
    const license = licenseByAsset.get(asset.id);
    if (!license) {
      errors.push(`Missing license entry for asset ${asset.id}`);
      continue;
    }
    if (license.status === "blocked") {
      errors.push(`Blocked license entry for asset ${asset.id}`);
    }
    if (asset.license !== license.license) {
      errors.push(`License mismatch for asset ${asset.id}: registry=${asset.license}, ledger=${license.license}`);
    }
    const sha256 = license.file_hash.match(/^sha256:([a-f0-9]{64})$/);
    if (sha256) {
      const runtimeGlbItem = runtimeGlbByAsset.get(asset.id);
      if (!runtimeGlbItem?.sourcePath) {
        errors.push(`License hash for asset ${asset.id} has no runtime GLB source path to verify`);
      } else if (!existsSync(runtimeGlbItem.sourcePath)) {
        errors.push(`License hash for asset ${asset.id} points to missing file ${runtimeGlbItem.sourcePath}`);
      } else {
        const actual = createHash("sha256").update(readFileSync(runtimeGlbItem.sourcePath)).digest("hex");
        if (actual !== sha256[1]) {
          errors.push(`License hash mismatch for asset ${asset.id}: ledger=${sha256[1]} actual=${actual}`);
        }
      }
    }
  }

  for (const license of parsedLicenses) {
    if (!assetRegistry.some((asset) => asset.id === license.asset_id)) {
      errors.push(`License ledger references unknown asset ${license.asset_id}`);
    }
  }

  const assetIds = new Set(assetRegistry.map((asset) => asset.id));
  for (const spec of buildingVisualSpecRows()) {
    if (!buildingCatalogOrder.includes(spec.id)) {
      errors.push(`Building visual spec references non-catalog building ${spec.id}`);
    }
    if (!assetIds.has(spec.assetId)) {
      errors.push(`Missing building visual asset registry item ${spec.assetId}`);
    }
    const registered = assetRegistry.find((asset) => asset.id === spec.assetId);
    if (registered?.definitionId !== spec.id) {
      errors.push(`Building visual asset ${spec.assetId} points to ${registered?.definitionId ?? "missing"} instead of ${spec.id}`);
    }
    if (registered?.blenderObjectPrefix !== spec.blenderObjectPrefix) {
      errors.push(`Building visual asset ${spec.assetId} has mismatched Blender object prefix`);
    }
    if (spec.meshBudget.max > 20) {
      errors.push(`Building visual asset ${spec.assetId} exceeds prototype mesh budget`);
    }
    const runtimeGlbItem = prototypeRuntimeGlbManifest.assets.find((item) => item.assetId === spec.assetId);
    if (!runtimeGlbItem) {
      errors.push(`Missing runtime GLB manifest item for building asset ${spec.assetId}`);
    } else {
      if (runtimeGlbItem.definitionId !== spec.id) {
        errors.push(`Runtime GLB manifest item ${spec.assetId} points to ${runtimeGlbItem.definitionId ?? "missing"} instead of ${spec.id}`);
      }
      if (runtimeGlbItem.blenderObjectPrefix !== spec.blenderObjectPrefix) {
        errors.push(`Runtime GLB manifest item ${spec.assetId} has mismatched Blender object prefix`);
      }
      if (runtimeGlbItem.availability === "missing-source" && !runtimeGlbItem.sourcePath?.endsWith(`${spec.assetId}.glb`)) {
        errors.push(`Runtime GLB manifest item ${spec.assetId} is missing its expected source path`);
      }
    }
  }

  for (const spec of unitVisualSpecRows()) {
    if (!assetIds.has(spec.assetId)) {
      errors.push(`Missing unit visual asset registry item ${spec.assetId}`);
    }
    const registered = assetRegistry.find((asset) => asset.id === spec.assetId);
    if (registered?.definitionId !== spec.id) {
      errors.push(`Unit visual asset ${spec.assetId} points to ${registered?.definitionId ?? "missing"} instead of ${spec.id}`);
    }
    if (registered?.blenderObjectPrefix !== spec.blenderObjectPrefix) {
      errors.push(`Unit visual asset ${spec.assetId} has mismatched Blender object prefix`);
    }
    if (spec.motionReadCues.length < 3) {
      errors.push(`Unit visual asset ${spec.assetId} needs at least three motion readability cues`);
    }
    if (spec.meshBudget.max > 16) {
      errors.push(`Unit visual asset ${spec.assetId} exceeds prototype mesh budget`);
    }
    const runtimeGlbItem = prototypeRuntimeGlbManifest.assets.find((item) => item.assetId === spec.assetId);
    if (!runtimeGlbItem) {
      errors.push(`Missing runtime GLB manifest item for unit asset ${spec.assetId}`);
    } else {
      if (runtimeGlbItem.definitionId !== spec.id) {
        errors.push(`Runtime GLB manifest item ${spec.assetId} points to ${runtimeGlbItem.definitionId ?? "missing"} instead of ${spec.id}`);
      }
      if (runtimeGlbItem.blenderObjectPrefix !== spec.blenderObjectPrefix) {
        errors.push(`Runtime GLB manifest item ${spec.assetId} has mismatched Blender object prefix`);
      }
      if (runtimeGlbItem.availability === "missing-source" && !runtimeGlbItem.sourcePath?.endsWith(`${spec.assetId}.glb`)) {
        errors.push(`Runtime GLB manifest item ${spec.assetId} is missing its expected source path`);
      }
    }
  }

  const duplicateAssetIds = assetRegistry
    .map((asset) => asset.id)
    .filter((id, index, ids) => ids.indexOf(id) !== index);
  for (const id of new Set(duplicateAssetIds)) {
    errors.push(`Duplicate asset registry id ${id}`);
  }

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  return {
    assets: assetRegistry.length,
    runtimeGlbAssets: prototypeRuntimeGlbManifest.assets.length,
    licenses: parsedLicenses.length,
    mapId: makeDusklineMap().id,
  };
}
