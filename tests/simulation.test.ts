import { describe, expect, it } from "vitest";
import { audioCuesForEvents, audioCuesForSnapshotState } from "../src/client/audioFeedback";
import { deriveTacticalAlerts } from "../src/client/tacticalAlerts";
import { definitions } from "../src/simulation/content";
import { createAlertPreviewSimulation } from "../src/simulation/scenarios/alertPreviewScenario";
import { buildingGalleryOrder, createBuildingGallerySimulation } from "../src/simulation/scenarios/buildingGalleryScenario";
import { hashWorld } from "../src/simulation/hash";
import { createCombatPreviewSimulation } from "../src/simulation/scenarios/combatPreviewScenario";
import { createProductionPreviewSimulation } from "../src/simulation/scenarios/productionPreviewScenario";
import { createUnitReadabilityPreviewSimulation } from "../src/simulation/scenarios/unitReadabilityPreviewScenario";
import { createSimulation, qaSpawnCompletedUnit, runCommandReplay } from "../src/simulation/world";

function entityByDef(sim: ReturnType<typeof createSimulation>, defId: string, playerId = 1) {
  const entity = [...sim.world.entities.values()].find((item) => item.defId === defId && item.playerId === playerId);
  if (!entity) throw new Error(`Missing ${defId} for player ${playerId}`);
  return entity;
}

