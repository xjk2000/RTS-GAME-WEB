import { definitions, validateContent, weapons } from "./content";
import { hashWorld } from "./hash";
import { cellIndex, isBuildable, isPassable, makeDusklineMap, validateMap } from "./map";
import { findPath } from "./pathfinding";
import {
  MAP_SIZE,
  TICKS_PER_SECOND,
  type Command,
  type CommandEnvelope,
  type CommandReplay,
  type DefinitionId,
  type DiagnosticsSnapshot,
  type Entity,
  type EntityId,
  type EntityOrder,
  type PlayerId,
  type PlayerState,
  type PlayerViewSnapshot,
  type ResultCode,
  type SimEvent,
  type Vec2,
  type WorldState,
} from "./types";

const RESOURCE_CAPACITY = 300;
const HARVEST_TICKS = 14 * TICKS_PER_SECOND;
const UNLOAD_TICKS = 4 * TICKS_PER_SECOND;
const diagnosticsByWorld = new WeakMap<WorldState, DiagnosticsSnapshot>();
const pathCacheByWorld = new WeakMap<WorldState, Map<string, Vec2[]>>();

export type SimulationHost = {
  world: WorldState;
  enqueue(playerId: PlayerId, command: Command): ResultCode;
  step(ticks?: number): void;
  snapshot(playerId: PlayerId): PlayerViewSnapshot;
  exportReplay(): CommandReplay;
};

export function createSimulation(seed = 20260810): SimulationHost {
  validateContent();
  const map = makeDusklineMap();
  validateMap(map);

  const world: WorldState = {
    tick: 0,
    seed,
    nextEntityId: 1,
    players: {
      1: createPlayer(1),
      2: createPlayer(2),
    },
    entities: new Map(),
    events: [],
    explored: {
      1: new Uint8Array(MAP_SIZE * MAP_SIZE),
      2: new Uint8Array(MAP_SIZE * MAP_SIZE),
    },
    result: "running",
    map,
  };
  const commandQueue: CommandEnvelope[] = [];
  const commandLog: CommandEnvelope[] = [];
  const checkpoints = new Map<number, string>();
  const diagnostics = createDiagnostics();
  diagnosticsByWorld.set(world, diagnostics);
  pathCacheByWorld.set(world, new Map());

  seedPlayerBase(world, 1, map.starts[1]);
  seedPlayerBase(world, 2, map.starts[2]);
  addResource(world, 11, 30, 12000);
  addResource(world, 30, 12, 14000);
  addResource(world, 85, 65, 12000);
  addResource(world, 65, 84, 14000);
  addResource(world, 48, 48, 20000);
  recalcPower(world);
  checkpoints.set(0, hashWorld(world));

  return {
    world,
    enqueue(playerId, command) {
      const player = world.players[playerId];
      const envelope: CommandEnvelope = {
        protocolVersion: 1,
        executeTick: world.tick + 1,
        playerId,
        sequence: player.sequence,
        command: cloneCommand(command),
      };
      player.sequence += 1;
      commandQueue.push(envelope);
      commandLog.push(cloneEnvelope(envelope));
      diagnostics.commandsAccepted += 1;
      return "OK";
    },
    step(ticks = 1) {
      for (let i = 0; i < ticks; i += 1) {
        if (world.result !== "running") return;
        const started = nowMs();
        world.tick += 1;
        const due = commandQueue
          .filter((command) => command.executeTick <= world.tick)
          .sort((a, b) => a.executeTick - b.executeTick || a.playerId - b.playerId || a.sequence - b.sequence);
        for (const command of due) {
          const index = commandQueue.indexOf(command);
          if (index >= 0) commandQueue.splice(index, 1);
          executeCommand(world, command);
          diagnostics.commandsExecuted += 1;
        }
        updateOrders(world);
        updateProduction(world);
        updateCombat(world);
        commitDeaths(world);
        recalcPower(world);
        runAi(world);
        checkObjectives(world);
        if (world.tick % 100 === 0 || world.result !== "running") {
          checkpoints.set(world.tick, hashWorld(world));
        }
        const elapsed = nowMs() - started;
        diagnostics.lastStepMs = roundMs(elapsed);
        diagnostics.longestStepMs = Math.max(diagnostics.longestStepMs, diagnostics.lastStepMs);
      }
    },
    snapshot(playerId) {
      return makeSnapshot(world, playerId);
    },
    exportReplay() {
      return {
        schemaVersion: 1,
        simulationVersion: "0.1.0",
        seed,
        tickRate: TICKS_PER_SECOND,
        finalTick: world.tick,
        finalResult: world.result,
        finalHash: hashWorld(world),
        commands: commandLog.map(cloneEnvelope),
        checkpoints: [...checkpoints.entries()].map(([tick, hash]) => ({ tick, hash })),
      };
    },
  };
}

