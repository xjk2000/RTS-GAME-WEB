import { createSimulation, qaSpawnCompletedBuilding, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createInfantryActionPreviewSimulation(seed = 20260816): SimulationHost {
  const sim = createSimulation(seed);
  sim.world.entities.clear();
  sim.world.events.length = 0;
  sim.world.nextEntityId = 1;
  sim.world.players[1].resources = 3600;
  sim.world.players[2].resources = 3600;

  qaSpawnCompletedBuilding(sim.world, 1, "core_hub", sim.world.map.starts[1]);
  qaSpawnCompletedBuilding(sim.world, 2, "core_hub", sim.world.map.starts[2]);
  const vector = qaSpawnCompletedUnit(sim.world, 1, "vector_team", { x: 36, z: 36 });
  const anchor = qaSpawnCompletedUnit(sim.world, 1, "anchor_squad", { x: 38, z: 37 });
  const targetA = qaSpawnCompletedUnit(sim.world, 2, "vector_team", { x: 40, z: 36 });
  const targetB = qaSpawnCompletedUnit(sim.world, 2, "mantle_tank", { x: 42, z: 38 });

  vector.order = { kind: "attack", targetId: targetA.id };
  anchor.order = { kind: "attack", targetId: targetB.id };
  targetA.order = { kind: "idle" };
  targetB.order = { kind: "idle" };
  sim.world.explored[1].fill(1);
  sim.step(8);
  return sim;
}
