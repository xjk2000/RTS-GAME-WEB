import { definitions, validateContent, weapons } from "./content";
import { aiDifficultySettings, PLAYER_STARTING_RESOURCES } from "./aiDifficulty";
import { factionFor } from "./factions";
import { hashWorld } from "./hash";
import { cellIndex, fixedStartLocations, inBounds, isBuildable, isPassable, makeDusklineMap, randomStartLocations, validateMap } from "./map";
import { matchSlotsForMode, type MatchSlot } from "./modes";
import { findPathWithOptions, pathCellKey } from "./pathfinding";
import { technologyFor } from "./technology";
import {
  MAP_SIZE,
  TICKS_PER_SECOND,
  type AiDifficulty,
  type Command,
  type CommandEnvelope,
  type CommandReplay,
  type CombatDomain,
  type DefinitionId,
  type DiagnosticsSnapshot,
  type Entity,
  type EntityId,
  type EntityOrder,
  type FactionId,
  type MatchModeId,
  type MapVariantId,
  type PlayerId,
  type PlayerState,
  type PlayerViewSnapshot,
  type ResultCode,
  type SimEvent,
  type StartingArmySize,
  type UpgradeId,
  type Vec2,
  type WorldState,
} from "./types";

const RESOURCE_CAPACITY = 300;
const HARVEST_TICKS = 14 * TICKS_PER_SECOND;
const UNLOAD_TICKS = 4 * TICKS_PER_SECOND;
const MOVING_BLOCKER_YIELD_TICKS = 8;
const REPAIR_HP_PER_RESOURCE = 4;
const REPAIR_CHUNK_RATIO = 0.25;
const SELL_REFUND_RATIO = 0.5;
const PRODUCER_SPEED_BONUS_PER_EXTRA_MILLI = 5;
const diagnosticsByWorld = new WeakMap<WorldState, DiagnosticsSnapshot>();
const pathCacheByWorld = new WeakMap<WorldState, Map<string, Vec2[]>>();
const footprintBlockCacheByWorld = new WeakMap<WorldState, Map<string, Set<string>>>();
const terrainFootprintBlockCacheByWorld = new WeakMap<WorldState, Map<string, Set<string>>>();
const aiIntelByWorld = new WeakMap<WorldState, Map<PlayerId, Map<EntityId, { defId: DefinitionId; lastSeenTick: number }>>>();
const visibleCellsByWorld = new WeakMap<WorldState, Map<PlayerId, { tick: number; signalOverwatch: boolean; cells: Uint8Array }>>();
const visionOffsetsByRadius = new Map<number, Array<[number, number]>>();
const FORMATION_PATH_RESERVATION_LIMIT = 12;
const FORMATION_CORRIDOR_RESERVATION_STEPS = 5;
const FORMATION_PACE_UNIT_LIMIT = 8;
const AI_INTEL_MEMORY_TICKS = 45 * TICKS_PER_SECOND;
const COMBAT_SUPPORT_RADIUS = 4;

type TrafficReservations = Map<string, EntityId>;
type SimulationOptions = {
  randomizeStarts?: boolean;
  startingBase?: "full" | "coreOnly";
  faction1?: FactionId;
  faction2?: FactionId;
  mapVariant?: MapVariantId;
  matchMode?: MatchModeId;
  aiDifficulty?: AiDifficulty;
  startingArmySize?: StartingArmySize;
};

const ALL_PLAYER_IDS = [1, 2, 3, 4, 5] as const;

function areAllied(world: WorldState, first: PlayerId | 0, second: PlayerId | 0) {
  if (first === 0 || second === 0) return false;
  return world.players[first].teamId === world.players[second].teamId;
}

function areFriendlyForTraffic(world: WorldState, first: PlayerId | 0, second: PlayerId | 0) {
  return first === second || (world.matchMode !== "1v1" && areAllied(world, first, second));
}

export type SimulationHost = {
  world: WorldState;
  enqueue(playerId: PlayerId, command: Command): ResultCode;
  step(ticks?: number): void;
  snapshot(playerId: PlayerId): PlayerViewSnapshot;
  exportReplay(): CommandReplay;
};

export function createSimulation(seed = 20260810, options: SimulationOptions = {}): SimulationHost {
  validateContent();
  const randomizeStarts = options.randomizeStarts ?? false;
  const startingBase = options.startingBase ?? "full";
  const mapVariant = options.mapVariant ?? "mingxi_plateau";
  const matchMode = options.matchMode ?? "1v1";
  const aiDifficulty = options.aiDifficulty ?? "normal";
  const startingArmySize = options.startingArmySize ?? 0;
  const slots = matchSlotsForMode(matchMode, {
    player: options.faction1 ?? "dawn_union",
    ai: options.faction2 ?? "tide_syndicate",
  });
  const activePlayerIds = slots.map((slot) => slot.id);
  const starts = randomizeStarts ? randomStartLocations(activePlayerIds, seed) : fixedStartLocations(activePlayerIds);
  const map = makeDusklineMap(starts, mapVariant);
  validateMap(map);
  const slotById = new Map(slots.map((slot) => [slot.id, slot]));

  const world: WorldState = {
    tick: 0,
    seed,
    nextEntityId: 1,
    matchMode,
    aiDifficulty,
    activePlayerIds,
    players: Object.fromEntries(ALL_PLAYER_IDS.map((id) => [id, createPlayer(id, slotById.get(id), aiDifficulty)])) as Record<PlayerId, PlayerState>,
    entities: new Map(),
    events: [],
    explored: Object.fromEntries(ALL_PLAYER_IDS.map((id) => [id, new Uint8Array(MAP_SIZE * MAP_SIZE)])) as Record<PlayerId, Uint8Array>,
    result: "running",
    map,
  };
  const commandQueue: CommandEnvelope[] = [];
  const commandLog: CommandEnvelope[] = [];
  const checkpoints = new Map<number, string>();
  const diagnostics = createDiagnostics();
  diagnosticsByWorld.set(world, diagnostics);
  pathCacheByWorld.set(world, new Map());
  footprintBlockCacheByWorld.set(world, new Map());
  terrainFootprintBlockCacheByWorld.set(world, new Map());

  for (const playerId of activePlayerIds) seedPlayerBase(world, playerId, map.starts[playerId], startingBase, startingArmySize);
  addStartingResources(world);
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
        randomizeStarts,
        startingBase,
        faction1: world.players[1].factionId,
        faction2: world.players[2].factionId,
        mapVariant: world.map.variant,
        matchMode: world.matchMode,
        aiDifficulty: world.aiDifficulty,
        startingArmySize,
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

  const sim = createSimulation(replay.seed, {
    randomizeStarts: replay.randomizeStarts ?? false,
    startingBase: replay.startingBase ?? "full",
    faction1: replay.faction1,
    faction2: replay.faction2,
    mapVariant: replay.mapVariant,
    matchMode: replay.matchMode,
    aiDifficulty: replay.aiDifficulty,
    startingArmySize: replay.startingArmySize,
  });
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

function createPlayer(id: PlayerId, slot?: MatchSlot, aiDifficulty: AiDifficulty = "normal"): PlayerState {
  return {
    id,
    active: Boolean(slot),
    isAi: slot?.isAi ?? false,
    teamId: slot?.teamId ?? 3,
    colorId: slot?.colorId ?? "lime",
    label: slot?.label ?? "未启用",
    factionId: slot?.factionId ?? "dawn_union",
    resources: slot ? (slot.isAi ? aiDifficultySettings[aiDifficulty].startingResources : PLAYER_STARTING_RESOURCES) : 0,
    defeated: !slot,
    powerSupply: 0,
    powerDemand: 0,
    powerEfficiency: 1000,
    sequence: 1,
    upgrades: {},
    buildingQueue: [],
    pendingPlacements: {},
  };
}

function seedPlayerBase(
  world: WorldState,
  playerId: PlayerId,
  start: Vec2,
  startingBase: SimulationOptions["startingBase"],
  startingArmySize: StartingArmySize,
) {
  addEntity(world, "core_hub", "building", playerId, start.x, start.z, true);
  const openingX = playerId === 1 ? 1 : playerId === 2 ? -1 : Math.sign(MAP_SIZE / 2 - start.x) || 1;
  const openingZ = playerId === 1 ? 1 : playerId === 2 ? -1 : Math.sign(MAP_SIZE / 2 - start.z) || 1;
  if (startingBase === "coreOnly") {
    seedStartingArmy(world, playerId, start, openingX, openingZ, startingArmySize);
    return;
  }
  addEntity(world, "rectifier", "building", playerId, start.x + openingX * 6, start.z, true);
  addEntity(world, "silt_harvester", "unit", playerId, start.x + openingX * 4, start.z + openingZ * 4, true);
  addEntity(world, "vector_team", "unit", playerId, start.x + openingX, start.z + openingZ * 7, true);
  addEntity(world, "anchor_squad", "unit", playerId, start.x + openingX * 2, start.z + openingZ * 7, true);
  addEntity(world, "line_skiff", "unit", playerId, start.x + openingX * 5, start.z + openingZ * 7, true);
}

function seedStartingArmy(world: WorldState, playerId: PlayerId, start: Vec2, openingX: number, openingZ: number, startingArmySize: StartingArmySize) {
  const roster: DefinitionId[] = ["vector_team", "anchor_squad", "line_skiff", "vector_team", "anchor_squad", "line_skiff"];
  for (let index = 0; index < startingArmySize; index += 1) {
    const row = Math.floor(index / 3);
    const column = index % 3;
    addEntity(world, roster[index], "unit", playerId, start.x + openingX * (3 + column), start.z + openingZ * (5 + row * 2), true);
  }
}

function addResource(world: WorldState, x: number, z: number, resources: number) {
  const entity = addEntity(world, "silt_vein", "resource", 0, x, z, true);
  entity.hp = 999999;
  entity.resources = resources;
}

function addStartingResources(world: WorldState) {
  const nodes = world.map.resourceSpawns ?? [
    { x: 11, z: 30, resources: 12000 },
    { x: 30, z: 12, resources: 14000 },
    { x: 85, z: 30, resources: 12000 },
    { x: 65, z: 12, resources: 14000 },
    { x: 11, z: 65, resources: 12000 },
    { x: 30, z: 84, resources: 14000 },
    { x: 85, z: 65, resources: 12000 },
    { x: 65, z: 84, resources: 14000 },
  ];
  for (const node of nodes) addResource(world, node.x, node.z, node.resources);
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
    colorId: playerId === 0 ? undefined : world.players[playerId].colorId,
    x,
    z,
    hp: def?.hp ?? 1,
    completed,
    cooldown: 0,
    moveTimer: 0,
    navigation: { blockedTicks: 0, detourCooldownTicks: 0 },
    bodyHeading: initialHeadingForPlayer(playerId),
    turretHeading: initialHeadingForPlayer(playerId),
    cargo: def?.canHarvest ? 0 : undefined,
    order: { kind: "idle" },
    queue: [],
    rally: def?.kind === "building" ? { x: x + 3, z } : undefined,
  };
  world.nextEntityId += 1;
  world.entities.set(entity.id, entity);
  return entity;
}

function initialHeadingForPlayer(playerId: PlayerId | 0) {
  if (playerId === 2) return Math.PI * 0.75;
  return -Math.PI * 0.25;
}

