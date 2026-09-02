import { describe, expect, it } from "vitest";
import { audioCuesForEvents, audioCuesForSnapshotState } from "../src/client/audioFeedback";
import { deriveTacticalAlerts } from "../src/client/tacticalAlerts";
import { definitions } from "../src/simulation/content";
import { aiDifficultySettings } from "../src/simulation/aiDifficulty";
import { technologies } from "../src/simulation/technology";
import { createAlertPreviewSimulation } from "../src/simulation/scenarios/alertPreviewScenario";
import { buildingGalleryOrder, createBuildingGallerySimulation } from "../src/simulation/scenarios/buildingGalleryScenario";
import { hashWorld } from "../src/simulation/hash";
import { createCombatPreviewSimulation } from "../src/simulation/scenarios/combatPreviewScenario";
import { createProductionPreviewSimulation } from "../src/simulation/scenarios/productionPreviewScenario";
import { createPressurePreviewSimulation } from "../src/simulation/scenarios/pressurePreviewScenario";
import { createUnitReadabilityPreviewSimulation } from "../src/simulation/scenarios/unitReadabilityPreviewScenario";
import { createVictoryPreviewSimulation } from "../src/simulation/scenarios/victoryPreviewScenario";
import { mapVariantForSeed } from "../src/simulation/map";
import { MAP_SIZE, type MatchModeId } from "../src/simulation/types";
import { createSimulation, qaSpawnCompletedBuilding, qaSpawnCompletedUnit, runCommandReplay } from "../src/simulation/world";

function entityByDef(sim: ReturnType<typeof createSimulation>, defId: string, playerId = 1) {
  const entity = [...sim.world.entities.values()].find((item) => item.defId === defId && item.playerId === playerId);
  if (!entity) throw new Error(`Missing ${defId} for player ${playerId}`);
  return entity;
}

function roundedCell(entity: { x: number; z: number }) {
  return `${Math.round(entity.x)},${Math.round(entity.z)}`;
}

function footprintCellKeys(entity: { id: number; defId: string; x: number; z: number }) {
  const footprint = Math.max(1, Math.floor(definitions[entity.defId as keyof typeof definitions]?.footprint ?? 1));
  const x0 = Math.round(entity.x - Math.floor(footprint / 2));
  const z0 = Math.round(entity.z - Math.floor(footprint / 2));
  const cells: string[] = [];
  for (let z = z0; z < z0 + footprint; z += 1) {
    for (let x = x0; x < x0 + footprint; x += 1) {
      cells.push(`${x},${z}`);
    }
  }
  return cells;
}

function expectNoFootprintOverlap(entities: Array<{ id: number; defId: string; x: number; z: number }>) {
  const occupied = new Map<string, number>();
  for (const entity of entities) {
    for (const cell of footprintCellKeys(entity)) {
      expect(occupied.get(cell), `${entity.defId}#${entity.id} overlaps ${occupied.get(cell)} at ${cell}`).toBeUndefined();
      occupied.set(cell, entity.id);
    }
  }
}

