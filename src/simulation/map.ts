import { MAP_SIZE, type GameMap, type PlayerId, type TerrainCell, type Vec2 } from "./types";

const idx = (x: number, z: number, size = MAP_SIZE) => z * size + x;
const START_LOCATIONS = [
  { x: 15, z: 16 },
  { x: 80, z: 16 },
  { x: 15, z: 79 },
  { x: 80, z: 79 },
] as const;
const OPPOSITE_START_INDEX = [3, 2, 1, 0] as const;

export function makeDusklineMap(starts: Record<PlayerId, Vec2> = fixedStartPair()): GameMap {
  const cells: TerrainCell[] = [];
  for (let z = 0; z < MAP_SIZE; z += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      const dx = x - MAP_SIZE / 2;
      const dz = z - MAP_SIZE / 2;
      const diagonalRidge = Math.abs(dx + dz) < 4 && x > 18 && x < 78;
      const counterRidge = Math.abs(dx - dz) < 3 && z > 18 && z < 78;
      const basin = Math.hypot(dx * 0.85, dz * 1.25) < 10;
      const cliff = (diagonalRidge && !basin && x % 9 < 4) || (counterRidge && z % 13 < 3);
      const rock = !cliff && ((x + z * 3) % 17 === 0 || Math.abs(dx) + Math.abs(dz) > 77);
      const plateau = !cliff && !rock && (Math.hypot(dx + 15, dz - 15) < 11 || Math.hypot(dx - 15, dz + 15) < 11);
      cells.push({
        terrain: cliff ? "cliff" : plateau ? "plateau" : rock ? "rock" : "open",
        passable: !cliff,
        buildable: !cliff && !rock,
        height: plateau ? 2 : cliff ? 3 : 0,
      });
    }
  }

  for (const start of START_LOCATIONS) carveBase(cells, start.x, start.z);
  carveRoad(cells, { x: 14, z: 20 }, { x: 82, z: 72 });
  carveRoad(cells, { x: 20, z: 14 }, { x: 72, z: 82 });
  carveRoad(cells, { x: 82, z: 20 }, { x: 14, z: 72 });
  carveRoad(cells, { x: 76, z: 14 }, { x: 24, z: 82 });
  carveRoad(cells, { x: 30, z: 48 }, { x: 66, z: 48 });

  return {
    id: "mingxi_plateau",
    size: MAP_SIZE,
    cells,
    starts: {
      1: { ...starts[1] },
      2: { ...starts[2] },
    },
  };
}

export function fixedStartPair(): Record<PlayerId, Vec2> {
  return {
    1: { ...START_LOCATIONS[0] },
    2: { ...START_LOCATIONS[3] },
  };
}

export function randomDiagonalStartPair(seed: number): Record<PlayerId, Vec2> {
  const playerStartIndex = seededStartIndex(seed);
  const aiStartIndex = OPPOSITE_START_INDEX[playerStartIndex];
  return {
    1: { ...START_LOCATIONS[playerStartIndex] },
    2: { ...START_LOCATIONS[aiStartIndex] },
  };
}

function seededStartIndex(seed: number) {
  let value = seed | 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return (value >>> 0) % START_LOCATIONS.length;
}

function carveBase(cells: TerrainCell[], cx: number, cz: number) {
  for (let z = cz - 9; z <= cz + 9; z += 1) {
    for (let x = cx - 9; x <= cx + 9; x += 1) {
      if (inBounds(x, z) && Math.hypot(x - cx, z - cz) < 10) {
        cells[idx(x, z)] = { terrain: "open", passable: true, buildable: true, height: 0 };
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
          cells[idx(x, z)] = { terrain: "open", passable: true, buildable: true, height: 0 };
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

export function isPassable(map: GameMap, x: number, z: number) {
  return inBounds(x, z, map.size) && cellAt(map, x, z).passable;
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
  for (const playerId of [1, 2] as PlayerId[]) {
    const start = map.starts[playerId];
    if (!isPassable(map, start.x, start.z)) {
      throw new Error(`Map start ${playerId} is not passable`);
    }
  }
}
