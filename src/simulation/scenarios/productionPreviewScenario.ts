import { createSimulation, qaSpawnCompletedBuilding, type SimulationHost } from "../world";

export function createProductionPreviewSimulation(seed = 20260810): SimulationHost {
  const sim = createSimulation(seed);

  sim.world.players[1].resources = 4200;
  qaSpawnCompletedBuilding(sim.world, 1, "barracks_pod", { x: 13, z: 24 });
  qaSpawnCompletedBuilding(sim.world, 1, "assembly_dock", { x: 8, z: 18 });

  // 预跑一帧以刷新电力与可见性；该入口只服务浏览器 UI QA，不改变默认遭遇战开局。
  sim.step();
  return sim;
}
