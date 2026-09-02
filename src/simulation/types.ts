export const TICKS_PER_SECOND = 20;
export const MAP_SIZE = 96;

export type PlayerId = 1 | 2 | 3 | 4 | 5;
export type EntityId = number;
export type FactionId = "dawn_union" | "tide_syndicate";
export type UpgradeId =
  | "reinforced_permit"
  | "field_logistics"
  | "signal_overwatch"
  | "fortified_emplacement"
  | "linked_fire_control"
  | "pulse_overdrive";
export type MapVariantId = "mingxi_plateau" | "four_passes" | "open_basin";
export type MatchModeId = "1v1" | "1v2" | "1v3" | "1v4" | "1v1v1" | "1v2v1";
export type AiDifficulty = "easy" | "normal" | "hard";
export type StartingArmySize = 0 | 2 | 4 | 6;
export type TeamId = 1 | 2 | 3;
export type PlayerColorId = "cyan" | "coral" | "gold" | "violet" | "lime";
export type DefinitionId =
  | "core_hub"
  | "rectifier"
  | "power_array"
  | "barracks_pod"
  | "assembly_dock"
  | "watch_spire"
  | "tech_foundry"
  | "relay_pylon"
  | "cutoff_tower"
  | "flak_tower"
  | "missile_tower"
  | "vector_team"
  | "anchor_squad"
  | "military_dog"
  | "magnetic_soldier"
  | "machine_gunner"
  | "missile_trooper"
  | "line_skiff"
  | "mantle_tank"
  | "bulwark_car"
  | "sky_lancer"
  | "tide_cutter"
  | "silt_harvester";

export type EntityKind = "unit" | "building" | "resource" | "construction";
export type ArmorTag = "personnel" | "light" | "heavy" | "structure" | "utility";
export type CombatDomain = "ground" | "water" | "air";
export type CommandKind =
  | "move"
  | "attackMove"
  | "attackEntity"
  | "stop"
  | "gather"
  | "enqueueBuilding"
  | "placeBuilding"
  | "cancelBuilding"
  | "cancelConstruction"
  | "enqueueProduction"
  | "cancelProduction"
  | "enqueueUpgrade"
  | "cancelUpgrade"
  | "setRallyPoint"
  | "repairBuilding"
  | "sellBuilding"
  | "surrender";

export type ResultCode =
  | "OK"
  | "NO_SELECTION"
  | "NOT_OWNED"
  | "INVALID_TARGET"
  | "INVALID_PLACEMENT"
  | "INSUFFICIENT_RESOURCES"
  | "MISSING_PREREQUISITE"
  | "NO_PRODUCTION"
  | "ALREADY_RESEARCHED"
  | "EMPTY_QUEUE";

export type Vec2 = { x: number; z: number };

export type Command =
  | { kind: "move"; entityIds: EntityId[]; target: Vec2 }
  | { kind: "attackMove"; entityIds: EntityId[]; target: Vec2 }
  | { kind: "attackEntity"; entityIds: EntityId[]; targetId: EntityId }
  | { kind: "stop"; entityIds: EntityId[] }
  | { kind: "gather"; entityIds: EntityId[]; targetId: EntityId }
  | { kind: "enqueueBuilding"; playerId: PlayerId; buildingId: DefinitionId }
  | { kind: "placeBuilding"; playerId: PlayerId; buildingId: DefinitionId; at: Vec2 }
  | { kind: "cancelBuilding"; playerId: PlayerId; buildingId?: DefinitionId; queueIndex?: number }
  | { kind: "cancelConstruction"; siteId: EntityId }
  | { kind: "enqueueProduction"; producerId: EntityId; unitId: DefinitionId }
  | { kind: "cancelProduction"; producerId: EntityId; queueIndex?: number }
  | { kind: "enqueueUpgrade"; producerId: EntityId; upgradeId: UpgradeId }
  | { kind: "cancelUpgrade"; producerId: EntityId; queueIndex?: number }
  | { kind: "setRallyPoint"; producerId: EntityId; target: Vec2 }
  | { kind: "repairBuilding"; targetId: EntityId }
  | { kind: "sellBuilding"; targetId: EntityId }
  | { kind: "surrender"; playerId: PlayerId };

export type CommandEnvelope = {
  protocolVersion: 1;
  executeTick: number;
  playerId: PlayerId;
  sequence: number;
  command: Command;
};

export type WeaponDefinition = {
  id: string;
  range: number;
  cooldownTicks: number;
  damage: number;
  multipliers: Record<ArmorTag, number>;
  targetDomains?: CombatDomain[];
  targetArmor?: ArmorTag[];
};

export type EntityDefinition = {
  id: DefinitionId;
  label: string;
  kind: "unit" | "building";
  cost: number;
  buildTicks: number;
  hp: number;
  armor: ArmorTag;
  footprint: number;
  vision: number;
  speedTicksPerCell?: number;
  domain?: CombatDomain;
  powerSupply?: number;
  powerDemand?: number;
  weaponId?: string;
  canHarvest?: boolean;
  canProduce?: DefinitionId[];
  prerequisites?: DefinitionId[];
};

export type QueueItem = {
  id: DefinitionId | UpgradeId;
  remainingTicks: number;
  totalTicks: number;
  kind: "unit" | "building" | "upgrade";
  paidCost: number;
  progressMilli: number;
};