export function runCommandReplay(replay: CommandReplay) {
  if (replay.schemaVersion !== 1) {
    throw new Error(`Unsupported replay schema: ${replay.schemaVersion}`);
  }
  if (replay.tickRate !== TICKS_PER_SECOND) {
    throw new Error(`Replay tick rate mismatch: ${replay.tickRate}`);
  }

  const sim = createSimulation(replay.seed);
  const initialCheckpoint = replay.checkpoints.find((checkpoint) => checkpoint.tick === 0);
  if (initialCheckpoint) {
    const initialHash = hashWorld(sim.world);
    if (initialHash !== initialCheckpoint.hash) {
      throw new Error(`Replay diverged at tick 0: expected ${initialCheckpoint.hash}, got ${initialHash}`);
    }
  }
  const pending = replay.commands.map(cloneEnvelope).sort((a, b) => a.executeTick - b.executeTick || a.playerId - b.playerId || a.sequence - b.sequence);
  for (let targetTick = 1; targetTick <= replay.finalTick; targetTick += 1) {
    while (pending.length > 0 && pending[0].executeTick === targetTick) {
      const envelope = pending.shift()!;
      sim.enqueue(envelope.playerId, envelope.command);
      sim.world.players[envelope.playerId].sequence = Math.max(sim.world.players[envelope.playerId].sequence, envelope.sequence + 1);
    }
    sim.step();
    const expected = replay.checkpoints.find((checkpoint) => checkpoint.tick === sim.world.tick);
    if (expected) {
      const actual = hashWorld(sim.world);
      if (actual !== expected.hash) {
        throw new Error(`Replay diverged at tick ${expected.tick}: expected ${expected.hash}, got ${actual}`);
      }
    }
  }
  const finalHash = hashWorld(sim.world);
  if (finalHash !== replay.finalHash) {
    throw new Error(`Replay final hash mismatch: expected ${replay.finalHash}, got ${finalHash}`);
  }
  return sim;
}

function createPlayer(id: PlayerId): PlayerState {
  return {
    id,
    resources: 3600,
    defeated: false,
    powerSupply: 0,
    powerDemand: 0,
    powerEfficiency: 1000,
    sequence: 1,
    upgrades: {},
  };
}

function seedPlayerBase(world: WorldState, playerId: PlayerId, start: Vec2) {
  addEntity(world, "core_hub", "building", playerId, start.x, start.z, true);
  addEntity(world, "rectifier", "building", playerId, start.x + (playerId === 1 ? 6 : -6), start.z, true);
  addEntity(world, "silt_harvester", "unit", playerId, start.x + (playerId === 1 ? 4 : -4), start.z + 4, true);
  addEntity(world, "anchor_squad", "unit", playerId, start.x + (playerId === 1 ? 2 : -2), start.z + (playerId === 1 ? 7 : -7), true);
  addEntity(world, "line_skiff", "unit", playerId, start.x + (playerId === 1 ? 5 : -5), start.z + (playerId === 1 ? 7 : -7), true);
}

function addResource(world: WorldState, x: number, z: number, resources: number) {
  const entity = addEntity(world, "silt_vein", "resource", 0, x, z, true);
  entity.hp = 999999;
  entity.resources = resources;
}

function addEntity(
  world: WorldState,
  defId: Entity["defId"],
  kind: Entity["kind"],
  playerId: PlayerId | 0,
  x: number,
  z: number,
  completed: boolean,
): Entity {
  const def = defId === "silt_vein" ? undefined : definitions[defId];
  const entity: Entity = {
    id: world.nextEntityId,
    defId,
    kind,
    playerId,
    x,
    z,
    hp: def?.hp ?? 1,
    completed,
    cooldown: 0,
    moveTimer: 0,
    cargo: def?.canHarvest ? 0 : undefined,
    order: { kind: "idle" },
    queue: [],
    rally: def?.kind === "building" ? { x: x + 3, z } : undefined,
  };
  world.nextEntityId += 1;
  world.entities.set(entity.id, entity);
  return entity;
}

