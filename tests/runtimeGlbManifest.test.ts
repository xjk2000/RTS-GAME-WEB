import { describe, expect, it } from "vitest";
import { buildingVisualSpecs } from "../src/client/assets/buildingVisualSpecs";
import { unitVisualSpecs, unitVisualSpecOrder } from "../src/client/assets/unitVisualSpecs";
import { buildingCatalogOrder } from "../src/client/buildingCatalog";
import { RuntimeGlbAssetLibrary } from "../src/client/assets/runtimeGlbLibrary";
import { prototypeRuntimeGlbManifest, validateRuntimeGlbManifest, type RuntimeGlbManifest } from "../src/client/assets/runtimeGlbManifest";

describe("runtime GLB manifest", () => {
  it("tracks every frozen building as a Blender GLB slot with procedural fallback", () => {
    expect(validateRuntimeGlbManifest(prototypeRuntimeGlbManifest)).toEqual({ ok: true, errors: [] });
    const buildingAssets = prototypeRuntimeGlbManifest.assets.filter((asset) => asset.scope === "building");
    expect(buildingAssets.map((asset) => asset.definitionId)).toEqual(buildingCatalogOrder);
    expect(buildingAssets.filter((asset) => asset.availability === "bundled").map((asset) => asset.definitionId)).toEqual([
      "core_hub",
      "rectifier",
      "power_array",
      "barracks_pod",
      "assembly_dock",
      "relay_pylon",
      "cutoff_tower",
    ]);
    expect(buildingAssets.filter((asset) => asset.availability === "missing-source").map((asset) => asset.definitionId)).toEqual([
      "watch_spire",
      "tech_foundry",
      "flak_tower",
      "missile_tower",
    ]);

    const coreHub = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "core_hub");
    expect(coreHub).toMatchObject({
      assetId: "building_core_hub_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_core_hub_lowpoly.glb",
    });
    expect(coreHub?.url).toMatch(/building_core_hub_lowpoly.*\.glb/);

    const rectifier = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "rectifier");
    expect(rectifier).toMatchObject({
      assetId: "building_rectifier_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_rectifier_lowpoly.glb",
    });
    expect(rectifier?.url).toMatch(/building_rectifier_lowpoly.*\.glb/);

    const powerArray = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "power_array");
    expect(powerArray).toMatchObject({
      assetId: "building_power_array_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_power_array_lowpoly.glb",
    });
    expect(powerArray?.url).toMatch(/building_power_array_lowpoly.*\.glb/);

    const barracksPod = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "barracks_pod");
    expect(barracksPod).toMatchObject({
      assetId: "building_barracks_pod_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_barracks_pod_lowpoly.glb",
    });
    expect(barracksPod?.url).toMatch(/building_barracks_pod_lowpoly.*\.glb/);

    const assemblyDock = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "assembly_dock");
    expect(assemblyDock).toMatchObject({
      assetId: "building_assembly_dock_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_assembly_dock_lowpoly.glb",
    });
    expect(assemblyDock?.url).toMatch(/building_assembly_dock_lowpoly.*\.glb/);

    const relayPylon = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "relay_pylon");
    expect(relayPylon).toMatchObject({
      assetId: "building_relay_pylon_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_relay_pylon_lowpoly.glb",
    });
    expect(relayPylon?.url).toMatch(/building_relay_pylon_lowpoly.*\.glb/);

    const cutoffTower = prototypeRuntimeGlbManifest.assets.find((asset) => asset.definitionId === "cutoff_tower");
    expect(cutoffTower).toMatchObject({
      assetId: "building_cutoff_tower_lowpoly",
      availability: "bundled",
      sourcePath: "src/client/assets/buildings/building_cutoff_tower_lowpoly.glb",
    });
    expect(cutoffTower?.url).toMatch(/building_cutoff_tower_lowpoly.*\.glb/);
  });

  it("tracks every playable unit as a Blender GLB slot while allowing incremental fallback", () => {
    expect(validateRuntimeGlbManifest(prototypeRuntimeGlbManifest)).toEqual({ ok: true, errors: [] });
    const unitAssets = prototypeRuntimeGlbManifest.assets.filter((asset) => asset.scope === "unit");
    expect(unitAssets.map((asset) => asset.definitionId)).toEqual(unitVisualSpecOrder);
    expect(unitAssets.filter((asset) => asset.availability === "bundled").map((asset) => asset.definitionId)).toEqual([
      "silt_harvester",
      "anchor_squad",
      "line_skiff",
      "bulwark_car",
    ]);
    expect(unitAssets.filter((asset) => asset.availability === "missing-source").map((asset) => asset.definitionId)).toEqual([
      "vector_team",
      "mantle_tank",
      "sky_lancer",
      "tide_cutter",
    ]);

    for (const id of unitVisualSpecOrder) {
      const spec = unitVisualSpecs[id];
      const item = unitAssets.find((asset) => asset.assetId === spec.assetId);
      expect(item).toMatchObject({
        assetId: spec.assetId,
        scope: "unit",
        definitionId: id,
        blenderObjectPrefix: spec.blenderObjectPrefix,
        expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
        source: "project-original-blender",
        sourcePath: `src/client/assets/units/${spec.assetId}.glb`,
        scale: 1,
        yOffset: 0,
        receiveShadow: true,
      });
      expect(spec.forwardAxis).toBe("-Z");
      expect(spec.motionReadCues.length).toBeGreaterThanOrEqual(3);
      if (id === "vector_team" || id === "anchor_squad") {
        expect(spec.motionReadCues.join("|")).toContain("步态");
      }
      expect(item?.url === null || /\.glb($|\?)/.test(item?.url ?? "")).toBe(true);
    }
  });

  it("tracks resource readability terrain GLB assets with procedural fallback", () => {
    expect(validateRuntimeGlbManifest(prototypeRuntimeGlbManifest)).toEqual({ ok: true, errors: [] });
    const terrainAssets = prototypeRuntimeGlbManifest.assets.filter((asset) => asset.scope === "terrain");
    expect(terrainAssets.map((asset) => asset.assetId)).toEqual(["terrain_silt_vein", "terrain_ridge"]);
    expect(terrainAssets.filter((asset) => asset.availability === "bundled")).toHaveLength(2);
    expect(terrainAssets.find((asset) => asset.assetId === "terrain_silt_vein")).toMatchObject({
      assetId: "terrain_silt_vein",
      availability: "bundled",
      sourcePath: "src/client/assets/terrain/terrain_silt_vein.glb",
      blenderObjectPrefix: "DA_TERRAIN_silt_vein",
      expectedRootName: "DA_TERRAIN_silt_vein_ROOT",
      source: "project-original-blender",
      scale: 1,
      yOffset: 0,
      receiveShadow: true,
    });
    expect(terrainAssets.find((asset) => asset.assetId === "terrain_silt_vein")?.url).toMatch(/terrain_silt_vein.*\.glb/);
    expect(terrainAssets.find((asset) => asset.assetId === "terrain_ridge")).toMatchObject({
      assetId: "terrain_ridge",
      availability: "bundled",
      sourcePath: "src/client/assets/terrain/terrain_ridge.glb",
      blenderObjectPrefix: "DA_TERRAIN_ridge",
      expectedRootName: "DA_TERRAIN_ridge_ROOT",
      source: "project-original-blender",
      scale: 1,
      yOffset: 0,
      receiveShadow: true,
    });
    expect(terrainAssets.find((asset) => asset.assetId === "terrain_ridge")?.url).toMatch(/terrain_ridge.*\.glb/);
  });

  it("accepts a Blender building override when it matches the asset registry", () => {
    const spec = buildingVisualSpecs.core_hub;
    const manifest: RuntimeGlbManifest = {
      version: 1,
      generatedFrom: "src/client/assets/assetRegistry.ts",
      assets: [
        {
          assetId: spec.assetId,
          url: "/assets/buildings/building_core_hub_lowpoly.glb",
          scope: "building",
          definitionId: "core_hub",
          blenderObjectPrefix: spec.blenderObjectPrefix,
          expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
          source: "project-original-blender",
          availability: "bundled",
          scale: 1,
          yOffset: 0,
          castShadow: true,
          receiveShadow: true,
          maxFileSizeKb: 768,
        },
      ],
    };

    expect(validateRuntimeGlbManifest(manifest)).toEqual({ ok: true, errors: [] });
  });

  it("rejects unsafe or unregistered runtime GLB entries before they reach the browser", () => {
    const manifest: RuntimeGlbManifest = {
      version: 1,
      generatedFrom: "src/client/assets/assetRegistry.ts",
      assets: [
        {
          assetId: "missing_building_asset",
          url: "https://example.com/not-bundled.gltf",
          scope: "building",
          definitionId: "core_hub",
          blenderObjectPrefix: "BAD_PREFIX",
          expectedRootName: "BAD_PREFIX_ROOT",
          source: "project-original-blender",
          availability: "bundled",
          scale: 99,
          yOffset: 20,
          castShadow: true,
          receiveShadow: true,
          maxFileSizeKb: 9000,
        },
      ],
    };

    const result = validateRuntimeGlbManifest(manifest);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("assetId is not registered"),
        expect.stringContaining("url must point to an app-served .glb file"),
        expect.stringContaining("scale must be > 0 and <= 10"),
        expect.stringContaining("yOffset must be finite and within +/-10"),
        expect.stringContaining("maxFileSizeKb must be an integer from 1 to 4096"),
      ]),
    );
  });

  it("does not let an external missing-source manifest downgrade a locally discovered bundled GLB", () => {
    const spec = buildingVisualSpecs.core_hub;
    const bundled: RuntimeGlbManifest = {
      version: 1,
      generatedFrom: "test",
      assets: [
        {
          assetId: spec.assetId,
          url: "/assets/buildings/core_hub.glb",
          scope: "building",
          definitionId: "core_hub",
          blenderObjectPrefix: spec.blenderObjectPrefix,
          expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
          source: "project-original-blender",
          availability: "bundled",
          scale: 1,
          yOffset: 0,
          castShadow: true,
          receiveShadow: true,
          maxFileSizeKb: 768,
        },
      ],
    };
    const staleMissingSource: RuntimeGlbManifest = {
      ...bundled,
      assets: [
        {
          ...bundled.assets[0],
          url: null,
          availability: "missing-source",
          sourcePath: "src/client/assets/buildings/building_core_hub_lowpoly.glb",
        },
      ],
    };
    const library = new RuntimeGlbAssetLibrary(bundled);

    expect(library.peek(spec.assetId).status).toBe("declared");
    library.replaceManifest(staleMissingSource);
    expect(library.peek(spec.assetId)).toMatchObject({
      status: "declared",
      item: { url: "/assets/buildings/core_hub.glb", availability: "bundled" },
    });
  });

  it("does not let a stale external manifest remove locally discovered unit GLB slots", () => {
    const library = new RuntimeGlbAssetLibrary(prototypeRuntimeGlbManifest);
    expect(library.peek(unitVisualSpecs.silt_harvester.assetId)).toMatchObject({
      status: "declared",
      item: { scope: "unit", definitionId: "silt_harvester" },
    });

    library.replaceManifest({
      version: 1,
      generatedFrom: "stale-public-building-only",
      assets: [
        {
          assetId: buildingVisualSpecs.core_hub.assetId,
          url: null,
          scope: "building",
          definitionId: "core_hub",
          blenderObjectPrefix: buildingVisualSpecs.core_hub.blenderObjectPrefix,
          expectedRootName: `${buildingVisualSpecs.core_hub.blenderObjectPrefix}_ROOT`,
          source: "project-original-blender",
          availability: "missing-source",
          sourcePath: "src/client/assets/buildings/building_core_hub_lowpoly.glb",
          scale: 1,
          yOffset: 0,
          castShadow: true,
          receiveShadow: true,
          maxFileSizeKb: 768,
        },
      ],
    });

    expect(library.peek(unitVisualSpecs.silt_harvester.assetId)).toMatchObject({
      status: "declared",
      item: { scope: "unit", definitionId: "silt_harvester" },
    });
  });
});
