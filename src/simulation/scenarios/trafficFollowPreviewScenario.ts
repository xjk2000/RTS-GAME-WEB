import { createSimulation, qaSpawnCompletedBuilding, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createTrafficFollowPreviewSimulation(seed = 20260819): SimulationHost {
  const sim = createSimulation(seed);
  sim.world.entities.clear();
  sim.world.events.length = 0;
  sim.world.nextEntityId = 1;

  qaSpawnCompletedBuilding(sim.world, 1, "core_hub", { x: 17, z: 18 });
  qaSpawnCompletedBuilding(sim.world, 2, "core_hub", { x: 79, z: 76 });
  const blocker = qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 42, z: 40 });
  const follower = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 40, z: 40 });
  qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 39, z: 42 });

  sim.enqueue(1, { kind: "move", entityIds: [blocker.id], target: { x: 44, z: 40 } });
  sim.step();
  if (blocker.movement) blocker.movement.durationTicks = 240;
  sim.enqueue(1, { kind: "move", entityIds: [follower.id], target: { x: 43, z: 40 } });
  sim.world.explored[1].fill(1);
  sim.step(5);
  return sim;
}