function executeCommand(world: WorldState, envelope: CommandEnvelope) {
  const { command, playerId } = envelope;
  if (command.kind === "surrender") {
    world.players[playerId].defeated = true;
    pushEvent(world, "surrender", "OK", undefined, undefined, undefined, "投降");
    return;
  }
  if (command.kind === "placeBuilding") {
    const result = placeBuilding(world, playerId, command.buildingId, command.at);
    pushEvent(world, "placeBuilding", result, undefined, undefined, undefined, definitions[command.buildingId].label);
    return;
  }
  if (command.kind === "cancelConstruction") {
    const result = cancelConstruction(world, playerId, command.siteId);
    pushEvent(world, "cancelConstruction", result, command.siteId, undefined, undefined, "取消施工");
    return;
  }
  if (command.kind === "enqueueProduction") {
    const result = enqueueProduction(world, playerId, command.producerId, command.unitId);
    pushEvent(world, "enqueueProduction", result, command.producerId, undefined, undefined, definitions[command.unitId].label);
    return;
  }
  if (command.kind === "cancelProduction") {
    const result = cancelQueueItem(world, playerId, command.producerId, "unit", command.queueIndex ?? 0);
    pushEvent(world, "cancelProduction", result, command.producerId, undefined, undefined, "取消生产");
    return;
  }
  if (command.kind === "enqueueUpgrade") {
    const result = enqueueUpgrade(world, playerId, command.producerId);
    pushEvent(world, "enqueueUpgrade", result, command.producerId, undefined, undefined, "重构许可");
    return;
  }
  if (command.kind === "cancelUpgrade") {
    const result = cancelQueueItem(world, playerId, command.producerId, "upgrade", command.queueIndex ?? 0);
    pushEvent(world, "cancelUpgrade", result, command.producerId, undefined, undefined, "取消升级");
    return;
  }
  if (command.kind === "setRallyPoint") {
    const result = setRallyPoint(world, playerId, command.producerId, command.target);
    pushEvent(world, "setRallyPoint", result, command.producerId, undefined, undefined, "集结点");
    return;
  }

  const owned = getOwnedEntities(world, playerId, command.entityIds);
  if (owned.length === 0) {
    pushEvent(world, command.kind, "NO_SELECTION");
    return;
  }
  for (const entity of owned) {
    if (command.kind === "stop") {
      entity.order = { kind: "idle" };
    } else if (command.kind === "move") {
      entity.order = makeMoveOrder(world, entity, command.target, "move");
    } else if (command.kind === "attackMove") {
      entity.order = makeMoveOrder(world, entity, command.target, "attackMove");
    } else if (command.kind === "attackEntity") {
      entity.order = { kind: "attack", targetId: command.targetId };
    } else if (command.kind === "gather") {
      if (entity.defId === "silt_harvester" && world.entities.get(command.targetId)?.kind === "resource") {
        entity.order = { kind: "gather", targetId: command.targetId, phase: "to_node", timer: 0 };
      }
    }
  }
  pushEvent(world, command.kind, "OK");
}

function getOwnedEntities(world: WorldState, playerId: PlayerId, ids: EntityId[]) {
  const unique = [...new Set(ids)].sort((a, b) => a - b);
  return unique
    .map((id) => world.entities.get(id))
    .filter((entity): entity is Entity => !!entity && entity.playerId === playerId && entity.completed && entity.kind === "unit");
}

function makeMoveOrder(world: WorldState, entity: Entity, target: Vec2, kind: "move" | "attackMove"): EntityOrder {
  const diagnostics = diagnosticsFor(world);
  diagnostics.pathRequests += 1;
  const path = cachedPath(world, { x: entity.x, z: entity.z }, target);
  diagnostics.maxPathLength = Math.max(diagnostics.maxPathLength, path.length);
  if (path.length === 0 && (entity.x !== Math.round(target.x) || entity.z !== Math.round(target.z))) {
    diagnostics.pathFailures += 1;
  }
  return { kind, target, path, cursor: 0 };
}

function cachedPath(world: WorldState, start: Vec2, target: Vec2) {
  const sx = Math.round(start.x);
  const sz = Math.round(start.z);
  const gx = Math.round(target.x);
  const gz = Math.round(target.z);
  const cache = pathCacheFor(world);
  const key = `${sx},${sz}->${gx},${gz}`;
  const diagnostics = diagnosticsFor(world);
  const cached = cache.get(key);
  if (cached) {
    diagnostics.pathCacheHits += 1;
    return clonePath(cached);
  }

  diagnostics.pathSearches += 1;
  const path = findPath(world.map, { x: sx, z: sz }, { x: gx, z: gz });
  cache.set(key, clonePath(path));
  diagnostics.pathCacheSize = cache.size;
  return path;
}

function placeBuilding(world: WorldState, playerId: PlayerId, buildingId: DefinitionId, at: Vec2): ResultCode {
  const def = definitions[buildingId];
  const player = world.players[playerId];
  if (!def || def.kind !== "building") return "INVALID_TARGET";
  if (!hasPrerequisites(world, playerId, buildingId)) return "MISSING_PREREQUISITE";
  if (player.resources < def.cost) return "INSUFFICIENT_RESOURCES";
  if (!canPlace(world, at, def.footprint, playerId)) return "INVALID_PLACEMENT";
  player.resources -= def.cost;
  const site = addEntity(world, buildingId, "construction", playerId, Math.round(at.x), Math.round(at.z), false);
  site.hp = Math.max(1, Math.floor(def.hp * 0.35));
  site.queue.push({
    id: buildingId,
    remainingTicks: def.buildTicks,
    totalTicks: def.buildTicks,
    kind: "building",
    paidCost: def.cost,
    progressMilli: 0,
  });
  return "OK";
}

function cancelConstruction(world: WorldState, playerId: PlayerId, siteId: EntityId): ResultCode {
  const site = world.entities.get(siteId);
  if (!site || site.playerId !== playerId || site.kind !== "construction") return "NOT_OWNED";
  const item = site.queue[0];
  if (!item) return "EMPTY_QUEUE";
  world.players[playerId].resources += refundFor(item, 0);
  world.entities.delete(site.id);
  return "OK";
}

