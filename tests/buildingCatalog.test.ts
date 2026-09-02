import { describe, expect, it } from "vitest";
import { assetRegistry } from "../src/client/assets/assetRegistry";
import { buildingVisualSpecRows, buildingVisualSpecs } from "../src/client/assets/buildingVisualSpecs";
import { prototypeRuntimeGlbManifest, RUNTIME_BUILDING_GLB_SOURCE_DIRECTORY, validateRuntimeGlbManifest } from "../src/client/assets/runtimeGlbManifest";
import { buildingCatalog, buildingCatalogFor, buildingCatalogOrder, buildingHandbookEntries, buildingHandbookFor } from "../src/client/buildingCatalog";
import { buildingOverlayProfiles, deriveBuildingStateProfile } from "../src/client/buildingPresentation";
import { definitions } from "../src/simulation/content";
import { MAP_SIZE, type DiagnosticsSnapshot, type Entity, type PlayerViewSnapshot } from "../src/simulation/types";
import { renderBuildingAssetBriefMarkdown } from "../src/tools/exportBuildingAssetBrief";

describe("building catalog", () => {
  it("keeps the in-game learning order aligned with the building manual flow", () => {
    expect(buildingCatalogOrder).toEqual([
      "core_hub",
      "rectifier",
      "power_array",
      "barracks_pod",
      "assembly_dock",
      "watch_spire",
      "tech_foundry",
      "relay_pylon",
      "cutoff_tower",
      "flak_tower",
      "missile_tower",
    ]);
  });

  it("documents every playable building with product-facing purpose and proof points", () => {
    const buildingIds = Object.values(definitions)
      .filter((definition) => definition.kind === "building")
      .map((definition) => definition.id)
      .sort();

    expect([...buildingCatalogOrder].sort()).toEqual(buildingIds);

    for (const id of buildingCatalogOrder) {
      const entry = buildingCatalog[id];
      expect(entry.id).toBe(id);
      expect(entry.role.length).toBeGreaterThan(1);
      expect(entry.decision.length).toBeGreaterThan(10);
      expect(entry.timing.length).toBeGreaterThan(10);
      expect(entry.silhouette.length).toBeGreaterThan(10);
      expect(entry.clarity.battlefieldRole.length).toBeGreaterThan(20);
      expect(entry.clarity.placementRule.length).toBeGreaterThan(20);
      expect(entry.clarity.instantRead.length).toBeGreaterThan(20);
      expect(entry.clarity.riskTell.length).toBeGreaterThan(20);
      expect(entry.counterplay.length).toBeGreaterThan(10);
      expect(entry.uiCues.length).toBeGreaterThanOrEqual(3);
      expect(entry.acceptance.length).toBeGreaterThanOrEqual(3);
      expect(entry.loop.length).toBeGreaterThan(1);
      expect(entry.stage).toMatch(/^M[1-3]|M2-M3|M3-Demo$/);
      expect(buildingCatalogFor(id)).toBe(entry);
    }
  });

  it("does not treat resource nodes or units as buildings", () => {
    expect(buildingCatalogFor("silt_vein")).toBeUndefined();
    expect(buildingCatalogFor("anchor_squad")).toBeUndefined();
  });

  it("builds a player-facing handbook row for every building", () => {
    const handbook = buildingHandbookEntries();

    expect(handbook.map((entry) => entry.id)).toEqual(buildingCatalogOrder);

    for (const entry of handbook) {
      expect(entry.label).toBe(definitions[entry.id].label);
      expect(entry.costLabel.length).toBeGreaterThan(1);
      expect(entry.buildTimeLabel.length).toBeGreaterThan(1);
      expect(entry.footprintLabel).toContain("×");
      expect(entry.powerLabel.length).toBeGreaterThan(2);
      expect(entry.prerequisites.length).toBeGreaterThanOrEqual(1);
      expect(entry.produces.length).toBeGreaterThanOrEqual(1);
      expect(entry.unlocks.length).toBeGreaterThanOrEqual(1);
      expect(entry.scoutingTell).toContain("战场提示");
      expect(buildingHandbookFor(entry.id)).toEqual(entry);
    }

    expect(buildingHandbookFor("assembly_dock").prerequisites).toContain("营备舱");
    expect(buildingHandbookFor("assembly_dock").produces).toEqual(expect.arrayContaining(["巡线艇", "采析机", "覆甲车"]));
    expect(buildingHandbookFor("tech_foundry").unlocks).toContain("垒破车");
    expect(buildingHandbookFor("cutoff_tower").weaponRangeLabel).toBe("射程 8");
    expect(buildingHandbookFor("relay_pylon").clarity.placementRule).toContain("主控网络边缘");
  });

  it("tracks a distinct Blender-ready visual asset spec for every building", () => {
    const rows = buildingVisualSpecRows();

    expect(rows.map((row) => row.id)).toEqual(buildingCatalogOrder);

    for (const id of buildingCatalogOrder) {
      const spec = buildingVisualSpecs[id];
      expect(spec.assetId).toBe(`building_${id}_lowpoly`);
      expect(spec.blenderObjectPrefix).toMatch(/^DA_BLD_/);
      expect(spec.footprintLabel).toBe(`${definitions[id].footprint}×${definitions[id].footprint}`);
      expect(spec.topSilhouette.length).toBeGreaterThan(8);
      expect(spec.primaryReadCues.length).toBeGreaterThanOrEqual(3);
      expect(spec.primitiveSignature.length).toBeGreaterThanOrEqual(3);
      expect(spec.blenderBrief.length).toBeGreaterThan(24);
      expect(spec.originalityGuardrails.length).toBeGreaterThanOrEqual(3);
      expect(spec.originalityGuardrails.join(" ")).not.toMatch(/红色警戒|尤里|Yuri|Red Alert|棱镜|盖特/i);
      expect(spec.minimumDistinctParts).toBeGreaterThanOrEqual(5);
      expect(spec.meshBudget.target).toBeGreaterThanOrEqual(spec.minimumDistinctParts);
      expect(spec.meshBudget.max).toBeGreaterThanOrEqual(spec.meshBudget.target);
      expect(spec.meshBudget.max).toBeLessThanOrEqual(20);

      const registryItem = assetRegistry.find((asset) => asset.id === spec.assetId);
      expect(registryItem).toMatchObject({
        kind: "procedural-three",
        scope: "building",
        definitionId: id,
        blenderReady: true,
        license: "project-original",
        blenderObjectPrefix: spec.blenderObjectPrefix,
      });
    }
  });

  it("declares a runtime GLB handoff slot with procedural fallback for every building", () => {
    const validation = validateRuntimeGlbManifest(prototypeRuntimeGlbManifest);

    expect(validation).toEqual({ ok: true, errors: [] });
    const buildingAssets = prototypeRuntimeGlbManifest.assets.filter((asset) => asset.scope === "building");
    expect(buildingAssets.map((asset) => asset.definitionId)).toEqual(buildingCatalogOrder);

    for (const id of buildingCatalogOrder) {
      const spec = buildingVisualSpecs[id];
      const item = buildingAssets.find((asset) => asset.assetId === spec.assetId);

      expect(item).toMatchObject({
        assetId: spec.assetId,
        scope: "building",
        definitionId: id,
        blenderObjectPrefix: spec.blenderObjectPrefix,
        expectedRootName: `${spec.blenderObjectPrefix}_ROOT`,
        source: "project-original-blender",
        scale: 1,
        yOffset: 0,
        receiveShadow: true,
      });
      expect(item?.sourcePath).toBe(`${RUNTIME_BUILDING_GLB_SOURCE_DIRECTORY}/${spec.assetId}.glb`);
      expect(item?.availability).toBe(item?.url ? "bundled" : "missing-source");
      expect(item?.url === null || /\.glb($|\?)/.test(item?.url ?? "")).toBe(true);
    }
  });

  it("exports a clear Blender handoff brief for every frozen building", () => {
    const markdown = renderBuildingAssetBriefMarkdown();

    expect(markdown).toContain("# Blender 建筑资产交接 Brief");
    expect(markdown).toContain("当前资产状态 | 11 座第一阶段建筑均已有程序化兜底");
    expect(markdown).toContain("## 接入验收清单");

    for (const id of buildingCatalogOrder) {
      const spec = buildingVisualSpecs[id];
      const handbook = buildingHandbookFor(id);
      expect(markdown).toContain(`### ${handbook.label} \`${id}\``);
      expect(markdown).toContain(`\`${spec.assetId}\``);
      expect(markdown).toContain(`\`${spec.blenderObjectPrefix}\``);
      expect(markdown).toContain(handbook.clarity.battlefieldRole);
      expect(markdown).toContain(handbook.clarity.placementRule);
      expect(markdown).toContain(handbook.clarity.instantRead);
      expect(markdown).toContain(handbook.clarity.riskTell);
    }
  });

  it("gives every building a battlefield presentation overlay contract", () => {
    const expectedKinds = {
      core_hub: ["construction-network"],
      rectifier: ["unload-pad"],
      power_array: ["power-field"],
      barracks_pod: ["production-exit", "rally-line"],
      assembly_dock: ["production-exit", "rally-line"],
      watch_spire: ["command-vision"],
      tech_foundry: ["tech-unlock"],
      relay_pylon: ["construction-network", "relay-link"],
      cutoff_tower: ["weapon-range"],
      flak_tower: ["weapon-range"],
      missile_tower: ["weapon-range"],
    };

    for (const id of buildingCatalogOrder) {
      const entity = building(id, id === "barracks_pod" || id === "assembly_dock" ? { rally: { x: 18, z: 16 } } : {});
      const profiles = buildingOverlayProfiles(makeSnapshot([building("core_hub", { id: 99 }), entity]), entity);
      expect(profiles.length).toBeGreaterThan(0);
      expect(profiles.map((profile) => profile.kind)).toEqual(expect.arrayContaining(expectedKinds[id]));
      for (const profile of profiles) {
        expect(profile.label.length).toBeGreaterThan(1);
      }
    }
  });

  it("marks power-sensitive facilities when the player is in low power", () => {
    const tower = building("cutoff_tower");
    const profiles = buildingOverlayProfiles(makeSnapshot([tower], 720), tower);

    expect(profiles.map((profile) => profile.kind)).toContain("low-power-warning");
  });

  it("derives construction progress and recent lifecycle feedback from authoritative snapshot fields", () => {
    const site = building("power_array", {
      kind: "construction",
      completed: false,
      hp: Math.floor(definitions.power_array.hp * 0.35),
      queue: [
        {
          id: "power_array",
          kind: "building",
          paidCost: definitions.power_array.cost,
          totalTicks: 600,
          remainingTicks: 300,
          progressMilli: 500,
        },
      ],
    });
    const built = building("power_array", { id: 2 });
    const snapshot = makeSnapshot([site, built], 1000, [
      { tick: 8, ordinal: 1, kind: "buildingComplete", resultCode: "OK", sourceId: 2 },
      { tick: 9, ordinal: 2, kind: "damage", resultCode: "OK", targetId: 2, value: 40 },
    ]);

    expect(deriveBuildingStateProfile(snapshot, site)).toMatchObject({
      stateLabel: "施工中",
      progressRatio: expect.closeTo(0.5008, 3),
      healthState: "damaged",
    });
    expect(deriveBuildingStateProfile(snapshot, built)?.statusTags).toEqual(expect.arrayContaining(["刚刚完工", "刚受攻击"]));
  });
});

