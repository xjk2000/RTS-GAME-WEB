import { describe, expect, it } from "vitest";
import { minimapPositionPercent, selectedMinimapCommandLines } from "../src/client/minimapReadability";
import { definitions } from "../src/simulation/content";
import type { Entity, PlayerViewSnapshot } from "../src/simulation/types";

describe("minimap readability", () => {
  it("projects selected movement targets into minimap command lines", () => {
    const skiff = makeUnit(1, "line_skiff", {
      x: 12,
      z: 20,
      order: { kind: "attackMove", target: { x: 60, z: 64 }, path: [], cursor: 0 },
    });
    const idle = makeUnit(2, "anchor_squad");

    const lines = selectedMinimapCommandLines(makeSnapshot([skiff, idle]), [skiff.id, idle.id]);

    expect(lines).toEqual([{ id: 1, kind: "attackMove", from: { x: 12, z: 20 }, to: { x: 60, z: 64 } }]);
    expect(minimapPositionPercent(lines[0].to)).toEqual({ left: "62.5%", top: "66.66666666666666%" });
  });

  it("prioritizes current detour segment over the long-term command target", () => {
    const skiff = makeUnit(1, "line_skiff", {
      x: 12,
      z: 20,
      movement: { mode: "detour", from: { x: 12, z: 20 }, to: { x: 13, z: 21 }, progressMilli: 100, durationTicks: 4 },
      order: { kind: "move", target: { x: 60, z: 64 }, path: [], cursor: 0 },
    });

    expect(selectedMinimapCommandLines(makeSnapshot([skiff]), [skiff.id])).toEqual([{ id: 1, kind: "detour", from: { x: 12, z: 20 }, to: { x: 13, z: 21 } }]);
  });
});

function makeUnit(id: number, defId: Entity["defId"], overrides: Partial<Entity> = {}): Entity {
  return {
    id,
    defId,
    kind: "unit",
    playerId: 1,
    x: 20,
    z: 20,
    hp: defId === "silt_vein" ? 1 : definitions[defId].hp,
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
