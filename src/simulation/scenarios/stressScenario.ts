import { definitions } from "../content";
import { hashWorld } from "../hash";
import { isPassable } from "../map";
import type { DefinitionId, DiagnosticsSnapshot, Entity, PlayerId, Vec2, WorldState } from "../types";
import { createSimulation, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export type StressScenarioOptions = {
  seed?: number;
  openingTicks?: number;
  pressureTicks?: number;
  sampleEveryTicks?: number;
};

export type StressEconomySample = {
  tick: number;
  player1Resources: number;
  player2Resources: number;
  player1CombatValue: number;
  player2CombatValue: number;
  player1Units: number;
  player2Units: number;
};

export type StressPlayerSummary = {
  resources: number;
  powerSupply: number;
  powerDemand: number;
  powerEfficiency: number;
  units: number;
  combatUnits: number;
  harvesters: number;
  buildings: number;
  combatValue: number;
};

export type StressScenarioReport = {
  scenarioId: "qa_stress_40_combat_units";
  seed: number;
  mapId: string;
  openingTicks: number;
  pressureTicks: number;
  finalTick: number;
  result: string;
  finalHash: string;
  injected: {
    combatUnits: number;
    harvesters: number;
    totalUnits: number;
  };
  economySamples: StressEconomySample[];
  survivors: Record<PlayerId, StressPlayerSummary>;
  diagnostics: DiagnosticsSnapshot;
  measurement: {
    totalSimulatedTicks: number;
    wallClockMs: number;
    avgWallClockMsPerTick: number;
    longestAuthoritativeStepMs: number;
  };
};

const DEFAULT_SEED = 20260810;
const DEFAULT_OPENING_TICKS = 640;
const DEFAULT_PRESSURE_TICKS = 720;
const DEFAULT_SAMPLE_EVERY_TICKS = 120;

const COMBAT_LOADOUT: DefinitionId[] = [
  "anchor_squad",
  "anchor_squad",
  "anchor_squad",
  "anchor_squad",
  "anchor_squad",
  "anchor_squad",
  "anchor_squad",
  "anchor_squad",
  "line_skiff",
  "line_skiff",
  "line_skiff",
  "line_skiff",
  "line_skiff",
  "line_skiff",
  "line_skiff",
  "bulwark_car",
  "bulwark_car",
  "bulwark_car",
  "bulwark_car",
  "bulwark_car",
];

export function runStressScenario(options: StressScenarioOptions = {}): StressScenarioReport {
  const seed = options.seed ?? DEFAULT_SEED;
  const openingTicks = options.openingTicks ?? DEFAULT_OPENING_TICKS;
  const pressureTicks = options.pressureTicks ?? DEFAULT_PRESSURE_TICKS;
  const sampleEveryTicks = options.sampleEveryTicks ?? DEFAULT_SAMPLE_EVERY_TICKS;
  const sim = createSimulation(seed);
  const samples: StressEconomySample[] = [];
  const started = nowMs();

  queueOpeningCommands(sim);
  advanceAndSample(sim, openingTicks, sampleEveryTicks, samples);

  const injectedCombat = injectCombatLoadout(sim.world);
  const injectedHarvesters = injectExtraHarvesters(sim.world);
  queuePressureCommands(sim, injectedCombat, injectedHarvesters);
  advanceAndSample(sim, pressureTicks, sampleEveryTicks, samples);

  const elapsed = nowMs() - started;
  const diagnostics = sim.snapshot(1).diagnostics;
  return {
    scenarioId: "qa_stress_40_combat_units",
    seed,
    mapId: sim.world.map.id,
    openingTicks,
    pressureTicks,
    finalTick: sim.world.tick,
    result: sim.world.result,
    finalHash: hashWorld(sim.world),
    injected: {
      combatUnits: injectedCombat.length,
      harvesters: injectedHarvesters.length,
      totalUnits: injectedCombat.length + injectedHarvesters.length,
    },
    economySamples: samples,
    survivors: {
      1: summarizePlayer(sim.world, 1),
      2: summarizePlayer(sim.world, 2),
    },
    diagnostics,
    measurement: {
      totalSimulatedTicks: sim.world.tick,
      wallClockMs: roundMs(elapsed),
      avgWallClockMsPerTick: roundMs(elapsed / Math.max(1, sim.world.tick)),
      longestAuthoritativeStepMs: diagnostics.longestStepMs,
    },
  };
}

function queueOpeningCommands(sim: SimulationHost) {
  const p1Harvester = firstEntity(sim.world, 1, "silt_harvester");
  const p2Harvester = firstEntity(sim.world, 2, "silt_harvester");
  const p1Node = nearestResource(sim.world, sim.world.map.starts[1]);
  const p2Node = nearestResource(sim.world, sim.world.map.starts[2]);
  if (p1Harvester && p1Node) sim.enqueue(1, { kind: "gather", entityIds: [p1Harvester.id], targetId: p1Node.id });
  if (p2Harvester && p2Node) sim.enqueue(2, { kind: "gather", entityIds: [p2Harvester.id], targetId: p2Node.id });

  sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "power_array", at: { x: 10, z: 16 } });
  sim.enqueue(1, { kind: "placeBuilding", playerId: 1, buildingId: "barracks_pod", at: { x: 13, z: 24 } });
  sim.enqueue(2, { kind: "placeBuilding", playerId: 2, buildingId: "power_array", at: { x: 85, z: 79 } });
  sim.enqueue(2, { kind: "placeBuilding", playerId: 2, buildingId: "barracks_pod", at: { x: 82, z: 71 } });
}

function injectCombatLoadout(world: WorldState) {
  const used = occupiedCells(world);
  const result: Entity[] = [];
  result.push(...spawnFormation(world, 1, COMBAT_LOADOUT, { x: 31, z: 45 }, used));
  result.push(...spawnFormation(world, 2, COMBAT_LOADOUT, { x: 64, z: 50 }, used));
  return result;
}

