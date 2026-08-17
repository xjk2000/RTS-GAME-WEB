import { describe, expect, it } from "vitest";
import { deriveMatchGuidance } from "../src/client/matchGuidance";
import { definitions } from "../src/simulation/content";
import type { DefinitionId, Entity, PlayerViewSnapshot } from "../src/simulation/types";

describe("match guidance", () => {
  it("starts by asking for a rectifier when the skirmish opens with only a core", () => {
    const snapshot = makeSnapshot([building(1, "core_hub"), enemyBuilding(30, "core_hub"), resource(9)]);

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.current).toMatchObject({
      id: "build_rectifier",
      status: "current",
      progress: `${3600}/${definitions.rectifier.cost} 相壤`,
    });
    expect(guidance.steps.find((step) => step.id === "secure_core")).toMatchObject({ status: "done" });
    expect(guidance.focus.blueprintIds).toEqual(["rectifier"]);
    expect(guidance.focus.entityIds).toEqual([1]);
    expect(guidance.focus.actionHint).toContain("整流站");
  });

  it("continues with a harvest objective after the rectifier is online", () => {
    const snapshot = makeSnapshot([building(1, "core_hub"), building(2, "rectifier"), unit(3, "silt_harvester"), unit(4, "anchor_squad"), resource(9)]);

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.current).toMatchObject({
      id: "assign_harvest",
      status: "current",
      progress: "1 台采析机待命",
    });
    expect(guidance.steps.find((step) => step.id === "secure_core")).toMatchObject({ status: "done" });
    expect(guidance.focus.entityIds).toEqual(expect.arrayContaining([3, 9]));
    expect(guidance.focus.actionHint).toContain("采析机");
  });

  it("advances through construction queues without requiring completed buildings first", () => {
    const harvester = unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } });
    const powerSite = construction(5, "power_array");
    const snapshot = makeSnapshot([building(1, "core_hub"), building(2, "rectifier"), harvester, unit(4, "anchor_squad"), powerSite]);

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.steps.find((step) => step.id === "build_power")).toMatchObject({
      status: "done",
      progress: "施工中",
    });
    expect(guidance.current).toMatchObject({ id: "build_barracks", status: "current" });
    expect(guidance.focus.blueprintIds).toEqual(["barracks_pod"]);
    expect(guidance.focus.entityIds).toEqual([1]);
  });

  it("returns to strike-group production after the graybox factory is online", () => {
    const snapshot = makeSnapshot([
      building(1, "core_hub"),
      building(2, "rectifier"),
      unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } }),
      building(4, "power_array"),
      building(5, "barracks_pod"),
      unit(6, "anchor_squad"),
      unit(7, "anchor_squad"),
      building(8, "assembly_dock"),
      unit(10, "line_skiff"),
    ]);

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.current).toMatchObject({
      id: "field_strike_group",
      status: "current",
      progress: "3/4 作战单位",
    });
    expect(guidance.focus.productionIds).toEqual(["mantle_tank", "line_skiff", "anchor_squad"]);
    expect(guidance.focus.entityIds).toEqual(expect.arrayContaining([6, 7, 10]));
    expect(guidance.focus.actionHint).toContain("兵工厂");
  });

  it("keeps strike-group production focused on the graybox unit chain even if advanced tech exists", () => {
    const queuedPermitSnapshot = makeSnapshot([
      building(1, "core_hub"),
      building(2, "rectifier"),
      unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } }),
      building(4, "power_array"),
      building(5, "barracks_pod"),
      unit(6, "anchor_squad"),
      unit(7, "anchor_squad"),
      building(12, "watch_spire"),
      building(13, "tech_foundry"),
      building(8, "assembly_dock", {
        queue: [
          {
            id: "reinforced_permit",
            kind: "upgrade",
            remainingTicks: 900,
            totalTicks: 900,
            paidCost: 900,
            progressMilli: 0,
          },
        ],
      }),
      unit(10, "line_skiff"),
    ]);
    const researchedSnapshot = makeSnapshot(
      [
        building(1, "core_hub"),
        building(2, "rectifier"),
        unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } }),
        building(4, "power_array"),
        building(5, "barracks_pod"),
        unit(6, "anchor_squad"),
        unit(7, "anchor_squad"),
        building(12, "watch_spire"),
        building(13, "tech_foundry"),
        building(8, "assembly_dock"),
        unit(10, "line_skiff"),
      ],
      { upgrades: { reinforced_permit: true } },
    );

    const queuedGuidance = deriveMatchGuidance(queuedPermitSnapshot);
    const researchedGuidance = deriveMatchGuidance(researchedSnapshot);

    expect(queuedGuidance.current).toMatchObject({ id: "field_strike_group", status: "current" });
    expect(queuedGuidance.focus.productionIds).toEqual(["mantle_tank", "line_skiff", "anchor_squad"]);
    expect(researchedGuidance.current).toMatchObject({ id: "field_strike_group", status: "current" });
    expect(researchedGuidance.focus.productionIds).toEqual(["mantle_tank", "line_skiff", "anchor_squad"]);
  });

  it("prioritizes restoring power before adding more production pressure", () => {
    const snapshot = makeSnapshot(
      [
        building(1, "core_hub"),
        building(2, "rectifier"),
        unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } }),
        building(4, "power_array"),
        building(5, "barracks_pod"),
        unit(6, "anchor_squad"),
        unit(7, "anchor_squad"),
        building(8, "assembly_dock"),
      ],
      { powerSupply: 65, powerDemand: 84, powerEfficiency: 773 },
    );

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.current).toMatchObject({
      id: "restore_power",
      status: "current",
      progress: "效率 77% · 65/84",
    });
    expect(guidance.phase).toMatchObject({
      id: "economy",
      label: "低电恢复",
    });
    expect(guidance.focus.blueprintIds).toEqual(["power_array"]);
    expect(guidance.focus.entityIds).toEqual(expect.arrayContaining([1, 4]));
    expect(guidance.focus.actionHint).toContain("发电阵列");
  });

  it("switches to end-of-match review when the result is no longer running", () => {
    const guidance = deriveMatchGuidance(makeSnapshot([], { result: "player1" }));

    expect(guidance).toMatchObject({
      headline: "胜利：敌方主控已失效",
      completedCount: 10,
      totalCount: 10,
    });
    expect(guidance.current).toMatchObject({ progress: "对局结束" });
    expect(guidance.focus).toMatchObject({
      entityIds: [],
      blueprintIds: [],
      productionIds: [],
      upgradeIds: [],
    });
    expect(guidance.focus.actionHint).toContain("重开");
  });

  it("focuses own strike units and the enemy core for the attack objective", () => {
    const snapshot = makeSnapshot(
      [
        building(1, "core_hub"),
        building(2, "rectifier"),
        unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } }),
        building(4, "power_array"),
        building(5, "barracks_pod"),
        unit(6, "anchor_squad"),
        unit(7, "anchor_squad"),
        building(8, "assembly_dock"),
        building(12, "watch_spire"),
        building(13, "tech_foundry"),
        unit(10, "line_skiff"),
        unit(11, "line_skiff"),
        enemyBuilding(30, "core_hub"),
      ],
      { upgrades: { reinforced_permit: true } },
    );

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.current).toMatchObject({ id: "destroy_enemy_core", status: "current" });
    expect(guidance.focus.entityIds).toEqual(expect.arrayContaining([6, 7, 10, 11, 30]));
    expect(guidance.focus.actionHint).toContain("攻击移动");
  });

  it("keeps the final attack objective active until the match actually ends", () => {
    const snapshot = makeSnapshot(
      [
        building(1, "core_hub"),
        building(2, "rectifier"),
        unit(3, "silt_harvester", { order: { kind: "gather", targetId: 9, phase: "to_node", timer: 0 } }),
        building(4, "power_array"),
        building(5, "barracks_pod"),
        unit(6, "anchor_squad"),
        unit(7, "anchor_squad"),
        building(8, "assembly_dock"),
        building(12, "watch_spire"),
        building(13, "tech_foundry"),
        unit(10, "line_skiff"),
        unit(11, "line_skiff"),
        enemyBuilding(30, "core_hub", { hp: definitions.core_hub.hp / 2 }),
      ],
      { upgrades: { reinforced_permit: true } },
    );

    const guidance = deriveMatchGuidance(snapshot);

    expect(guidance.current).toMatchObject({ id: "destroy_enemy_core", status: "current" });
    expect(guidance.completedCount).toBeLessThan(guidance.totalCount);
    expect(guidance.focus.entityIds).toEqual(expect.arrayContaining([6, 7, 10, 11, 30]));
    expect(guidance.current?.progress).toBe("敌方核心 HP 50%");
  });
});

