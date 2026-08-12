import type { WorldState } from "./types";

export function hashWorld(world: WorldState) {
  let hash = 2166136261;
  const mix = (value: number) => {
    hash ^= value | 0;
    hash = Math.imul(hash, 16777619);
  };
  mix(world.tick);
  mix(world.result === "running" ? 0 : world.result === "draw" ? 3 : world.result === "player1" ? 1 : 2);
  for (const player of [world.players[1], world.players[2]]) {
    mix(player.resources);
    mix(player.powerSupply);
    mix(player.powerDemand);
    mix(player.powerEfficiency);
    mix(player.defeated ? 1 : 0);
  }
  for (const entity of [...world.entities.values()].sort((a, b) => a.id - b.id)) {
    mix(entity.id);
    mix(entity.playerId);
    mix(entity.x);
    mix(entity.z);
    mix(entity.hp);
    mix(entity.completed ? 1 : 0);
    mix(entity.resources ?? 0);
    mix(entity.cargo ?? 0);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