function enqueueProduction(world: WorldState, playerId: PlayerId, producerId: EntityId, unitId: DefinitionId): ResultCode {
  const producer = world.entities.get(producerId);
  const unitDef = definitions[unitId];
  if (!producer || producer.playerId !== playerId || !producer.completed) return "NOT_OWNED";
  const producerDef = producer.defId === "silt_vein" ? undefined : definitions[producer.defId];
  if (!unitDef || unitDef.kind !== "unit" || !producerDef?.canProduce?.includes(unitId)) return "NO_PRODUCTION";
  if (!hasPrerequisites(world, playerId, unitId)) return "MISSING_PREREQUISITE";
  if (world.players[playerId].resources < unitDef.cost) return "INSUFFICIENT_RESOURCES";
  world.players[playerId].resources -= unitDef.cost;
  producer.queue.push({
    id: unitId,
    remainingTicks: unitDef.buildTicks,
    totalTicks: unitDef.buildTicks,
    kind: "unit",
    paidCost: unitDef.cost,
    progressMilli: 0,
  });
  return "OK";
}

function enqueueUpgrade(world: WorldState, playerId: PlayerId, producerId: EntityId): ResultCode {
  const producer = world.entities.get(producerId);
  const player = world.players[playerId];
  if (!producer || producer.playerId !== playerId || producer.defId !== "assembly_dock") return "NO_PRODUCTION";
  if (player.upgrades.reinforced_permit) return "ALREADY_RESEARCHED";
  if (player.resources < 900) return "INSUFFICIENT_RESOURCES";
  player.resources -= 900;
  producer.queue.push({
    id: "reinforced_permit",
    remainingTicks: 900,
    totalTicks: 900,
    kind: "upgrade",
    paidCost: 900,
    progressMilli: 0,
  });
  return "OK";
}

function cancelQueueItem(
  world: WorldState,
  playerId: PlayerId,
  producerId: EntityId,
  expectedKind: "unit" | "upgrade",
  queueIndex: number,
): ResultCode {
  const producer = world.entities.get(producerId);
  if (!producer || producer.playerId !== playerId || !producer.completed) return "NOT_OWNED";
  const item = producer.queue[queueIndex];
  if (!item) return "EMPTY_QUEUE";
  if (item.kind !== expectedKind) return "INVALID_TARGET";
  producer.queue.splice(queueIndex, 1);
  world.players[playerId].resources += refundFor(item, queueIndex);
  return "OK";
}

function setRallyPoint(world: WorldState, playerId: PlayerId, producerId: EntityId, target: Vec2): ResultCode {
  const producer = world.entities.get(producerId);
  if (!producer || producer.playerId !== playerId || !producer.completed || producer.defId === "silt_vein") return "NOT_OWNED";
  const def = definitions[producer.defId];
  if (!def.canProduce || !isPassable(world.map, Math.round(target.x), Math.round(target.z))) return "INVALID_TARGET";
  producer.rally = { x: Math.round(target.x), z: Math.round(target.z) };
  return "OK";
}

function refundFor(item: { paidCost: number; remainingTicks: number; totalTicks: number; progressMilli: number }, queueIndex: number) {
  if (queueIndex > 0 || (item.remainingTicks === item.totalTicks && item.progressMilli === 0)) return item.paidCost;
  const workRemainingMilli = item.remainingTicks * 1000 - item.progressMilli;
  const totalWorkMilli = Math.max(1, item.totalTicks * 1000);
  return Math.floor(item.paidCost * Math.max(0, workRemainingMilli) * 0.75 / totalWorkMilli);
}

function hasPrerequisites(world: WorldState, playerId: PlayerId, id: DefinitionId) {
  const def = definitions[id];
  if (id === "bulwark_car" && !world.players[playerId].upgrades.reinforced_permit) return false;
  return (def.prerequisites ?? []).every((prereq) =>
    [...world.entities.values()].some((entity) => entity.playerId === playerId && entity.defId === prereq && entity.completed),
  );
}

function canPlace(world: WorldState, at: Vec2, footprint: number, playerId: PlayerId) {
  const x0 = Math.round(at.x - Math.floor(footprint / 2));
  const z0 = Math.round(at.z - Math.floor(footprint / 2));
  for (let z = z0; z < z0 + footprint; z += 1) {
    for (let x = x0; x < x0 + footprint; x += 1) {
      if (!isBuildable(world.map, x, z)) return false;
      if ([...world.entities.values()].some((entity) => entity.completed && Math.abs(entity.x - x) < 2 && Math.abs(entity.z - z) < 2)) {
        return false;
      }
    }
  }
  return [...world.entities.values()].some((entity) => {
    if (entity.playerId !== playerId || !entity.completed || entity.defId === "silt_vein") return false;
    const network = entity.defId === "core_hub" ? 11 : entity.defId === "relay_pylon" ? 9 : 0;
    return network > 0 && distance(entity, at) <= network;
  });
}