function building(defId: (typeof buildingCatalogOrder)[number], overrides: Partial<Entity> = {}): Entity {
  return {
    id: overrides.id ?? 1,
    defId,
    kind: "building",
    playerId: 1,
    x: overrides.x ?? 12,
    z: overrides.z ?? 24,
    hp: definitions[defId].hp,
    completed: true,
    order: { kind: "idle" },
    queue: [],
    ...overrides,
  };
}

function makeSnapshot(entities: Entity[], powerEfficiency = 1000, recentEvents: PlayerViewSnapshot["recentEvents"] = []): PlayerViewSnapshot {
  return {
    tick: 10,
    playerId: 1,
    resources: 3600,
    powerSupply: 30,
    powerDemand: powerEfficiency < 1000 ? 60 : 18,
    powerEfficiency,
    upgrades: {},
    result: "running",
    visibleCells: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1),
    exploredCells: new Uint8Array(MAP_SIZE * MAP_SIZE).fill(1),
    entities,
    recentEvents,
    diagnostics: emptyDiagnostics(),
  };
}

function emptyDiagnostics(): DiagnosticsSnapshot {
  return {
    entityCount: 0,
    unitCount: 0,
    buildingCount: 0,
    resourceNodeCount: 0,
    pathRequests: 0,
    pathSearches: 0,
    pathCacheHits: 0,
    pathCacheSize: 0,
    pathFailures: 0,
    maxPathLength: 0,
    trafficMaxBlockedTicks: 0,
    trafficDetourSegments: 0,
    trafficYieldRequests: 0,
    trafficBlockedUnits: 0,
    trafficMaxBlockedUnits: 0,
    commandsAccepted: 0,
    commandsExecuted: 0,
    longestStepMs: 0,
    lastStepMs: 0,
    aiDecisions: [],
  };
}
