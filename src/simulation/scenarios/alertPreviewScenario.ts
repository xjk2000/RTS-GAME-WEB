import { createSimulation, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createAlertPreviewSimulation(): SimulationHost {
  const sim = createSimulation(20260812);
  const target = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "core_hub");
  if (!target) return sim;

  const attacker = qaSpawnCompletedUnit(sim.world, 2, "line_skiff", { x: target.x + 4, z: target.z + 1 });
  sim.enqueue(2, { kind: "attackEntity", entityIds: [attacker.id], targetId: target.id });
  return sim;
}