function updateOrders(world: WorldState) {
  for (const entity of sortedEntities(world)) {
    if (!entity.completed || entity.kind !== "unit") continue;
    if (entity.cooldown && entity.cooldown > 0) entity.cooldown -= 1;
    if (entity.order.kind === "move" || entity.order.kind === "attackMove") {
      if (entity.order.kind === "attackMove") {
        const target = nearestEnemy(world, entity, 8);
        if (target) {
          entity.order = { kind: "attack", targetId: target.id };
          continue;
        }
      }
      followPath(entity);
    } else if (entity.order.kind === "gather") {
      updateGather(world, entity);
    }
  }
}

function followPath(entity: Entity) {
  if (entity.order.kind !== "move" && entity.order.kind !== "attackMove") return;
  const next = entity.order.path[entity.order.cursor];
  if (!next) {
    entity.order = { kind: "idle" };
    return;
  }
  const def = definitions[entity.defId as DefinitionId];
  const ticks = def.speedTicksPerCell ?? 8;
  entity.moveTimer = (entity.moveTimer ?? 0) + 1;
  if (entity.moveTimer < ticks) return;
  entity.moveTimer = 0;
  entity.x = next.x;
  entity.z = next.z;
  entity.order.cursor += 1;
}

function updateGather(world: WorldState, harvester: Entity) {
  if (harvester.order.kind !== "gather") return;
  const node = world.entities.get(harvester.order.targetId);
  if (!node || node.kind !== "resource" || (node.resources ?? 0) <= 0) {
    harvester.order = { kind: "idle" };
    return;
  }
  if (harvester.order.phase === "to_node") {
    if (distance(harvester, node) > 2) {
      harvester.order = { ...harvester.order, phase: "to_node" };
      stepTowardTarget(world, harvester, { x: node.x, z: node.z });
    } else {
      harvester.order.phase = "harvesting";
      harvester.order.timer = HARVEST_TICKS;
    }
  } else if (harvester.order.phase === "harvesting") {
    harvester.order.timer -= 1;
    if (harvester.order.timer <= 0) {
      const take = Math.min(RESOURCE_CAPACITY, node.resources ?? 0);
      node.resources = (node.resources ?? 0) - take;
      harvester.cargo = take;
      harvester.order.phase = "to_refinery";
    }
  } else if (harvester.order.phase === "to_refinery") {
    const refinery = nearestOwnBuilding(world, harvester, "rectifier");
    if (!refinery) return;
    if (distance(harvester, refinery) > 2) {
      stepTowardTarget(world, harvester, { x: refinery.x, z: refinery.z });
    } else {
      harvester.order.phase = "unloading";
      harvester.order.timer = UNLOAD_TICKS;
    }
  } else if (harvester.order.phase === "unloading") {
    harvester.order.timer -= 1;
    if (harvester.order.timer <= 0) {
      world.players[harvester.playerId as PlayerId].resources += harvester.cargo ?? 0;
      harvester.cargo = 0;
      harvester.order.phase = "to_node";
    }
  }
}

function stepTowardTarget(world: WorldState, entity: Entity, target: Vec2) {
  const move = makeMoveOrder(world, entity, target, "move");
  if (move.kind === "move") stepTowardOnPath(entity, move.path);
}

function stepTowardOnPath(entity: Entity, path: Vec2[]) {
  const def = definitions[entity.defId as DefinitionId];
  entity.moveTimer = (entity.moveTimer ?? 0) + 1;
  if (entity.moveTimer < (def.speedTicksPerCell ?? 8)) return;
  entity.moveTimer = 0;
  const next = path[0];
  if (!next) return;
  entity.x = next.x;
  entity.z = next.z;
}

function updateProduction(world: WorldState) {
  for (const entity of sortedEntities(world)) {
    if (entity.queue.length === 0) continue;
    const player = world.players[entity.playerId as PlayerId];
    const efficiency = entity.kind === "construction" ? 1000 : player.powerEfficiency;
    const item = entity.queue[0];
    item.progressMilli += efficiency;
    while (item.progressMilli >= 1000 && item.remainingTicks > 0) {
      item.remainingTicks -= 1;
      item.progressMilli -= 1000;
    }
    if (item.remainingTicks > 0) continue;
    entity.queue.shift();
    if (item.kind === "building") {
      entity.kind = "building";
      entity.completed = true;
      entity.hp = definitions[entity.defId as DefinitionId].hp;
      pushEvent(world, "buildingComplete", "OK", entity.id, undefined, undefined, definitions[entity.defId as DefinitionId].label);
    } else if (item.kind === "unit") {
      const rally = entity.rally ?? { x: entity.x + 3, z: entity.z };
      const unit = addEntity(world, item.id as DefinitionId, "unit", entity.playerId as PlayerId, entity.x + 2, entity.z + 1, true);
      unit.order = makeMoveOrder(world, unit, rally, "move");
      pushEvent(world, "unitReady", "OK", unit.id, undefined, undefined, definitions[item.id as DefinitionId].label);
    } else if (item.kind === "upgrade") {
      world.players[entity.playerId as PlayerId].upgrades.reinforced_permit = true;
      pushEvent(world, "upgradeComplete", "OK", entity.id, undefined, undefined, "重构许可");
    }
  }
}

