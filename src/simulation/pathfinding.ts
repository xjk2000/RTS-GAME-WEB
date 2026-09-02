import { inBounds, isPassable } from "./map";
import type { GameMap, Vec2 } from "./types";

const directions: Array<Vec2 & { cost: number }> = [
  { x: 0, z: -1, cost: 10 },
  { x: 1, z: 0, cost: 10 },
  { x: 0, z: 1, cost: 10 },
  { x: -1, z: 0, cost: 10 },
  { x: 1, z: -1, cost: 14 },
  { x: 1, z: 1, cost: 14 },
  { x: -1, z: 1, cost: 14 },
  { x: -1, z: -1, cost: 14 },
];

const key = (x: number, z: number) => `${x},${z}`;
const heuristic = (a: Vec2, b: Vec2) => {
  const dx = Math.abs(a.x - b.x);
  const dz = Math.abs(a.z - b.z);
  return 10 * (dx + dz) + (14 - 20) * Math.min(dx, dz);
};

export function findPath(map: GameMap, start: Vec2, goal: Vec2): Vec2[] {
  return findPathWithOptions(map, start, goal);
}

export function findPathWithOptions(map: GameMap, start: Vec2, goal: Vec2, options: { blocked?: Set<string>; domain?: "ground" | "water" } = {}): Vec2[] {
  const sx = Math.round(start.x);
  const sz = Math.round(start.z);
  const blocked = options.blocked ?? new Set<string>();
  const startKey = key(sx, sz);
  const domain = options.domain ?? "ground";
  const reachableGoal = nearestPassableCell(map, { x: Math.round(goal.x), z: Math.round(goal.z) }, { x: sx, z: sz }, blocked, startKey, domain);
  if (!reachableGoal || (sx === reachableGoal.x && sz === reachableGoal.z)) return [];
  const gx = reachableGoal.x;
  const gz = reachableGoal.z;

  const open: Vec2[] = [{ x: sx, z: sz }];
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[key(sx, sz), 0]]);
  const fScore = new Map<string, number>([[key(sx, sz), heuristic({ x: sx, z: sz }, { x: gx, z: gz })]]);
  const closed = new Set<string>();

  while (open.length > 0) {
    open.sort((a, b) => {
      const fa = fScore.get(key(a.x, a.z)) ?? Number.POSITIVE_INFINITY;
      const fb = fScore.get(key(b.x, b.z)) ?? Number.POSITIVE_INFINITY;
      return fa - fb || a.z - b.z || a.x - b.x;
    });
    const current = open.shift()!;
    const currentKey = key(current.x, current.z);
    if (current.x === gx && current.z === gz) {
      return reconstruct(cameFrom, currentKey).slice(1);
    }
    closed.add(currentKey);

    for (const direction of directions) {
      const nx = current.x + direction.x;
      const nz = current.z + direction.z;
      const neighborKey = key(nx, nz);
      if (!canStep(map, current.x, current.z, direction, blocked, startKey, domain) || closed.has(neighborKey)) continue;
      const tentative = (gScore.get(currentKey) ?? 0) + direction.cost;
      if (tentative >= (gScore.get(neighborKey) ?? Number.POSITIVE_INFINITY)) continue;
      cameFrom.set(neighborKey, currentKey);
      gScore.set(neighborKey, tentative);
      fScore.set(neighborKey, tentative + heuristic({ x: nx, z: nz }, { x: gx, z: gz }));
      if (!open.some((item) => item.x === nx && item.z === nz)) open.push({ x: nx, z: nz });
    }
  }
  return [];
}

export function pathCellKey(point: Vec2) {
  return key(Math.round(point.x), Math.round(point.z));
}

function canStep(map: GameMap, x: number, z: number, direction: Vec2, blocked: Set<string>, startKey: string, domain: "ground" | "water") {
  const nx = x + direction.x;
  const nz = z + direction.z;
  if (!isPathCellOpen(map, nx, nz, blocked, startKey, domain)) return false;
  if (direction.x !== 0 && direction.z !== 0) {
    return isPathCellOpen(map, x + direction.x, z, blocked, startKey, domain) && isPathCellOpen(map, x, z + direction.z, blocked, startKey, domain);
  }
  return true;
}

function isPathCellOpen(map: GameMap, x: number, z: number, blocked: Set<string>, startKey: string, domain: "ground" | "water") {
  const cell = key(x, z);
  return isPassable(map, x, z, domain) && (!blocked.has(cell) || cell === startKey);
}

function nearestPassableCell(map: GameMap, goal: Vec2, start: Vec2, blocked: Set<string>, startKey: string, domain: "ground" | "water") {
  if (isPathCellOpen(map, goal.x, goal.z, blocked, startKey, domain)) return goal;
  let best: Vec2 | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let radius = 1; radius <= 8; radius += 1) {
    for (let z = goal.z - radius; z <= goal.z + radius; z += 1) {
      for (let x = goal.x - radius; x <= goal.x + radius; x += 1) {
        if (!inBounds(x, z, map.size) || !isPathCellOpen(map, x, z, blocked, startKey, domain)) continue;
        const ring = Math.max(Math.abs(x - goal.x), Math.abs(z - goal.z));
        if (ring !== radius) continue;
        const score = Math.hypot(x - goal.x, z - goal.z) * 100 + Math.hypot(x - start.x, z - start.z);
        if (score < bestScore) {
          best = { x, z };
          bestScore = score;
        }
      }
    }
    if (best) return best;
  }
  return undefined;
}

function reconstruct(cameFrom: Map<string, string>, endKey: string): Vec2[] {
  const result: Vec2[] = [];
  let cursor = endKey;
  while (cursor) {
    const [x, z] = cursor.split(",").map(Number);
    result.push({ x, z });
    const next = cameFrom.get(cursor);
    if (!next) break;
    cursor = next;
  }
  return result.reverse();
}
