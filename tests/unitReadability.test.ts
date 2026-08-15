import { describe, expect, it } from "vitest";
import { deriveUnitReadability, selectedUnitReadability } from "../src/client/unitReadability";
import { definitions } from "../src/simulation/content";
import type { DefinitionId, Entity, PlayerViewSnapshot } from "../src/simulation/types";

describe("unit tactical readability", () => {
  it("summarizes selected unit role, task, armor, range and risk without simulation writes", () => {
    const skiff = makeUnit(1, "line_skiff", {
      hp: Math.floor(definitions.line_skiff.hp * 0.4),
      order: { kind: "attackMove", target: { x: 42, z: 39 }, path: [], cursor: 0 },
    });
    const snapshot = makeSnapshot([skiff]);

    const profile = deriveUnitReadability(snapshot, skiff);

    expect(profile).toMatchObject({
      entityId: skiff.id,
      label: "巡线艇",
      role: "高速侦察压制",
      armor: "轻型护甲",
      range: "5",
      speed: "高速",
      task: "攻击移动 42,39",
      riskLevel: "damaged",
      target: { x: 42, z: 39 },
    });
  });

  it("resolves attack and gather targets into readable labels and target positions", () => {
    const bulwark = makeUnit(1, "bulwark_car", {
      order: { kind: "attack", targetId: 8 },
    });
    const enemyTower = makeUnit(8, "anchor_squad", { playerId: 2, x: 55, z: 56 });
    const harvester = makeUnit(2, "silt_harvester", {
      order: { kind: "gather", targetId: 9, phase: "to_refinery", timer: 0 },
    });
    const node: Entity = {
      id: 9,
      defId: "silt_vein",
      kind: "resource",
      playerId: 0,
      x: 12,
      z: 30,
      hp: 1,
      completed: true,
      resources: 4000,
      order: { kind: "idle" },
      queue: [],
    };
    const snapshot = makeSnapshot([bulwark, enemyTower, harvester, node]);

    expect(deriveUnitReadability(snapshot, bulwark)).toMatchObject({
      task: "攻击 锚枪班",
      targetEntityId: 8,
      target: { x: 55, z: 56 },
    });
    expect(deriveUnitReadability(snapshot, harvester)).toMatchObject({
      role: "资源采集",
      task: "返航卸载",
      range: "无武器",
      targetEntityId: 9,
      target: { x: 12, z: 30 },
    });
  });

  it("marks movement orders that are paced by a mixed formation", () => {
    const skiff = makeUnit(1, "line_skiff", {
      order: { kind: "move", target: { x: 35, z: 20 }, path: [], cursor: 0, paceTicksPerCell: definitions.mantle_tank.speedTicksPerCell },
    });
    const snapshot = makeSnapshot([skiff]);

    const profile = deriveUnitReadability(snapshot, skiff);

    expect(profile).toMatchObject({
      task: "移动 35,20",
      speed: "高速",
      formationPace: "跟随最慢单位",
    });
    expect(profile?.tags).toContain("编队配速");
  });

  it("shows readable navigation state for blocked and detouring units", () => {
    const blocker = makeUnit(8, "mantle_tank");
    const skiff = makeUnit(1, "line_skiff", {
      order: { kind: "move", target: { x: 35, z: 20 }, path: [], cursor: 0 },
      navigation: { blockedTicks: 5, detourCooldownTicks: 0, blockedBy: blocker.id },
    });
    const detouring = makeUnit(2, "anchor_squad", {
      movement: { mode: "detour", from: { x: 20, z: 21 }, to: { x: 21, z: 21 }, progressMilli: 250, durationTicks: 6 },
      order: { kind: "move", target: { x: 24, z: 21 }, path: [], cursor: 0 },
    });
    const reserving = makeUnit(3, "line_skiff", {
      order: { kind: "move", target: { x: 30, z: 20 }, path: [], cursor: 0 },
      navigation: { blockedTicks: 2, detourCooldownTicks: 0, blockedBy: blocker.id, blockedReason: "reservation" },
    });
    const snapshot = makeSnapshot([skiff, detouring, reserving, blocker]);

    expect(deriveUnitReadability(snapshot, skiff)).toMatchObject({ navigation: "等待友军让路" });
    expect(deriveUnitReadability(snapshot, skiff)?.tags).toContain("等待友军让路");
    expect(deriveUnitReadability(snapshot, detouring)).toMatchObject({ navigation: "临时绕行" });
    expect(deriveUnitReadability(snapshot, reserving)).toMatchObject({ navigation: "等待通行权" });
    expect(deriveUnitReadability(snapshot, reserving)?.tags).toContain("等待通行权");
  });

  it("filters buildings and resource nodes out of selected unit profiles", () => {
    const squad = makeUnit(1, "anchor_squad", { hp: Math.floor(definitions.anchor_squad.hp * 0.2) });
    const hub: Entity = {
      id: 3,
      defId: "core_hub",
      kind: "building",
      playerId: 1,
      x: 10,
      z: 10,
      hp: definitions.core_hub.hp,
      completed: true,
      order: { kind: "idle" },
      queue: [],
    };
    const snapshot = makeSnapshot([squad, hub]);

    const profiles = selectedUnitReadability(snapshot, [squad.id, hub.id]);

    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ label: "锚枪班", riskLevel: "critical" });
  });
});

function makeUnit(id: number, defId: DefinitionId, overrides: Partial<Entity> = {}): Entity {
  return {
    id,
    defId,
    kind: "unit",
    playerId: 1,
    x: 20,
    z: 20,
    hp: definitions[defId].hp,
    completed: true,
    order: { kind: "idle" },
    queue: [],
    ...overrides,
  };
}

function makeSnapshot(entities: Entity[]): PlayerViewSnapshot {
  return {
    tick: 100,
    playerId: 1,
    resources: 1000,
    powerSupply: 30,
    powerDemand: 12,
    powerEfficiency: 1000,
    upgrades: {},
    result: "running",
    visibleCells: new Uint8Array(),
    exploredCells: new Uint8Array(),
    entities,
    recentEvents: [],
    diagnostics: {
      entityCount: entities.length,
      unitCount: entities.filter((entity) => entity.kind === "unit").length,
      buildingCount: entities.filter((entity) => entity.kind === "building").length,
      resourceNodeCount: entities.filter((entity) => entity.kind === "resource").length,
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
    },
  };
}