describe("RTS simulation vertical slice", () => {
  it("keeps deterministic hashes for identical command streams", () => {
    const run = () => {
      const sim = createSimulation(42);
      const squad = entityByDef(sim, "anchor_squad");
      const skiff = entityByDef(sim, "line_skiff");
      sim.enqueue(1, { kind: "move", entityIds: [squad.id, skiff.id], target: { x: 42, z: 42 } });
      sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 13, z: 24 } });
      sim.step(500);
      return hashWorld(sim.world);
    };

    expect(run()).toBe(run());
  });

  it("exports and replays command logs with checkpoint hashes", () => {
    const sim = createSimulation(2026);
    const squad = entityByDef(sim, "anchor_squad");
    const skiff = entityByDef(sim, "line_skiff");
    sim.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: 34, z: 28 } });
    sim.enqueue(1, { kind: "attackMove", entityIds: [skiff.id], target: { x: 48, z: 48 } });
    sim.step(240);

    const replay = sim.exportReplay();
    const replayed = runCommandReplay(replay);

    expect(hashWorld(replayed.world)).toBe(replay.finalHash);
    expect(replayed.world.tick).toBe(replay.finalTick);
    expect(replay.checkpoints.length).toBeGreaterThan(0);
  });

  it("records diagnostics without changing authoritative hashes", () => {
    const sim = createSimulation(3030);
    const squad = entityByDef(sim, "anchor_squad");
    const beforeSnapshotHash = hashWorld(sim.world);
    sim.snapshot(1);
    expect(hashWorld(sim.world)).toBe(beforeSnapshotHash);

    sim.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: 45, z: 45 } });
    sim.step(120);
    const snapshot = sim.snapshot(1);

    expect(snapshot.diagnostics.pathRequests).toBeGreaterThan(0);
    expect(snapshot.diagnostics.maxPathLength).toBeGreaterThan(0);
    expect(snapshot.diagnostics.commandsAccepted).toBe(1);
    expect(snapshot.diagnostics.commandsExecuted).toBe(1);
    expect(snapshot.diagnostics.longestStepMs).toBeGreaterThanOrEqual(0);
  });

  it("records AI decisions with locating fields", () => {
    const sim = createSimulation(4040);
    sim.step(80);
    const decisions = sim.snapshot(1).diagnostics.aiDecisions;

    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions[0]).toMatchObject({
      tick: expect.any(Number),
      playerId: 2,
      reason: expect.any(String),
      action: expect.any(String),
      resourceBalance: expect.any(Number),
      knownArmyValue: expect.any(Number),
    });
  });

  it("emits sourced weapon fire events for presentation effects", () => {
    const sim = createSimulation(5050);
    const skiff = entityByDef(sim, "line_skiff");
    const target = qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: skiff.x + 3, z: skiff.z });

    sim.step();
    const fire = sim.world.events.find((event) => event.kind === "weaponFire" && event.sourceId === skiff.id && event.targetId === target.id);

    expect(fire).toMatchObject({
      resultCode: "OK",
      sourceId: skiff.id,
      targetId: target.id,
      value: expect.any(Number),
    });
    expect(sim.snapshot(1).recentEvents).toContainEqual(fire);
  });

  it("keeps combat preview emitting recent weapon fire after browser warm-up", () => {
    const sim = createCombatPreviewSimulation();
    sim.step(220);
    const recentFire = sim
      .snapshot(1)
      .recentEvents.filter((event) => event.kind === "weaponFire" && sim.world.tick - event.tick <= 30);

    expect(recentFire.length).toBeGreaterThan(0);
    expect(recentFire.at(-1)).toMatchObject({
      resultCode: "OK",
      message: expect.any(String),
    });
  });

  it("prepares production preview with unit producers but without heavy unlock", () => {
    const sim = createProductionPreviewSimulation();
    const snapshot = sim.snapshot(1);

    expect(snapshot.entities.some((entity) => entity.playerId === 1 && entity.defId === "barracks_pod" && entity.completed)).toBe(true);
    expect(snapshot.entities.some((entity) => entity.playerId === 1 && entity.defId === "assembly_dock" && entity.completed)).toBe(true);
    expect(snapshot.upgrades.reinforced_permit).toBeUndefined();
    expect(snapshot.resources).toBeGreaterThanOrEqual(900);
  });

  it("prepares building gallery preview with every frozen building visible and completed", () => {
    const sim = createBuildingGallerySimulation();
    const snapshot = sim.snapshot(1);
    const ownBuildings = snapshot.entities.filter((entity) => entity.playerId === 1 && entity.kind === "building");

    expect(snapshot.result).toBe("running");
    expect(snapshot.diagnostics.commandsAccepted).toBe(0);
    expect(snapshot.diagnostics.commandsExecuted).toBe(0);
    expect(ownBuildings.map((entity) => entity.defId).sort()).toEqual([...buildingGalleryOrder].sort());

    for (const id of buildingGalleryOrder) {
      const building = ownBuildings.find((entity) => entity.defId === id);
      expect(building).toMatchObject({
        defId: id,
        completed: true,
        playerId: 1,
      });
    }
  });

  it("prepares alert preview with visible own-building damage alerts", () => {
    const sim = createAlertPreviewSimulation();
    sim.step(40);
    const snapshot = sim.snapshot(1);

    expect(deriveTacticalAlerts(snapshot).some((alert) => alert.kind === "underAttack" && alert.targetKind === "building")).toBe(true);
  });

  it("prepares unit readability preview with a damaged commanded skiff", () => {
    const sim = createUnitReadabilityPreviewSimulation();
    const skiff = entityByDef(sim, "line_skiff");

    expect(skiff.order).toMatchObject({ kind: "attackMove", target: { x: 42, z: 39 } });
    expect(skiff.hp).toBeLessThan(definitions.line_skiff.hp * 0.5);
  });

  it("routes procedural audio cues from non-authoritative snapshots", () => {
    const sim = createSimulation(6060);
    const initial = sim.snapshot(1);
    const rejected = audioCuesForEvents(initial, [
      { tick: 1, ordinal: 1, kind: "placeBuilding", resultCode: "INSUFFICIENT_RESOURCES" },
    ]);

    expect(rejected).toContainEqual({ kind: "commandReject", priority: "high" });

    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 13, z: 24 } });
    sim.step(definitions.power_array.buildTicks + 2);
    const builtSnapshot = sim.snapshot(1);

    expect(audioCuesForEvents(builtSnapshot, builtSnapshot.recentEvents).some((cue) => cue.kind === "buildingComplete")).toBe(true);

    const skiff = entityByDef(sim, "line_skiff");
    qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: skiff.x + 3, z: skiff.z });
    sim.step(30);
    const combatSnapshot = sim.snapshot(1);

    expect(audioCuesForEvents(combatSnapshot, combatSnapshot.recentEvents).some((cue) => cue.kind === "underAttack" || cue.kind === "weaponOwn")).toBe(true);
    expect(audioCuesForSnapshotState({ ...initial, powerSupply: 0, powerDemand: 4 }, "running", false).cues).toContainEqual({
      kind: "lowPower",
      priority: "high",
    });
    expect(audioCuesForSnapshotState({ ...initial, result: "player1" }, "running", false).cues).toContainEqual({
      kind: "victory",
      priority: "high",
    });
  });

  it("reports the first divergent replay checkpoint", () => {
    const sim = createSimulation(2027);
    const squad = entityByDef(sim, "anchor_squad");
    sim.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: 34, z: 28 } });
    sim.step(120);
    const replay = sim.exportReplay();
    replay.checkpoints[0] = { ...replay.checkpoints[0], hash: "badc0de0" };

    expect(() => runCommandReplay(replay)).toThrow(/Replay diverged at tick/);
  });

  it("charges resources and completes a valid building order", () => {
    const sim = createSimulation(7);
    const before = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 13, z: 24 } });
    sim.step();
    expect(sim.world.players[1].resources).toBe(before - definitions.power_array.cost);

    sim.step(definitions.power_array.buildTicks + 2);
    const built = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "power_array" && entity.completed);
    expect(built).toBeDefined();
    expect(sim.world.players[1].powerSupply).toBeGreaterThan(30);
  });

  it("refunds active construction and production cancellation deterministically", () => {
    const sim = createSimulation(77);
    const startingResources = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 13, z: 24 } });
    sim.step(50);
    const site = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "power_array" && entity.kind === "construction");
    if (!site) throw new Error("Missing construction site");

    sim.enqueue(1, { kind: "cancelConstruction", siteId: site.id });
    sim.step();
    expect(sim.world.entities.get(site.id)).toBeUndefined();
    expect(sim.world.players[1].resources).toBeGreaterThan(startingResources - definitions.power_array.cost);
    expect(sim.world.players[1].resources).toBeLessThan(startingResources);

    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "barracks_pod", at: { x: 13, z: 24 } });
    sim.step(definitions.barracks_pod.buildTicks + 2);
    const barracks = entityByDef(sim, "barracks_pod");
    const beforeProduction = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId: "anchor_squad" });
    sim.step(20);
    sim.enqueue(1, { kind: "cancelProduction", producerId: barracks.id });
    sim.step();
    expect(barracks.queue).toHaveLength(0);
    expect(sim.world.players[1].resources).toBeGreaterThan(beforeProduction - definitions.anchor_squad.cost);
  });

  it("slows production progress when power is short", () => {
    const fullPower = createSimulation(10);
    fullPower.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 10, z: 16 } });
    fullPower.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "barracks_pod", at: { x: 13, z: 24 } });
    fullPower.step(definitions.barracks_pod.buildTicks + definitions.power_array.buildTicks + 10);
    const poweredBarracks = entityByDef(fullPower, "barracks_pod");
    fullPower.enqueue(1, { kind: "enqueueProduction", producerId: poweredBarracks.id, unitId: "anchor_squad" });
    fullPower.step(101);

    const lowPower = createSimulation(11);
    lowPower.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "barracks_pod", at: { x: 13, z: 24 } });
    lowPower.step(definitions.barracks_pod.buildTicks + 2);
    lowPower.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "assembly_dock", at: { x: 8, z: 18 } });
    lowPower.step(definitions.assembly_dock.buildTicks + 2);
    expect(entityByDef(lowPower, "assembly_dock").completed).toBe(true);
    const weakBarracks = entityByDef(lowPower, "barracks_pod");
    expect(lowPower.world.players[1].powerEfficiency).toBeLessThan(1000);
    lowPower.enqueue(1, { kind: "enqueueProduction", producerId: weakBarracks.id, unitId: "anchor_squad" });
    lowPower.step(101);

    expect(weakBarracks.queue[0].remainingTicks).toBeGreaterThan(poweredBarracks.queue[0].remainingTicks);
  });

  it("uses rally points for newly produced units", () => {
    const sim = createSimulation(88);
    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "barracks_pod", at: { x: 13, z: 24 } });
    sim.step(definitions.barracks_pod.buildTicks + 2);
    const barracks = entityByDef(sim, "barracks_pod");
    sim.enqueue(1, { kind: "setRallyPoint", producerId: barracks.id, target: { x: 30, z: 20 } });
    sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId: "anchor_squad" });
    sim.step(definitions.anchor_squad.buildTicks + 4);
    const produced = [...sim.world.entities.values()]
      .filter((entity) => entity.playerId === 1 && entity.defId === "anchor_squad")
      .sort((a, b) => b.id - a.id)[0];

    expect(produced.order.kind).toBe("move");
    expect(produced.order.kind === "move" ? produced.order.target : undefined).toEqual({ x: 30, z: 20 });
  });

  it("harvesters can gather and unload resources", () => {
    const sim = createSimulation(99);
    const harvester = entityByDef(sim, "silt_harvester");
    const node = [...sim.world.entities.values()].find((entity) => entity.kind === "resource" && entity.x === 11 && entity.z === 30);
    if (!node) throw new Error("Missing starter resource node");

    const before = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "gather", entityIds: [harvester.id], targetId: node.id });
    sim.step(900);
    expect(sim.world.players[1].resources).toBeGreaterThan(before);
    expect(node.resources).toBeLessThan(12000);
  });

  it("keeps explored fog memory after units move away", () => {
    const sim = createSimulation(123);
    const squad = entityByDef(sim, "anchor_squad");
    const firstSnapshot = sim.snapshot(1);
    const initiallyExplored = firstSnapshot.exploredCells.reduce((sum, value) => sum + value, 0);

    sim.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: 45, z: 45 } });
    sim.step(500);
    const laterSnapshot = sim.snapshot(1);
    const laterExplored = laterSnapshot.exploredCells.reduce((sum, value) => sum + value, 0);

    expect(laterExplored).toBeGreaterThan(initiallyExplored);
    expect(firstSnapshot.visibleCells.some((value, index) => value === 1 && laterSnapshot.exploredCells[index] === 1)).toBe(true);
  });

  it("resolves surrender as a clear victory", () => {
    const sim = createSimulation(1);
    sim.enqueue(2, { kind: "surrender", playerId: 2 });
    sim.step();
    expect(sim.world.result).toBe("player1");
  });
});
