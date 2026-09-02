import { MAP_SIZE, type GameMap, type MapVariantId, type PlayerId, type TerrainCell, type Vec2 } from "./types";

const idx = (x: number, z: number, size = MAP_SIZE) => z * size + x;
const START_LOCATIONS = [
  { x: 15, z: 16 },
  { x: 80, z: 16 },
  { x: 15, z: 79 },
  { x: 80, z: 79 },
  { x: 48, z: 8 },
  { x: 87, z: 48 },
  { x: 48, z: 87 },
  { x: 8, z: 48 },
] as const;
const OPPOSITE_START_INDEX = [3, 2, 1, 0, 6, 7, 4, 5] as const;

export function makeDusklineMap(starts: Record<number, Vec2> = fixedStartPair(), variant: MapVariantId = "mingxi_plateau"): GameMap {
  const cells: TerrainCell[] = [];
  for (let z = 0; z < MAP_SIZE; z += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      const dx = x - MAP_SIZE / 2;
      const dz = z - MAP_SIZE / 2;
      const terrain = terrainForVariant(variant, x, z, dx, dz);
      cells.push({
        terrain: terrain.tide ? "tide" : terrain.cliff ? "cliff" : terrain.plateau ? "plateau" : terrain.rock ? "rock" : "open",
        passable: !terrain.cliff && !terrain.tide,
        waterPassable: terrain.tide,
        buildable: !terrain.cliff && !terrain.rock && !terrain.tide,
        height: terrain.plateau ? 2 : terrain.cliff ? 3 : 0,
      });
    }
  }

  const baseKeys = new Set<string>();
  for (const start of [...START_LOCATIONS.slice(0, 4), ...Object.values(starts)]) {
    const key = `${start.x},${start.z}`;
    if (baseKeys.has(key)) continue;
    baseKeys.add(key);
    carveBase(cells, start.x, start.z);
  }
  carveVariantRoads(cells, variant);

  return {
    id: variant,
    variant,
    size: MAP_SIZE,
    cells,
    starts: Object.fromEntries(Object.entries(starts).map(([playerId, start]) => [playerId, { ...start }])),
    resourceSpawns: resourceSpawnsForVariant(variant),
  };
}

export const mapVariantOrder: MapVariantId[] = ["mingxi_plateau", "four_passes", "open_basin"];

export function mapVariantForSeed(seed: number): MapVariantId {
  return mapVariantOrder[seededStartIndex(seed + 17) % mapVariantOrder.length];
}

function terrainForVariant(variant: MapVariantId, x: number, z: number, dx: number, dz: number) {
  if (variant === "four_passes") {
    const verticalRidge = Math.abs(dx) < 3 && Math.abs(dz) > 8;
    const horizontalRidge = Math.abs(dz) < 3 && Math.abs(dx) > 8;
    const gate = (Math.abs(dx) < 5 && Math.abs(dz) < 8) || (Math.abs(dx) < 8 && Math.abs(dz) < 5);
    const cliff = (verticalRidge || horizontalRidge) && !gate && (x + z) % 5 < 3;
    const rock = !cliff && ((x * 3 + z * 5) % 19 === 0 || Math.abs(dx) + Math.abs(dz) > 78);
    const plateau = !cliff && !rock && (Math.hypot(dx + 18, dz + 18) < 10 || Math.hypot(dx - 18, dz - 18) < 10);
    const tide = tideWaterForVariant(variant, x, z, dx, dz) && !cliff && !rock;
    return { cliff, rock, plateau, tide };
  }
  if (variant === "open_basin") {
    const ring = Math.abs(Math.hypot(dx, dz) - 24) < 3;
    const gate = Math.abs(dx) < 6 || Math.abs(dz) < 6;
    const cliff = ring && !gate && (x * 7 + z) % 6 < 4;
    const rock = !cliff && ((x * 5 + z * 2) % 23 === 0 || Math.abs(dx) + Math.abs(dz) > 80);
    const plateau = !cliff && !rock && Math.hypot(dx * 0.8, dz * 1.2) < 11;
    const tide = tideWaterForVariant(variant, x, z, dx, dz) && !cliff && !rock;
    return { cliff, rock, plateau, tide };
  }
  const diagonalRidge = Math.abs(dx + dz) < 4 && x > 18 && x < 78;
  const counterRidge = Math.abs(dx - dz) < 3 && z > 18 && z < 78;
  const basin = Math.hypot(dx * 0.85, dz * 1.25) < 10;
  const cliff = (diagonalRidge && !basin && x % 9 < 4) || (counterRidge && z % 13 < 3);
  const rock = !cliff && ((x + z * 3) % 17 === 0 || Math.abs(dx) + Math.abs(dz) > 77);
  const plateau = !cliff && !rock && (Math.hypot(dx + 15, dz - 15) < 11 || Math.hypot(dx - 15, dz + 15) < 11);
  const tide = tideWaterForVariant(variant, x, z, dx, dz) && !cliff && !rock;
  return { cliff, rock, plateau, tide };
}

