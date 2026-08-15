import { describe, expect, it } from "vitest";
import {
  audioCuesForEvents,
  audioCuesForSnapshotState,
  normalizeAudioSettings,
  type AudioCue,
} from "../src/client/audioFeedback";
import type { Entity, PlayerViewSnapshot, SimEvent } from "../src/simulation/types";

describe("audio feedback cue mapping", () => {
  it("normalizes volume and accessibility feedback settings", () => {
    expect(normalizeAudioSettings({ masterVolume: 2, alertVolume: -1, reducedFlash: true, cameraShake: false })).toMatchObject({
      enabled: true,
      masterVolume: 1,
      alertVolume: 0,
      reducedFlash: true,
      cameraShake: false,
    });
  });

  it("maps authoritative events to non-authoritative audio cues", () => {
    const snapshot = makeSnapshot([
      makeEntity(11, 1, "barracks_pod", "building"),
      makeEntity(22, 1, "anchor_squad", "unit"),
      makeEntity(33, 2, "line_skiff", "unit"),
    ]);
    const cues = audioCuesForEvents(snapshot, [
      event(10, 1, "buildingComplete", "OK", 11),
      event(11, 1, "enqueueProduction", "INSUFFICIENT_RESOURCES", 11),
      event(12, 1, "weaponFire", "OK", 33, 22),
      event(13, 1, "weaponFire", "OK", 22, 33),
    ]);

    expect(cueKinds(cues)).toEqual(["commandReject", "underAttack", "buildingComplete", "weaponOwn"]);
  });

  it("emits state transition alerts for low power and result changes", () => {
    expect(cueKinds(audioCuesForSnapshotState(makeSnapshot([], { powerDemand: 14, powerSupply: 8 }), "running", false).cues)).toEqual(["lowPower"]);
    expect(cueKinds(audioCuesForSnapshotState(makeSnapshot([], { result: "player1" }), "running", false).cues)).toEqual(["victory"]);
    expect(cueKinds(audioCuesForSnapshotState(makeSnapshot([], { result: "player2" }), "running", false).cues)).toEqual(["defeat"]);
  });
});

function cueKinds(cues: AudioCue[]) {
  return cues.map((cue) => cue.kind);
}

function event(tick: number, ordinal: number, kind: string, resultCode: SimEvent["resultCode"], sourceId?: number, targetId?: number): SimEvent {
  return { tick, ordinal, kind, resultCode, sourceId, targetId };
}

function makeEntity(id: number, playerId: 1 | 2, defId: Entity["defId"], kind: Entity["kind"]): Entity {
  return {
    id,
    playerId,
    defId,
    kind,
    x: 10,
    z: 10,
    hp: 100,
    completed: true,
    order: { kind: "idle" },
    queue: [],
  };
}

function makeSnapshot(entities: Entity[], overrides: Partial<PlayerViewSnapshot> = {}): PlayerViewSnapshot {
  return {
    tick: 20,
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
    diagnostics: {
      entityCount: entities.length,
      unitCount: entities.filter((entity) => entity.kind === "unit").length,
      buildingCount: entities.filter((entity) => entity.kind === "building").length,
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
