import { weapons } from "../content";
import { isPassable } from "../map";
import { createSimulation, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createVictoryPreviewSimulation(): SimulationHost {
  const sim = createSimulation(20260813);
  const enemyCore = [...sim.world.entities.values()].find((entity) => entity.playerId === 2 && entity.defId === "core_hub");
  if (!enemyCore) return sim;

  const staging = nearbyPassableAttackPoint(sim, enemyCore.x, enemyCore.z, weapons.bulwark_shear.range);
  if (!staging) return sim;

  enemyCore.hp = 80;
  sim.world.players[1].upgrades.reinforced_permit = true;
  const attacker = qaSpawnCompletedUnit(sim.world, 1, "bulwark_car", staging);
  sim.enqueue(1, { kind: "attackEntity", entityIds: [attacker.id], targetId: enemyCore.id });
  return sim;
}

function nearbyPassableAttackPoint(sim: SimulationHost, x: number, z: number, maxRadius: number) {
  for (let radius = 3; radius <= maxRadius; radius += 1) {
    const candidates = [
      { x: x - radius, z },
      { x: x + radius, z },
      { x, z: z - radius },
      { x, z: z + radius },
      { x: x - radius, z: z - radius },
      { x: x + radius, z: z + radius },
      { x: x - radius, z: z + radius },
      { x: x + radius, z: z - radius },
    ];
    for (const candidate of candidates) {
      if (isPassable(sim.world.map, Math.round(candidate.x), Math.round(candidate.z))) return candidate;
    }
  }
  return undefined;
}