function tideWaterForVariant(variant: MapVariantId, x: number, z: number, dx: number, dz: number) {
  const sideSeas = (x <= 7 || x >= MAP_SIZE - 8) && z > 18 && z < MAP_SIZE - 19;
  if (variant === "open_basin") {
    const basin = Math.hypot(dx * 0.82, dz * 1.08) < 17 && Math.abs(dx) > 4 && Math.abs(dz) > 4;
    return sideSeas || basin;
  }
  if (variant === "four_passes") {
    const basin = Math.hypot(dx * 0.72, dz * 1.18) < 15 && Math.abs(dx) > 5 && Math.abs(dz) > 5;
    return sideSeas || basin;
  }
  return sideSeas;
}

function carveVariantRoads(cells: TerrainCell[], variant: MapVariantId) {
  if (variant === "four_passes") {
    carveRoad(cells, { x: 15, z: 16 }, { x: 80, z: 79 });
    carveRoad(cells, { x: 80, z: 16 }, { x: 15, z: 79 });
    carveRoad(cells, { x: 48, z: 8 }, { x: 48, z: 88 });
    carveRoad(cells, { x: 8, z: 48 }, { x: 88, z: 48 });
    return;
  }
  if (variant === "open_basin") {
    carveRoad(cells, { x: 15, z: 16 }, { x: 48, z: 48 });
    carveRoad(cells, { x: 80, z: 79 }, { x: 48, z: 48 });
    carveRoad(cells, { x: 80, z: 16 }, { x: 48, z: 48 });
    carveRoad(cells, { x: 15, z: 79 }, { x: 48, z: 48 });
    carveRoad(cells, { x: 20, z: 48 }, { x: 76, z: 48 });
    return;
  }
  carveRoad(cells, { x: 14, z: 20 }, { x: 82, z: 72 });
  carveRoad(cells, { x: 20, z: 14 }, { x: 72, z: 82 });
  carveRoad(cells, { x: 82, z: 20 }, { x: 14, z: 72 });
  carveRoad(cells, { x: 76, z: 14 }, { x: 24, z: 82 });
  carveRoad(cells, { x: 30, z: 48 }, { x: 66, z: 48 });
}

function resourceSpawnsForVariant(variant: MapVariantId) {
  if (variant === "four_passes") {
    return [
      { x: 10, z: 38, resources: 13000 },
      { x: 26, z: 10, resources: 15000 },
      { x: 86, z: 58, resources: 13000 },
      { x: 70, z: 86, resources: 15000 },
      { x: 10, z: 58, resources: 13000 },
      { x: 26, z: 86, resources: 15000 },
      { x: 86, z: 38, resources: 13000 },
      { x: 70, z: 10, resources: 15000 },
    ];
  }
  if (variant === "open_basin") {
    return [
      { x: 12, z: 28, resources: 13000 },
      { x: 28, z: 12, resources: 15000 },
      { x: 84, z: 68, resources: 13000 },
      { x: 68, z: 84, resources: 15000 },
      { x: 12, z: 68, resources: 13000 },
      { x: 28, z: 84, resources: 15000 },
      { x: 84, z: 28, resources: 13000 },
      { x: 68, z: 12, resources: 15000 },
    ];
  }
  return [
    { x: 11, z: 30, resources: 12000 },
    { x: 30, z: 12, resources: 14000 },
    { x: 85, z: 30, resources: 12000 },
    { x: 65, z: 12, resources: 14000 },
    { x: 11, z: 65, resources: 12000 },
    { x: 30, z: 84, resources: 14000 },
    { x: 85, z: 65, resources: 12000 },
    { x: 65, z: 84, resources: 14000 },
  ];
}

