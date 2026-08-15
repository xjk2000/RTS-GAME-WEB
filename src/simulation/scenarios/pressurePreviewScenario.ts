import { createSimulation, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createPressurePreviewSimulation(): SimulationHost {
  const sim = createSimulation(20260813);
  const start = sim.world.map.starts[2];

  qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: start.x + 2, z: start.z - 4 });
  qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: start.x + 4, z: start.z - 2 });
  qaSpawnCompletedUnit(sim.world, 2, "line_skiff", { x: start.x - 3, z: start.z - 4 });
  qaSpawnCompletedUnit(sim.world, 2, "line_skiff", { x: start.x + 5, z: start.z + 2 });
  qaSpawnCompletedUnit(sim.world, 2, "bulwark_car", { x: start.x - 8, z: start.z - 4 });

  sim.step(20);
  return sim;
}