function injectExtraHarvesters(world: WorldState) {
  const used = occupiedCells(world);
  const harvesters: Entity[] = [];
  harvesters.push(qaSpawnCompletedUnit(world, 1, "silt_harvester", claimPassablePoint(world, { x: 20, z: 28 }, used)));
  harvesters.push(qaSpawnCompletedUnit(world, 2, "silt_harvester", claimPassablePoint(world, { x: 75, z: 67 }, used)));
  return harvesters;
}

function spawnFormation(
  world: WorldState,
  playerId: PlayerId,
  loadout: DefinitionId[],
  anchor: Vec2,
  used: Set<string>,
) {
  return loadout.map((unitId, index) => {
    const desired = {
      x: anchor.x + (index % 5) * 2,
      z: anchor.z + Math.floor(index / 5) * 2,
    };
    return qaSpawnCompletedUnit(world, playerId, unitId, claimPassablePoint(world, desired, used));
  });
}

function queuePressureCommands(sim: SimulationHost, combatUnits: Entity[], harvesters: Entity[]) {
  const player1Combat = combatUnits.filter((entity) => entity.playerId === 1).map((entity) => entity.id);
  const player2Combat = combatUnits.filter((entity) => entity.playerId === 2).map((entity) => entity.id);
  if (player1Combat.length > 0) sim.enqueue(1, { kind: "attackMove", entityIds: player1Combat, target: { x: 57, z: 48 } });
  if (player2Combat.length > 0) sim.enqueue(2, { kind: "attackMove", entityIds: player2Combat, target: { x: 39, z: 48 } });

  for (const harvester of harvesters) {
    const playerId = harvester.playerId as PlayerId;
    const node = nearestResource(sim.world, { x: harvester.x, z: harvester.z });
    if (node) sim.enqueue(playerId, { kind: "gather", entityIds: [harvester.id], targetId: node.id });
  }
}

function advanceAndSample(
  sim: SimulationHost,
  ticks: number,
  sampleEveryTicks: number,
  samples: StressEconomySample[],
) {
  let remaining = ticks;
  while (remaining > 0 && sim.world.result === "running") {
    const step = Math.min(sampleEveryTicks, remaining);
    sim.step(step);
    samples.push(sampleEconomy(sim.world));
    remaining -= step;
  }
}

function sampleEconomy(world: WorldState): StressEconomySample {
  return {
    tick: world.tick,
    player1Resources: world.players[1].resources,
    player2Resources: world.players[2].resources,
    player1CombatValue: combatValue(world, 1),
    player2CombatValue: combatValue(world, 2),
    player1Units: units(world, 1).length,
    player2Units: units(world, 2).length,
  };
}

function summarizePlayer(world: WorldState, playerId: PlayerId): StressPlayerSummary {
  const playerUnits = units(world, playerId);
  return {
    resources: world.players[playerId].resources,
    powerSupply: world.players[playerId].powerSupply,
    powerDemand: world.players[playerId].powerDemand,
    powerEfficiency: world.players[playerId].powerEfficiency,
    units: playerUnits.length,
    combatUnits: playerUnits.filter(isCombatUnit).length,
    harvesters: playerUnits.filter((entity) => entity.defId === "silt_harvester").length,
    buildings: [...world.entities.values()].filter(
      (entity) => entity.playerId === playerId && (entity.kind === "building" || entity.kind === "construction"),
    ).length,
    combatValue: combatValue(world, playerId),
  };
}

function units(world: WorldState, playerId: PlayerId) {
  return [...world.entities.values()].filter((entity) => entity.playerId === playerId && entity.kind === "unit" && entity.completed);
}

function combatValue(world: WorldState, playerId: PlayerId) {
  return units(world, playerId)
    .filter(isCombatUnit)
    .reduce((sum, entity) => sum + definitions[entity.defId as DefinitionId].cost, 0);
}

function isCombatUnit(entity: Entity) {
  return entity.defId !== "silt_harvester" && entity.defId !== "silt_vein";
}

function firstEntity(world: WorldState, playerId: PlayerId, defId: DefinitionId) {
  return [...world.entities.values()].find((entity) => entity.playerId === playerId && entity.defId === defId && entity.completed);
}

function nearestResource(world: WorldState, point: Vec2) {
  let best: Entity | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const entity of [...world.entities.values()].sort((a, b) => a.id - b.id)) {
    if (entity.kind !== "resource" || (entity.resources ?? 0) <= 0) continue;
    const d = Math.hypot(entity.x - point.x, entity.z - point.z);
    if (d < bestDistance) {
      best = entity;
      bestDistance = d;
    }
  }
  return best;
}

function occupiedCells(world: WorldState) {
  return new Set([...world.entities.values()].map((entity) => key(entity.x, entity.z)));
}

function claimPassablePoint(world: WorldState, desired: Vec2, used: Set<string>): Vec2 {
  const x = Math.round(desired.x);
  const z = Math.round(desired.z);
  for (let radius = 0; radius <= 14; radius += 1) {
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const candidate = { x: x + dx, z: z + dz };
        const candidateKey = key(candidate.x, candidate.z);
        if (used.has(candidateKey) || !isPassable(world.map, candidate.x, candidate.z)) continue;
        used.add(candidateKey);
        return candidate;
      }
    }
  }
  throw new Error(`No passable stress slot near ${x},${z}`);
}

function key(x: number, z: number) {
  return `${x},${z}`;
}

function nowMs() {
  return globalThis.performance?.now?.() ?? Date.now();
}

function roundMs(value: number) {
  return Math.round(value * 1000) / 1000;
}
