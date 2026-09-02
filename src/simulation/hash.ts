import type { WorldState } from "./types";

export function hashWorld(world: WorldState) {
  let hash = 2166136261;
  const mix = (value: number) => {
    hash ^= value | 0;
    hash = Math.imul(hash, 16777619);
  };
  const mixFixed = (value: number) => mix(Math.round(value * 1000));
  mix(world.tick);
  mix(hashString(world.map.id));
  mix(world.map.size);
  mix(hashString(world.matchMode));
  mix(hashString(world.aiDifficulty));
  mix(world.result === "running" ? 0 : world.result === "draw" ? 3 : world.result === "player1" ? 1 : 2);
  for (const playerId of world.activePlayerIds) {
    const player = world.players[playerId];
    mix(playerId);
    mix(player.teamId);
    mix(hashString(player.colorId));
    mix(hashString(player.factionId ?? ""));
    mix(player.resources);
    mix(player.powerSupply);
    mix(player.powerDemand);
    mix(player.powerEfficiency);
    mix(player.defeated ? 1 : 0);
    for (const key of Object.keys(player.upgrades).sort()) {
      mix(hashString(key));
      mix(player.upgrades[key] ? 1 : 0);
    }
    for (const item of player.buildingQueue) {
      mix(hashString(String(item.id)));
      mix(item.remainingTicks);
      mix(item.totalTicks);
      mix(item.paidCost);
      mix(item.progressMilli);
    }
    for (const [key, count] of Object.entries(player.pendingPlacements).sort(([a], [b]) => a.localeCompare(b))) {
      mix(hashString(key));
      mix(count ?? 0);
    }
  }
  for (const entity of [...world.entities.values()].sort((a, b) => a.id - b.id)) {
    mix(entity.id);
    mix(entity.playerId);
    mixFixed(entity.x);
    mixFixed(entity.z);
    mix(entity.hp);
    mix(entity.completed ? 1 : 0);
    mix(entity.resources ?? 0);
    mix(entity.cargo ?? 0);
    mixFixed(entity.bodyHeading ?? 0);
    mixFixed(entity.turretHeading ?? 0);
    mix(entity.navigation?.blockedTicks ?? 0);
    mix(entity.navigation?.detourCooldownTicks ?? 0);
    mix(entity.navigation?.blockedBy ?? 0);
    mix(entity.navigation?.yieldUntilTick ?? 0);
    if (entity.movement) {
      mix(entity.movement.mode === "detour" ? 2 : 1);
      mixFixed(entity.movement.from.x);
      mixFixed(entity.movement.from.z);
      mixFixed(entity.movement.to.x);
      mixFixed(entity.movement.to.z);
      mix(entity.movement.progressMilli);
      mix(entity.movement.durationTicks);
    } else {
      mix(0);
    }
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 33);
  }
  return hash;
}