export function fixedStartPair(): Record<number, Vec2> {
  return fixedStartLocations([1, 2]);
}

export function randomDiagonalStartPair(seed: number): Record<number, Vec2> {
  const playerStartIndex = seededStartIndex(seed);
  const aiStartIndex = OPPOSITE_START_INDEX[playerStartIndex];
  const starts: Record<number, Vec2> = {};
  starts[1] = { ...START_LOCATIONS[playerStartIndex] };
  starts[2] = { ...START_LOCATIONS[aiStartIndex] };
  return starts;
}

export function fixedStartLocations(playerIds: PlayerId[]): Record<number, Vec2> {
  const starts: Record<number, Vec2> = {};
  playerIds.forEach((playerId, index) => {
    starts[playerId] = { ...START_LOCATIONS[index === 1 ? 3 : index] };
  });
  return starts;
}

export function randomStartLocations(playerIds: PlayerId[], seed: number): Record<number, Vec2> {
  if (playerIds.length === 2) return randomDiagonalStartPair(seed);
  const starts: Record<number, Vec2> = {};
  const first = seededStartIndex(seed);
  const available = START_LOCATIONS.map((_, index) => index).sort((a, b) => seededStartIndex(seed + a * 13) - seededStartIndex(seed + b * 13));
  const ordered = [first, ...available.filter((index) => index !== first)];
  playerIds.forEach((playerId, index) => {
    starts[playerId] = { ...START_LOCATIONS[ordered[index]] };
  });
  return starts;
}

function seededStartIndex(seed: number) {
  let value = seed | 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return (value >>> 0) % 4;
}

function carveBase(cells: TerrainCell[], cx: number, cz: number) {
  for (let z = cz - 9; z <= cz + 9; z += 1) {
    for (let x = cx - 9; x <= cx + 9; x += 1) {
      if (inBounds(x, z) && Math.hypot(x - cx, z - cz) < 10) {
        cells[idx(x, z)] = { terrain: "open", passable: true, waterPassable: false, buildable: true, height: 0 };
      }
    }
  }
}

function carveRoad(cells: TerrainCell[], from: Vec2, to: Vec2) {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.z - from.z));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / Math.max(1, steps);
    const cx = Math.round(from.x + (to.x - from.x) * t);
    const cz = Math.round(from.z + (to.z - from.z) * t);
    for (let z = cz - 2; z <= cz + 2; z += 1) {
      for (let x = cx - 2; x <= cx + 2; x += 1) {
        if (inBounds(x, z)) {
          cells[idx(x, z)] = { terrain: "open", passable: true, waterPassable: false, buildable: true, height: 0 };
        }
      }
    }
  }
}

export function inBounds(x: number, z: number, size = MAP_SIZE) {
  return x >= 0 && z >= 0 && x < size && z < size;
}

export function cellAt(map: GameMap, x: number, z: number) {
  return map.cells[idx(x, z, map.size)];
}

export function isPassable(map: GameMap, x: number, z: number, domain: "ground" | "water" | "air" = "ground") {
  if (!inBounds(x, z, map.size)) return false;
  if (domain === "air") return true;
  const cell = cellAt(map, x, z);
  return domain === "water" ? cell.waterPassable : cell.passable;
}

export function isBuildable(map: GameMap, x: number, z: number) {
  return inBounds(x, z, map.size) && cellAt(map, x, z).buildable;
}

export function cellIndex(map: GameMap, x: number, z: number) {
  return idx(x, z, map.size);
}

export function mirrorPoint(point: Vec2): Vec2 {
  return { x: MAP_SIZE - 1 - point.x, z: MAP_SIZE - 1 - point.z };
}

export function validateMap(map: GameMap) {
  for (const [playerId, start] of Object.entries(map.starts)) {
    if (!isPassable(map, start.x, start.z, "ground")) {
      throw new Error(`Map start ${playerId} is not passable`);
    }
  }
}