function angleDelta(a: number, b: number) {
  let delta = ((a - b + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return Math.abs(delta);
}

function readyBuilding(sim: ReturnType<typeof createSimulation>, buildingId: keyof typeof definitions, playerId = 1 as const) {
  sim.enqueue(playerId, { kind: "enqueueBuilding", playerId, buildingId });
  sim.step(definitions[buildingId].buildTicks + 2);
}

function buildAndPlace(sim: ReturnType<typeof createSimulation>, buildingId: keyof typeof definitions, at: { x: number; z: number }, playerId = 1 as const) {
  readyBuilding(sim, buildingId, playerId);
  sim.enqueue(playerId, { kind: "placeBuilding", playerId, buildingId, at });
  sim.step();
}

function stepUntil<T>(sim: ReturnType<typeof createSimulation>, read: () => T | undefined, maxTicks = 5000) {
  for (let tick = 0; tick < maxTicks; tick += 1) {
    const value = read();
    if (value) return value;
    sim.step();
  }
  return read();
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

  it("can randomize player and AI starts while keeping them diagonal and replayable", () => {
    const observedStarts = new Set<string>();
    for (let seed = 1; seed <= 24; seed += 1) {
      const sim = createSimulation(seed, { randomizeStarts: true, startingBase: "coreOnly" });
      const playerCore = entityByDef(sim, "core_hub", 1);
      const aiCore = entityByDef(sim, "core_hub", 2);
      observedStarts.add(roundedCell(playerCore));

      expect(Math.round(playerCore.x + aiCore.x)).toBe(MAP_SIZE - 1);
      expect(Math.round(playerCore.z + aiCore.z)).toBe(MAP_SIZE - 1);
    }

    const sim = createSimulation(17, { randomizeStarts: true, startingBase: "coreOnly" });
    sim.step(80);
    const replay = sim.exportReplay();

    expect(observedStarts.size).toBeGreaterThan(1);
    expect(replay.randomizeStarts).toBe(true);
    expect(replay.startingBase).toBe("coreOnly");
    expect(hashWorld(runCommandReplay(replay).world)).toBe(replay.finalHash);
  });

  it("keeps map layouts deterministic while supporting alternate resource patterns", () => {
    const first = createSimulation(2222, { randomizeStarts: true, startingBase: "coreOnly", mapVariant: "four_passes" });
    const second = createSimulation(2222, { randomizeStarts: true, startingBase: "coreOnly", mapVariant: "four_passes" });

    expect(first.world.map.id).toBe("four_passes");
    expect(first.world.map.cells).toEqual(second.world.map.cells);
    expect(first.world.map.resourceSpawns).toHaveLength(8);
    expect(first.world.map.starts[1].x + first.world.map.starts[2].x).toBe(MAP_SIZE - 1);
    expect(first.world.map.starts[1].z + first.world.map.starts[2].z).toBe(MAP_SIZE - 1);
    expect(first.snapshot(1).mapId).toBe("four_passes");

    first.step(80);
    const replay = first.exportReplay();
    expect(replay.mapVariant).toBe("four_passes");
    expect(hashWorld(runCommandReplay(replay).world)).toBe(replay.finalHash);
  });

  it("selects more than one reproducible map layout from match seeds", () => {
    const ids = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => mapVariantForSeed(seed)));
    expect(ids.size).toBeGreaterThan(1);
  });

  it("opens the supported PVE team modes with distinct player colors", () => {
    const modes: Array<[MatchModeId, number, number]> = [
      ["1v1", 2, 2],
      ["1v2", 3, 2],
      ["1v3", 4, 2],
      ["1v4", 5, 2],
      ["1v1v1", 3, 3],
      ["1v2v1", 4, 3],
    ];

    for (const [mode, playerCount, teamCount] of modes) {
      const sim = createSimulation(4242, { matchMode: mode, randomizeStarts: true, startingBase: "coreOnly" });
      const players = sim.snapshot(1).players ?? [];
      expect(sim.world.activePlayerIds).toHaveLength(playerCount);
      expect(new Set(players.map((player) => player.teamId)).size).toBe(teamCount);
      expect(new Set(players.map((player) => player.colorId)).size).toBe(playerCount);
      expect(players.filter((player) => player.isAi)).toHaveLength(playerCount - 1);
      expect(sim.world.activePlayerIds.every((playerId) => sim.world.map.starts[playerId])).toBe(true);

      sim.step(40);
      const replay = sim.exportReplay();
      expect(replay.matchMode).toBe(mode);
      expect(hashWorld(runCommandReplay(replay).world)).toBe(replay.finalHash);
    }
  });

  it("opens core-only skirmishes with no prebuilt refinery, harvester, or army", () => {
    const sim = createSimulation(20260816, { randomizeStarts: true, startingBase: "coreOnly" });
    const playerEntities = [...sim.world.entities.values()].filter((entity) => entity.playerId === 1);
    const aiEntities = [...sim.world.entities.values()].filter((entity) => entity.playerId === 2);

    expect(playerEntities.map((entity) => entity.defId)).toEqual(["core_hub"]);
    expect(aiEntities.map((entity) => entity.defId)).toEqual(["core_hub"]);
    expect([...sim.world.entities.values()].filter((entity) => entity.kind === "resource").length).toBeGreaterThan(0);
  });

  it("applies the selected AI difficulty to resources, cadence, and replays", () => {
    const easy = createSimulation(9090, { startingBase: "coreOnly", aiDifficulty: "easy" });
    const normal = createSimulation(9090, { startingBase: "coreOnly", aiDifficulty: "normal" });
    const hard = createSimulation(9090, { startingBase: "coreOnly", aiDifficulty: "hard" });

    expect(easy.world.aiDifficulty).toBe("easy");
    expect(easy.world.players[2].resources).toBe(aiDifficultySettings.easy.startingResources);
    expect(normal.world.players[2].resources).toBe(aiDifficultySettings.normal.startingResources);
    expect(hard.world.players[2].resources).toBe(aiDifficultySettings.hard.startingResources);
    expect(hashWorld(easy.world)).not.toBe(hashWorld(normal.world));

    easy.step(aiDifficultySettings.normal.decisionIntervalTicks);
    normal.step(aiDifficultySettings.normal.decisionIntervalTicks);
    expect(easy.snapshot(1).diagnostics.aiDecisions).toHaveLength(0);
    expect(normal.snapshot(1).diagnostics.aiDecisions.length).toBeGreaterThan(0);

    const replay = hard.exportReplay();
    expect(replay.aiDifficulty).toBe("hard");
    expect(hashWorld(runCommandReplay(replay).world)).toBe(replay.finalHash);
  });

  it("keeps standard AI opening economy, build speed, and army equal to the player", () => {
    const sim = createSimulation(9091, { randomizeStarts: true, startingBase: "coreOnly", aiDifficulty: "normal", startingArmySize: 4 });
    const playerUnits = [...sim.world.entities.values()].filter((entity) => entity.playerId === 1 && entity.kind === "unit");
    const aiUnits = [...sim.world.entities.values()].filter((entity) => entity.playerId === 2 && entity.kind === "unit");

    expect(sim.world.players[1].resources).toBe(3600);
    expect(sim.world.players[2].resources).toBe(3600);
    expect(playerUnits.map((entity) => entity.defId)).toEqual(["vector_team", "anchor_squad", "line_skiff", "vector_team"]);
    expect(aiUnits.map((entity) => entity.defId)).toEqual(playerUnits.map((entity) => entity.defId));

    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "relay_pylon" });
    sim.enqueue(2, { kind: "enqueueBuilding", playerId: 2, buildingId: "relay_pylon" });
    sim.step(10);
    expect(sim.world.players[1].buildingQueue[0]?.remainingTicks).toBe(sim.world.players[2].buildingQueue[0]?.remainingTicks);
    expect(sim.world.players[1].buildingQueue[0]?.progressMilli).toBe(sim.world.players[2].buildingQueue[0]?.progressMilli);
    expect(sim.exportReplay().startingArmySize).toBe(4);
  });

  it("reserves military dog production for hard AI", () => {
    const easy = createSimulation(9092, { startingBase: "coreOnly", aiDifficulty: "easy" });
    const normal = createSimulation(9092, { startingBase: "coreOnly", aiDifficulty: "normal" });
    const hard = createSimulation(9092, { startingBase: "coreOnly", aiDifficulty: "hard" });

    easy.step(2600);
    normal.step(2600);
    hard.step(2600);

    expect(easy.snapshot(1).diagnostics.aiDecisions.some((decision) => decision.action === "produce_military_dog")).toBe(false);
    expect(normal.snapshot(1).diagnostics.aiDecisions.some((decision) => decision.action === "produce_military_dog")).toBe(false);
    expect(hard.snapshot(1).diagnostics.aiDecisions.some((decision) => decision.action === "produce_military_dog")).toBe(true);
  });

  it("adapts AI infantry production to enemy armor and air threats", () => {
    const armorResponse = createSimulation(9093, { startingBase: "coreOnly", aiDifficulty: "normal" });
    const armorBarracks = qaSpawnCompletedBuilding(armorResponse.world, 2, "barracks_pod", { x: 70, z: 70 });
    qaSpawnCompletedBuilding(armorResponse.world, 2, "watch_spire", { x: 66, z: 70 });
    qaSpawnCompletedBuilding(armorResponse.world, 2, "rectifier", { x: 70, z: 64 });
    qaSpawnCompletedUnit(armorResponse.world, 2, "silt_harvester", { x: 68, z: 64 });
    qaSpawnCompletedUnit(armorResponse.world, 1, "mantle_tank", { x: 58, z: 70 });
    armorResponse.world.players[2].resources = 10000;
    armorResponse.step(20);
    expect(armorBarracks.queue[0]?.id).toBe("magnetic_soldier");

    const airResponse = createSimulation(9094, { startingBase: "coreOnly", aiDifficulty: "normal" });
    const airBarracks = qaSpawnCompletedBuilding(airResponse.world, 2, "barracks_pod", { x: 70, z: 70 });
    qaSpawnCompletedBuilding(airResponse.world, 2, "watch_spire", { x: 66, z: 70 });
    qaSpawnCompletedBuilding(airResponse.world, 2, "rectifier", { x: 70, z: 64 });
    qaSpawnCompletedUnit(airResponse.world, 2, "silt_harvester", { x: 68, z: 64 });
    qaSpawnCompletedUnit(airResponse.world, 1, "sky_lancer", { x: 58, z: 70 });
    airResponse.world.players[2].resources = 10000;
    airResponse.step(20);
    expect(airBarracks.queue[0]?.id).toBe("missile_trooper");
  });

  it("uses remembered enemy intel without seeing units through fog", () => {
    const setupAirResponse = (seed: number, enemyAt: { x: number; z: number }) => {
      const sim = createSimulation(seed, { startingBase: "coreOnly", aiDifficulty: "normal" });
      const barracks = qaSpawnCompletedBuilding(sim.world, 2, "barracks_pod", { x: 70, z: 70 });
      qaSpawnCompletedBuilding(sim.world, 2, "watch_spire", { x: 66, z: 70 });
      qaSpawnCompletedBuilding(sim.world, 2, "rectifier", { x: 70, z: 64 });
      qaSpawnCompletedUnit(sim.world, 2, "silt_harvester", { x: 68, z: 64 });
      const plane = qaSpawnCompletedUnit(sim.world, 1, "sky_lancer", enemyAt);
      sim.world.players[2].resources = 10000;
      return { sim, barracks, plane };
    };

    const hidden = setupAirResponse(9095, { x: 35, z: 35 });
    hidden.sim.step(20);
    expect(hidden.barracks.queue[0]?.id).toBe("magnetic_soldier");

    const remembered = setupAirResponse(9096, { x: 58, z: 70 });
    remembered.sim.step(20);
    expect(remembered.barracks.queue[0]?.id).toBe("missile_trooper");
    remembered.barracks.queue.length = 0;
    remembered.plane.x = 35;
    remembered.plane.z = 35;
    remembered.sim.step(20);
    expect(remembered.barracks.queue[0]?.id).toBe("missile_trooper");
  });

  it("lets the AI bootstrap a core-only economy before expanding production", () => {
    const sim = createSimulation(20260820, { randomizeStarts: true, startingBase: "coreOnly" });

    sim.step(1000);

    const aiEntities = [...sim.world.entities.values()].filter((entity) => entity.playerId === 2);
    expect(aiEntities.some((entity) => entity.defId === "rectifier" && entity.completed)).toBe(true);
    expect(aiEntities.some((entity) => entity.defId === "silt_harvester" && entity.completed)).toBe(true);
    expect(sim.snapshot(1).diagnostics.aiDecisions.some((decision) => decision.action === "place_rectifier_first")).toBe(true);

    sim.step(2600);

    const expandedAiEntities = [...sim.world.entities.values()].filter((entity) => entity.playerId === 2);
    expect(expandedAiEntities.some((entity) => entity.defId === "barracks_pod" && entity.completed)).toBe(true);
    expect(expandedAiEntities.some((entity) => entity.defId === "assembly_dock" && entity.completed)).toBe(true);
    expect(
      expandedAiEntities.some((entity) => entity.defId === "vector_team" || entity.defId === "anchor_squad" || entity.defId === "line_skiff"),
    ).toBe(true);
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

  it("advances movement as continuous authoritative motion", () => {
    const sim = createSimulation(3131);
    const skiff = entityByDef(sim, "line_skiff");
    const start = { x: skiff.x, z: skiff.z };

    sim.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: skiff.x + 6, z: skiff.z } });
    sim.step();

    const moved = Math.hypot(skiff.x - start.x, skiff.z - start.z);
    expect(skiff.movement).toBeDefined();
    expect(skiff.movement?.progressMilli).toBeGreaterThan(0);
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(1);
    expect(skiff.bodyHeading).toEqual(expect.any(Number));
    expect(skiff.turretHeading).toEqual(expect.any(Number));
  });

  it("chains path segments without an idle tick between cells", () => {
    const sim = createSimulation(3137);
    const skiff = entityByDef(sim, "line_skiff");
    const speedTicks = definitions.line_skiff.speedTicksPerCell ?? 5;
    const start = { x: Math.round(skiff.x), z: Math.round(skiff.z) };

    sim.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: start.x + 2, z: start.z } });
    sim.step(speedTicks);

    expect({ x: skiff.x, z: skiff.z }).toEqual({ x: start.x + 1, z: start.z });
    expect(skiff.order.kind).toBe("move");
    expect(skiff.order.kind === "move" ? skiff.order.cursor : undefined).toBe(1);
    expect(skiff.movement).toMatchObject({
      mode: "path",
      from: { x: start.x + 1, z: start.z },
      to: { x: start.x + 2, z: start.z },
      progressMilli: 0,
      durationTicks: speedTicks,
    });

    sim.step();

    expect(skiff.movement?.progressMilli).toBeGreaterThan(0);
    expect(skiff.x).toBeGreaterThan(start.x + 1);
    expect(skiff.x).toBeLessThan(start.x + 2);
  });

  it("paces mixed formation moves to the slowest selected unit without slowing solo orders", () => {
    const formation = createSimulation(3138);
    formation.world.entities.clear();
    formation.world.events.length = 0;
    formation.world.nextEntityId = 1;
    qaSpawnCompletedBuilding(formation.world, 1, "core_hub", { x: 17, z: 18 });
    qaSpawnCompletedBuilding(formation.world, 2, "core_hub", { x: 79, z: 76 });
    const skiff = qaSpawnCompletedUnit(formation.world, 1, "line_skiff", { x: 32, z: 56 });
    const tank = qaSpawnCompletedUnit(formation.world, 1, "mantle_tank", { x: 35, z: 56 });
    const pace = definitions.mantle_tank.speedTicksPerCell ?? 9;

    formation.enqueue(1, { kind: "move", entityIds: [skiff.id, tank.id], target: { x: 44, z: 56 } });
    formation.step();

    expect(skiff.order.kind).toBe("move");
    expect(tank.order.kind).toBe("move");
    expect(skiff.order.kind === "move" ? skiff.order.paceTicksPerCell : undefined).toBe(pace);
    expect(tank.order.kind === "move" ? tank.order.paceTicksPerCell : undefined).toBe(pace);
    expect(skiff.movement?.durationTicks).toBe(pace);

    const solo = createSimulation(3139);
    const soloSkiff = entityByDef(solo, "line_skiff");
    const soloSpeed = definitions.line_skiff.speedTicksPerCell ?? 5;
    solo.enqueue(1, { kind: "move", entityIds: [soloSkiff.id], target: { x: soloSkiff.x + 2, z: soloSkiff.z } });
    solo.step();

    expect(soloSkiff.order.kind).toBe("move");
    expect(soloSkiff.order.kind === "move" ? soloSkiff.order.paceTicksPerCell : undefined).toBeUndefined();
    expect(soloSkiff.movement?.durationTicks).toBe(soloSpeed);
  });

  it("grants narrow-pass reservations to slower traffic before faster units with lower ids", () => {
    const run = () => {
      const sim = createSimulation(3140);
      sim.world.entities.clear();
      sim.world.events.length = 0;
      sim.world.nextEntityId = 1;
      qaSpawnCompletedBuilding(sim.world, 1, "core_hub", { x: 17, z: 18 });
      qaSpawnCompletedBuilding(sim.world, 2, "core_hub", { x: 79, z: 76 });
      const skiff = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 39, z: 40 });
      const anchor = qaSpawnCompletedUnit(sim.world, 1, "anchor_squad", { x: 40, z: 39 });

      expect(skiff.id).toBeLessThan(anchor.id);

      sim.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: 41, z: 40 } });
      sim.enqueue(1, { kind: "move", entityIds: [anchor.id], target: { x: 40, z: 41 } });
      sim.step();
      expectNoFootprintOverlap([skiff, anchor]);

      return {
        skiffMoving: Boolean(skiff.movement),
        skiffBlockedTicks: skiff.navigation?.blockedTicks ?? 0,
        skiffBlockedBy: skiff.navigation?.blockedBy,
        skiffBlockedReason: skiff.navigation?.blockedReason,
        anchorId: anchor.id,
        anchorMovement: anchor.movement
          ? {
              mode: anchor.movement.mode,
              from: anchor.movement.from,
              to: anchor.movement.to,
              durationTicks: anchor.movement.durationTicks,
            }
          : undefined,
        hash: hashWorld(sim.world),
        pathFailures: sim.snapshot(1).diagnostics.pathFailures,
      };
    };

    const first = run();
    const second = run();

    expect(first).toMatchObject({
      skiffMoving: false,
      skiffBlockedTicks: 1,
      skiffBlockedReason: "reservation",
      anchorMovement: {
        mode: "path",
        from: { x: 40, z: 39 },
        to: { x: 40, z: 40 },
        durationTicks: definitions.anchor_squad.speedTicksPerCell,
      },
      pathFailures: 0,
    });
    expect(first.skiffBlockedBy).toBe(first.anchorId);
    expect(second).toEqual(first);
  });

  it("turns fixed-front units toward movement and attack targets", () => {
    const moving = createSimulation(3132);
    const skiff = entityByDef(moving, "line_skiff");
    const eastHeading = -Math.PI / 2;
    const beforeMoveDelta = angleDelta(skiff.bodyHeading ?? 0, eastHeading);

    moving.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: skiff.x + 6, z: skiff.z } });
    moving.step(8);

    expect(angleDelta(skiff.bodyHeading ?? 0, eastHeading)).toBeLessThan(beforeMoveDelta);
    expect(skiff.turretHeading).toBe(skiff.bodyHeading);

    const attacking = createSimulation(3133);
    const bulwark = qaSpawnCompletedUnit(attacking.world, 1, "bulwark_car", { x: 42, z: 56 });
    const target = qaSpawnCompletedUnit(attacking.world, 2, "anchor_squad", { x: 48, z: 56 });
    const beforeAttackDelta = angleDelta(bulwark.bodyHeading ?? 0, eastHeading);

    attacking.enqueue(1, { kind: "attackEntity", entityIds: [bulwark.id], targetId: target.id });
    attacking.step(8);

    expect(angleDelta(bulwark.bodyHeading ?? 0, eastHeading)).toBeLessThan(beforeAttackDelta);
    expect(bulwark.turretHeading).toBe(bulwark.bodyHeading);
  });

  it("holds heavy fixed-front fire until the hull is aimed", () => {
    const sim = createSimulation(3134);
    const bulwark = qaSpawnCompletedUnit(sim.world, 1, "bulwark_car", { x: 42, z: 56 });
    const target = qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: 48, z: 56 });

    sim.enqueue(1, { kind: "attackEntity", entityIds: [bulwark.id], targetId: target.id });
    sim.step();

    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === bulwark.id)).toBe(false);
    expect(target.hp).toBe(definitions.anchor_squad.hp);

    sim.step(8);

    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === bulwark.id && event.targetId === target.id)).toBe(true);
    expect(target.hp).toBeLessThan(definitions.anchor_squad.hp);
    expect(angleDelta(bulwark.bodyHeading ?? 0, -Math.PI / 2)).toBeLessThan(0.18);
    expect(bulwark.turretHeading).toBe(bulwark.bodyHeading);
  });

  it("holds turreted tank fire until the turret is aimed", () => {
    const sim = createSimulation(3135);
    const tank = qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 42, z: 56 });
    const target = qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: 47, z: 56 });
    const startingBodyHeading = tank.bodyHeading;

    sim.enqueue(1, { kind: "attackEntity", entityIds: [tank.id], targetId: target.id });
    sim.step();

    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === tank.id)).toBe(false);
    expect(target.hp).toBe(definitions.anchor_squad.hp);
    expect(tank.bodyHeading).toBe(startingBodyHeading);

    sim.step(8);

    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === tank.id && event.targetId === target.id)).toBe(true);
    expect(target.hp).toBeLessThan(definitions.anchor_squad.hp);
    expect(angleDelta(tank.turretHeading ?? 0, -Math.PI / 2)).toBeLessThan(0.2);
  });

  it("uses the same aim gate for idle auto-acquired targets", () => {
    const sim = createSimulation(3136);
    const bulwark = qaSpawnCompletedUnit(sim.world, 1, "bulwark_car", { x: 42, z: 56 });
    const target = qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: 48, z: 56 });

    sim.step();

    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === bulwark.id)).toBe(false);
    expect(target.hp).toBe(definitions.anchor_squad.hp);

    sim.step(8);

    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === bulwark.id && event.targetId === target.id)).toBe(true);
    expect(target.hp).toBeLessThan(definitions.anchor_squad.hp);
  });

  it("sidesteps short-lived traffic blocks instead of hard-repathing every tick", () => {
    const sim = createSimulation(3232, { startingBase: "coreOnly" });
    const skiff = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 20, z: 23 });
    const start = { x: skiff.x, z: skiff.z };
    qaSpawnCompletedUnit(sim.world, 1, "military_dog", { x: Math.round(skiff.x) + 1, z: Math.round(skiff.z) });

    sim.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: skiff.x + 6, z: skiff.z } });
    let maxBlockedTicks = 0;
    let sawDetour = false;
    for (let tick = 0; tick < 12; tick += 1) {
      sim.step();
      maxBlockedTicks = Math.max(maxBlockedTicks, skiff.navigation?.blockedTicks ?? 0);
      sawDetour ||= skiff.movement?.mode === "detour" || sim.snapshot(1).diagnostics.trafficDetourSegments > 0;
    }

    expect(maxBlockedTicks).toBeGreaterThan(0);
    expect(sawDetour).toBe(true);
    expect(Math.hypot(skiff.x - start.x, skiff.z - start.z)).toBeGreaterThan(0.1);
    expect(skiff.order.kind).toBe("move");
    const diagnostics = sim.snapshot(1).diagnostics;
    expect(diagnostics.pathFailures).toBe(0);
    expect(diagnostics.trafficMaxBlockedTicks).toBeGreaterThan(0);
    expect(diagnostics.trafficDetourSegments).toBeGreaterThan(0);
  });

  it("waits for a moving friendly blocker instead of detouring around a clearing lane", () => {
    const run = () => {
      const sim = createSimulation(3233);
      const blocker = qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 42, z: 40 });
      const follower = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 40, z: 40 });

      sim.enqueue(1, { kind: "move", entityIds: [blocker.id], target: { x: 44, z: 40 } });
      sim.step();
      expect(blocker.movement).toBeDefined();

      sim.enqueue(1, { kind: "move", entityIds: [follower.id], target: { x: 43, z: 40 } });
      let sawEarlyDetour = false;
      for (let tick = 0; tick < 4; tick += 1) {
        sim.step();
        sawEarlyDetour ||= follower.movement?.mode === "detour";
      }

      const duringYield = {
        blockedBy: follower.navigation?.blockedBy,
        sawEarlyDetour,
        x: follower.x,
        z: follower.z,
      };

      sim.step(32);

      return {
        duringYield,
        finalX: follower.x,
        finalZ: follower.z,
        order: follower.order.kind,
        hash: hashWorld(sim.world),
        pathFailures: sim.snapshot(1).diagnostics.pathFailures,
      };
    };

    const first = run();
    const second = run();

    expect(first.duringYield).toMatchObject({
      blockedBy: expect.any(Number),
      sawEarlyDetour: false,
      x: 40,
      z: 40,
    });
    expect(first.finalX).toBeGreaterThan(40);
    expect(first.finalZ).toBe(40);
    expect(first.pathFailures).toBe(0);
    expect(second).toEqual(first);
  });

  it("keeps yielding behind a slow friendly blocker that is still clearing the lane", () => {
    const run = () => {
      const sim = createSimulation(32331);
      sim.world.entities.clear();
      sim.world.events.length = 0;
      sim.world.nextEntityId = 1;
      qaSpawnCompletedBuilding(sim.world, 1, "core_hub", { x: 17, z: 18 });
      qaSpawnCompletedBuilding(sim.world, 2, "core_hub", { x: 79, z: 76 });
      const blocker = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 42, z: 40 });
      const follower = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 41, z: 40 });

      sim.enqueue(1, { kind: "move", entityIds: [blocker.id], target: { x: 43, z: 40 } });
      sim.step();
      if (!blocker.movement) throw new Error("Expected blocker to start moving");
      blocker.movement.durationTicks = 36;

      sim.enqueue(1, { kind: "move", entityIds: [follower.id], target: { x: 42, z: 40 } });
      let sawDetour = false;
      let maxBlockedTicks = 0;
      for (let tick = 0; tick < 18; tick += 1) {
        sim.step();
        sawDetour ||= follower.movement?.mode === "detour";
        maxBlockedTicks = Math.max(maxBlockedTicks, follower.navigation?.blockedTicks ?? 0);
        expectNoFootprintOverlap([blocker, follower]);
      }

      return {
        blockerMoving: Boolean(blocker.movement),
        followerCell: roundedCell(follower),
        blockedBy: follower.navigation?.blockedBy,
        sawDetour,
        maxBlockedTicks,
        pathRequests: sim.snapshot(1).diagnostics.pathRequests,
        pathFailures: sim.snapshot(1).diagnostics.pathFailures,
        hash: hashWorld(sim.world),
      };
    };

    const first = run();
    const second = run();

    expect(first).toMatchObject({
      blockerMoving: true,
        followerCell: "41,40",
      blockedBy: expect.any(Number),
      sawDetour: false,
      pathRequests: 2,
      pathFailures: 0,
    });
    expect(first.maxBlockedTicks).toBeGreaterThan(8);
    expect(second).toEqual(first);
  });

  it("asks an idle friendly blocker to yield one safe cell without forcing a detour", () => {
    const run = () => {
      const sim = createSimulation(3234);
      const blocker = qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 41, z: 40 });
      const follower = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 40, z: 40 });

      sim.enqueue(1, { kind: "move", entityIds: [follower.id], target: { x: 44, z: 40 } });
      sim.step();

      const blockerYield = structuredClone(blocker.movement);
      const followerStart = structuredClone(follower.movement);
      expectNoFootprintOverlap([blocker, follower]);

      for (let tick = 0; tick < 48; tick += 1) {
        sim.step();
        expectNoFootprintOverlap([blocker, follower]);
      }
      const diagnostics = sim.snapshot(1).diagnostics;

      return {
        blockerYield,
        blockerOrder: blocker.order.kind,
        blockerFinal: roundedCell(blocker),
        followerStart,
        followerFinalX: follower.x,
        followerFinalZ: follower.z,
        diagnostics: {
          pathFailures: diagnostics.pathFailures,
          trafficMaxBlockedTicks: diagnostics.trafficMaxBlockedTicks,
          trafficDetourSegments: diagnostics.trafficDetourSegments,
          trafficYieldRequests: diagnostics.trafficYieldRequests,
          trafficBlockedUnits: diagnostics.trafficBlockedUnits,
          trafficMaxBlockedUnits: diagnostics.trafficMaxBlockedUnits,
        },
        hash: hashWorld(sim.world),
      };
    };

    const first = run();
    const second = run();

    expect(first.blockerYield).toMatchObject({
      mode: "detour",
      from: { x: 41, z: 40 },
    });
    expect(first.blockerYield?.progressMilli).toBeGreaterThanOrEqual(0);
    expect(first.blockerYield?.progressMilli).toBeLessThan(1000);
    expect(Math.hypot((first.blockerYield?.to.x ?? 41) - 41, (first.blockerYield?.to.z ?? 40) - 40)).toBeLessThanOrEqual(Math.SQRT2);
    expect(first.blockerOrder).toBe("idle");
    expect(first.blockerFinal).not.toBe("41,40");
    expect(first.followerStart).toBeUndefined();
    expect(first.followerFinalX).toBeGreaterThan(41);
    expect(first.followerFinalZ).toBe(40);
    expect(first.diagnostics).toMatchObject({
      pathFailures: 0,
      trafficBlockedUnits: 0,
    });
    expect(first.diagnostics.trafficMaxBlockedTicks).toBeGreaterThan(0);
    expect(first.diagnostics.trafficYieldRequests).toBeGreaterThanOrEqual(1);
    expect(first.diagnostics.trafficYieldRequests).toBeLessThanOrEqual(2);
    expect(first.diagnostics.trafficDetourSegments).toBeGreaterThanOrEqual(first.diagnostics.trafficYieldRequests);
    expect(first.diagnostics.trafficMaxBlockedUnits).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });

  it("does not push combat or harvesting blockers out of the lane", () => {
    const combat = createSimulation(3235);
    const combatBlocker = qaSpawnCompletedUnit(combat.world, 1, "vector_team", { x: 41, z: 40 });
    const combatTarget = qaSpawnCompletedUnit(combat.world, 2, "vector_team", { x: 41, z: 45 });
    const combatFollower = qaSpawnCompletedUnit(combat.world, 1, "line_skiff", { x: 40, z: 40 });
    combatBlocker.order = { kind: "attack", targetId: combatTarget.id };

    combat.enqueue(1, { kind: "move", entityIds: [combatFollower.id], target: { x: 44, z: 40 } });
    combat.step(5);

    expect(combatBlocker.order).toMatchObject({ kind: "attack", targetId: combatTarget.id });
    expect(combatBlocker.movement).toBeUndefined();
    expect(combat.snapshot(1).diagnostics.pathFailures).toBe(0);

    const harvest = createSimulation(3236);
    const harvester = qaSpawnCompletedUnit(harvest.world, 1, "silt_harvester", { x: 41, z: 40 });
    const node = [...harvest.world.entities.values()].find((entity) => entity.kind === "resource");
    if (!node) throw new Error("Missing resource node");
    const harvestFollower = qaSpawnCompletedUnit(harvest.world, 1, "line_skiff", { x: 39, z: 40 });
    harvester.order = { kind: "gather", targetId: node.id, phase: "harvesting", timer: 50 };

    harvest.enqueue(1, { kind: "move", entityIds: [harvestFollower.id], target: { x: 44, z: 40 } });
    harvest.step(5);

    expect(harvester.order).toMatchObject({ kind: "gather", targetId: node.id, phase: "harvesting" });
    expect(harvester.movement).toBeUndefined();
    expect(harvest.snapshot(1).diagnostics.pathFailures).toBe(0);
  });

  it("clears stale traffic state for stationary combat, harvesting, unloading, and idle units", () => {
    const sim = createSimulation(3238);
    const attacker = qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 42, z: 42 });
    const target = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 45, z: 42 });
    attacker.navigation = { blockedTicks: 7, detourCooldownTicks: 2, blockedBy: target.id, yieldUntilTick: sim.world.tick + 8 };
    attacker.order = { kind: "attack", targetId: target.id };

    sim.step();

    expect(attacker.order).toMatchObject({ kind: "attack", targetId: target.id });
    expect(attacker.navigation).toMatchObject({ blockedTicks: 0, detourCooldownTicks: 1 });
    expect(attacker.navigation?.blockedBy).toBeUndefined();
    expect(attacker.navigation?.yieldUntilTick).toBeUndefined();
    expect(sim.snapshot(1).diagnostics.trafficBlockedUnits).toBe(0);

    const harvest = createSimulation(3239);
    const harvester = qaSpawnCompletedUnit(harvest.world, 1, "silt_harvester", { x: 42, z: 42 });
    const node = [...harvest.world.entities.values()].find((entity) => entity.kind === "resource");
    if (!node) throw new Error("Missing resource node");
    harvester.navigation = { blockedTicks: 6, detourCooldownTicks: 3, blockedBy: node.id, yieldUntilTick: harvest.world.tick + 9 };
    harvester.order = { kind: "gather", targetId: node.id, phase: "harvesting", timer: 10 };

    harvest.step();

    expect(harvester.order).toMatchObject({ kind: "gather", targetId: node.id, phase: "harvesting" });
    expect(harvester.navigation).toMatchObject({ blockedTicks: 0, detourCooldownTicks: 2 });
    expect(harvester.navigation?.blockedBy).toBeUndefined();
    expect(harvester.navigation?.yieldUntilTick).toBeUndefined();
    expect(harvest.snapshot(1).diagnostics.trafficBlockedUnits).toBe(0);

    harvester.navigation = { blockedTicks: 5, detourCooldownTicks: 4, blockedBy: node.id, yieldUntilTick: harvest.world.tick + 9 };
    harvester.order = { kind: "gather", targetId: node.id, phase: "unloading", timer: 10 };

    harvest.step();

    expect(harvester.order).toMatchObject({ kind: "gather", targetId: node.id, phase: "unloading" });
    expect(harvester.navigation).toMatchObject({ blockedTicks: 0, detourCooldownTicks: 3 });
    expect(harvester.navigation?.blockedBy).toBeUndefined();
    expect(harvester.navigation?.yieldUntilTick).toBeUndefined();
    expect(harvest.snapshot(1).diagnostics.trafficBlockedUnits).toBe(0);

    const idle = createSimulation(3240);
    const skiff = qaSpawnCompletedUnit(idle.world, 1, "line_skiff", { x: 42, z: 42 });
    skiff.navigation = { blockedTicks: 4, detourCooldownTicks: 2, blockedBy: skiff.id + 1, yieldUntilTick: idle.world.tick + 7 };
    skiff.order = { kind: "idle" };

    idle.step();

    expect(skiff.order.kind).toBe("idle");
    expect(skiff.navigation).toMatchObject({ blockedTicks: 0, detourCooldownTicks: 1 });
    expect(skiff.navigation?.blockedBy).toBeUndefined();
    expect(skiff.navigation?.yieldUntilTick).toBeUndefined();
    expect(idle.snapshot(1).diagnostics.trafficBlockedUnits).toBe(0);
  });

  it("resolves head-on swaps deterministically without overlapping cells", () => {
    const run = () => {
      const sim = createSimulation(3333);
      const left = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 38, z: 38 });
      const right = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 39, z: 38 });
      const overlaps: string[] = [];
      let sawTrafficState = false;

      sim.enqueue(1, { kind: "move", entityIds: [left.id], target: { x: 39, z: 38 } });
      sim.enqueue(1, { kind: "move", entityIds: [right.id], target: { x: 38, z: 38 } });
      for (let tick = 0; tick < 160; tick += 1) {
        sim.step();
        if (roundedCell(left) === roundedCell(right)) overlaps.push(roundedCell(left));
        sawTrafficState ||= (left.navigation?.blockedTicks ?? 0) > 0 || (right.navigation?.blockedTicks ?? 0) > 0 || left.movement?.mode === "detour" || right.movement?.mode === "detour";
      }

      return {
        hash: hashWorld(sim.world),
        result: sim.world.result,
        leftCell: roundedCell(left),
        rightCell: roundedCell(right),
        overlaps,
        sawTrafficState,
        pathFailures: sim.snapshot(1).diagnostics.pathFailures,
      };
    };

    const first = run();
    const second = run();

    expect(first.overlaps).toHaveLength(0);
    expect(first.leftCell).not.toBe(first.rightCell);
    expect(first.sawTrafficState).toBe(true);
    expect(first.pathFailures).toBe(0);
    expect(second).toEqual(first);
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

  it("keeps AI and player unit damage equal for the same weapon", () => {
    const sim = createSimulation(5051, { startingBase: "coreOnly", aiDifficulty: "hard" });
    const playerAttacker = qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 40, z: 40 });
    const playerTarget = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 45, z: 40 });
    const aiAttacker = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 60, z: 60 });
    const aiTarget = qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 65, z: 60 });

    playerAttacker.bodyHeading = -Math.PI / 2;
    aiAttacker.bodyHeading = -Math.PI / 2;
    sim.enqueue(1, { kind: "attackEntity", entityIds: [playerAttacker.id], targetId: playerTarget.id });
    sim.enqueue(2, { kind: "attackEntity", entityIds: [aiAttacker.id], targetId: aiTarget.id });
    sim.step();

    const playerFire = sim.world.events.find((event) => event.kind === "weaponFire" && event.sourceId === playerAttacker.id);
    const aiFire = sim.world.events.find((event) => event.kind === "weaponFire" && event.sourceId === aiAttacker.id);
    expect(playerFire?.value).toBeGreaterThan(0);
    expect(aiFire?.value).toBe(playerFire?.value);
  });

  it("automatically joins nearby combat units on both sides of an engagement", () => {
    const sim = createSimulation(5052, { startingBase: "coreOnly" });
    const attacker = qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 40, z: 40 });
    const defender = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 45, z: 40 });
    const nearbyAlly = qaSpawnCompletedUnit(sim.world, 1, "military_dog", { x: 42, z: 40 });
    const nearbyDefender = qaSpawnCompletedUnit(sim.world, 2, "military_dog", { x: 47, z: 40 });
    const distantAlly = qaSpawnCompletedUnit(sim.world, 1, "military_dog", { x: 60, z: 60 });

    attacker.bodyHeading = -Math.PI / 2;
    sim.enqueue(1, { kind: "attackEntity", entityIds: [attacker.id], targetId: defender.id });
    sim.step();

    expect(nearbyAlly.order).toMatchObject({ kind: "attack", targetId: defender.id });
    expect(nearbyDefender.order).toMatchObject({ kind: "attack", targetId: attacker.id });
    expect(distantAlly.order).toMatchObject({ kind: "idle" });
    expect(sim.world.events.some((event) => event.kind === "combatSupport" && event.sourceId === nearbyAlly.id)).toBe(true);
    expect(sim.world.events.some((event) => event.kind === "combatSupport" && event.sourceId === nearbyDefender.id)).toBe(true);
  });

  it("resumes the original attack-move destination after killing an intercept target", () => {
    const sim = createSimulation(5150);
    const skiff = entityByDef(sim, "line_skiff");
    const originalTarget = { x: 45, z: 45 };
    const target = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: skiff.x + 3, z: skiff.z });
    target.hp = 1;
    const startDistance = Math.hypot(skiff.x - originalTarget.x, skiff.z - originalTarget.z);

    sim.enqueue(1, { kind: "attackMove", entityIds: [skiff.id], target: originalTarget });
    sim.step(2);

    expect(sim.world.entities.has(target.id)).toBe(false);
    expect(sim.world.events.some((event) => event.kind === "death" && event.sourceId === target.id)).toBe(true);
    expect(skiff.order).toMatchObject({ kind: "attackMove", target: originalTarget });

    sim.step(12);
    expect(Math.hypot(skiff.x - originalTarget.x, skiff.z - originalTarget.z)).toBeLessThan(startDistance);
  });

  it("resumes attack-move when the temporary attack target disappears", () => {
    const sim = createSimulation(5151);
    const skiff = entityByDef(sim, "line_skiff");
    const originalTarget = { x: 45, z: 45 };
    const target = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: skiff.x + 3, z: skiff.z });
    target.hp = 999;

    sim.enqueue(1, { kind: "attackMove", entityIds: [skiff.id], target: originalTarget });
    sim.step();
    expect(skiff.order).toMatchObject({ kind: "attack", targetId: target.id });

    sim.world.entities.delete(target.id);
    sim.step();

    expect(skiff.order).toMatchObject({ kind: "attackMove", target: originalTarget });
    expect(sim.snapshot(1).diagnostics.pathFailures).toBe(0);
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

  it("prepares pressure preview with a visible incoming enemy-wave warning", () => {
    const sim = createPressurePreviewSimulation();
    const snapshot = sim.snapshot(1);

    expect(snapshot.diagnostics.aiDecisions.some((decision) => decision.action.startsWith("attack_wave_"))).toBe(true);
    expect(deriveTacticalAlerts(snapshot).some((alert) => alert.kind === "enemyWave" && alert.label.includes("敌袭集结"))).toBe(true);
  });

  it("prepares unit readability preview with a damaged commanded skiff", () => {
    const sim = createUnitReadabilityPreviewSimulation();
    const skiff = entityByDef(sim, "line_skiff");

    expect(skiff.order).toMatchObject({ kind: "attackMove", target: { x: 42, z: 39 } });
    expect(skiff.hp).toBeLessThan(definitions.line_skiff.hp * 0.5);
  });

  it("prepares victory preview as a real core-destruction win", () => {
    const sim = createVictoryPreviewSimulation();

    sim.step(80);

    expect(sim.world.result).toBe("player1");
    expect([...sim.world.entities.values()].some((entity) => entity.playerId === 2 && entity.defId === "core_hub")).toBe(false);
    expect(sim.world.events.some((event) => event.kind === "death" && event.message === "core_hub")).toBe(true);
  });

  it("routes procedural audio cues from non-authoritative snapshots", () => {
    const sim = createSimulation(6060);
    const initial = sim.snapshot(1);
    const rejected = audioCuesForEvents(initial, [
      { tick: 1, ordinal: 1, kind: "placeBuilding", resultCode: "INSUFFICIENT_RESOURCES" },
    ]);

    expect(rejected).toContainEqual({ kind: "commandReject", priority: "high" });

    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "power_array" });
    sim.step(definitions.power_array.buildTicks + 2);
    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 13, z: 24 } });
    sim.step();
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
    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "power_array" });
    sim.step();
    expect(sim.world.players[1].resources).toBe(before - definitions.power_array.cost);
    expect(sim.world.players[1].buildingQueue[0]).toMatchObject({ id: "power_array", kind: "building" });

    sim.step(definitions.power_array.buildTicks + 2);
    expect(sim.world.players[1].pendingPlacements.power_array).toBe(1);
    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 13, z: 24 } });
    sim.step();
    const built = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "power_array" && entity.completed);
    expect(built).toBeDefined();
    expect(sim.world.players[1].powerSupply).toBeGreaterThan(30);
  });

  it("rejects invalid building placement without spending resources or creating a site", () => {
    const sim = createSimulation(70);
    readyBuilding(sim, "power_array");
    const beforeResources = sim.world.players[1].resources;
    const beforeEntityCount = sim.world.entities.size;

    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 15, z: 16 } });
    sim.step();

    expect(sim.world.events.at(-1)).toMatchObject({
      kind: "placeBuilding",
      resultCode: "INVALID_PLACEMENT",
      message: definitions.power_array.label,
    });
    expect(sim.world.players[1].resources).toBe(beforeResources);
    expect(sim.world.entities.size).toBe(beforeEntityCount);
    expect(sim.world.players[1].pendingPlacements.power_array).toBe(1);
    expect(
      [...sim.world.entities.values()].some((entity) => entity.playerId === 1 && entity.defId === "power_array" && entity.kind === "construction"),
    ).toBe(false);
  });

  it("rejects missing prerequisites and resource shortages as observable no-ops", () => {
    const missingPrereq = createSimulation(71);
    const missingPrereqResources = missingPrereq.world.players[1].resources;

    missingPrereq.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "assembly_dock" });
    missingPrereq.step();

    expect(missingPrereq.world.events.at(-1)).toMatchObject({
      kind: "enqueueBuilding",
      resultCode: "MISSING_PREREQUISITE",
      message: definitions.assembly_dock.label,
    });
    expect(missingPrereq.world.players[1].resources).toBe(missingPrereqResources);
    expect([...missingPrereq.world.entities.values()].some((entity) => entity.defId === "assembly_dock")).toBe(false);

    const shortage = createSimulation(72);
    shortage.world.players[1].resources = definitions.power_array.cost - 1;
    const beforeEntityCount = shortage.world.entities.size;

    shortage.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "power_array" });
    shortage.step();

    expect(shortage.world.events.at(-1)).toMatchObject({
      kind: "enqueueBuilding",
      resultCode: "INSUFFICIENT_RESOURCES",
      message: definitions.power_array.label,
    });
    expect(shortage.world.players[1].resources).toBe(definitions.power_array.cost - 1);
    expect(shortage.world.entities.size).toBe(beforeEntityCount);
  });

  it("rejects invalid unit commands without replacing existing orders", () => {
    const emptySelection = createSimulation(720);
    const idleSquad = entityByDef(emptySelection, "anchor_squad");
    const idleBefore = structuredClone(idleSquad.order);

    emptySelection.enqueue(1, { kind: "move", entityIds: [], target: { x: 44, z: 44 } });
    emptySelection.step();

    expect(emptySelection.world.events.at(-1)).toMatchObject({
      kind: "move",
      resultCode: "NO_SELECTION",
      message: "没有可用单位",
    });
    expect(idleSquad.order).toEqual(idleBefore);

    const attackInvalid = createSimulation(721);
    const skiff = entityByDef(attackInvalid, "line_skiff");
    skiff.order = { kind: "move", target: { x: 26, z: 23 }, path: [{ x: 21, z: 23 }], cursor: 0 };

    attackInvalid.enqueue(1, { kind: "attackEntity", entityIds: [skiff.id], targetId: 99999 });
    attackInvalid.step();

    expect(attackInvalid.world.events.at(-1)).toMatchObject({
      kind: "attackEntity",
      resultCode: "INVALID_TARGET",
      message: "无法攻击目标",
    });
    expect(skiff.order).toMatchObject({ kind: "move", target: { x: 26, z: 23 } });

    const gatherInvalid = createSimulation(722);
    const infantry = entityByDef(gatherInvalid, "vector_team");
    const node = [...gatherInvalid.world.entities.values()].find((entity) => entity.kind === "resource");
    if (!node) throw new Error("Missing resource node");
    const beforeOrder = { ...infantry.order };

    gatherInvalid.enqueue(1, { kind: "gather", entityIds: [infantry.id], targetId: node.id });
    gatherInvalid.step();

    expect(gatherInvalid.world.events.at(-1)).toMatchObject({
      kind: "gather",
      resultCode: "INVALID_TARGET",
      message: "无法采集目标",
    });
    expect(infantry.order).toMatchObject(beforeOrder);

    const moveInvalid = createSimulation(723);
    const squad = entityByDef(moveInvalid, "anchor_squad");
    const squadBefore = structuredClone(squad.order);

    moveInvalid.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: -1, z: -1 } });
    moveInvalid.step();

    expect(moveInvalid.world.events.at(-1)).toMatchObject({
      kind: "move",
      resultCode: "INVALID_TARGET",
      message: "无法到达目标",
    });
    expect(squad.order).toEqual(squadBefore);

    const attackMoveInvalid = createSimulation(724);
    const harvester = entityByDef(attackMoveInvalid, "silt_harvester");
    const harvesterNode = [...attackMoveInvalid.world.entities.values()].find((entity) => entity.kind === "resource");
    if (!harvesterNode) throw new Error("Missing harvester resource node");
    harvester.order = { kind: "gather", targetId: harvesterNode.id, phase: "to_node", timer: 0 };
    const harvesterBefore = structuredClone(harvester.order);

    attackMoveInvalid.enqueue(1, { kind: "attackMove", entityIds: [harvester.id], target: { x: harvester.x + 4, z: harvester.z } });
    attackMoveInvalid.step();

    expect(attackMoveInvalid.world.events.at(-1)).toMatchObject({
      kind: "attackMove",
      resultCode: "INVALID_TARGET",
      message: "无法到达目标",
    });
    expect(harvester.order).toEqual(harvesterBefore);
  });

  it("uses relay pylons to extend construction range without changing existing buildings", () => {
    const noRelay = createSimulation(73);
    const farPoint = { x: 29, z: 16 };
    readyBuilding(noRelay, "cutoff_tower");
    const noRelayResources = noRelay.world.players[1].resources;

    noRelay.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "cutoff_tower", at: farPoint });
    noRelay.step();

    expect(noRelay.world.events.at(-1)).toMatchObject({
      kind: "placeBuilding",
      resultCode: "INVALID_PLACEMENT",
      message: definitions.cutoff_tower.label,
    });
    expect(noRelay.world.players[1].resources).toBe(noRelayResources);

    const unfinishedRelay = createSimulation(75);
    unfinishedRelay.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "relay_pylon" });
    unfinishedRelay.step();
    unfinishedRelay.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "cutoff_tower" });
    unfinishedRelay.step(definitions.relay_pylon.buildTicks + definitions.cutoff_tower.buildTicks + 4);
    const unfinishedResources = unfinishedRelay.world.players[1].resources;
    unfinishedRelay.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "cutoff_tower", at: farPoint });
    unfinishedRelay.step();

    expect(unfinishedRelay.world.events.at(-1)).toMatchObject({
      kind: "placeBuilding",
      resultCode: "INVALID_PLACEMENT",
      message: definitions.cutoff_tower.label,
    });
    expect(unfinishedRelay.world.players[1].resources).toBe(unfinishedResources);

    const withRelay = createSimulation(74);
    buildAndPlace(withRelay, "relay_pylon", { x: 26, z: 16 });
    const relay = entityByDef(withRelay, "relay_pylon");
    readyBuilding(withRelay, "cutoff_tower");
    const resourcesAfterRelay = withRelay.world.players[1].resources;

    withRelay.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "cutoff_tower", at: farPoint });
    withRelay.step();

    expect(withRelay.world.events.at(-1)).toMatchObject({
      kind: "placeBuilding",
      resultCode: "OK",
      message: definitions.cutoff_tower.label,
    });
    expect(withRelay.world.players[1].resources).toBe(resourcesAfterRelay);
    expect(relay.completed).toBe(true);
    expect(
      [...withRelay.world.entities.values()].some(
        (entity) => entity.playerId === 1 && entity.defId === "cutoff_tower" && entity.kind === "building" && entity.x === farPoint.x && entity.z === farPoint.z,
      ),
    ).toBe(true);
  });

  it("prevents isolated relays from opening new construction while existing buildings remain", () => {
    const sim = createSimulation(76);
    buildAndPlace(sim, "relay_pylon", { x: 26, z: 16 });
    buildAndPlace(sim, "cutoff_tower", { x: 29, z: 16 });
    const tower = entityByDef(sim, "cutoff_tower");
    const core = entityByDef(sim, "core_hub");
    readyBuilding(sim, "cutoff_tower");
    sim.world.entities.delete(core.id);
    const resourcesBeforeDisconnectedBuild = sim.world.players[1].resources;

    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "cutoff_tower", at: { x: 29, z: 10 } });
    sim.step();

    expect(sim.world.events.at(-1)).toMatchObject({
      kind: "placeBuilding",
      resultCode: "INVALID_PLACEMENT",
      message: definitions.cutoff_tower.label,
    });
    expect(sim.world.players[1].resources).toBe(resourcesBeforeDisconnectedBuild);
    expect(sim.world.entities.get(tower.id)).toMatchObject({
      defId: "cutoff_tower",
      completed: true,
      playerId: 1,
    });
  });

  it("refunds active construction and production cancellation deterministically", () => {
    const sim = createSimulation(77);
    const startingResources = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "power_array" });
    sim.step(50);
    const activeBuilding = sim.world.players[1].buildingQueue[0];
    expect(activeBuilding).toBeDefined();
    const beforeActiveCancel = sim.world.players[1].resources;
    const expectedActiveRefund = Math.floor(
      definitions.power_array.cost *
        Math.max(0, activeBuilding.remainingTicks * 1000 - activeBuilding.progressMilli) *
        0.75 /
        Math.max(1, activeBuilding.totalTicks * 1000),
    );
    sim.enqueue(1, { kind: "cancelBuilding", playerId: 1, buildingId: "power_array" });
    sim.step();
    expect(sim.world.players[1].buildingQueue).toHaveLength(0);
    expect(sim.world.players[1].resources).toBe(beforeActiveCancel + expectedActiveRefund);
    expect(sim.world.players[1].resources).toBeGreaterThan(startingResources - definitions.power_array.cost);
    expect(sim.world.players[1].resources).toBeLessThan(startingResources);

    readyBuilding(sim, "power_array");
    const beforeReadyCancel = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "cancelBuilding", playerId: 1, buildingId: "power_array" });
    sim.step();
    expect(sim.world.players[1].pendingPlacements.power_array).toBe(0);
    expect(sim.world.players[1].resources).toBe(beforeReadyCancel + definitions.power_array.cost);

    buildAndPlace(sim, "barracks_pod", { x: 12, z: 12 });
    const barracks = entityByDef(sim, "barracks_pod");
    const beforeProduction = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId: "anchor_squad" });
    sim.step(20);
    sim.enqueue(1, { kind: "cancelProduction", producerId: barracks.id });
    sim.step();
    expect(barracks.queue).toHaveLength(0);
    expect(sim.world.players[1].resources).toBeGreaterThan(beforeProduction - definitions.anchor_squad.cost);
  });

  it("cancels a queued building by index and fully refunds the queued item", () => {
    const sim = createSimulation(78);
    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "power_array" });
    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "power_array" });
    sim.step();

    const resourcesAfterQueue = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "cancelBuilding", playerId: 1, queueIndex: 1 });
    sim.step();

    expect(sim.world.players[1].buildingQueue).toHaveLength(1);
    expect(sim.world.players[1].buildingQueue[0].id).toBe("power_array");
    expect(sim.world.players[1].resources).toBe(resourcesAfterQueue + definitions.power_array.cost);
    expect(sim.world.events.at(-1)).toMatchObject({ kind: "cancelBuilding", resultCode: "OK" });
  });

  it("slows production progress when power is short", () => {
    const fullPower = createSimulation(10);
    buildAndPlace(fullPower, "power_array", { x: 10, z: 16 });
    buildAndPlace(fullPower, "barracks_pod", { x: 7, z: 15 });
    const poweredBarracks = entityByDef(fullPower, "barracks_pod");
    fullPower.enqueue(1, { kind: "enqueueProduction", producerId: poweredBarracks.id, unitId: "anchor_squad" });
    fullPower.step(101);

    const lowPower = createSimulation(11);
    buildAndPlace(lowPower, "barracks_pod", { x: 13, z: 24 });
    buildAndPlace(lowPower, "assembly_dock", { x: 8, z: 18 });
    expect(entityByDef(lowPower, "assembly_dock").completed).toBe(true);
    const weakBarracks = entityByDef(lowPower, "barracks_pod");
    expect(lowPower.world.players[1].powerEfficiency).toBeLessThan(1000);
    lowPower.enqueue(1, { kind: "enqueueProduction", producerId: weakBarracks.id, unitId: "anchor_squad" });
    lowPower.step(101);

    expect(weakBarracks.queue[0].remainingTicks).toBeGreaterThan(poweredBarracks.queue[0].remainingTicks);
  });

  it("uses rally points for newly produced units", () => {
    const sim = createSimulation(88);
    buildAndPlace(sim, "barracks_pod", { x: 13, z: 24 });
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

  it("keeps the graybox production chain explicit: barracks makes infantry and factory makes vehicles", () => {
    const sim = createSimulation(89);
    buildAndPlace(sim, "barracks_pod", { x: 13, z: 24 });
    buildAndPlace(sim, "assembly_dock", { x: 8, z: 18 });
    const barracks = entityByDef(sim, "barracks_pod");
    const factory = entityByDef(sim, "assembly_dock");
    sim.world.players[1].resources = 5000;
    const beforeResources = sim.world.players[1].resources;

    sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId: "anchor_squad" });
    sim.enqueue(1, { kind: "enqueueProduction", producerId: factory.id, unitId: "mantle_tank" });
    sim.enqueue(1, { kind: "enqueueProduction", producerId: factory.id, unitId: "silt_harvester" });
    sim.step();

    expect(barracks.queue.map((item) => item.id)).toEqual(["anchor_squad"]);
    expect(factory.queue.map((item) => item.id)).toEqual(["mantle_tank", "silt_harvester"]);
    expect(sim.world.players[1].resources).toBe(beforeResources - definitions.anchor_squad.cost - definitions.mantle_tank.cost - definitions.silt_harvester.cost);

    const producedTank = stepUntil(sim, () => [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "mantle_tank"));
    expect(producedTank).toBeDefined();
    expect(footprintCellKeys(producedTank!).some((cell) => footprintCellKeys(factory).includes(cell))).toBe(false);

    sim.step(definitions.silt_harvester.buildTicks + definitions.anchor_squad.buildTicks + 8);

    expect([...sim.world.entities.values()].filter((entity) => entity.playerId === 1 && entity.defId === "anchor_squad")).toHaveLength(2);
    expect([...sim.world.entities.values()].some((entity) => entity.playerId === 1 && entity.defId === "mantle_tank")).toBe(true);
    expect([...sim.world.entities.values()].filter((entity) => entity.playerId === 1 && entity.defId === "silt_harvester")).toHaveLength(2);
  });

  it("slightly speeds unit production for each extra matching producer", () => {
    const single = createSimulation(894);
    single.world.players[1].resources = 10000;
    buildAndPlace(single, "barracks_pod", { x: 13, z: 24 });
    const singleBarracks = entityByDef(single, "barracks_pod");
    single.enqueue(1, { kind: "enqueueProduction", producerId: singleBarracks.id, unitId: "anchor_squad" });
    single.step();

    const doubled = createSimulation(895);
    doubled.world.players[1].resources = 10000;
    buildAndPlace(doubled, "barracks_pod", { x: 13, z: 24 });
    buildAndPlace(doubled, "barracks_pod", { x: 7, z: 15 });
    const doubledBarracks = entityByDef(doubled, "barracks_pod");
    doubled.enqueue(1, { kind: "enqueueProduction", producerId: doubledBarracks.id, unitId: "anchor_squad" });
    doubled.step();

    single.step(200);
    doubled.step(200);

    expect(doubledBarracks.queue[0].remainingTicks).toBeLessThan(singleBarracks.queue[0].remainingTicks);
  });

  it("gives factions distinct opening modifiers and researches upgrades in the tech foundry queue", () => {
    const sim = createSimulation(896, { faction1: "dawn_union", faction2: "tide_syndicate" });
    expect(sim.world.players[1].factionId).toBe("dawn_union");
    expect(sim.world.players[2].factionId).toBe("tide_syndicate");
    expect(sim.world.players[1].powerSupply).toBe(30);
    expect(sim.world.players[2].powerSupply).toBe(30);

    qaSpawnCompletedBuilding(sim.world, 1, "power_array", { x: 26, z: 18 });
    qaSpawnCompletedBuilding(sim.world, 2, "power_array", { x: 70, z: 78 });
    sim.step();
    expect(sim.world.players[1].powerSupply).toBe(68);
    expect(sim.world.players[2].powerSupply).toBe(65);

    const tech = qaSpawnCompletedBuilding(sim.world, 1, "tech_foundry", { x: 26, z: 22 });
    sim.world.players[1].resources = technologies.field_logistics.cost + 100;
    sim.enqueue(1, { kind: "enqueueUpgrade", producerId: tech.id, upgradeId: "field_logistics" });
    sim.step();

    expect(tech.queue[0]).toMatchObject({ id: "field_logistics", kind: "upgrade", totalTicks: technologies.field_logistics.researchTicks });
    expect([...sim.world.entities.values()].some((entity) => entity.defId === "assembly_dock" && entity.queue.some((item) => item.kind === "upgrade"))).toBe(false);

    sim.step(technologies.field_logistics.researchTicks + 2);
    expect(sim.snapshot(1).upgrades.field_logistics).toBe(true);

    const harvester = qaSpawnCompletedUnit(sim.world, 1, "silt_harvester", { x: 24, z: 20 });
    const resource = [...sim.world.entities.values()].find((entity) => entity.kind === "resource");
    expect(resource).toBeDefined();
    sim.world.players[1].resources = 0;
    harvester.cargo = 100;
    harvester.order = { kind: "gather", targetId: resource!.id, phase: "unloading", timer: 1 };
    sim.step();
    expect(sim.world.players[1].resources).toBe(110);

    const spire = qaSpawnCompletedBuilding(sim.world, 1, "watch_spire", { x: 50, z: 50 });
    const visibleBefore = sim.snapshot(1).visibleCells.reduce((total, cell) => total + cell, 0);
    sim.world.players[1].upgrades.signal_overwatch = true;
    const visibleAfter = sim.snapshot(1).visibleCells.reduce((total, cell) => total + cell, 0);
    expect(spire.completed).toBe(true);
    expect(visibleAfter).toBeGreaterThan(visibleBefore);
  });

  it("researches the defensive tower branch with ordered prerequisites and tower durability", () => {
    const sim = createSimulation(897, { startingBase: "coreOnly" });
    const tower = qaSpawnCompletedBuilding(sim.world, 1, "cutoff_tower", { x: 40, z: 40 });
    const tech = qaSpawnCompletedBuilding(sim.world, 1, "tech_foundry", { x: 40, z: 48 });
    qaSpawnCompletedBuilding(sim.world, 1, "watch_spire", { x: 40, z: 56 });
    qaSpawnCompletedBuilding(sim.world, 1, "power_array", { x: 32, z: 48 });
    sim.world.players[1].resources = 10000;

    sim.enqueue(1, { kind: "enqueueUpgrade", producerId: tech.id, upgradeId: "linked_fire_control" });
    sim.step();
    expect(sim.world.events.at(-1)).toMatchObject({ kind: "enqueueUpgrade", resultCode: "MISSING_PREREQUISITE" });

    const research = (upgradeId: keyof typeof technologies) => {
      sim.enqueue(1, { kind: "enqueueUpgrade", producerId: tech.id, upgradeId });
      sim.step();
      sim.step(technologies[upgradeId].researchTicks + 1);
    };

    research("fortified_emplacement");
    expect(sim.world.players[1].upgrades.fortified_emplacement).toBe(true);
    expect(tower.hp).toBe(Math.floor(definitions.cutoff_tower.hp * 1.25));

    research("linked_fire_control");
    expect(sim.world.players[1].upgrades.linked_fire_control).toBe(true);

    research("pulse_overdrive");
    expect(sim.world.players[1].upgrades.pulse_overdrive).toBe(true);
  });

  it("applies defensive tower fire-control range, damage, and pulse cadence", () => {
    const baseline = createSimulation(898, { startingBase: "coreOnly" });
    const baselineTower = qaSpawnCompletedBuilding(baseline.world, 1, "cutoff_tower", { x: 40, z: 40 });
    const baselineTarget = qaSpawnCompletedUnit(baseline.world, 2, "vector_team", { x: 48, z: 40 });
    baseline.step();
    const baselineDamage = definitions.vector_team.hp - baselineTarget.hp;
    expect(baselineDamage).toBeGreaterThan(0);
    baseline.step(24);
    expect(baseline.world.events.filter((event) => event.kind === "weaponFire" && event.sourceId === baselineTower.id)).toHaveLength(2);

    const upgraded = createSimulation(899, { startingBase: "coreOnly" });
    const upgradedTower = qaSpawnCompletedBuilding(upgraded.world, 1, "cutoff_tower", { x: 40, z: 40 });
    const upgradedTarget = qaSpawnCompletedUnit(upgraded.world, 2, "vector_team", { x: 49, z: 40 });
    upgraded.world.players[1].upgrades.linked_fire_control = true;
    upgraded.world.players[1].upgrades.pulse_overdrive = true;
    upgraded.step();
    const upgradedDamage = definitions.vector_team.hp - upgradedTarget.hp;
    expect(upgradedDamage).toBeGreaterThan(baselineDamage);
    expect(upgraded.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === upgradedTower.id)).toBe(true);
    upgraded.step(19);
    expect(upgraded.world.events.filter((event) => event.kind === "weaponFire" && event.sourceId === upgradedTower.id)).toHaveLength(2);
  });

  it("supports air production, obstacle-free flight, and dedicated anti-air targeting", () => {
    const sim = createSimulation(9001, { startingBase: "coreOnly" });
    const dock = qaSpawnCompletedBuilding(sim.world, 1, "assembly_dock", { x: 30, z: 30 });
    qaSpawnCompletedBuilding(sim.world, 1, "watch_spire", { x: 26, z: 30 });
    sim.world.players[1].resources = 10000;

    sim.enqueue(1, { kind: "enqueueProduction", producerId: dock.id, unitId: "sky_lancer" });
    sim.step();
    expect(dock.queue[0]).toMatchObject({ id: "sky_lancer", kind: "unit" });
    sim.step(definitions.sky_lancer.buildTicks + 4);
    const plane = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "sky_lancer");
    expect(plane).toBeDefined();

    const start = { x: plane!.x, z: plane!.z };
    sim.enqueue(1, { kind: "move", entityIds: [plane!.id], target: { x: 42, z: 42 } });
    sim.step(20);
    expect(Math.hypot(plane!.x - start.x, plane!.z - start.z)).toBeGreaterThan(0);

    const flak = qaSpawnCompletedBuilding(sim.world, 1, "flak_tower", { x: 40, z: 40 });
    const enemyPlane = qaSpawnCompletedUnit(sim.world, 2, "sky_lancer", { x: 48, z: 40 });
    const enemyGround = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 47, z: 42 });
    sim.step();
    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === flak.id && event.targetId === enemyPlane.id)).toBe(true);
    expect(sim.world.events.some((event) => event.kind === "weaponFire" && event.sourceId === flak.id && event.targetId === enemyGround.id)).toBe(false);
  });

  it("unlocks advanced infantry from the radar and keeps their production queue visible", () => {
    const sim = createSimulation(9003, { startingBase: "coreOnly" });
    const barracks = qaSpawnCompletedBuilding(sim.world, 1, "barracks_pod", { x: 30, z: 30 });
    sim.world.players[1].resources = 10000;

    sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId: "magnetic_soldier" });
    sim.step();
    expect(barracks.queue).toHaveLength(0);
    expect(sim.world.events.at(-1)?.resultCode).toBe("MISSING_PREREQUISITE");

    qaSpawnCompletedBuilding(sim.world, 1, "watch_spire", { x: 25, z: 30 });
    for (const unitId of ["magnetic_soldier", "machine_gunner", "missile_trooper"] as const) {
      sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId });
    }
    sim.step();
    expect(barracks.queue.map((item) => item.id)).toEqual(["magnetic_soldier", "machine_gunner", "missile_trooper"]);

    sim.step(definitions.magnetic_soldier.buildTicks + definitions.machine_gunner.buildTicks + definitions.missile_trooper.buildTicks + 8);
    expect([...sim.world.entities.values()].filter((entity) => entity.playerId === 1 && ["magnetic_soldier", "machine_gunner", "missile_trooper"].includes(entity.defId))).toHaveLength(3);
  });

  it("produces military dogs from the barracks queue", () => {
    const sim = createSimulation(9005, { startingBase: "coreOnly" });
    const barracks = qaSpawnCompletedBuilding(sim.world, 1, "barracks_pod", { x: 30, z: 30 });
    sim.world.players[1].resources = 10000;

    sim.enqueue(1, { kind: "enqueueProduction", producerId: barracks.id, unitId: "military_dog" });
    sim.step();
    expect(barracks.queue[0]).toMatchObject({ id: "military_dog", kind: "unit" });

    sim.step(definitions.military_dog.buildTicks + 4);
    expect([...sim.world.entities.values()].some((entity) => entity.playerId === 1 && entity.defId === "military_dog")).toBe(true);
  });

  it("lets a military dog one-bite personnel but reject vehicles", () => {
    const sim = createSimulation(9006, { startingBase: "coreOnly" });
    const dog = qaSpawnCompletedUnit(sim.world, 1, "military_dog", { x: 40, z: 40 });
    const infantry = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 41, z: 40 });

    sim.enqueue(1, { kind: "attackEntity", entityIds: [dog.id], targetId: infantry.id });
    sim.step(10);
    expect(sim.world.entities.has(infantry.id)).toBe(false);

    const tank = qaSpawnCompletedUnit(sim.world, 2, "mantle_tank", { x: 60, z: 60 });
    sim.enqueue(1, { kind: "attackEntity", entityIds: [dog.id], targetId: tank.id });
    sim.step();
    expect(sim.world.events.at(-1)?.resultCode).toBe("INVALID_TARGET");
    expect(tank.hp).toBe(definitions.mantle_tank.hp);
  });

  it("supports tide-water production and water-only navigation", () => {
    const sim = createSimulation(9002, { startingBase: "coreOnly" });
    const dock = qaSpawnCompletedBuilding(sim.world, 1, "assembly_dock", { x: 15, z: 22 });
    sim.world.players[1].resources = 10000;

    expect(sim.world.map.cells.some((cell) => cell.terrain === "tide" && cell.waterPassable)).toBe(true);
    sim.enqueue(1, { kind: "enqueueProduction", producerId: dock.id, unitId: "tide_cutter" });
    sim.step(definitions.tide_cutter.buildTicks + 4);

    const boat = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "tide_cutter");
    expect(boat).toBeDefined();
    expect(boat!.x).toBeGreaterThanOrEqual(0);
    expect(boat!.z).toBeGreaterThanOrEqual(0);

    sim.enqueue(1, { kind: "move", entityIds: [boat!.id], target: { x: 4, z: 50 } });
    sim.step();
    expect(boat!.order.kind).toBe("move");
    expect(boat!.order.kind === "move" ? boat!.order.path.length : 0).toBeGreaterThan(0);
    expect(boat!.order.kind === "move" ? boat!.order.path.every((point) => sim.world.map.cells[Math.round(point.z) * sim.world.map.size + Math.round(point.x)].waterPassable) : false).toBe(true);
  });

  it("spawns the first harvester when a core-only player completes a rectifier", () => {
    const sim = createSimulation(893, { startingBase: "coreOnly" });
    sim.enqueue(1, { kind: "enqueueBuilding", playerId: 1, buildingId: "rectifier" });
    sim.step(definitions.rectifier.buildTicks + 2);
    sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "rectifier", at: { x: 21, z: 16 } });
    sim.step();
    sim.step(definitions.rectifier.buildTicks + 10);

    const rectifier = entityByDef(sim, "rectifier");
    const harvester = entityByDef(sim, "silt_harvester");

    expect(rectifier.completed).toBe(true);
    expect(harvester.order.kind).toBe("gather");
    expect(footprintCellKeys(harvester).some((cell) => footprintCellKeys(rectifier).includes(cell))).toBe(false);
  });

  it("lets players repair damaged buildings and sell non-core buildings for a refund", () => {
    const sim = createSimulation(890);
    const core = entityByDef(sim, "core_hub");
    const rectifier = entityByDef(sim, "rectifier");
    core.hp -= 480;
    sim.world.players[1].resources = 200;

    sim.enqueue(1, { kind: "repairBuilding", targetId: core.id });
    sim.step();

    expect(core.hp).toBeGreaterThan(definitions.core_hub.hp - 480);
    expect(sim.world.players[1].resources).toBeLessThan(200);

    const beforeSellResources = sim.world.players[1].resources;
    sim.enqueue(1, { kind: "sellBuilding", targetId: rectifier.id });
    sim.step();

    expect(sim.world.entities.has(rectifier.id)).toBe(false);
    expect(sim.world.players[1].resources).toBe(beforeSellResources + Math.floor(definitions.rectifier.cost * 0.5));
    expect(sim.world.result).toBe("running");
  });

  it("lets tanks crush enemy infantry that blocks their movement cell", () => {
    const sim = createSimulation(891);
    const tank = qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 40, z: 40 });
    const infantry = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 41, z: 40 });

    sim.enqueue(1, { kind: "move", entityIds: [tank.id], target: { x: 42, z: 40 } });
    sim.step(3);

    expect(sim.world.entities.has(infantry.id)).toBe(false);
    expect(sim.snapshot(1).recentEvents).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "crush", sourceId: tank.id, targetId: infantry.id })]));
  });

  it("launches early enemy pressure waves toward the player economy", () => {
    const sim = createSimulation(892);

    sim.step(120 * 20 + 20);

    const snapshot = sim.snapshot(1);
    expect(snapshot.diagnostics.aiDecisions.some((decision) => decision.action.startsWith("pressure_wave_"))).toBe(true);
    expect(snapshot.recentEvents).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "pressureWave", message: "敌方进攻波次" })]));
    expect([...sim.world.entities.values()].some((entity) => entity.playerId === 2 && entity.kind === "unit" && entity.order.kind === "attackMove")).toBe(true);
  });

  it("assigns distinct formation targets for multi-unit move commands", () => {
    const sim = createSimulation(909);
    const units = ["vector_team", "anchor_squad", "line_skiff"].map((id) => entityByDef(sim, id));

    sim.enqueue(1, { kind: "move", entityIds: units.map((unit) => unit.id), target: { x: 44, z: 42 } });
    sim.step(700);

    const cells = new Set(units.map((unit) => `${unit.x},${unit.z}`));
    expect(cells.size).toBe(units.length);
    for (const unit of units) {
      expect(Math.hypot(unit.x - 44, unit.z - 42)).toBeLessThanOrEqual(4);
    }
  });

  it("assigns footprint-spaced formation slots for mixed unit move commands", () => {
    const sim = createSimulation(911);
    const units = [
      qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 40, z: 56 }),
      qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 43, z: 56 }),
      qaSpawnCompletedUnit(sim.world, 1, "silt_harvester", { x: 46, z: 56 }),
      qaSpawnCompletedUnit(sim.world, 1, "anchor_squad", { x: 49, z: 56 }),
    ];

    sim.enqueue(1, { kind: "move", entityIds: units.map((unit) => unit.id), target: { x: 52, z: 56 } });
    sim.step();

    const targetSlots = units.map((unit) => {
      expect(unit.order.kind).toBe("move");
      const target = unit.order.kind === "move" ? unit.order.target : { x: unit.x, z: unit.z };
      return { id: unit.id, defId: unit.defId, x: target.x, z: target.z };
    });
    expectNoFootprintOverlap(targetSlots);
    for (const unit of units) {
      expect(unit.order.kind).toBe("move");
      const reservedBySquadmates = new Set(
        targetSlots
          .filter((slot) => slot.id !== unit.id)
          .flatMap((slot) => footprintCellKeys(slot)),
      );
      const plannedCells = unit.order.kind === "move" ? unit.order.path.map(roundedCell) : [];
      expect(plannedCells.some((cell) => reservedBySquadmates.has(cell))).toBe(false);
    }
  });

  it("keeps small squad move paths from stacking onto one corridor", () => {
    const sim = createSimulation(913);
    const units = [
      qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 34, z: 52 }),
      qaSpawnCompletedUnit(sim.world, 1, "anchor_squad", { x: 36, z: 52 }),
      qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 38, z: 52 }),
      qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 40, z: 52 }),
    ];

    sim.enqueue(1, { kind: "move", entityIds: units.map((unit) => unit.id), target: { x: 54, z: 52 } });
    sim.step();

    const openingCorridors = units.map((unit) => {
      expect(unit.order.kind).toBe("move");
      return new Set(unit.order.kind === "move" ? unit.order.path.slice(0, 5).map(roundedCell) : []);
    });
    for (let index = 1; index < openingCorridors.length; index += 1) {
      const overlap = [...openingCorridors[index]].filter((cell) => openingCorridors[0].has(cell)).length;
      expect(overlap).toBeLessThan(openingCorridors[index].size);
    }
  });

  it("keeps mixed-footprint units from overlapping while crossing", () => {
    const sim = createSimulation(912);
    const skiff = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 42, z: 56 });
    const tank = qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 45, z: 56 });
    const squad = qaSpawnCompletedUnit(sim.world, 1, "anchor_squad", { x: 42, z: 58 });
    const units = [skiff, tank, squad];

    sim.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: 45, z: 56 } });
    sim.enqueue(1, { kind: "move", entityIds: [tank.id], target: { x: 42, z: 56 } });
    sim.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: 45, z: 58 } });

    for (let tick = 0; tick < 80; tick += 1) {
      sim.step();
      expectNoFootprintOverlap(units);
    }
  });

  it("reroutes around friendly blockers instead of waiting forever", () => {
    const sim = createSimulation(910);
    const squad = entityByDef(sim, "anchor_squad");

    sim.enqueue(1, { kind: "move", entityIds: [squad.id], target: { x: 45, z: 45 } });
    sim.step(500);

    expect(squad.order.kind).toBe("idle");
    expect({ x: squad.x, z: squad.z }).toEqual({ x: 45, z: 45 });
    expect(sim.snapshot(1).diagnostics.pathFailures).toBe(0);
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