function executeCommand(world: WorldState, envelope: CommandEnvelope) {
  const { command, playerId } = envelope;
  if (command.kind === "surrender") {
    world.players[playerId].defeated = true;
    pushEvent(world, "surrender", "OK", undefined, undefined, undefined, "投降");
    return;
  }
  if (command.kind === "enqueueBuilding") {
    const result = enqueueBuilding(world, playerId, command.buildingId);
    pushEvent(world, "enqueueBuilding", result, undefined, undefined, undefined, definitions[command.buildingId].label);
    return;
  }
  if (command.kind === "placeBuilding") {
    const result = placeBuilding(world, playerId, command.buildingId, command.at);
    pushEvent(world, "placeBuilding", result, undefined, undefined, undefined, definitions[command.buildingId].label);
    return;
  }
  if (command.kind === "cancelBuilding") {
    const result = cancelBuilding(world, playerId, command.buildingId, command.queueIndex ?? 0);
    pushEvent(world, "cancelBuilding", result, undefined, undefined, undefined, command.buildingId ? definitions[command.buildingId].label : "取消建造");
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
    const result = enqueueUpgrade(world, playerId, command.producerId, command.upgradeId);
    pushEvent(world, "enqueueUpgrade", result, command.producerId, undefined, undefined, technologyFor(command.upgradeId).label);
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
  if (command.kind === "repairBuilding") {
    const result = repairBuilding(world, playerId, command.targetId);
    pushEvent(world, "repairBuilding", result, undefined, command.targetId, undefined, result === "OK" ? "修理建筑" : "无法修理");
    return;
  }
  if (command.kind === "sellBuilding") {
    const result = sellBuilding(world, playerId, command.targetId);
    pushEvent(world, "sellBuilding", result, command.targetId, undefined, undefined, result === "OK" ? "出售建筑" : "无法出售");
    return;
  }

  const owned = getOwnedEntities(world, playerId, command.entityIds);
  if (owned.length === 0) {
    pushEvent(world, command.kind, "NO_SELECTION", undefined, unitCommandTargetId(command), undefined, "没有可用单位");
    return;
  }
  const formationTargets =
    command.kind === "move" || command.kind === "attackMove" ? assignFormationTargets(world, owned, command.target) : new Map<EntityId, Vec2>();
  const formationUnits = new Map(owned.map((entity) => [entity.id, entity]));
  const commandStaticBlocked = command.kind === "move" || command.kind === "attackMove" ? staticBlockedCells(world) : undefined;
  const formationPaceTicks = command.kind === "move" || command.kind === "attackMove" ? formationPaceTicksPerCell(owned) : undefined;
  const formationCorridorReservations = new Map<EntityId, Set<string>>();
  let applied = false;
  for (const entity of owned) {
    if (command.kind === "stop") {
      stopMovement(entity);
      entity.order = { kind: "idle" };
      applied = true;
    } else if (command.kind === "move") {
      const target = formationTargets.get(entity.id) ?? command.target;
      if (!isPassableForEntity(world, entity, Math.round(target.x), Math.round(target.z))) continue;
      const order = makeFormationMoveOrder(world, entity, target, "move", formationTargets, formationUnits, commandStaticBlocked, formationCorridorReservations, formationPaceTicks);
      if (moveOrderHasReachableTarget(entity, order)) {
        reserveFormationPath(entity, order.path, formationCorridorReservations);
        stopMovement(entity);
        entity.order = order;
        applied = true;
      }
    } else if (command.kind === "attackMove") {
      const target = formationTargets.get(entity.id) ?? command.target;
      if (!unitHasWeapon(entity)) continue;
      if (!isPassableForEntity(world, entity, Math.round(target.x), Math.round(target.z))) continue;
      const order = makeFormationMoveOrder(world, entity, target, "attackMove", formationTargets, formationUnits, commandStaticBlocked, formationCorridorReservations, formationPaceTicks);
      if (moveOrderHasReachableTarget(entity, order)) {
        reserveFormationPath(entity, order.path, formationCorridorReservations);
        stopMovement(entity);
        entity.order = order;
        applied = true;
      }
    } else if (command.kind === "attackEntity") {
      if (canAttackCommandTarget(world, entity, command.targetId)) {
        stopMovement(entity);
        entity.order = { kind: "attack", targetId: command.targetId };
        applied = true;
      }
    } else if (command.kind === "gather") {
      if (entity.defId === "silt_harvester" && world.entities.get(command.targetId)?.kind === "resource") {
        stopMovement(entity);
        entity.order = { kind: "gather", targetId: command.targetId, phase: "to_node", timer: 0 };
        applied = true;
      }
    }
  }
  const result = applied ? "OK" : "INVALID_TARGET";
  pushEvent(world, command.kind, result, undefined, unitCommandTargetId(command), undefined, unitCommandFeedback(command.kind, result));
}

function getOwnedEntities(world: WorldState, playerId: PlayerId, ids: EntityId[]) {
  const unique = [...new Set(ids)].sort((a, b) => a - b);
  return unique
    .map((id) => world.entities.get(id))
    .filter((entity): entity is Entity => !!entity && entity.playerId === playerId && entity.completed && entity.kind === "unit");
}

function moveOrderHasReachableTarget(entity: Entity, order: Extract<EntityOrder, { kind: "move" | "attackMove" }>) {
  return order.path.length > 0 || (Math.round(entity.x) === Math.round(order.target.x) && Math.round(entity.z) === Math.round(order.target.z));
}

function formationPaceTicksPerCell(units: Entity[]) {
  if (units.length <= 1 || units.length > FORMATION_PACE_UNIT_LIMIT) return undefined;
  return Math.max(...units.map((entity) => definitions[entity.defId as DefinitionId]?.speedTicksPerCell ?? 8));
}

function canAttackCommandTarget(world: WorldState, entity: Entity, targetId: EntityId) {
  const target = world.entities.get(targetId);
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const weapon = def?.weaponId ? weapons[def.weaponId] : undefined;
  return Boolean(
    weapon &&
      target &&
      target.completed &&
      target.kind !== "resource" &&
      target.playerId !== 0 &&
      !areAllied(world, entity.playerId, target.playerId) &&
      weaponCanTarget(weapon, target),
  );
}

function unitHasWeapon(entity: Entity) {
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  return Boolean(def?.weaponId);
}

function unitCommandTargetId(command: Command) {
  return command.kind === "attackEntity" || command.kind === "gather" ? command.targetId : undefined;
}

function unitCommandFeedback(kind: Command["kind"], result: ResultCode) {
  if (result !== "OK") {
    if (kind === "move" || kind === "attackMove") return "无法到达目标";
    if (kind === "attackEntity") return "无法攻击目标";
    if (kind === "gather") return "无法采集目标";
    if (kind === "stop") return "没有可停止单位";
    return "命令无效";
  }
  if (kind === "move") return "移动指令";
  if (kind === "attackMove") return "攻击移动";
  if (kind === "attackEntity") return "攻击目标";
  if (kind === "gather") return "采集指令";
  if (kind === "stop") return "停止";
  return "命令已接收";
}

function makeMoveOrder(
  world: WorldState,
  entity: Entity,
  target: Vec2,
  kind: "move" | "attackMove",
  extraBlocked = new Set<string>(),
  baseBlocked?: Set<string>,
  paceTicksPerCell?: number,
): Extract<EntityOrder, { kind: "move" | "attackMove" }> {
  if (isAirUnit(entity)) {
    return paceTicksPerCell
      ? { kind, target, path: [{ x: roundCoord(target.x), z: roundCoord(target.z) }], cursor: 0, paceTicksPerCell }
      : { kind, target, path: [{ x: roundCoord(target.x), z: roundCoord(target.z) }], cursor: 0 };
  }
  const diagnostics = diagnosticsFor(world);
  diagnostics.pathRequests += 1;
  const domain = movementDomain(entity);
  const path = cachedPath(world, { x: entity.x, z: entity.z }, target, entityFootprint(entity), extraBlocked, baseBlocked, domain === "water" ? "water" : "ground");
  diagnostics.maxPathLength = Math.max(diagnostics.maxPathLength, path.length);
  if (extraBlocked.size === 0 && path.length === 0 && distance(entity, target) > 0.75) {
    diagnostics.pathFailures += 1;
  }
  return paceTicksPerCell ? { kind, target, path, cursor: 0, paceTicksPerCell } : { kind, target, path, cursor: 0 };
}

function makeFormationMoveOrder(
  world: WorldState,
  entity: Entity,
  target: Vec2,
  kind: "move" | "attackMove",
  formationTargets: Map<EntityId, Vec2>,
  formationUnits: Map<EntityId, Entity>,
  staticBlocked?: Set<string>,
  corridorReservations?: Map<EntityId, Set<string>>,
  paceTicksPerCell?: number,
) {
  const reservedTargets = formationPathReservedCells(entity, formationTargets, formationUnits, corridorReservations);
  if (reservedTargets.size === 0) return makeMoveOrder(world, entity, target, kind, undefined, staticBlocked, paceTicksPerCell);
  const reservedOrder = makeMoveOrder(world, entity, target, kind, reservedTargets, staticBlocked, paceTicksPerCell);
  if (moveOrderHasReachableTarget(entity, reservedOrder)) return reservedOrder;
  return makeMoveOrder(world, entity, target, kind, undefined, staticBlocked, paceTicksPerCell);
}

function formationPathReservedCells(
  entity: Entity,
  formationTargets: Map<EntityId, Vec2>,
  formationUnits: Map<EntityId, Entity>,
  corridorReservations?: Map<EntityId, Set<string>>,
) {
  const reserved = new Set<string>();
  if (formationTargets.size > FORMATION_PATH_RESERVATION_LIMIT) return reserved;
  for (const [id, target] of formationTargets) {
    if (id === entity.id) continue;
    const unit = formationUnits.get(id);
    if (!unit) continue;
    for (const cell of footprintCellKeys(target, entityFootprint(unit))) reserved.add(cell);
    const corridor = corridorReservations?.get(id);
    if (corridor) {
      for (const cell of corridor) reserved.add(cell);
    }
  }
  for (const cell of occupiedCellKeys(entity)) reserved.delete(cell);
  return reserved;
}

function reserveFormationPath(entity: Entity, path: Vec2[], corridorReservations: Map<EntityId, Set<string>>) {
  if (!path.length) return;
  const footprint = entityFootprint(entity);
  const reserved = new Set<string>();
  for (const point of path.slice(0, FORMATION_CORRIDOR_RESERVATION_STEPS)) {
    for (const cell of footprintCellKeys(point, footprint)) reserved.add(cell);
  }
  if (reserved.size > 0) corridorReservations.set(entity.id, reserved);
}

function cachedPath(
  world: WorldState,
  start: Vec2,
  target: Vec2,
  footprint: number,
  extraBlocked = new Set<string>(),
  baseBlocked?: Set<string>,
  domain: "ground" | "water" = "ground",
) {
  const sx = Math.round(start.x);
  const sz = Math.round(start.z);
  const gx = Math.round(target.x);
  const gz = Math.round(target.z);
  let blocked = new Set(baseBlocked ?? staticBlockedCells(world));
  for (const cell of extraBlocked) blocked.add(cell);
  blocked = footprintAwareBlockedCells(world, blocked, footprint, extraBlocked.size === 0, domain);
  const diagnostics = diagnosticsFor(world);
  if (extraBlocked.size > 0) {
    diagnostics.pathSearches += 1;
    return findPathWithOptions(world.map, { x: sx, z: sz }, { x: gx, z: gz }, { blocked, domain });
  }

  const cache = pathCacheFor(world);
  const key = `${domain}|${sx},${sz}->${gx},${gz}|${blockedSignature(blocked)}`;
  const cached = cache.get(key);
  if (cached) {
    diagnostics.pathCacheHits += 1;
    return clonePath(cached);
  }

  diagnostics.pathSearches += 1;
  const path = findPathWithOptions(world.map, { x: sx, z: sz }, { x: gx, z: gz }, { blocked, domain });
  cache.set(key, clonePath(path));
  diagnostics.pathCacheSize = cache.size;
  return path;
}

function footprintBlockCacheFor(world: WorldState) {
  let cache = footprintBlockCacheByWorld.get(world);
  if (!cache) {
    cache = new Map();
    footprintBlockCacheByWorld.set(world, cache);
  }
  return cache;
}

function terrainFootprintBlockCacheFor(world: WorldState) {
  let cache = terrainFootprintBlockCacheByWorld.get(world);
  if (!cache) {
    cache = new Map<string, Set<string>>();
    terrainFootprintBlockCacheByWorld.set(world, cache);
  }
  return cache;
}

function terrainFootprintBlockedCells(world: WorldState, footprint: number, domain: "ground" | "water") {
  const cache = terrainFootprintBlockCacheFor(world);
  const cacheKey = `${domain}|${footprint}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const blocked = new Set<string>();
  for (let z = 0; z < world.map.size; z += 1) {
    for (let x = 0; x < world.map.size; x += 1) {
      if (!isPassable(world.map, x, z, domain)) markCentersInvalidatedByCell(blocked, x, z, footprint, world.map.size);
      else if (footprintCells({ x, z }, footprint).some((cell) => !inBounds(cell.x, cell.z, world.map.size))) blocked.add(`${x},${z}`);
    }
  }
  cache.set(cacheKey, blocked);
  return blocked;
}

function footprintAwareBlockedCells(world: WorldState, blocked: Set<string>, footprint: number, cacheable = true, domain: "ground" | "water" = "ground") {
  if (footprint <= 1) return blocked;
  const cache = cacheable ? footprintBlockCacheFor(world) : undefined;
  const signature = cacheable ? `${domain}|${footprint}|${blockedSignature(blocked)}` : undefined;
  const cached = signature ? cache?.get(signature) : undefined;
  if (cached) return cached;

  const expanded = new Set(terrainFootprintBlockedCells(world, footprint, domain));
  for (const cell of blocked) {
    const [x, z] = cell.split(",").map(Number);
    if (Number.isFinite(x) && Number.isFinite(z)) markCentersInvalidatedByCell(expanded, x, z, footprint, world.map.size);
  }
  if (signature) cache?.set(signature, expanded);
  return expanded;
}

function markCentersInvalidatedByCell(blocked: Set<string>, x: number, z: number, footprint: number, mapSize: number) {
  const offset = Math.floor(footprint / 2);
  const minX = x - footprint + 1 + offset;
  const maxX = x + offset;
  const minZ = z - footprint + 1 + offset;
  const maxZ = z + offset;
  for (let centerZ = minZ; centerZ <= maxZ; centerZ += 1) {
    for (let centerX = minX; centerX <= maxX; centerX += 1) {
      if (inBounds(centerX, centerZ, mapSize)) blocked.add(`${centerX},${centerZ}`);
    }
  }
}

function assignFormationTargets(world: WorldState, units: Entity[], target: Vec2) {
  const result = new Map<EntityId, Vec2>();
  if (units.length <= 1) {
    if (units[0]) result.set(units[0].id, target);
    return result;
  }

  const centroid = {
    x: units.reduce((sum, entity) => sum + entity.x, 0) / units.length,
    z: units.reduce((sum, entity) => sum + entity.z, 0) / units.length,
  };
  const staticBlocked = staticBlockedCells(world);
  const assigned = new Set<string>();
  const sorted = [...units].sort((a, b) => {
    const footprintDelta = entityFootprint(b) - entityFootprint(a);
    if (footprintDelta !== 0) return footprintDelta;
    const aSpeed = definitions[a.defId as DefinitionId]?.speedTicksPerCell ?? Number.POSITIVE_INFINITY;
    const bSpeed = definitions[b.defId as DefinitionId]?.speedTicksPerCell ?? Number.POSITIVE_INFINITY;
    return bSpeed - aSpeed || a.id - b.id;
  });
  for (const unit of sorted) {
    const relative = {
      x: Math.round(unit.x - centroid.x),
      z: Math.round(unit.z - centroid.z),
    };
    const preferred = {
      x: Math.round(target.x + relative.x),
      z: Math.round(target.z + relative.z),
    };
    const candidate = nearestFormationCell(world, preferred, target, entityFootprint(unit), staticBlocked, assigned, movementDomain(unit));
    result.set(unit.id, candidate);
    for (const cell of footprintCellKeys(candidate, entityFootprint(unit))) assigned.add(cell);
  }
  return result;
}

function nearestFormationCell(
  world: WorldState,
  preferred: Vec2,
  commandTarget: Vec2,
  footprint: number,
  staticBlocked: Set<string>,
  assigned: Set<string>,
  domain: CombatDomain = "ground",
) {
  let best: Vec2 | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let radius = 0; radius <= 8; radius += 1) {
    for (let z = preferred.z - radius; z <= preferred.z + radius; z += 1) {
      for (let x = preferred.x - radius; x <= preferred.x + radius; x += 1) {
        const ring = Math.max(Math.abs(x - preferred.x), Math.abs(z - preferred.z));
        if (ring !== radius) continue;
        const point = { x, z };
        if (!formationFootprintOpen(world, point, footprint, staticBlocked, assigned, domain)) continue;
        const score = Math.hypot(x - preferred.x, z - preferred.z) * 10 + Math.hypot(x - commandTarget.x, z - commandTarget.z);
        if (score < bestScore) {
          best = point;
          bestScore = score;
        }
      }
    }
    if (best) return best;
  }
  return { x: Math.round(commandTarget.x), z: Math.round(commandTarget.z) };
}

function formationFootprintOpen(
  world: WorldState,
  center: Vec2,
  footprint: number,
  staticBlocked: Set<string>,
  assigned: Set<string>,
  domain: CombatDomain = "ground",
) {
  for (const cell of footprintCells(center, footprint)) {
    const key = pathCellKey(cell);
    if (!isPassable(world.map, cell.x, cell.z, domain) || staticBlocked.has(key) || assigned.has(key)) return false;
  }
  return true;
}

function staticBlockedCells(world: WorldState) {
  const blocked = new Set<string>();
  for (const entity of world.entities.values()) {
    if (!entity.completed) continue;
    if (entity.kind === "building" || entity.kind === "construction") {
      const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
      markFootprint(blocked, entity, def?.footprint ?? 2);
    } else if (entity.kind === "resource") {
      markFootprint(blocked, entity, 2);
    }
  }
  return blocked;
}

function markFootprint(blocked: Set<string>, center: Vec2, footprint: number) {
  for (const cell of footprintCellKeys(center, footprint)) blocked.add(cell);
}

function footprintCells(center: Vec2, footprint: number) {
  const cells: Vec2[] = [];
  const size = Math.max(1, Math.floor(footprint));
  const x0 = Math.round(center.x - Math.floor(size / 2));
  const z0 = Math.round(center.z - Math.floor(size / 2));
  for (let z = z0; z < z0 + size; z += 1) {
    for (let x = x0; x < x0 + size; x += 1) {
      cells.push({ x, z });
    }
  }
  return cells;
}

function footprintCellKeys(center: Vec2, footprint: number) {
  return footprintCells(center, footprint).map((cell) => pathCellKey(cell));
}

function entityFootprint(entity: Entity) {
  if (entity.defId === "silt_vein") return 2;
  return Math.max(1, Math.floor(definitions[entity.defId].footprint));
}

function blockedSignature(blocked: Set<string>) {
  let hash = 2166136261;
  for (const item of [...blocked].sort()) {
    for (let index = 0; index < item.length; index += 1) {
      hash ^= item.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  }
  return (hash >>> 0).toString(16);
}

function enqueueBuilding(world: WorldState, playerId: PlayerId, buildingId: DefinitionId): ResultCode {
  const def = definitions[buildingId];
  const player = world.players[playerId];
  if (!def || def.kind !== "building" || buildingId === "core_hub") return "INVALID_TARGET";
  if (!hasPrerequisites(world, playerId, buildingId)) return "MISSING_PREREQUISITE";
  if (player.resources < def.cost) return "INSUFFICIENT_RESOURCES";
  if (!hasBuilding(world, playerId, "core_hub")) return "MISSING_PREREQUISITE";
  player.resources -= def.cost;
  player.buildingQueue.push({
    id: buildingId,
    remainingTicks: def.buildTicks,
    totalTicks: def.buildTicks,
    kind: "building",
    paidCost: def.cost,
    progressMilli: 0,
  });
  return "OK";
}

function placeBuilding(world: WorldState, playerId: PlayerId, buildingId: DefinitionId, at: Vec2): ResultCode {
  const def = definitions[buildingId];
  const player = world.players[playerId];
  if (!def || def.kind !== "building") return "INVALID_TARGET";
  if (!hasPrerequisites(world, playerId, buildingId)) return "MISSING_PREREQUISITE";
  if ((player.pendingPlacements[buildingId] ?? 0) <= 0) return "EMPTY_QUEUE";
  if (!canPlace(world, at, def.footprint, playerId)) return "INVALID_PLACEMENT";
  player.pendingPlacements[buildingId] = Math.max(0, (player.pendingPlacements[buildingId] ?? 0) - 1);
  const building = addEntity(world, buildingId, "building", playerId, Math.round(at.x), Math.round(at.z), true);
  pushEvent(world, "buildingComplete", "OK", building.id, undefined, undefined, def.label);
  if (building.defId === "rectifier") {
    spawnRectifierHarvester(world, building);
  }
  return "OK";
}

function cancelBuilding(world: WorldState, playerId: PlayerId, buildingId: DefinitionId | undefined, queueIndex: number): ResultCode {
  const player = world.players[playerId];
  if (buildingId && (player.pendingPlacements[buildingId] ?? 0) > 0) {
    player.pendingPlacements[buildingId] = Math.max(0, (player.pendingPlacements[buildingId] ?? 0) - 1);
    player.resources += definitions[buildingId].cost;
    return "OK";
  }

  const index = buildingId ? player.buildingQueue.findIndex((item) => item.id === buildingId) : queueIndex;
  const item = player.buildingQueue[index];
  if (!item) return "EMPTY_QUEUE";
  player.buildingQueue.splice(index, 1);
  player.resources += refundFor(item, index);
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

function enqueueUpgrade(world: WorldState, playerId: PlayerId, producerId: EntityId, upgradeId: UpgradeId): ResultCode {
  const producer = world.entities.get(producerId);
  const player = world.players[playerId];
  const technology = technologyFor(upgradeId);
  if (!producer || producer.playerId !== playerId || producer.defId !== "tech_foundry") return "NO_PRODUCTION";
  if (player.upgrades[upgradeId] || producer.queue.some((item) => item.id === upgradeId)) return "ALREADY_RESEARCHED";
  if (!technology.prerequisites.every((prerequisite) => hasBuilding(world, playerId, prerequisite))) return "MISSING_PREREQUISITE";
  if (!(technology.upgradePrerequisites ?? []).every((prerequisite) => player.upgrades[prerequisite])) return "MISSING_PREREQUISITE";
  if (player.resources < technology.cost) return "INSUFFICIENT_RESOURCES";
  player.resources -= technology.cost;
  producer.queue.push({
    id: upgradeId,
    remainingTicks: technology.researchTicks,
    totalTicks: technology.researchTicks,
    kind: "upgrade",
    paidCost: technology.cost,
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
  const rallyCell = { x: Math.round(target.x), z: Math.round(target.z) };
  if (!def.canProduce || (!isPassable(world.map, rallyCell.x, rallyCell.z) && !isPassable(world.map, rallyCell.x, rallyCell.z, "water"))) return "INVALID_TARGET";
  producer.rally = { x: Math.round(target.x), z: Math.round(target.z) };
  return "OK";
}

function repairBuilding(world: WorldState, playerId: PlayerId, targetId: EntityId): ResultCode {
  const target = world.entities.get(targetId);
  if (!target || target.playerId !== playerId || target.kind !== "building" || !target.completed || target.defId === "silt_vein") return "NOT_OWNED";
  const def = definitions[target.defId];
  const missingHp = buildingMaxHitPoints(world, target) - target.hp;
  if (missingHp <= 0) return "INVALID_TARGET";
  const player = world.players[playerId];
  if (player.resources <= 0) return "INSUFFICIENT_RESOURCES";
  const desiredRepair = Math.max(80, Math.ceil(def.hp * REPAIR_CHUNK_RATIO));
  const affordableRepair = player.resources * REPAIR_HP_PER_RESOURCE;
  const repairHp = Math.min(missingHp, desiredRepair, affordableRepair);
  if (repairHp <= 0) return "INSUFFICIENT_RESOURCES";
  const cost = Math.ceil(repairHp / REPAIR_HP_PER_RESOURCE);
  player.resources -= cost;
  target.hp = Math.min(def.hp, target.hp + repairHp);
  pushEvent(world, "repairPulse", "OK", target.id, undefined, repairHp, def.label);
  return "OK";
}

function sellBuilding(world: WorldState, playerId: PlayerId, targetId: EntityId): ResultCode {
  const target = world.entities.get(targetId);
  if (!target || target.playerId !== playerId || target.kind !== "building" || !target.completed || target.defId === "silt_vein") return "NOT_OWNED";
  if (target.defId === "core_hub") return "INVALID_TARGET";
  const def = definitions[target.defId];
  const queueRefund = target.queue.reduce((sum, item, index) => sum + refundFor(item, index), 0);
  const refund = Math.floor(def.cost * SELL_REFUND_RATIO) + queueRefund;
  world.players[playerId].resources += refund;
  world.entities.delete(target.id);
  pushEvent(world, "sellRefund", "OK", target.id, undefined, refund, def.label);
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
  return connectedConstructionSources(world, playerId).some((entity) => distance(entity, at) <= constructionNetworkRange(entity));
}

function connectedConstructionSources(world: WorldState, playerId: PlayerId) {
  const sources = sortedEntities(world).filter(
    (entity) => entity.playerId === playerId && entity.completed && constructionNetworkRange(entity) > 0,
  );
  const connected = new Map<EntityId, Entity>();
  for (const source of sources) {
    if (source.defId === "core_hub") connected.set(source.id, source);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const source of sources) {
      if (connected.has(source.id) || source.defId !== "relay_pylon") continue;
      const linked = [...connected.values()].some((anchor) => distance(anchor, source) <= constructionNetworkRange(anchor));
      if (linked) {
        connected.set(source.id, source);
        changed = true;
      }
    }
  }

  return [...connected.values()];
}

function constructionNetworkRange(entity: Entity) {
  if (entity.defId === "core_hub") return 11;
  if (entity.defId === "relay_pylon") return 9;
  return 0;
}

function updateOrders(world: WorldState) {
  const staticBlocked = staticBlockedCells(world);
  const occupiedByDomain = {
    ground: dynamicUnitCells(world, "ground"),
    water: dynamicUnitCells(world, "water"),
    air: new Set<string>(),
  };
  const reserved: TrafficReservations = new Map();
  for (const entity of trafficSortedUnits(world)) {
    if (!world.entities.has(entity.id)) continue;
    if (!entity.completed || entity.kind !== "unit") continue;
    const occupied = occupiedByDomain[movementDomain(entity)];
    if (entity.cooldown && entity.cooldown > 0) entity.cooldown -= 1;
    tickNavigationState(entity);
    if (entity.order.kind === "idle" && entity.movement) {
      const completedYieldMove = advanceActiveMovement(entity, occupied);
      if (!completedYieldMove) {
        updateEntityFacing(world, entity);
        continue;
      }
    }
    if (entity.order.kind === "idle" && !entity.movement) clearTrafficBlock(entity);
    if (entity.defId === "silt_harvester" && entity.order.kind === "idle") {
      const resource = nearestResource(world, entity);
      if (resource) {
        entity.order = { kind: "gather", targetId: resource.id, phase: "to_node", timer: 0 };
      }
    }
    if (isAirUnit(entity)) {
      if (entity.order.kind === "attack") followAttackTarget(world, entity, staticBlocked, occupied, reserved);
      if (entity.order.kind === "move" || entity.order.kind === "attackMove") followAirPath(entity);
      updateEntityFacing(world, entity);
      continue;
    }
    if (entity.order.kind === "attack" && shouldResumeAttackMove(world, entity)) {
      resumeAttackMove(world, entity);
    }
    if (entity.order.kind === "attack") {
      followAttackTarget(world, entity, staticBlocked, occupied, reserved);
    }
    if (entity.order.kind === "move" || entity.order.kind === "attackMove") {
      if (entity.order.kind === "attackMove") {
        const def = definitions[entity.defId as DefinitionId];
        const weapon = def.weaponId ? weaponForEntity(world, entity, weapons[def.weaponId]) : undefined;
        const target = weapon ? nearestEnemy(world, entity, 8, weapon) : undefined;
        if (target) {
          stopMovement(entity);
          entity.order = { kind: "attack", targetId: target.id, resumeAttackMove: cloneAttackMoveIntent(entity.order) };
          updateEntityFacing(world, entity);
          continue;
        }
      }
      followPath(world, entity, staticBlocked, occupied, reserved);
    } else if (entity.order.kind === "gather") {
      updateGather(world, entity, staticBlocked, occupied, reserved);
    }
    updateEntityFacing(world, entity);
  }
  recordTrafficBlockedUnits(world);
}

function followPath(world: WorldState, entity: Entity, staticBlocked: Set<string>, occupied: Set<string>, reserved: TrafficReservations) {
  if (entity.order.kind !== "move" && entity.order.kind !== "attackMove") return;
  if (isAirUnit(entity)) {
    followAirPath(entity);
    return;
  }
  let advancedExistingSegment = false;
  if (entity.movement) {
    advancedExistingSegment = true;
    const completed = advanceActiveMovement(entity, occupied);
    if (!completed) return;
  }
  const next = entity.order.path[entity.order.cursor];
  if (!next) {
    clearTrafficBlock(entity);
    entity.order = { kind: "idle" };
    return;
  }
  if (!areAdjacentCells(entity, next)) {
    entity.order = makeMoveOrder(world, entity, entity.order.target, entity.order.kind, dynamicBlockersExcept(entity, occupied), staticBlocked, entity.order.paceTicksPerCell);
    return;
  }
  const def = definitions[entity.defId as DefinitionId];
  if (staticBlocked.has(pathCellKey(next))) {
    entity.order = makeMoveOrder(world, entity, entity.order.target, entity.order.kind, undefined, staticBlocked, entity.order.paceTicksPerCell);
    return;
  }
  if (!reserveMoveCell(world, entity, next, occupied, reserved)) {
    handleBlockedPath(world, entity, next, entity.order.target, staticBlocked, occupied, reserved);
    return;
  }
  clearTrafficBlock(entity);
  beginMovementSegment(entity, next, movementPaceTicks(entity, def.speedTicksPerCell ?? 8), occupied, "path");
  if (!advancedExistingSegment) advanceActiveMovement(entity, occupied);
}

function followAirPath(entity: Entity) {
  if (entity.order.kind !== "move" && entity.order.kind !== "attackMove") return;
  if (entity.movement && !advanceActiveMovement(entity, new Set())) return;
  if (distance(entity, entity.order.target) <= 0.6) {
    entity.order = { kind: "idle" };
    return;
  }
  const target = { x: roundCoord(entity.order.target.x), z: roundCoord(entity.order.target.z) };
  beginMovementSegment(entity, target, definitions[entity.defId as DefinitionId].speedTicksPerCell ?? 5, new Set(), "path");
  advanceActiveMovement(entity, new Set());
}

function shouldResumeAttackMove(world: WorldState, entity: Entity) {
  if (entity.order.kind !== "attack" || !entity.order.resumeAttackMove) return false;
  const target = world.entities.get(entity.order.targetId);
  if (!target || target.kind === "resource" || !target.completed || areAllied(world, entity.playerId, target.playerId)) return true;
  return distance(entity, target) > 9;
}

function resumeAttackMove(world: WorldState, entity: Entity) {
  if (entity.order.kind !== "attack" || !entity.order.resumeAttackMove) return;
  const intent = entity.order.resumeAttackMove;
  stopMovement(entity);
  entity.order = makeMoveOrder(world, entity, intent.target, "attackMove", undefined, undefined, intent.paceTicksPerCell);
}

function followAttackTarget(world: WorldState, entity: Entity, staticBlocked: Set<string>, occupied: Set<string>, reserved: TrafficReservations) {
  if (entity.order.kind !== "attack") return;
  const target = world.entities.get(entity.order.targetId);
  if (!target || target.kind === "resource" || !target.completed || areAllied(world, entity.playerId, target.playerId)) {
    clearTrafficBlock(entity);
    return;
  }
  const def = definitions[entity.defId as DefinitionId];
  const weapon = def.weaponId ? weapons[def.weaponId] : undefined;
  if (weapon && !weaponCanTarget(weapon, target)) {
    clearTrafficBlock(entity);
    return;
  }
  if (!weapon || distance(entity, target) <= weapon.range) {
    clearTrafficBlock(entity);
    return;
  }
  if (entity.order.resumeAttackMove && distance(entity, target) > 9) {
    resumeAttackMove(world, entity);
    return;
  }
  stepTowardTarget(world, entity, { x: target.x, z: target.z }, staticBlocked, occupied, reserved);
}

function cloneAttackMoveIntent(order: Extract<EntityOrder, { kind: "attackMove" }>) {
  return {
    target: { ...order.target },
    path: clonePath(order.path),
    cursor: order.cursor,
    paceTicksPerCell: order.paceTicksPerCell,
  };
}

function updateGather(world: WorldState, harvester: Entity, staticBlocked: Set<string>, occupied: Set<string>, reserved: TrafficReservations) {
  if (harvester.order.kind !== "gather") return;
  const node = world.entities.get(harvester.order.targetId);
  if (!node || node.kind !== "resource" || (node.resources ?? 0) <= 0) {
    harvester.order = { kind: "idle" };
    clearTrafficBlock(harvester);
    return;
  }
  if (harvester.order.phase === "to_node") {
    const dock = nearestServiceCell(world, harvester, node, staticBlocked, occupied, reserved);
    if (!dock) {
      clearTrafficBlock(harvester);
      return;
    }
    if (!sameRoundedCell(harvester, dock) || harvester.movement) {
      harvester.order = { ...harvester.order, phase: "to_node" };
      stepTowardTarget(world, harvester, dock, staticBlocked, occupied, reserved);
    } else {
      clearTrafficBlock(harvester);
      harvester.order.phase = "harvesting";
      harvester.order.timer = HARVEST_TICKS;
    }
  } else if (harvester.order.phase === "harvesting") {
    clearTrafficBlock(harvester);
    harvester.order.timer -= 1;
    if (harvester.order.timer <= 0) {
      const take = Math.min(RESOURCE_CAPACITY, node.resources ?? 0);
      node.resources = (node.resources ?? 0) - take;
      harvester.cargo = take;
      harvester.order.phase = "to_refinery";
    }
  } else if (harvester.order.phase === "to_refinery") {
    const refinery = nearestOwnBuilding(world, harvester, "rectifier");
    if (!refinery) {
      clearTrafficBlock(harvester);
      return;
    }
    const dock = nearestServiceCell(world, harvester, refinery, staticBlocked, occupied, reserved);
    if (!dock) {
      clearTrafficBlock(harvester);
      return;
    }
    if (!sameRoundedCell(harvester, dock) || harvester.movement) {
      stepTowardTarget(world, harvester, dock, staticBlocked, occupied, reserved);
    } else {
      clearTrafficBlock(harvester);
      harvester.order.phase = "unloading";
      harvester.order.timer = UNLOAD_TICKS;
    }
  } else if (harvester.order.phase === "unloading") {
    clearTrafficBlock(harvester);
    harvester.order.timer -= 1;
    if (harvester.order.timer <= 0) {
      const player = world.players[harvester.playerId as PlayerId];
      const factionBonus = factionFor(player.factionId).harvesterIncomeMilli;
      const logisticsBonus = player.upgrades.field_logistics ? 1100 : 1000;
      const cargo = harvester.cargo ?? 0;
      player.resources += Math.floor((cargo * factionBonus * logisticsBonus) / 1_000_000);
      harvester.cargo = 0;
      harvester.order.phase = "to_node";
    }
  }
}

function sameRoundedCell(a: Vec2, b: Vec2) {
  return Math.round(a.x) === Math.round(b.x) && Math.round(a.z) === Math.round(b.z);
}

function nearestServiceCell(
  world: WorldState,
  entity: Entity,
  target: Entity,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
) {
  const ownCells = occupiedCellKeys(entity);
  const targetFootprint = entityFootprint(target);
  const searchRadius = Math.max(6, entityFootprint(entity) + targetFootprint + 3);
  const center = { x: Math.round(target.x), z: Math.round(target.z) };
  let best: Vec2 | undefined;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let radius = 1; radius <= searchRadius; radius += 1) {
    for (let z = center.z - radius; z <= center.z + radius; z += 1) {
      for (let x = center.x - radius; x <= center.x + radius; x += 1) {
        const ring = Math.max(Math.abs(x - center.x), Math.abs(z - center.z));
        if (ring !== radius) continue;
        const candidate = { x, z };
        if (!trafficFootprintOpen(world, entity, candidate, staticBlocked, occupied, reserved, ownCells)) continue;
        const score = Math.hypot(x - entity.x, z - entity.z) * 4 + Math.hypot(x - target.x, z - target.z);
        if (score < bestScore) {
          best = candidate;
          bestScore = score;
        }
      }
    }
    if (best) return best;
  }
  return undefined;
}

function stepTowardTarget(
  world: WorldState,
  entity: Entity,
  target: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
) {
  if (isAirUnit(entity)) {
    followAirTarget(entity, target);
    return;
  }
  let advancedExistingSegment = false;
  if (entity.movement) {
    advancedExistingSegment = true;
    const completed = advanceActiveMovement(entity, occupied);
    if (!completed) return;
  }
  const move = makeMoveOrder(world, entity, target, "move", undefined, staticBlocked);
  if (move.kind === "move") stepTowardOnPath(world, entity, move.path, target, staticBlocked, occupied, reserved, !advancedExistingSegment);
}

function followAirTarget(entity: Entity, target: Vec2) {
  if (entity.movement && !advanceActiveMovement(entity, new Set())) return;
  const next = { x: roundCoord(target.x), z: roundCoord(target.z) };
  beginMovementSegment(entity, next, definitions[entity.defId as DefinitionId].speedTicksPerCell ?? 5, new Set(), "path");
  advanceActiveMovement(entity, new Set());
}

function stepTowardOnPath(
  world: WorldState,
  entity: Entity,
  path: Vec2[],
  target: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
  advanceImmediately = true,
) {
  const def = definitions[entity.defId as DefinitionId];
  const next = path[0];
  if (!next) return;
  if (!reserveMoveCell(world, entity, next, occupied, reserved)) {
    handleBlockedPath(world, entity, next, target, staticBlocked, occupied, reserved);
    return;
  }
  clearTrafficBlock(entity);
  beginMovementSegment(entity, next, def.speedTicksPerCell ?? 8, occupied, "path");
  if (advanceImmediately) advanceActiveMovement(entity, occupied);
}

function dynamicUnitCells(world: WorldState, domain: "ground" | "water" = "ground") {
  const occupied = new Set<string>();
  for (const entity of world.entities.values()) {
    if (entity.kind === "unit" && entity.completed && movementDomain(entity) === domain) {
      for (const cell of occupiedCellKeys(entity)) occupied.add(cell);
    }
  }
  return occupied;
}

function dynamicBlockersExcept(entity: Entity, occupied: Set<string>) {
  const blocked = new Set(occupied);
  for (const cell of occupiedCellKeys(entity)) blocked.delete(cell);
  return blocked;
}

function reserveMoveCell(world: WorldState, entity: Entity, next: Vec2, occupied: Set<string>, reserved: TrafficReservations) {
  const ownCells = occupiedCellKeys(entity);
  crushEnemyPersonnelInFootprint(world, entity, next, occupied);
  const nextCells = footprintCellKeys(next, entityFootprint(entity));
  if (nextCells.some((key) => reserved.has(key))) return false;
  if (nextCells.some((key) => occupied.has(key) && !ownCells.has(key))) return false;
  const reservationKeys = movementReservationKeys(entity, next);
  if (reservationKeys.some((key) => reserved.has(key))) return false;
  for (const key of nextCells) reserved.set(key, entity.id);
  for (const key of reservationKeys) reserved.set(key, entity.id);
  return true;
}

function crushEnemyPersonnelInFootprint(world: WorldState, crusher: Entity, next: Vec2, occupied: Set<string>) {
  if (!canCrushPersonnel(crusher)) return;
  const nextCells = new Set(footprintCellKeys(next, entityFootprint(crusher)));
  const targets = sortedEntities(world).filter((candidate) => {
    if (candidate.playerId === 0 || areAllied(world, crusher.playerId, candidate.playerId) || candidate.kind !== "unit" || !candidate.completed) return false;
    if (candidate.defId === "silt_vein" || definitions[candidate.defId].armor !== "personnel") return false;
    return [...occupiedCellKeys(candidate)].some((cell) => nextCells.has(cell));
  });
  for (const target of targets) {
    for (const cell of occupiedCellKeys(target)) occupied.delete(cell);
    world.entities.delete(target.id);
    pushEvent(world, "crush", "OK", crusher.id, target.id, definitions[target.defId as DefinitionId].hp, "碾压步兵");
    pushEvent(world, "death", "OK", target.id, undefined, undefined, target.defId);
  }
}

function canCrushPersonnel(entity: Entity) {
  return entity.kind === "unit" && (entity.defId === "mantle_tank" || entity.defId === "bulwark_car");
}

function beginMovementSegment(entity: Entity, next: Vec2, baseTicks: number, occupied: Set<string>, mode: "path" | "detour") {
  const from = { x: entity.x, z: entity.z };
  const distanceCells = Math.max(0.001, Math.hypot(next.x - from.x, next.z - from.z));
  entity.movement = {
    mode,
    from,
    to: { x: next.x, z: next.z },
    progressMilli: 0,
    durationTicks: Math.max(1, Math.ceil(baseTicks * distanceCells)),
  };
  for (const cell of occupiedCellKeys(entity)) occupied.add(cell);
  entity.bodyHeading = entity.bodyHeading ?? headingBetween(from, next);
  entity.turretHeading = entity.turretHeading ?? entity.bodyHeading;
}

function advanceActiveMovement(entity: Entity, occupied: Set<string>) {
  const movement = entity.movement;
  if (!movement) return false;
  const beforeCells = occupiedCellKeys(entity);
  const speedMilli = Math.ceil(1000 / Math.max(1, movement.durationTicks));
  movement.progressMilli = Math.min(1000, movement.progressMilli + speedMilli);
  const progress = movement.progressMilli / 1000;
  entity.x = roundCoord(lerp(movement.from.x, movement.to.x, progress));
  entity.z = roundCoord(lerp(movement.from.z, movement.to.z, progress));
  const targetHeading = headingBetween(movement.from, movement.to);
  entity.bodyHeading = turnTowardsAngle(entity.bodyHeading ?? targetHeading, targetHeading, bodyTurnRate(entity));

  if (movement.progressMilli >= 1000) {
    entity.x = movement.to.x;
    entity.z = movement.to.z;
    entity.movement = undefined;
    entity.moveTimer = 0;
    if (movement.mode === "path" && (entity.order.kind === "move" || entity.order.kind === "attackMove")) entity.order.cursor += 1;
  }

  for (const cell of beforeCells) occupied.delete(cell);
  for (const cell of occupiedCellKeys(entity)) occupied.add(cell);
  return !entity.movement;
}

function stopMovement(entity: Entity) {
  entity.movement = undefined;
  entity.moveTimer = 0;
  clearTrafficBlock(entity);
}

function occupiedCellKeys(entity: Entity) {
  const cells = new Set<string>(footprintCellKeys(entity, entityFootprint(entity)));
  if (entity.movement) {
    for (const cell of footprintCellKeys(entity.movement.from, entityFootprint(entity))) cells.add(cell);
    for (const cell of footprintCellKeys(entity.movement.to, entityFootprint(entity))) cells.add(cell);
  }
  return cells;
}

function movementReservationKeys(entity: Entity, next: Vec2) {
  const from = { x: Math.round(entity.x), z: Math.round(entity.z) };
  const to = { x: Math.round(next.x), z: Math.round(next.z) };
  const keys = [`edge:${from.x},${from.z}->${to.x},${to.z}`, `edge:${to.x},${to.z}->${from.x},${from.z}`];
  if (Math.abs(to.x - from.x) === 1 && Math.abs(to.z - from.z) === 1) {
    keys.push(`diag:${Math.min(from.x, to.x)},${Math.min(from.z, to.z)}:${Math.max(from.x, to.x)},${Math.max(from.z, to.z)}`);
  }
  return keys;
}

type MoveBlockerClassification =
  | { kind: "clear" }
  | { kind: "reservedFriendly"; blocker: Entity }
  | { kind: "evacuatingFriendly"; blocker: Entity }
  | { kind: "movableIdleFriendly"; blocker: Entity }
  | { kind: "busyFriendly"; blocker: Entity }
  | { kind: "hardBlocked" };

function handleBlockedPath(
  world: WorldState,
  entity: Entity,
  next: Vec2,
  target: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
) {
  const navigation = navigationState(entity);
  navigation.blockedTicks += 1;
  const diagnostics = diagnosticsFor(world);
  diagnostics.trafficMaxBlockedTicks = Math.max(diagnostics.trafficMaxBlockedTicks, navigation.blockedTicks);
  updateEntityFacing(world, entity);
  const blocker = classifyMoveBlocker(world, entity, next, staticBlocked, occupied, reserved);
  if (blocker.kind === "clear") {
    clearTrafficBlock(entity);
    return;
  }
  if (blocker.kind === "reservedFriendly") {
    navigation.blockedBy = blocker.blocker.id;
    navigation.blockedReason = "reservation";
    navigation.yieldUntilTick = world.tick + MOVING_BLOCKER_YIELD_TICKS;
    return;
  }
  if (blocker.kind === "evacuatingFriendly") {
    if (navigation.blockedBy !== blocker.blocker.id) navigation.blockedBy = blocker.blocker.id;
    navigation.blockedReason = undefined;
    navigation.yieldUntilTick = world.tick + MOVING_BLOCKER_YIELD_TICKS;
    return;
  } else if (blocker.kind === "movableIdleFriendly" && requestIdleBlockerYield(world, entity, blocker.blocker, next, target, staticBlocked, occupied, reserved)) {
    navigation.blockedBy = blocker.blocker.id;
    navigation.blockedReason = undefined;
    navigation.yieldUntilTick = world.tick + MOVING_BLOCKER_YIELD_TICKS;
    return;
  } else {
    navigation.blockedBy = undefined;
    navigation.blockedReason = undefined;
    navigation.yieldUntilTick = undefined;
  }
  if (navigation.blockedTicks <= 3) return;

  const def = definitions[entity.defId as DefinitionId];
  if (navigation.detourCooldownTicks <= 0) {
    const detour = localDetourTarget(world, entity, next, target, staticBlocked, occupied, reserved);
    if (detour) {
      navigation.detourCooldownTicks = 8;
      diagnosticsFor(world).trafficDetourSegments += 1;
      beginMovementSegment(entity, detour, Math.max(2, Math.ceil(movementPaceTicks(entity, def.speedTicksPerCell ?? 8) * 0.75)), occupied, "detour");
      advanceActiveMovement(entity, occupied);
      return;
    }
  }

  if (navigation.blockedTicks % 5 === 0 && (entity.order.kind === "move" || entity.order.kind === "attackMove")) {
    entity.order = makeMoveOrder(world, entity, entity.order.target, entity.order.kind, dynamicBlockersExcept(entity, occupied), staticBlocked, entity.order.paceTicksPerCell);
  }
}

function classifyMoveBlocker(
  world: WorldState,
  entity: Entity,
  next: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
): MoveBlockerClassification {
  const ownCells = occupiedCellKeys(entity);
  if (trafficFootprintOpen(world, entity, next, staticBlocked, occupied, reserved, ownCells)) return { kind: "clear" };
  const reservationBlocker = friendlyReservationBlockerForMove(world, entity, next, reserved);
  if (reservationBlocker) return { kind: "reservedFriendly", blocker: reservationBlocker };
  const blocker = friendlyBlockerForMove(world, entity, next);
  if (!blocker) return { kind: "hardBlocked" };
  if (shouldWaitForMovingBlocker(entity, blocker, next)) return { kind: "evacuatingFriendly", blocker };
  if (blocker.order.kind === "idle" && !blocker.movement && blocker.defId !== "silt_harvester") return { kind: "movableIdleFriendly", blocker };
  return { kind: "busyFriendly", blocker };
}

function friendlyReservationBlockerForMove(world: WorldState, entity: Entity, next: Vec2, reserved: TrafficReservations) {
  const ownerId = reservationOwnerForMove(entity, next, reserved);
  const blocker = ownerId ? world.entities.get(ownerId) : undefined;
  if (!blocker || blocker.id === entity.id || blocker.kind !== "unit" || !blocker.completed || !areFriendlyForTraffic(world, blocker.playerId, entity.playerId)) return undefined;
  return blocker;
}

function reservationOwnerForMove(entity: Entity, next: Vec2, reserved: TrafficReservations) {
  const nextCells = footprintCellKeys(next, entityFootprint(entity));
  for (const key of nextCells) {
    const ownerId = reserved.get(key);
    if (ownerId !== undefined && ownerId !== entity.id) return ownerId;
  }
  for (const key of movementReservationKeys(entity, next)) {
    const ownerId = reserved.get(key);
    if (ownerId !== undefined && ownerId !== entity.id) return ownerId;
  }
  return undefined;
}

function friendlyBlockerForMove(world: WorldState, entity: Entity, next: Vec2) {
  const nextCells = new Set(footprintCellKeys(next, entityFootprint(entity)));
  const ownCells = occupiedCellKeys(entity);
  return sortedEntities(world).find((candidate) => {
    if (candidate.id === entity.id || candidate.kind !== "unit" || !candidate.completed || !areFriendlyForTraffic(world, candidate.playerId, entity.playerId)) return false;
    for (const cell of occupiedCellKeys(candidate)) {
      if (nextCells.has(cell) && !ownCells.has(cell)) return true;
    }
    return false;
  });
}

function shouldWaitForMovingBlocker(entity: Entity, blocker: Entity, next: Vec2) {
  if (!blocker.movement) return false;
  if (blocker.order.kind === "attack" || blocker.order.kind === "gather") return false;
  const wantedCells = new Set(footprintCellKeys(next, entityFootprint(entity)));
  const blockerFromCells = footprintCellKeys(blocker.movement.from, entityFootprint(blocker));
  const blockerToCells = footprintCellKeys(blocker.movement.to, entityFootprint(blocker));
  return blockerFromCells.some((cell) => wantedCells.has(cell)) && blockerToCells.every((cell) => !wantedCells.has(cell));
}

function requestIdleBlockerYield(
  world: WorldState,
  entity: Entity,
  blocker: Entity,
  next: Vec2,
  target: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
) {
  if (blocker.order.kind !== "idle" || blocker.movement) return false;
  if (blocker.defId === "silt_harvester") return false;
  if ((navigationState(entity).yieldUntilTick ?? 0) > world.tick) return false;
  const yieldTarget = idleBlockerYieldTarget(world, entity, blocker, next, target, staticBlocked, occupied, reserved);
  if (!yieldTarget) return false;
  const blockerNavigation = navigationState(blocker);
  blockerNavigation.detourCooldownTicks = Math.max(blockerNavigation.detourCooldownTicks, MOVING_BLOCKER_YIELD_TICKS);
  clearTrafficBlock(blocker);
  const def = definitions[blocker.defId as DefinitionId];
  const diagnostics = diagnosticsFor(world);
  if (entity.playerId === 1) diagnostics.trafficYieldRequests += 1;
  diagnostics.trafficDetourSegments += 1;
  beginMovementSegment(blocker, yieldTarget, Math.max(2, Math.ceil((def.speedTicksPerCell ?? 8) * 0.75)), occupied, "detour");
  return true;
}

function idleBlockerYieldTarget(
  world: WorldState,
  entity: Entity,
  blocker: Entity,
  next: Vec2,
  target: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
) {
  const origin = { x: Math.round(blocker.x), z: Math.round(blocker.z) };
  const ownCells = occupiedCellKeys(blocker);
  const wantedCells = new Set(footprintCellKeys(next, entityFootprint(entity)));
  const moverDx = Math.sign(Math.round(next.x) - Math.round(entity.x));
  const moverDz = Math.sign(Math.round(next.z) - Math.round(entity.z));
  const candidates = [
    { x: 0, z: -1 },
    { x: 1, z: 0 },
    { x: 0, z: 1 },
    { x: -1, z: 0 },
    { x: 1, z: -1 },
    { x: 1, z: 1 },
    { x: -1, z: 1 },
    { x: -1, z: -1 },
  ]
    .map((direction) => ({ x: origin.x + direction.x, z: origin.z + direction.z, direction }))
    .filter(({ x, z }) => !footprintCellKeys({ x, z }, entityFootprint(blocker)).some((cell) => wantedCells.has(cell)))
    .filter((candidate) => canStepIntoLocalCell(world, blocker, origin, candidate, staticBlocked, occupied, reserved, ownCells))
    .map((candidate) => {
      const forwardPenalty = candidate.direction.x === moverDx && candidate.direction.z === moverDz ? 80 : 0;
      const backtrackPenalty = candidate.direction.x === -moverDx && candidate.direction.z === -moverDz ? 35 : 0;
      return {
        candidate: { x: candidate.x, z: candidate.z },
        score:
          forwardPenalty +
          backtrackPenalty +
          Math.hypot(candidate.x - origin.x, candidate.z - origin.z) * 10 +
          Math.max(0, 4 - Math.hypot(candidate.x - target.x, candidate.z - target.z)),
      };
    })
    .sort((a, b) => a.score - b.score || a.candidate.z - b.candidate.z || a.candidate.x - b.candidate.x);
  return candidates[0]?.candidate;
}

function localDetourTarget(
  world: WorldState,
  entity: Entity,
  next: Vec2,
  target: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
) {
  const origin = { x: Math.round(entity.x), z: Math.round(entity.z) };
  const ownCells = occupiedCellKeys(entity);
  const candidates = [
    { x: 0, z: -1 },
    { x: 1, z: 0 },
    { x: 0, z: 1 },
    { x: -1, z: 0 },
    { x: 1, z: -1 },
    { x: 1, z: 1 },
    { x: -1, z: 1 },
    { x: -1, z: -1 },
  ]
    .map((direction) => ({ x: origin.x + direction.x, z: origin.z + direction.z }))
    .filter((candidate) => pathCellKey(candidate) !== pathCellKey(next))
    .filter((candidate) => canStepIntoLocalCell(world, entity, origin, candidate, staticBlocked, occupied, reserved, ownCells))
    .map((candidate) => ({
      candidate,
      score:
        Math.hypot(candidate.x - target.x, candidate.z - target.z) * 8 +
        Math.hypot(candidate.x - next.x, candidate.z - next.z) * 3 +
        Math.hypot(candidate.x - origin.x, candidate.z - origin.z),
    }))
    .sort((a, b) => a.score - b.score || a.candidate.z - b.candidate.z || a.candidate.x - b.candidate.x);

  return candidates[0]?.candidate;
}

function canStepIntoLocalCell(
  world: WorldState,
  entity: Entity,
  origin: Vec2,
  candidate: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
  ownCells: Set<string>,
) {
  if (!trafficFootprintOpen(world, entity, candidate, staticBlocked, occupied, reserved, ownCells)) return false;
  const dx = candidate.x - origin.x;
  const dz = candidate.z - origin.z;
  if (dx !== 0 && dz !== 0) {
    return (
      trafficFootprintOpen(world, entity, { x: origin.x + dx, z: origin.z }, staticBlocked, occupied, reserved, ownCells) &&
      trafficFootprintOpen(world, entity, { x: origin.x, z: origin.z + dz }, staticBlocked, occupied, reserved, ownCells)
    );
  }
  return true;
}

function trafficFootprintOpen(
  world: WorldState,
  entity: Entity,
  center: Vec2,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  reserved: TrafficReservations,
  ownCells: Set<string>,
) {
  for (const cell of footprintCells(center, entityFootprint(entity))) {
    const key = pathCellKey(cell);
    if (!isPassableForEntity(world, entity, cell.x, cell.z) || staticBlocked.has(key) || reserved.has(key)) return false;
    if (occupied.has(key) && !ownCells.has(key)) return false;
  }
  return true;
}

function areAdjacentCells(from: Vec2, to: Vec2) {
  const dx = Math.abs(Math.round(from.x) - Math.round(to.x));
  const dz = Math.abs(Math.round(from.z) - Math.round(to.z));
  return Math.max(dx, dz) === 1;
}

function tickNavigationState(entity: Entity) {
  const navigation = navigationState(entity);
  if (navigation.detourCooldownTicks > 0) navigation.detourCooldownTicks -= 1;
}

function clearTrafficBlock(entity: Entity) {
  const navigation = navigationState(entity);
  navigation.blockedTicks = 0;
  navigation.blockedBy = undefined;
  navigation.blockedReason = undefined;
  navigation.yieldUntilTick = undefined;
}

function navigationState(entity: Entity) {
  entity.navigation ??= { blockedTicks: 0, detourCooldownTicks: 0 };
  return entity.navigation;
}

function movementPaceTicks(entity: Entity, fallback: number) {
  if ((entity.order.kind === "move" || entity.order.kind === "attackMove") && entity.order.paceTicksPerCell) return Math.max(fallback, entity.order.paceTicksPerCell);
  return fallback;
}

function trafficSortedUnits(world: WorldState) {
  return sortedEntities(world)
    .filter((entity) => entity.completed && entity.kind === "unit")
    .sort((a, b) => trafficMovePriority(b) - trafficMovePriority(a) || a.id - b.id);
}

function trafficMovePriority(entity: Entity) {
  const def = definitions[entity.defId as DefinitionId];
  const footprint = entityFootprint(entity);
  const speedTicks = def.speedTicksPerCell ?? 8;
  const navigation = entity.navigation;
  const movingBias = entity.movement ? 900 : 0;
  const blockedBias = Math.min(20, navigation?.blockedTicks ?? 0) * 35;
  const orderBias = entity.order.kind === "move" || entity.order.kind === "attackMove" || entity.order.kind === "gather" ? 120 : 0;
  const combatBias = entity.order.kind === "attack" ? 40 : 0;
  return movingBias + blockedBias + orderBias + combatBias + footprint * 140 + speedTicks * 10;
}

function updateEntityFacing(world: WorldState, entity: Entity, combatTarget?: Entity) {
  if (entity.kind !== "unit") return;
  const weaponTarget = combatTarget ? { x: combatTarget.x, z: combatTarget.z } : weaponFacingPoint(world, entity);
  const bodyTarget = entity.movement?.to ?? (!hasIndependentTurret(entity) ? weaponTarget : undefined);
  if (bodyTarget) {
    const desired = headingBetween(entity, bodyTarget);
    entity.bodyHeading = turnTowardsAngle(entity.bodyHeading ?? desired, desired, bodyTurnRate(entity));
  }

  const turretTarget = weaponTarget ?? bodyTarget;
  if (hasIndependentTurret(entity) && turretTarget) {
    const desired = headingBetween(entity, turretTarget);
    entity.turretHeading = turnTowardsAngle(entity.turretHeading ?? desired, desired, turretTurnRate(entity));
  } else {
    entity.turretHeading = entity.bodyHeading;
  }
}

function weaponFacingPoint(world: WorldState, entity: Entity) {
  if (entity.order.kind === "attack") {
    const target = world.entities.get(entity.order.targetId);
    if (target) return { x: target.x, z: target.z };
  }
  if (entity.order.kind === "move" || entity.order.kind === "attackMove") return entity.order.path[entity.order.cursor] ?? entity.order.target;
  if (entity.order.kind === "gather") {
    const target = world.entities.get(entity.order.targetId);
    if (target) return { x: target.x, z: target.z };
  }
  return undefined;
}

function hasIndependentTurret(entity: Entity) {
  return entity.defId === "mantle_tank";
}

function bodyTurnRate(entity: Entity) {
  const def = definitions[entity.defId as DefinitionId];
  if (def.armor === "personnel") return 0.42;
  if (def.armor === "light") return 0.3;
  if (def.armor === "utility") return 0.2;
  return 0.18;
}

function turretTurnRate(entity: Entity) {
  return 0.28;
}

function headingBetween(from: Vec2, to: Vec2) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.hypot(dx, dz) < 0.001 ? 0 : Math.atan2(-dx, -dz);
}

function turnTowardsAngle(current: number, target: number, maxStep: number) {
  const delta = normalizeAngle(target - current);
  if (Math.abs(delta) <= maxStep) return normalizeAngle(target);
  return normalizeAngle(current + Math.sign(delta) * maxStep);
}

function normalizeAngle(value: number) {
  let angle = value;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  while (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}

function lerp(from: number, to: number, t: number) {
  return from + (to - from) * t;
}

function roundCoord(value: number) {
  return Math.round(value * 1000) / 1000;
}

function cellCoord(value: number) {
  return Math.max(0, Math.min(MAP_SIZE - 1, Math.round(value)));
}

function cloneSnapshotEntity(entity: Entity): Entity {
  return {
    ...entity,
    queue: entity.queue.map((item) => ({ ...item })),
    order: cloneOrder(entity.order),
    movement: entity.movement
      ? {
          mode: entity.movement.mode,
          from: { ...entity.movement.from },
          to: { ...entity.movement.to },
          progressMilli: entity.movement.progressMilli,
          durationTicks: entity.movement.durationTicks,
        }
      : undefined,
    navigation: entity.navigation ? { ...entity.navigation } : undefined,
    rally: entity.rally ? { ...entity.rally } : undefined,
  };
}

function cloneOrder(order: EntityOrder): EntityOrder {
  if (order.kind === "move" || order.kind === "attackMove") {
    return {
      ...order,
      target: { ...order.target },
      path: order.path.map((point) => ({ ...point })),
    };
  }
  if (order.kind === "attack" && order.resumeAttackMove) {
    return {
      ...order,
      resumeAttackMove: {
        target: { ...order.resumeAttackMove.target },
        path: order.resumeAttackMove.path.map((point) => ({ ...point })),
        cursor: order.resumeAttackMove.cursor,
      },
    };
  }
  return { ...order };
}

function updateProduction(world: WorldState) {
  for (const playerId of world.activePlayerIds) {
    const player = world.players[playerId];
    if (player.buildingQueue.length === 0) continue;
    const item = player.buildingQueue[0];
    advanceQueueItem(item, aiProductionEfficiency(world, playerId, player.powerEfficiency));
    if (item.remainingTicks > 0) continue;
    player.buildingQueue.shift();
    const id = item.id as DefinitionId;
    player.pendingPlacements[id] = (player.pendingPlacements[id] ?? 0) + 1;
    pushEvent(world, "buildingReady", "OK", undefined, undefined, undefined, definitions[id].label);
  }

  for (const entity of sortedEntities(world)) {
    if (entity.queue.length === 0) continue;
    const player = world.players[entity.playerId as PlayerId];
    const item = entity.queue[0];
    const baseEfficiency = entity.kind === "construction" ? 1000 : player.powerEfficiency;
    const difficultyEfficiency = aiProductionEfficiency(world, entity.playerId as PlayerId, baseEfficiency);
    const efficiency = item.kind === "unit" ? productionEfficiency(world, entity, difficultyEfficiency) : difficultyEfficiency;
    advanceQueueItem(item, efficiency);
    if (item.remainingTicks > 0) continue;
    entity.queue.shift();
    if (item.kind === "building") {
      entity.kind = "building";
      entity.completed = true;
      entity.hp = buildingMaxHitPoints(world, entity);
      pushEvent(world, "buildingComplete", "OK", entity.id, undefined, undefined, definitions[entity.defId as DefinitionId].label);
      if (entity.defId === "rectifier") {
        spawnRectifierHarvester(world, entity);
      }
    } else if (item.kind === "unit") {
      const rally = entity.rally ?? { x: entity.x + 3, z: entity.z };
      const spawn = productionSpawnPoint(world, entity, item.id as DefinitionId, rally);
      const unit = addEntity(world, item.id as DefinitionId, "unit", entity.playerId as PlayerId, spawn.x, spawn.z, true);
      unit.order = makeMoveOrder(world, unit, rally, "move");
      pushEvent(world, "unitReady", "OK", unit.id, undefined, undefined, definitions[item.id as DefinitionId].label);
    } else if (item.kind === "upgrade") {
      const upgradeId = item.id as UpgradeId;
      world.players[entity.playerId as PlayerId].upgrades[upgradeId] = true;
      applyTechnologyEffect(world, entity.playerId as PlayerId, upgradeId);
      pushEvent(world, "upgradeComplete", "OK", entity.id, undefined, undefined, technologyFor(upgradeId).label);
    }
  }
}

function advanceQueueItem(item: { remainingTicks: number; progressMilli: number }, efficiency: number) {
  item.progressMilli += efficiency;
  while (item.progressMilli >= 1000 && item.remainingTicks > 0) {
    item.remainingTicks -= 1;
    item.progressMilli -= 1000;
  }
}

function productionEfficiency(world: WorldState, producer: Entity, baseEfficiency: number) {
  const count = sameProducerCount(world, producer);
  const bonusMilli = Math.max(0, count - 1) * PRODUCER_SPEED_BONUS_PER_EXTRA_MILLI;
  return Math.floor((baseEfficiency * (1000 + bonusMilli)) / 1000);
}

function aiProductionEfficiency(world: WorldState, playerId: PlayerId, baseEfficiency: number) {
  if (!world.players[playerId].isAi) return baseEfficiency;
  return Math.floor((baseEfficiency * aiDifficultySettings[world.aiDifficulty].productionEfficiencyMilli) / 1000);
}

function buildingMaxHitPoints(world: WorldState, entity: Entity) {
  const baseHp = definitions[entity.defId as DefinitionId].hp;
  if (!isDefenseBuilding(entity.defId)) return baseHp;
  return world.players[entity.playerId as PlayerId].upgrades.fortified_emplacement ? Math.floor(baseHp * 1.25) : baseHp;
}

function applyTechnologyEffect(world: WorldState, playerId: PlayerId, upgradeId: UpgradeId) {
  if (upgradeId !== "fortified_emplacement") return;
  for (const entity of world.entities.values()) {
    if (entity.playerId !== playerId || !isDefenseBuilding(entity.defId) || !entity.completed) continue;
    const baseHp = definitions[entity.defId as DefinitionId].hp;
    const maxHp = buildingMaxHitPoints(world, entity);
    entity.hp = Math.min(maxHp, Math.ceil((entity.hp / baseHp) * maxHp));
  }
}

function isDefenseBuilding(defId: Entity["defId"]): defId is "cutoff_tower" | "flak_tower" | "missile_tower" {
  return defId === "cutoff_tower" || defId === "flak_tower" || defId === "missile_tower";
}

function sameProducerCount(world: WorldState, producer: Entity) {
  if (producer.defId !== "barracks_pod" && producer.defId !== "assembly_dock") return 1;
  return sortedEntities(world).filter((entity) => entity.playerId === producer.playerId && entity.defId === producer.defId && entity.completed).length;
}

function productionSpawnPoint(world: WorldState, producer: Entity, unitId: DefinitionId, rally: Vec2) {
  const unitFootprint = unitFootprintForDefinition(unitId);
  const staticBlocked = staticBlockedCells(world);
  const unitDomain = definitionMovementDomain(unitId);
  const occupied = dynamicUnitCells(world, unitDomain === "air" ? "ground" : unitDomain);
  const candidates: Vec2[] = [];
  const maxRadius = Math.max(16, entityFootprint(producer) + unitFootprint + 3);

  for (let radius = 1; radius <= maxRadius; radius += 1) {
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const candidate = { x: cellCoord(producer.x + dx), z: cellCoord(producer.z + dz) };
        if (!productionFootprintOpen(world, candidate, unitFootprint, staticBlocked, occupied, unitDomain)) continue;
        candidates.push(candidate);
      }
    }
    if (candidates.length > 0) break;
  }

  candidates.sort((a, b) => distance(a, rally) - distance(b, rally) || distance(a, producer) - distance(b, producer) || a.x - b.x || a.z - b.z);
  return candidates[0] ?? { x: cellCoord(producer.x + Math.ceil(entityFootprint(producer) / 2) + 1), z: cellCoord(producer.z) };
}

function spawnRectifierHarvester(world: WorldState, rectifier: Entity) {
  const resource = nearestResource(world, rectifier);
  const spawn = productionSpawnPoint(world, rectifier, "silt_harvester", resource ?? rectifier.rally ?? rectifier);
  const harvester = addEntity(world, "silt_harvester", "unit", rectifier.playerId as PlayerId, spawn.x, spawn.z, true);
  if (resource) {
    harvester.order = { kind: "gather", targetId: resource.id, phase: "to_node", timer: 0 };
  }
  pushEvent(world, "unitReady", "OK", harvester.id, undefined, undefined, definitions.silt_harvester.label);
}

function unitFootprintForDefinition(unitId: DefinitionId) {
  return Math.max(1, Math.floor(definitions[unitId].footprint));
}

function productionFootprintOpen(
  world: WorldState,
  center: Vec2,
  footprint: number,
  staticBlocked: Set<string>,
  occupied: Set<string>,
  domain: CombatDomain = "ground",
) {
  for (const cell of footprintCells(center, footprint)) {
    const key = pathCellKey(cell);
    if (!isPassable(world.map, cell.x, cell.z, domain) || staticBlocked.has(key) || occupied.has(key)) return false;
  }
  return true;
}

function updateCombat(world: WorldState) {
  const damage = new Map<EntityId, number>();
  for (const entity of sortedEntities(world)) {
    if (!entity.completed || entity.kind === "resource") continue;
    if (entity.kind === "building" && entity.cooldown && entity.cooldown > 0) entity.cooldown -= 1;
    if (entity.cooldown && entity.cooldown > 0) continue;
    const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
    if (!def?.weaponId) continue;
    const weapon = weaponForEntity(world, entity, weapons[def.weaponId]);
    let target: Entity | undefined;
    if (entity.order.kind === "attack") target = world.entities.get(entity.order.targetId);
    if (target && !weaponCanTarget(weapon, target)) target = undefined;
    target ??= nearestEnemy(world, entity, weapon.range, weapon);
    if (!target || target.kind === "resource" || !target.completed || areAllied(world, entity.playerId, target.playerId) || !weaponCanTarget(weapon, target)) continue;
    if (distance(entity, target) > weapon.range) {
      if (entity.kind === "unit") {
        if (entity.order.kind === "attack" && (entity.order.resumeAttackMove || entity.order.autoJoin)) continue;
        stopMovement(entity);
        entity.order = makeMoveOrder(world, entity, { x: target.x, z: target.z }, "attackMove");
      }
      continue;
    }
    updateEntityFacing(world, entity, target);
    if (!isWeaponAimedAt(entity, target)) continue;
    const targetDef = target.defId === "silt_vein" ? undefined : definitions[target.defId];
    const multiplier = targetDef ? weapon.multipliers[targetDef.armor] : 1;
    const value = Math.floor(weapon.damage * multiplier);
    damage.set(target.id, (damage.get(target.id) ?? 0) + value);
    pushEvent(world, "weaponFire", "OK", entity.id, target.id, value, def.weaponId);
    joinNearbyCombat(world, entity, target);
    const efficiency = entity.kind === "building" ? world.players[entity.playerId as PlayerId].powerEfficiency : 1000;
    entity.cooldown = Math.ceil((weapon.cooldownTicks * 1000) / Math.max(1, efficiency));
  }
  for (const [id, value] of [...damage.entries()].sort((a, b) => a[0] - b[0])) {
    const target = world.entities.get(id);
    if (target) {
      target.hp -= value;
      pushEvent(world, "damage", "OK", undefined, id, value);
    }
  }
}

function joinNearbyCombat(world: WorldState, attacker: Entity, target: Entity) {
  const sides = attacker.playerId === target.playerId ? [attacker.playerId] : [attacker.playerId, target.playerId];
  for (const playerId of sides) {
    const supportTarget = playerId === attacker.playerId ? target : attacker;
    for (const candidate of sortedEntities(world)) {
      if (
        candidate.id === attacker.id ||
        candidate.id === target.id ||
        candidate.playerId !== playerId ||
        candidate.kind !== "unit" ||
        !candidate.completed ||
        (distance(candidate, attacker) > COMBAT_SUPPORT_RADIUS && distance(candidate, target) > COMBAT_SUPPORT_RADIUS)
      ) {
        continue;
      }

      const candidateDef = definitions[candidate.defId as DefinitionId];
      if (!candidateDef.weaponId) continue;
      const candidateWeapon = weaponForEntity(world, candidate, weapons[candidateDef.weaponId]);
      if (!weaponCanTarget(candidateWeapon, supportTarget)) continue;

      if (candidate.order.kind === "attack") continue;
      if (candidate.order.kind !== "idle" && candidate.order.kind !== "move" && candidate.order.kind !== "attackMove") continue;

      const resumeAttackMove = candidate.order.kind === "attackMove" ? cloneAttackMoveIntent(candidate.order) : undefined;
      stopMovement(candidate);
      candidate.order = resumeAttackMove
        ? { kind: "attack", targetId: supportTarget.id, resumeAttackMove, autoJoin: true }
        : { kind: "attack", targetId: supportTarget.id, autoJoin: true };
      pushEvent(world, "combatSupport", "OK", candidate.id, supportTarget.id, undefined, "附近单位加入战斗");
    }
  }
}

function isWeaponAimedAt(entity: Entity, target: Entity) {
  if (entity.kind !== "unit") return true;
  const desired = headingBetween(entity, target);
  const current = hasIndependentTurret(entity) ? entity.turretHeading ?? entity.bodyHeading ?? desired : entity.bodyHeading ?? desired;
  return Math.abs(normalizeAngle(desired - current)) <= aimTolerance(entity);
}

function weaponForEntity(world: WorldState, entity: Entity, baseWeapon: (typeof weapons)[string]) {
  if (!isDefenseBuilding(entity.defId)) return baseWeapon;
  const upgrades = world.players[entity.playerId as PlayerId].upgrades;
  return {
    ...baseWeapon,
    range: baseWeapon.range + (upgrades.linked_fire_control ? 2 : 0),
    damage: Math.floor(baseWeapon.damage * (upgrades.linked_fire_control ? 1.15 : 1)),
    cooldownTicks: Math.max(1, Math.floor(baseWeapon.cooldownTicks * (upgrades.pulse_overdrive ? 0.8 : 1))),
  };
}

function aimTolerance(entity: Entity) {
  if (hasIndependentTurret(entity)) return 0.2;
  if (entity.defId === "bulwark_car") return 0.18;
  if (entity.defId === "line_skiff") return 0.52;
  if (entity.defId === "vector_team") return 0.58;
  if (entity.defId === "anchor_squad") return 0.5;
  return 0.45;
}

function commitDeaths(world: WorldState) {
  for (const entity of sortedEntities(world)) {
    if (entity.hp > 0 || entity.kind === "resource") continue;
    world.entities.delete(entity.id);
    pushEvent(world, "death", "OK", entity.id, undefined, undefined, entity.defId);
  }
}

function recalcPower(world: WorldState) {
  for (const playerId of world.activePlayerIds) {
    let supply = 0;
    let demand = 0;
    for (const entity of world.entities.values()) {
      if (entity.playerId !== playerId || !entity.completed || entity.defId === "silt_vein") continue;
      const def = definitions[entity.defId];
      const factionSupplyBonus = entity.defId === "power_array" ? factionFor(world.players[playerId].factionId).powerSupplyMilli : 1000;
      supply += Math.floor(((def.powerSupply ?? 0) * factionSupplyBonus) / 1000);
      demand += def.powerDemand ?? 0;
    }
    const efficiency = demand === 0 ? 1000 : Math.max(350, Math.min(1000, Math.floor((supply * 1000) / demand)));
    world.players[playerId].powerSupply = supply;
    world.players[playerId].powerDemand = demand;
    world.players[playerId].powerEfficiency = efficiency;
  }
}

function runAi(world: WorldState) {
  if (world.tick % aiDifficultySettings[world.aiDifficulty].decisionIntervalTicks !== 0 || world.result !== "running") return;
  for (const playerId of world.activePlayerIds.filter((id) => world.players[id].isAi)) runAiForPlayer(world, playerId);
}

function runAiForPlayer(world: WorldState, playerId: PlayerId) {
  const player = world.players[playerId];
  const entities = [...world.entities.values()].filter((entity) => entity.playerId === playerId && entity.completed);
  const units = entities.filter((entity) => entity.kind === "unit" && entity.defId !== "silt_harvester");
  const core = entities.find((entity) => entity.defId === "core_hub");
  const barracks = entities.find((entity) => entity.defId === "barracks_pod");
  const dock = entities.find((entity) => entity.defId === "assembly_dock");
  const spire = entities.find((entity) => entity.defId === "watch_spire");
  const tech = entities.find((entity) => entity.defId === "tech_foundry");
  const flak = entities.find((entity) => entity.defId === "flak_tower");
  const missile = entities.find((entity) => entity.defId === "missile_tower");
  const airUnits = entities.filter((entity) => entity.defId === "sky_lancer");
  const waterUnits = entities.filter((entity) => entity.defId === "tide_cutter");
  const magneticSoldiers = entities.filter((entity) => entity.defId === "magnetic_soldier");
  const machineGunners = entities.filter((entity) => entity.defId === "machine_gunner");
  const missileTroopers = entities.filter((entity) => entity.defId === "missile_trooper");
  const militaryDogs = entities.filter((entity) => entity.defId === "military_dog");
  const attackReadyUnits = units.filter((entity) => entity.defId !== "military_dog");
  const harvesters = entities.filter((entity) => entity.defId === "silt_harvester");
  const enemyThreat = enemyThreatProfile(world, playerId);
  const resource = nearestResource(world, world.map.starts[playerId]);

  if (core) {
    aiPlaceReadyBuildings(world, playerId, core);
  }

  for (const harvester of harvesters) {
    if (resource && harvester.order.kind === "idle") {
      harvester.order = { kind: "gather", targetId: resource.id, phase: "to_node", timer: 0 };
      logAiDecision(world, playerId, "idle_harvester", "assign_gather", player.resources, units);
    }
  }
  // 只有主控枢纽的开局必须先完成整流站，否则 AI 会在没有采集收入时把初始资金排进产线并永久停摆。
  if (core && harvesters.length === 0 && !hasOrPlansBuilding(world, playerId, "rectifier")) {
    if (player.resources >= definitions.rectifier.cost) {
      const at = aiBuildingPlacement(world, playerId, core, "rectifier");
      if (at) {
        aiPlanBuilding(world, playerId, "rectifier", at);
        logAiDecision(world, playerId, "core_only_economy", "place_rectifier_first", player.resources, units);
      }
    }
    return;
  }
  if (core && !hasOrPlansBuilding(world, playerId, "power_array") && player.resources >= definitions.power_array.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "power_array");
    if (at) {
      aiPlanBuilding(world, playerId, "power_array", at);
      logAiDecision(world, playerId, "missing_power", "place_power_array", player.resources, units);
    }
  }
  if (core && !barracks && !hasOrPlansBuilding(world, playerId, "barracks_pod") && player.resources >= definitions.barracks_pod.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "barracks_pod");
    if (at) {
      aiPlanBuilding(world, playerId, "barracks_pod", at);
      logAiDecision(world, playerId, "missing_infantry_producer", "place_barracks_pod", player.resources, units);
    }
  }
  if (core && barracks && !dock && !hasOrPlansBuilding(world, playerId, "assembly_dock") && player.resources >= definitions.assembly_dock.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "assembly_dock");
    if (at) {
      aiPlanBuilding(world, playerId, "assembly_dock", at);
      logAiDecision(world, playerId, "missing_vehicle_producer", "place_assembly_dock", player.resources, units);
    }
  }
  if (core && dock && !spire && !hasOrPlansBuilding(world, playerId, "watch_spire") && player.resources >= definitions.watch_spire.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "watch_spire");
    if (at) {
      aiPlanBuilding(world, playerId, "watch_spire", at);
      logAiDecision(world, playerId, "missing_command_radar", "place_watch_spire", player.resources, units);
    }
  }
  if (core && spire && !flak && !hasOrPlansBuilding(world, playerId, "flak_tower") && player.resources >= definitions.flak_tower.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "flak_tower");
    if (at) {
      aiPlanBuilding(world, playerId, "flak_tower", at);
      logAiDecision(world, playerId, "missing_air_defense", "place_flak_tower", player.resources, units);
    }
  }
  if (core && dock && spire && !tech && !hasOrPlansBuilding(world, playerId, "tech_foundry") && player.resources >= definitions.tech_foundry.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "tech_foundry");
    if (at) {
      aiPlanBuilding(world, playerId, "tech_foundry", at);
      logAiDecision(world, playerId, "missing_tech_foundry", "place_tech_foundry", player.resources, units);
    }
  }
  if (tech && !player.upgrades.reinforced_permit && !tech.queue.some((item) => item.kind === "upgrade") && player.resources >= 900) {
    enqueueUpgrade(world, playerId, tech.id, "reinforced_permit");
    logAiDecision(world, playerId, "tech_ready", "research_reinforced_permit", player.resources, units);
  }
  if (core && tech && !missile && !hasOrPlansBuilding(world, playerId, "missile_tower") && player.resources >= definitions.missile_tower.cost) {
    const at = aiBuildingPlacement(world, playerId, core, "missile_tower");
    if (at) {
      aiPlanBuilding(world, playerId, "missile_tower", at);
      logAiDecision(world, playerId, "missing_all_domain_defense", "place_missile_tower", player.resources, units);
    }
  }
  if (barracks && barracks.queue.length < 2) {
    const unitId = chooseAiBarracksUnit(world, playerId, barracks, {
      spire: Boolean(spire),
      militaryDogs: militaryDogs.length,
      magneticSoldiers: magneticSoldiers.length,
      machineGunners: machineGunners.length,
      missileTroopers: missileTroopers.length,
      unitCount: units.length,
      enemyThreat,
    });
    if (unitId) {
      enqueueProduction(world, playerId, barracks.id, unitId);
      logAiDecision(world, playerId, "barracks_queue_open", `produce_${unitId}`, player.resources, units);
    }
  }
  if (dock && dock.queue.length < 2) {
    const unitId = chooseAiDockUnit(world, playerId, dock, {
      spire: Boolean(spire),
      airUnits: airUnits.length,
      waterUnits: waterUnits.length,
      harvesters: harvesters.length,
      unitCount: units.length,
      reinforcedPermit: player.upgrades.reinforced_permit,
      enemyThreat,
    });
    if (unitId) {
      enqueueProduction(world, playerId, dock.id, unitId);
      logAiDecision(world, playerId, "dock_queue_open", `produce_${unitId}`, player.resources, units);
    }
  }
  const pressureWaveOrdered = maybeLaunchPressureWave(world, playerId, player, units);
  if (player.powerDemand > player.powerSupply && core && player.resources >= definitions.power_array.cost && !player.buildingQueue.some((item) => item.id === "power_array")) {
    const at = aiBuildingPlacement(world, playerId, core, "power_array", 9);
    if (at) {
      aiPlanBuilding(world, playerId, "power_array", at);
      logAiDecision(world, playerId, "low_power", "place_power_array", player.resources, units);
    }
  }
  if (!pressureWaveOrdered && (attackReadyUnits.length >= aiDifficultySettings[world.aiDifficulty].attackUnitThreshold || world.tick > 7 * 60 * TICKS_PER_SECOND)) {
    const target = pressureWaveTarget(world, playerId);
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

type AiThreatProfile = {
  personnel: number;
  light: number;
  heavy: number;
  air: number;
  water: number;
};

function enemyThreatProfile(world: WorldState, playerId: PlayerId): AiThreatProfile {
  const profile: AiThreatProfile = { personnel: 0, light: 0, heavy: 0, air: 0, water: 0 };
  for (const intel of updateAiIntel(world, playerId).values()) {
    const def = definitions[intel.defId];
    const armor = def.armor;
    if (armor === "personnel" || armor === "light" || armor === "heavy") profile[armor] += 1;
    if (def.domain === "air") profile.air += 1;
    if (def.domain === "water") profile.water += 1;
  }
  return profile;
}

function updateAiIntel(world: WorldState, playerId: PlayerId) {
  let intelByPlayer = aiIntelByWorld.get(world);
  if (!intelByPlayer) {
    intelByPlayer = new Map();
    aiIntelByWorld.set(world, intelByPlayer);
  }
  let known = intelByPlayer.get(playerId);
  if (!known) {
    known = new Map();
    intelByPlayer.set(playerId, known);
  }
  const observers = [...world.entities.values()].filter((entity) => entity.playerId === playerId && entity.completed);
  for (const entity of sortedEntities(world)) {
    if (entity.playerId === 0 || entity.playerId === playerId || entity.kind !== "unit" || entity.defId === "silt_harvester" || !entity.completed || areAllied(world, playerId, entity.playerId)) continue;
    if (entityVisibleToPlayer(world, playerId, entity, observers)) known.set(entity.id, { defId: entity.defId as DefinitionId, lastSeenTick: world.tick });
  }
  for (const [entityId, intel] of known) {
    const entity = world.entities.get(entityId);
    if (!entity || entity.playerId === playerId || entity.kind !== "unit" || world.tick - intel.lastSeenTick > AI_INTEL_MEMORY_TICKS) known.delete(entityId);
  }
  return known;
}

function entityVisibleToPlayer(world: WorldState, playerId: PlayerId, target: Entity, observers: Entity[]) {
  const targetX = cellCoord(target.x);
  const targetZ = cellCoord(target.z);
  return observers.some((entity) => {
    const vision = entityVision(world, entity, playerId);
    return Math.hypot(cellCoord(entity.x) - targetX, cellCoord(entity.z) - targetZ) <= vision;
  });
}

function chooseAiBarracksUnit(
  world: WorldState,
  playerId: PlayerId,
  producer: Entity,
  state: {
    spire: boolean;
    militaryDogs: number;
    magneticSoldiers: number;
    machineGunners: number;
    missileTroopers: number;
    unitCount: number;
    enemyThreat: AiThreatProfile;
  },
): DefinitionId | undefined {
  const candidates: DefinitionId[] = [];
  if (world.aiDifficulty === "hard" && state.militaryDogs === 0) candidates.push("military_dog");
  if (state.enemyThreat.air > 0 && state.spire) candidates.push("missile_trooper");
  if (state.enemyThreat.heavy > 0) {
    if (state.spire) candidates.push("magnetic_soldier", "missile_trooper");
    candidates.push("anchor_squad");
  }
  if (state.enemyThreat.personnel >= 3 && state.spire) candidates.push("machine_gunner");
  if (state.spire && state.magneticSoldiers === 0) candidates.push("magnetic_soldier");
  if (state.spire && state.machineGunners === 0) candidates.push("machine_gunner");
  if (state.spire && state.missileTroopers === 0) candidates.push("missile_trooper");
  candidates.push(state.unitCount % 3 === 0 ? "anchor_squad" : "vector_team", "vector_team", "anchor_squad");
  return firstAffordableAiUnit(world, playerId, producer, candidates);
}

function chooseAiDockUnit(
  world: WorldState,
  playerId: PlayerId,
  producer: Entity,
  state: {
    spire: boolean;
    airUnits: number;
    waterUnits: number;
    harvesters: number;
    unitCount: number;
    reinforcedPermit: boolean;
    enemyThreat: AiThreatProfile;
  },
): DefinitionId | undefined {
  const candidates: DefinitionId[] = [];
  if (state.harvesters < 2) candidates.push("silt_harvester");
  if (state.enemyThreat.air > 0 && state.spire && state.airUnits === 0) candidates.push("sky_lancer");
  if (state.enemyThreat.water > 0 && state.waterUnits === 0) candidates.push("tide_cutter");
  if (state.reinforcedPermit && state.enemyThreat.heavy > 0) candidates.push("bulwark_car");
  if (state.enemyThreat.heavy > 0 || state.unitCount > 5) candidates.push("mantle_tank");
  candidates.push("line_skiff");
  return firstAffordableAiUnit(world, playerId, producer, candidates);
}

function firstAffordableAiUnit(world: WorldState, playerId: PlayerId, producer: Entity, candidates: DefinitionId[]) {
  const producerDef = definitions[producer.defId as DefinitionId];
  for (const unitId of [...new Set(candidates)]) {
    const unitDef = definitions[unitId];
    if (!producerDef.canProduce?.includes(unitId) || !hasPrerequisites(world, playerId, unitId) || world.players[playerId].resources < unitDef.cost) continue;
    return unitId;
  }
  return undefined;
}

function maybeLaunchPressureWave(world: WorldState, playerId: PlayerId, player: PlayerState, units: Entity[]) {
  const { firstPressureWaveTicks, pressureWaveIntervalTicks } = aiDifficultySettings[world.aiDifficulty];
  if (world.tick < firstPressureWaveTicks) return false;
  if ((world.tick - firstPressureWaveTicks) % pressureWaveIntervalTicks !== 0) return false;
  const idleUnits = units.filter((unit) => unit.order.kind === "idle" && !unit.movement);
  if (idleUnits.length < 3) return false;
  const waveIndex = Math.floor((world.tick - firstPressureWaveTicks) / pressureWaveIntervalTicks);
  const target = pressureWaveTarget(world, playerId);
  const waveSize = Math.min(idleUnits.length, 3 + Math.min(4, waveIndex));
  for (const unit of idleUnits.slice(0, waveSize)) {
    unit.order = makeMoveOrder(world, unit, target, "attackMove");
  }
  logAiDecision(world, playerId, "scheduled_pressure_wave", `pressure_wave_${waveSize}`, player.resources, units);
  pushEvent(world, "pressureWave", "OK", undefined, undefined, waveSize, "敌方进攻波次");
  return true;
}

function pressureWaveTarget(world: WorldState, attackerId: PlayerId) {
  const defenders = world.activePlayerIds.filter((playerId) => !areAllied(world, attackerId, playerId) && !world.players[playerId].defeated);
  const target = defenders
    .map((defenderId) =>
      sortedEntities(world).find((entity) => entity.playerId === defenderId && entity.defId === "rectifier" && entity.completed) ??
      sortedEntities(world).find((entity) => entity.playerId === defenderId && entity.defId === "silt_harvester" && entity.completed) ??
      sortedEntities(world).find((entity) => entity.playerId === defenderId && entity.defId === "core_hub" && entity.completed),
    )
    .find((entity): entity is Entity => Boolean(entity));
  const fallback = defenders[0];
  return target ? { x: target.x, z: target.z } : fallback ? world.map.starts[fallback] : world.map.starts[attackerId];
}

function aiPlaceReadyBuildings(world: WorldState, playerId: PlayerId, core: Entity) {
  const player = world.players[playerId];
  for (const [id, count] of Object.entries(player.pendingPlacements).sort(([a], [b]) => a.localeCompare(b))) {
    if (!count || count <= 0) continue;
    const point = aiBuildingPlacement(world, playerId, core, id as DefinitionId);
    if (point) placeBuilding(world, playerId, id as DefinitionId, point);
  }
}

function aiBuildingPlacement(world: WorldState, playerId: PlayerId, core: Entity, buildingId: DefinitionId, distanceOverride?: number): Vec2 | undefined {
  const towardCenterX = Math.sign(MAP_SIZE / 2 - core.x) || 1;
  const towardCenterZ = Math.sign(MAP_SIZE / 2 - core.z) || 1;
  const layouts: Partial<Record<DefinitionId, Vec2>> = {
    power_array: { x: 7, z: 5 },
    barracks_pod: { x: 5, z: 7 },
    assembly_dock: { x: 9, z: 3 },
    watch_spire: { x: 11, z: 4 },
    tech_foundry: { x: 12, z: 8 },
    rectifier: { x: 6, z: 0 },
    relay_pylon: { x: 9, z: 9 },
    cutoff_tower: { x: 12, z: 2 },
    flak_tower: { x: 13, z: -2 },
    missile_tower: { x: 15, z: 6 },
  };
  const offset = layouts[buildingId];
  if (!offset) return undefined;
  const preferred = {
    x: core.x + towardCenterX * (distanceOverride ?? offset.x),
    z: core.z + towardCenterZ * offset.z,
  };

  const footprint = definitions[buildingId].footprint;
  if (canPlace(world, preferred, footprint, playerId)) {
    return preferred;
  }

  return findNearbyBuildPoint(world, playerId, preferred, footprint);
}

function findNearbyBuildPoint(world: WorldState, playerId: PlayerId, anchor: Vec2, footprint: number): Vec2 | undefined {
  const center = { x: Math.round(anchor.x), z: Math.round(anchor.z) };
  for (let radius = 1; radius <= 14; radius += 1) {
    for (let dz = -radius; dz <= radius; dz += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        if (Math.abs(dx) !== radius && Math.abs(dz) !== radius) continue;
        const candidate = { x: center.x + dx, z: center.z + dz };
        if (canPlace(world, candidate, footprint, playerId)) {
          return candidate;
        }
      }
    }
  }
  return undefined;
}

function hasOrPlansBuilding(world: WorldState, playerId: PlayerId, defId: DefinitionId) {
  const player = world.players[playerId];
  return (
    hasBuilding(world, playerId, defId) ||
    player.buildingQueue.some((item) => item.id === defId) ||
    (player.pendingPlacements[defId] ?? 0) > 0
  );
}

function aiPlanBuilding(world: WorldState, playerId: PlayerId, buildingId: DefinitionId, at: Vec2) {
  const player = world.players[playerId];
  if ((player.pendingPlacements[buildingId] ?? 0) <= 0) {
    enqueueBuilding(world, playerId, buildingId);
  }
  if ((player.pendingPlacements[buildingId] ?? 0) > 0) {
    placeBuilding(world, playerId, buildingId, at);
  }
}

function checkObjectives(world: WorldState) {
  const aliveTeams = new Set(
    world.activePlayerIds
      .filter((playerId) => !world.players[playerId].defeated)
      .filter((playerId) => [...world.entities.values()].some((entity) => entity.playerId === playerId && entity.defId === "core_hub"))
      .map((playerId) => world.players[playerId].teamId),
  );
  if (aliveTeams.size === 0) world.result = "draw";
  else if (aliveTeams.size === 1) world.result = aliveTeams.has(world.players[1].teamId) ? "player1" : "player2";
}

function makeSnapshot(world: WorldState, playerId: PlayerId): PlayerViewSnapshot {
  const visibleCells = visibleCellsForPlayer(world, playerId);
  for (let index = 0; index < visibleCells.length; index += 1) {
    if (visibleCells[index]) world.explored[playerId][index] = 1;
  }
  const entities = [...world.entities.values()]
    .filter((entity) => entity.playerId === playerId || entity.kind === "resource" || visibleCells[cellIndex(world.map, cellCoord(entity.x), cellCoord(entity.z))])
    .map(cloneSnapshotEntity);
  const player = world.players[playerId];
  return {
    tick: world.tick,
    playerId,
    mapId: world.map.id,
    matchMode: world.matchMode,
    aiDifficulty: world.aiDifficulty,
    teamId: player.teamId,
    factionId: player.factionId,
    players: world.activePlayerIds.map((id) => ({
      id,
      active: world.players[id].active,
      isAi: world.players[id].isAi,
      teamId: world.players[id].teamId,
      colorId: world.players[id].colorId,
      label: world.players[id].label,
      factionId: world.players[id].factionId,
      defeated: world.players[id].defeated,
    })),
    resources: player.resources,
    powerSupply: player.powerSupply,
    powerDemand: player.powerDemand,
    powerEfficiency: player.powerEfficiency,
    upgrades: { ...player.upgrades },
    buildingQueue: player.buildingQueue.map((item) => ({ ...item })),
    pendingPlacements: { ...player.pendingPlacements },
    result: world.result,
    visibleCells,
    exploredCells: world.explored[playerId].slice(),
    entities,
    recentEvents: world.events.slice(-40),
    diagnostics: makeDiagnosticsSnapshot(world),
  };
}

function visibleCellsForPlayer(world: WorldState, playerId: PlayerId) {
  let cache = visibleCellsByWorld.get(world);
  if (!cache) {
    cache = new Map();
    visibleCellsByWorld.set(world, cache);
  }
  const cached = cache.get(playerId);
  const signalOverwatch = Boolean(world.players[playerId].upgrades.signal_overwatch);
  if (cached?.tick === world.tick && cached.signalOverwatch === signalOverwatch) return cached.cells;

  const visibleCells = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const offsetsByRadius = new Map<number, Array<[number, number]>>();
  const own = [...world.entities.values()].filter((entity) => entity.playerId === playerId && entity.completed);
  for (const entity of own) {
    const vision = entityVision(world, entity, playerId);
    const centerX = cellCoord(entity.x);
    const centerZ = cellCoord(entity.z);
    let offsets = offsetsByRadius.get(vision) ?? visionOffsetsByRadius.get(vision);
    if (!offsets) {
      offsets = [];
      for (let z = -vision; z <= vision; z += 1) {
        for (let x = -vision; x <= vision; x += 1) {
          if (x * x + z * z <= vision * vision) offsets.push([x, z]);
        }
      }
      visionOffsetsByRadius.set(vision, offsets);
    }
    offsetsByRadius.set(vision, offsets);
    for (const [offsetX, offsetZ] of offsets) {
      const x = centerX + offsetX;
      const z = centerZ + offsetZ;
      if (x < 0 || z < 0 || x >= MAP_SIZE || z >= MAP_SIZE) continue;
      visibleCells[cellIndex(world.map, x, z)] = 1;
    }
  }
  cache.set(playerId, { tick: world.tick, signalOverwatch, cells: visibleCells });
  return visibleCells;
}

function entityVision(world: WorldState, entity: Entity, playerId: PlayerId) {
  const baseVision = entity.defId === "silt_vein" ? 0 : definitions[entity.defId].vision;
  return entity.defId === "watch_spire" && world.players[playerId].upgrades.signal_overwatch ? Math.ceil(baseVision * 1.25) : baseVision;
}

function sortedEntities(world: WorldState) {
  return [...world.entities.values()].sort((a, b) => a.id - b.id);
}

function nearestEnemy(world: WorldState, entity: Entity, maxRange: number, weapon?: (typeof weapons)[string]) {
  let best: Entity | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of sortedEntities(world)) {
    if (candidate.playerId === 0 || candidate.playerId === entity.playerId || !candidate.completed || (weapon && !weaponCanTarget(weapon, candidate))) continue;
    const d = distance(entity, candidate);
    if (d <= maxRange && d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

function weaponCanTarget(weapon: (typeof weapons)[string], target: Entity) {
  const targetDomain = target.defId === "silt_vein" ? "ground" : definitions[target.defId].domain ?? "ground";
  if (!(weapon.targetDomains ?? ["ground"]).includes(targetDomain)) return false;
  if (!weapon.targetArmor) return true;
  const targetArmor = target.defId === "silt_vein" ? undefined : definitions[target.defId].armor;
  return targetArmor ? weapon.targetArmor.includes(targetArmor) : false;
}

function definitionMovementDomain(defId: DefinitionId): CombatDomain {
  return definitions[defId].domain ?? "ground";
}

function movementDomain(entity: Entity): CombatDomain {
  return entity.defId === "silt_vein" ? "ground" : definitionMovementDomain(entity.defId);
}

function isPassableForEntity(world: WorldState, entity: Entity, x: number, z: number) {
  return isPassable(world.map, x, z, movementDomain(entity));
}

function isAirUnit(entity: Entity) {
  return entity.kind === "unit" && movementDomain(entity) === "air";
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
  const trafficBlockedUnits = countTrafficBlockedUnits(entities);
  return {
    ...diagnostics,
    pathCacheSize: pathCache.size,
    entityCount: entities.length,
    unitCount: entities.filter((entity) => entity.kind === "unit").length,
    buildingCount: entities.filter((entity) => entity.kind === "building" || entity.kind === "construction").length,
    resourceNodeCount: entities.filter((entity) => entity.kind === "resource" && (entity.resources ?? 0) > 0).length,
    trafficBlockedUnits,
    trafficMaxBlockedUnits: Math.max(diagnostics.trafficMaxBlockedUnits, trafficBlockedUnits),
    aiDecisions: diagnostics.aiDecisions.map((decision) => ({ ...decision })),
  };
}

function recordTrafficBlockedUnits(world: WorldState) {
  const diagnostics = diagnosticsFor(world);
  diagnostics.trafficBlockedUnits = countTrafficBlockedUnits([...world.entities.values()]);
  diagnostics.trafficMaxBlockedUnits = Math.max(diagnostics.trafficMaxBlockedUnits, diagnostics.trafficBlockedUnits);
}

function countTrafficBlockedUnits(entities: Entity[]) {
  return entities.filter((entity) => entity.kind === "unit" && (entity.navigation?.blockedTicks ?? 0) > 0).length;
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
  if (!isPassable(world.map, x, z, definitionMovementDomain(unitId) === "air" ? "air" : definitionMovementDomain(unitId))) {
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
