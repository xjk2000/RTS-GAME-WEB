import { isPassable } from "./map";
import type { GameMap, Vec2 } from "./types";

const directions: Vec2[] = [
  { x: 0, z: -1 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
];

const key = (x: number, z: number) => `${x},${z}`;
const heuristic = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

export function findPath(map: GameMap, start: Vec2, goal: Vec2): Vec2[] {
  const sx = Math.round(start.x);
  const sz = Math.round(start.z);
  const gx = Math.round(goal.x);
  const gz = Math.round(goal.z);
  if (!isPassable(map, gx, gz) || (sx === gx && sz === gz)) return [];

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
      if (!isPassable(map, nx, nz) || closed.has(neighborKey)) continue;
      const tentative = (gScore.get(currentKey) ?? 0) + 1;
      if (tentative >= (gScore.get(neighborKey) ?? Number.POSITIVE_INFINITY)) continue;
      cameFrom.set(neighborKey, currentKey);
      gScore.set(neighborKey, tentative);
      fScore.set(neighborKey, tentative + heuristic({ x: nx, z: nz }, { x: gx, z: gz }));
      if (!open.some((item) => item.x === nx && item.z === nz)) open.push({ x: nx, z: nz });
    }
  }
  return [];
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