function updateCombat(world: WorldState) {
  const damage = new Map<EntityId, number>();
  for (const entity of sortedEntities(world)) {
    if (!entity.completed || entity.kind === "resource") continue;
    if (entity.cooldown && entity.cooldown > 0) continue;
    const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
    if (!def?.weaponId) continue;
    const weapon = weapons[def.weaponId];
    let target: Entity | undefined;
    if (entity.order.kind === "attack") target = world.entities.get(entity.order.targetId);
    target ??= nearestEnemy(world, entity, weapon.range);
    if (!target || target.kind === "resource" || !target.completed || target.playerId === entity.playerId) continue;
    if (distance(entity, target) > weapon.range) {
      if (entity.kind === "unit") entity.order = makeMoveOrder(world, entity, { x: target.x, z: target.z }, "attackMove");
      continue;
    }
    const targetDef = target.defId === "silt_vein" ? undefined : definitions[target.defId];
    const multiplier = targetDef ? weapon.multipliers[targetDef.armor] : 1;
    const value = Math.floor(weapon.damage * multiplier);
    damage.set(target.id, (damage.get(target.id) ?? 0) + value);
    pushEvent(world, "weaponFire", "OK", entity.id, target.id, value, def.weaponId);
    entity.cooldown = weapon.cooldownTicks;
  }
  for (const [id, value] of [...damage.entries()].sort((a, b) => a[0] - b[0])) {
    const target = world.entities.get(id);
    if (target) {
      target.hp -= value;
      pushEvent(world, "damage", "OK", undefined, id, value);
    }
  }
}

function commitDeaths(world: WorldState) {
  for (const entity of sortedEntities(world)) {
    if (entity.hp > 0 || entity.kind === "resource") continue;
    world.entities.delete(entity.id);
    pushEvent(world, "death", "OK", entity.id, undefined, undefined, entity.defId);
  }
}

function recalcPower(world: WorldState) {
  for (const playerId of [1, 2] as PlayerId[]) {
    let supply = 0;
    let demand = 0;
    for (const entity of world.entities.values()) {
      if (entity.playerId !== playerId || !entity.completed || entity.defId === "silt_vein") continue;
      const def = definitions[entity.defId];
      supply += def.powerSupply ?? 0;
      demand += def.powerDemand ?? 0;
    }
    const efficiency = demand === 0 ? 1000 : Math.max(350, Math.min(1000, Math.floor((supply * 1000) / demand)));
    world.players[playerId].powerSupply = supply;
    world.players[playerId].powerDemand = demand;
    world.players[playerId].powerEfficiency = efficiency;
  }
}

function runAi(world: WorldState) {
  if (world.tick % 20 !== 0 || world.result !== "running") return;
  const playerId: PlayerId = 2;
  const player = world.players[playerId];
  const entities = [...world.entities.values()].filter((entity) => entity.playerId === playerId && entity.completed);
  const units = entities.filter((entity) => entity.kind === "unit" && entity.defId !== "silt_harvester");
  const core = entities.find((entity) => entity.defId === "core_hub");
  const barracks = entities.find((entity) => entity.defId === "barracks_pod");
  const dock = entities.find((entity) => entity.defId === "assembly_dock");
  const harvesters = entities.filter((entity) => entity.defId === "silt_harvester");
  const resource = nearestResource(world, world.map.starts[2]);

  for (const harvester of harvesters) {
    if (resource && harvester.order.kind === "idle") {
      harvester.order = { kind: "gather", targetId: resource.id, phase: "to_node", timer: 0 };
      logAiDecision(world, playerId, "idle_harvester", "assign_gather", player.resources, units);
    }
  }
  if (core && !hasBuilding(world, playerId, "power_array") && player.resources >= definitions.power_array.cost) {
    placeBuilding(world, playerId, "power_array", { x: core.x - 7, z: core.z + 5 });
    logAiDecision(world, playerId, "missing_power", "place_power_array", player.resources, units);
  }
  if (core && !barracks && player.resources >= definitions.barracks_pod.cost) {
    placeBuilding(world, playerId, "barracks_pod", { x: core.x - 5, z: core.z - 7 });
    logAiDecision(world, playerId, "missing_infantry_producer", "place_barracks_pod", player.resources, units);
  }
  if (core && barracks && !dock && player.resources >= definitions.assembly_dock.cost) {
    placeBuilding(world, playerId, "assembly_dock", { x: core.x - 9, z: core.z - 3 });
    logAiDecision(world, playerId, "missing_vehicle_producer", "place_assembly_dock", player.resources, units);
  }
  if (barracks && player.resources >= definitions.anchor_squad.cost && barracks.queue.length < 2) {
    enqueueProduction(world, playerId, barracks.id, "anchor_squad");
    logAiDecision(world, playerId, "barracks_queue_open", "produce_anchor_squad", player.resources, units);
  }
  if (dock && player.resources >= definitions.line_skiff.cost && dock.queue.length < 2) {
    const unitId = units.length > 8 ? "silt_harvester" : "line_skiff";
    enqueueProduction(world, playerId, dock.id, unitId);
    logAiDecision(world, playerId, "dock_queue_open", `produce_${unitId}`, player.resources, units);
  }
  if (units.length >= 7 || world.tick > 8 * 60 * TICKS_PER_SECOND) {
    const target = world.map.starts[1];
    let ordered = 0;
    for (const unit of units) {
      if (unit.order.kind === "idle") {
        unit.order = makeMoveOrder(world, unit, target, "attackMove");
        ordered += 1;
      }
    }
    if (ordered > 0) logAiDecision(world, playerId, "attack_threshold_met", `attack_wave_${ordered}`, player.resources, units);
  }
}