export type EntityOrder =
  | { kind: "idle" }
  | { kind: "move"; target: Vec2; path: Vec2[]; cursor: number; paceTicksPerCell?: number }
  | { kind: "attackMove"; target: Vec2; path: Vec2[]; cursor: number; paceTicksPerCell?: number }
  | {
      kind: "attack";
      targetId: EntityId;
      resumeAttackMove?: { target: Vec2; path: Vec2[]; cursor: number; paceTicksPerCell?: number };
      autoJoin?: boolean;
    }
  | { kind: "gather"; targetId: EntityId; phase: "to_node" | "harvesting" | "to_refinery" | "unloading"; timer: number };

export type MovementState = {
  mode: "path" | "detour";
  from: Vec2;
  to: Vec2;
  progressMilli: number;
  durationTicks: number;
};

export type Entity = {
  id: EntityId;
  defId: DefinitionId | "silt_vein";
  kind: EntityKind;
  playerId: PlayerId | 0;
  colorId?: PlayerColorId;
  x: number;
  z: number;
  hp: number;
  completed: boolean;
  cargo?: number;
  resources?: number;
  cooldown?: number;
  moveTimer?: number;
  movement?: MovementState;
  navigation?: {
    blockedTicks: number;
    detourCooldownTicks: number;
    blockedBy?: EntityId;
    blockedReason?: "reservation";
    yieldUntilTick?: number;
  };
  bodyHeading?: number;
  turretHeading?: number;
  order: EntityOrder;
  queue: QueueItem[];
  rally?: Vec2;
};

export type PlayerState = {
  id: PlayerId;
  active: boolean;
  isAi: boolean;
  teamId: TeamId;
  colorId: PlayerColorId;
  label: string;
  factionId?: FactionId;
  resources: number;
  defeated: boolean;
  powerSupply: number;
  powerDemand: number;
  powerEfficiency: number;
  sequence: number;
  upgrades: Record<string, boolean>;
  buildingQueue: QueueItem[];
  pendingPlacements: Partial<Record<DefinitionId, number>>;
};

export type MatchResult = "running" | "player1" | "player2" | "draw";

export type SimEvent = {
  tick: number;
  ordinal: number;
  kind: string;
  sourceId?: EntityId;
  targetId?: EntityId;
  resultCode: ResultCode;
  value?: number;
  message?: string;
};

export type AiDecisionRecord = {
  tick: number;
  playerId: PlayerId;
  reason: string;
  action: string;
  resourceBalance: number;
  knownArmyValue: number;
};

export type DiagnosticsSnapshot = {
  entityCount: number;
  unitCount: number;
  buildingCount: number;
  resourceNodeCount: number;
  pathRequests: number;
  pathSearches: number;
  pathCacheHits: number;
  pathCacheSize: number;
  pathFailures: number;
  maxPathLength: number;
  trafficMaxBlockedTicks: number;
  trafficDetourSegments: number;
  trafficYieldRequests: number;
  trafficBlockedUnits: number;
  trafficMaxBlockedUnits: number;
  commandsAccepted: number;
  commandsExecuted: number;
  longestStepMs: number;
  lastStepMs: number;
  aiDecisions: AiDecisionRecord[];
};

export type TerrainCell = {
  terrain: "open" | "rock" | "plateau" | "cliff" | "tide";
  passable: boolean;
  waterPassable: boolean;
  buildable: boolean;
  height: number;
};

export type GameMap = {
  id: string;
  variant?: MapVariantId;
  size: number;
  cells: TerrainCell[];
  starts: Record<number, Vec2>;
  resourceSpawns?: Array<{ x: number; z: number; resources: number }>;
};

export type WorldState = {
  tick: number;
  seed: number;
  nextEntityId: number;
  matchMode: MatchModeId;
  aiDifficulty: AiDifficulty;
  activePlayerIds: PlayerId[];
  players: Record<PlayerId, PlayerState>;
  entities: Map<EntityId, Entity>;
  events: SimEvent[];
  explored: Record<PlayerId, Uint8Array>;
  result: MatchResult;
  map: GameMap;
};

export type ReplayCheckpoint = {
  tick: number;
  hash: string;
};

export type CommandReplay = {
  schemaVersion: 1;
  simulationVersion: string;
  seed: number;
  randomizeStarts?: boolean;
  startingBase?: "full" | "coreOnly";
  faction1?: FactionId;
  faction2?: FactionId;
  mapVariant?: MapVariantId;
  matchMode?: MatchModeId;
  aiDifficulty?: AiDifficulty;
  startingArmySize?: StartingArmySize;
  tickRate: number;
  finalTick: number;
  finalResult: MatchResult;
  finalHash: string;
  commands: CommandEnvelope[];
  checkpoints: ReplayCheckpoint[];
};

export type PlayerViewSnapshot = {
  tick: number;
  playerId: PlayerId;
  mapId?: string;
  matchMode?: MatchModeId;
  aiDifficulty?: AiDifficulty;
  factionId?: FactionId;
  teamId?: TeamId;
  players?: Array<Pick<PlayerState, "id" | "active" | "isAi" | "teamId" | "colorId" | "label" | "factionId" | "defeated">>;
  resources: number;
  powerSupply: number;
  powerDemand: number;
  powerEfficiency: number;
  upgrades: Record<string, boolean>;
  buildingQueue?: QueueItem[];
  pendingPlacements?: Partial<Record<DefinitionId, number>>;
  result: MatchResult;
  visibleCells: Uint8Array;
  exploredCells: Uint8Array;
  entities: Entity[];
  recentEvents: SimEvent[];
  diagnostics: DiagnosticsSnapshot;
};