function unit(id: number, defId: DefinitionId, overrides: Partial<Entity> = {}): Entity {
  return entity(id, defId, "unit", true, overrides);
}

function building(id: number, defId: DefinitionId, overrides: Partial<Entity> = {}): Entity {
  return entity(id, defId, "building", true, overrides);
}

function enemyBuilding(id: number, defId: DefinitionId, overrides: Partial<Entity> = {}): Entity {
  return entity(id, defId, "building", true, { playerId: 2, ...overrides });
}

function construction(id: number, defId: DefinitionId): Entity {
  return entity(id, defId, "construction", false, {
    hp: Math.floor(definitions[defId].hp * 0.35),
    queue: [
      {
        id: defId,
        kind: "building",
        remainingTicks: definitions[defId].buildTicks,
        totalTicks: definitions[defId].buildTicks,
        paidCost: definitions[defId].cost,
        progressMilli: 0,
      },
    ],
  });
}

function resource(id: number): Entity {
  return {
    id,
    defId: "silt_vein",
    kind: "resource",
    playerId: 0,
    x: 12,
    z: 30,
    hp: 999999,
    completed: true,
    resources: 12000,
    order: { kind: "idle" },
    queue: [],
  };
}

function entity(id: number, defId: DefinitionId, kind: Entity["kind"], completed: boolean, overrides: Partial<Entity> = {}): Entity {
  return {
    id,
    defId,
    kind,
    playerId: 1,
    x: 20 + id,
    z: 20,
    hp: definitions[defId].hp,
    completed,
    order: { kind: "idle" },
    queue: [],
    ...overrides,
  };
}

function makeSnapshot(entities: Entity[], overrides: Partial<PlayerViewSnapshot> = {}): PlayerViewSnapshot {
  return {
    tick: 100,
    playerId: 1,
    resources: 3600,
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
      buildingCount: entities.filter((entity) => entity.kind === "building" || entity.kind === "construction").length,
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
    },
    ...overrides,
  };
}
