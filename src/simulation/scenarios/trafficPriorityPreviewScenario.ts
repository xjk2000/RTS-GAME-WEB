import { createSimulation, qaSpawnCompletedBuilding, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createTrafficPriorityPreviewSimulation(seed = 20260820): SimulationHost {
  const sim = createSimulation(seed);
  sim.world.entities.clear();
  sim.world.events.length = 0;
  sim.world.nextEntityId = 1;

  qaSpawnCompletedBuilding(sim.world, 1, "core_hub", { x: 17, z: 18 });
  qaSpawnCompletedBuilding(sim.world, 2, "core_hub", { x: 79, z: 76 });
  const skiff = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 39, z: 40 });
  const anchor = qaSpawnCompletedUnit(sim.world, 1, "anchor_squad", { x: 40, z: 39 });
  qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 53, z: 50 });

  sim.enqueue(1, { kind: "move", entityIds: [skiff.id], target: { x: 41, z: 40 } });
  sim.enqueue(1, { kind: "move", entityIds: [anchor.id], target: { x: 40, z: 41 } });
  sim.world.explored[1].fill(1);
  sim.step();
  return sim;
}