function checkObjectives(world: WorldState) {
  const hub1 = [...world.entities.values()].some((entity) => entity.playerId === 1 && entity.defId === "core_hub");
  const hub2 = [...world.entities.values()].some((entity) => entity.playerId === 2 && entity.defId === "core_hub");
  if ((!hub1 || world.players[1].defeated) && (!hub2 || world.players[2].defeated)) world.result = "draw";
  else if (!hub1 || world.players[1].defeated) world.result = "player2";
  else if (!hub2 || world.players[2].defeated) world.result = "player1";
}

function makeSnapshot(world: WorldState, playerId: PlayerId): PlayerViewSnapshot {
  const visibleCells = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const own = [...world.entities.values()].filter((entity) => entity.playerId === playerId && entity.completed);
  for (const entity of own) {
    const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
    const vision = def?.vision ?? 0;
    for (let z = entity.z - vision; z <= entity.z + vision; z += 1) {
      for (let x = entity.x - vision; x <= entity.x + vision; x += 1) {
        if (x < 0 || z < 0 || x >= MAP_SIZE || z >= MAP_SIZE) continue;
        if (Math.hypot(entity.x - x, entity.z - z) <= vision) {
          visibleCells[cellIndex(world.map, x, z)] = 1;
          world.explored[playerId][cellIndex(world.map, x, z)] = 1;
        }
      }
    }
  }
  const entities = [...world.entities.values()]
    .filter((entity) => entity.playerId === playerId || entity.kind === "resource" || visibleCells[cellIndex(world.map, entity.x, entity.z)])
    .map((entity) => ({ ...entity, queue: entity.queue.map((item) => ({ ...item })), order: { ...entity.order } }) as Entity);
  const player = world.players[playerId];
  return {
    tick: world.tick,
    playerId,
    resources: player.resources,
    powerSupply: player.powerSupply,
    powerDemand: player.powerDemand,
    powerEfficiency: player.powerEfficiency,
    upgrades: { ...player.upgrades },
    result: world.result,
    visibleCells,
    exploredCells: world.explored[playerId].slice(),
    entities,
    recentEvents: world.events.slice(-40),
    diagnostics: makeDiagnosticsSnapshot(world),
  };
}

function sortedEntities(world: WorldState) {
  return [...world.entities.values()].sort((a, b) => a.id - b.id);
}

