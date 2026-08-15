import { MAP_SIZE, type Entity, type EntityId, type PlayerViewSnapshot, type Vec2 } from "../simulation/types";

export type MinimapCommandLine = {
  id: EntityId;
  kind: "move" | "attackMove" | "attack" | "gather" | "detour";
  from: Vec2;
  to: Vec2;
};

export function selectedMinimapCommandLines(snapshot: PlayerViewSnapshot, selectedIds: EntityId[]): MinimapCommandLine[] {
  return snapshot.entities
    .filter((entity) => entity.kind === "unit" && entity.playerId === snapshot.playerId && selectedIds.includes(entity.id))
    .map((entity) => minimapCommandLineFor(snapshot, entity))
    .filter((line): line is MinimapCommandLine => Boolean(line));
}

export function minimapPositionPercent(point: Vec2) {
  return {
    left: `${clampPercent((point.x / MAP_SIZE) * 100)}%`,
    top: `${clampPercent((point.z / MAP_SIZE) * 100)}%`,
  };
}

function minimapCommandLineFor(snapshot: PlayerViewSnapshot, entity: Entity): MinimapCommandLine | undefined {
  const detourTarget = entity.movement?.mode === "detour" ? entity.movement.to : undefined;
  if (detourTarget) return { id: entity.id, kind: "detour", from: { x: entity.x, z: entity.z }, to: detourTarget };

  const order = entity.order;
  if (order.kind === "move" || order.kind === "attackMove") return { id: entity.id, kind: order.kind, from: { x: entity.x, z: entity.z }, to: order.target };
  if (order.kind !== "attack" && order.kind !== "gather") return undefined;
  const target = snapshot.entities.find((item) => item.id === order.targetId);
  return target ? { id: entity.id, kind: order.kind, from: { x: entity.x, z: entity.z }, to: { x: target.x, z: target.z } } : undefined;
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}
