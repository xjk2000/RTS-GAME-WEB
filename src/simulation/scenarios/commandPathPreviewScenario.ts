import { createSimulation, qaSpawnCompletedBuilding, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createCommandPathPreviewSimulation(seed = 20260818): SimulationHost {
  const sim = createSimulation(seed);
  sim.world.entities.clear();
  sim.world.events.length = 0;
  sim.world.nextEntityId = 1;
  sim.world.players[1].resources = 4200;
  sim.world.players[2].resources = 4200;

  qaSpawnCompletedBuilding(sim.world, 1, "core_hub", { x: 17, z: 18 });
  qaSpawnCompletedBuilding(sim.world, 2, "core_hub", { x: 79, z: 76 });
  const skiff = qaSpawnCompletedUnit(sim.world, 1, "line_skiff", { x: 23, z: 22 });
  const tank = qaSpawnCompletedUnit(sim.world, 1, "mantle_tank", { x: 25, z: 24 });
  qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 21, z: 24 });
  qaSpawnCompletedUnit(sim.world, 2, "anchor_squad", { x: 53, z: 50 });
  qaSpawnCompletedUnit(sim.world, 2, "mantle_tank", { x: 58, z: 50 });

  sim.enqueue(1, { kind: "attackMove", entityIds: [skiff.id, tank.id], target: { x: 61, z: 51 } });
  sim.world.explored[1].fill(1);
  sim.step(6);
  return sim;
}