function nearestEnemy(world: WorldState, entity: Entity, maxRange: number) {
  let best: Entity | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of sortedEntities(world)) {
    if (candidate.playerId === 0 || candidate.playerId === entity.playerId || !candidate.completed) continue;
    const d = distance(entity, candidate);
    if (d <= maxRange && d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

function nearestResource(world: WorldState, point: Vec2) {
  let best: Entity | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const entity of sortedEntities(world)) {
    if (entity.kind !== "resource" || (entity.resources ?? 0) <= 0) continue;
    const d = distance(point, entity);
    if (d < bestDistance) {
      best = entity;
      bestDistance = d;
    }
  }
  return best;
}

function nearestOwnBuilding(world: WorldState, entity: Entity, defId: DefinitionId) {
  let best: Entity | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of sortedEntities(world)) {
    if (candidate.playerId !== entity.playerId || candidate.defId !== defId || !candidate.completed) continue;
    const d = distance(entity, candidate);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

function hasBuilding(world: WorldState, playerId: PlayerId, defId: DefinitionId) {
  return [...world.entities.values()].some((entity) => entity.playerId === playerId && entity.defId === defId && entity.completed);
}

function distance(a: Vec2, b: Vec2) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function pushEvent(
  world: WorldState,
  kind: string,
  resultCode: ResultCode,
  sourceId?: EntityId,
  targetId?: EntityId,
  value?: number,
  message?: string,
) {
  const event: SimEvent = {
    tick: world.tick,
    ordinal: world.events.length,
    kind,
    sourceId,
    targetId,
    resultCode,
    value,
    message,
  };
  world.events.push(event);
  if (world.events.length > 200) world.events.shift();
}

function createDiagnostics(): DiagnosticsSnapshot {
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
    commandsAccepted: 0,
    commandsExecuted: 0,
    longestStepMs: 0,
    lastStepMs: 0,
    aiDecisions: [],
  };
}

function diagnosticsFor(world: WorldState) {
  let diagnostics = diagnosticsByWorld.get(world);
  if (!diagnostics) {
    diagnostics = createDiagnostics();
    diagnosticsByWorld.set(world, diagnostics);
  }
  return diagnostics;
}

function pathCacheFor(world: WorldState) {
  let cache = pathCacheByWorld.get(world);
  if (!cache) {
    cache = new Map();
    pathCacheByWorld.set(world, cache);
  }
  return cache;
}

function makeDiagnosticsSnapshot(world: WorldState): DiagnosticsSnapshot {
  const diagnostics = diagnosticsFor(world);
  const entities = [...world.entities.values()];
  const pathCache = pathCacheFor(world);
  return {
    ...diagnostics,
    pathCacheSize: pathCache.size,
    entityCount: entities.length,
    unitCount: entities.filter((entity) => entity.kind === "unit").length,
    buildingCount: entities.filter((entity) => entity.kind === "building" || entity.kind === "construction").length,
    resourceNodeCount: entities.filter((entity) => entity.kind === "resource" && (entity.resources ?? 0) > 0).length,
    aiDecisions: diagnostics.aiDecisions.map((decision) => ({ ...decision })),
  };
}

function logAiDecision(world: WorldState, playerId: PlayerId, reason: string, action: string, resourceBalance: number, units: Entity[]) {
  const diagnostics = diagnosticsFor(world);
  diagnostics.aiDecisions.push({
    tick: world.tick,
    playerId,
    reason,
    action,
    resourceBalance,
    knownArmyValue: estimateArmyValue(units),
  });
  if (diagnostics.aiDecisions.length > 20) diagnostics.aiDecisions.shift();
}

function estimateArmyValue(units: Entity[]) {
  return units.reduce((sum, entity) => {
    if (entity.defId === "silt_vein") return sum;
    return sum + (definitions[entity.defId].cost ?? 0);
  }, 0);
}

function nowMs() {
  return globalThis.performance?.now?.() ?? Date.now();
}

function roundMs(value: number) {
  return Math.round(value * 1000) / 1000;
}

function cloneCommand<T extends Command>(command: T): T {
  return JSON.parse(JSON.stringify(command)) as T;
}

function cloneEnvelope(envelope: CommandEnvelope): CommandEnvelope {
  return {
    ...envelope,
    command: cloneCommand(envelope.command),
  };
}

function clonePath(path: Vec2[]) {
  return path.map((point) => ({ x: point.x, z: point.z }));
}

export function getSelectedSummary(snapshot: PlayerViewSnapshot, selectedIds: EntityId[]) {
  const selected = snapshot.entities.filter((entity) => selectedIds.includes(entity.id));
  const first = selected[0];
  return {
    count: selected.length,
    first,
    label: first?.defId === "silt_vein" ? "相壤矿脉" : first ? definitions[first.defId].label : "未选择",
  };
}

export function nearestOwnedIdleHarvester(world: WorldState, playerId: PlayerId) {
  return [...world.entities.values()].find(
    (entity) => entity.playerId === playerId && entity.defId === "silt_harvester" && entity.completed && entity.order.kind === "idle",
  );
}

export function qaSpawnCompletedUnit(world: WorldState, playerId: PlayerId, unitId: DefinitionId, at: Vec2) {
  const def = definitions[unitId];
  if (!def || def.kind !== "unit") {
    throw new Error(`QA spawn only supports unit definitions: ${unitId}`);
  }
  const x = Math.round(at.x);
  const z = Math.round(at.z);
  if (!isPassable(world.map, x, z)) {
    throw new Error(`QA spawn point is not passable: ${unitId} at ${x},${z}`);
  }

  // 仅供自动化压力/平衡场景构造代表性战场态；不要接入玩家命令、UI 或经济流程。
  return addEntity(world, unitId, "unit", playerId, x, z, true);
}

export function qaSpawnCompletedBuilding(world: WorldState, playerId: PlayerId, buildingId: DefinitionId, at: Vec2) {
  const def = definitions[buildingId];
  if (!def || def.kind !== "building") {
    throw new Error(`QA spawn only supports building definitions: ${buildingId}`);
  }
  const x = Math.round(at.x);
  const z = Math.round(at.z);
  if (!isBuildable(world.map, x, z)) {
    throw new Error(`QA spawn point is not buildable: ${buildingId} at ${x},${z}`);
  }

  // 仅供自动化与浏览器视觉 QA 构造静态战场态；不要接入玩家命令、UI 或经济流程。
  return addEntity(world, buildingId, "building", playerId, x, z, true);
}
