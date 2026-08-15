import { describe, expect, it } from "vitest";
import { alertPositionPercent, deriveTacticalAlerts, edgeIndicatorLabel, tacticalResponseHint } from "../src/client/tacticalAlerts";
import type { Entity, PlayerViewSnapshot, SimEvent } from "../src/simulation/types";

describe("tactical alert projection", () => {
  it("projects own damaged entities into minimap and edge alerts", () => {
    const snapshot = makeSnapshot(
      [
        makeEntity(1, 1, "core_hub", "building", 12, 24),
        makeEntity(2, 1, "anchor_squad", "unit", 16, 70),
        makeEntity(3, 2, "line_skiff", "unit", 75, 72),
      ],
      {
        tick: 80,
        recentEvents: [
          event(78, 1, "weaponFire", "OK", 3, 2),
          event(79, 2, "damage", "OK", undefined, 2),
        ],
      },
    );

    const alerts = deriveTacticalAlerts(snapshot);

    expect(alerts[0]).toMatchObject({ kind: "underAttack", label: "单位受击", x: 16, z: 70 });
    expect(alertPositionPercent(alerts[0])).toEqual({ left: "16.666666666666664%", top: "72.91666666666666%" });
    expect(edgeIndicatorLabel(alerts[0])).toBe("西南 · 单位受击");
  });

  it("ignores enemy damage and adds low-power and match-result alerts", () => {
    const snapshot = makeSnapshot(
      [
        makeEntity(1, 1, "core_hub", "building", 12, 24),
        makeEntity(3, 2, "line_skiff", "unit", 75, 72),
      ],
      {
        powerSupply: 0,
        powerDemand: 12,
        result: "player2",
        recentEvents: [event(78, 1, "damage", "OK", undefined, 3)],
      },
    );

    const alerts = deriveTacticalAlerts(snapshot);

    expect(alerts.map((alert) => alert.kind)).toEqual(["lowPower", "defeat"]);
    expect(alerts[0]).toMatchObject({ label: "低电力", x: 12, z: 24 });
    expect(tacticalResponseHint(alerts[0])).toContain("补发电阵列");
  });

  it("carries target metadata and response hints for own building attacks", () => {
    const snapshot = makeSnapshot(
      [
        makeEntity(1, 1, "core_hub", "building", 12, 24),
        makeEntity(2, 1, "power_array", "building", 18, 22),
        makeEntity(3, 2, "line_skiff", "unit", 75, 72),
      ],
      {
        tick: 90,
        recentEvents: [event(89, 1, "damage", "OK", undefined, 2)],
      },
    );

    const alert = deriveTacticalAlerts(snapshot)[0];

    expect(alert).toMatchObject({
      kind: "underAttack",
      label: "建筑受击",
      targetId: 2,
      targetKind: "building",
      targetDefId: "power_array",
      x: 18,
      z: 22,
    });
    expect(tacticalResponseHint(alert)).toContain("定位受击建筑");
  });

  it("turns recent enemy attack-wave decisions into a base-defense warning", () => {
    const snapshot = makeSnapshot(
      [
        makeEntity(1, 1, "core_hub", "building", 12, 24),
        makeEntity(3, 2, "line_skiff", "unit", 75, 72),
      ],
      {
        tick: 120,
        diagnostics: makeDiagnostics([
          {
            tick: 100,
            playerId: 2,
            reason: "attack_threshold_met",
            action: "attack_wave_7",
            resourceBalance: 560,
            knownArmyValue: 2200,
          },
        ]),
      },
    );

    const alert = deriveTacticalAlerts(snapshot)[0];

    expect(alert).toMatchObject({
      kind: "enemyWave",
      label: "敌袭集结 · 7队",
      targetId: 1,
      x: 12,
      z: 24,
    });
    expect(tacticalResponseHint(alert)).toContain("集结防守单位");
  });
});

function event(tick: number, ordinal: number, kind: string, resultCode: SimEvent["resultCode"], sourceId?: number, targetId?: number): SimEvent {
  return { tick, ordinal, kind, resultCode, sourceId, targetId };
}

function makeEntity(id: number, playerId: 1 | 2, defId: Entity["defId"], kind: Entity["kind"], x: number, z: number): Entity {
  return {
    id,
    playerId,
    defId,
    kind,
    x,
    z,
    hp: 100,
    completed: true,
    order: { kind: "idle" },
    queue: [],
  };
}

function makeSnapshot(entities: Entity[], overrides: Partial<PlayerViewSnapshot> = {}): PlayerViewSnapshot {
  return {
    tick: 80,
    playerId: 1,
    resources: 1000,
    powerSupply: 20,
    powerDemand: 10,
    powerEfficiency: 1000,
    upgrades: {},
    result: "running",
    visibleCells: new Uint8Array(),
    exploredCells: new Uint8Array(),
    entities,
    recentEvents: [],
    diagnostics: makeDiagnostics(),
    ...overrides,
  };
}

function makeDiagnostics(aiDecisions: PlayerViewSnapshot["diagnostics"]["aiDecisions"] = []): PlayerViewSnapshot["diagnostics"] {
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
    aiDecisions,
  };
}
