import type { DefinitionId } from "../types";
import { createSimulation, qaSpawnCompletedBuilding, type SimulationHost } from "../world";

export const buildingGalleryOrder = [
  "core_hub",
  "rectifier",
  "power_array",
  "barracks_pod",
  "assembly_dock",
  "relay_pylon",
  "cutoff_tower",
] as const satisfies readonly DefinitionId[];

export function createBuildingGallerySimulation(seed = 20260814): SimulationHost {
  const sim = createSimulation(seed);

  // 浏览器资产 QA 场景：清空默认开局实体，只保留可控的建筑陈列台。
  // 该入口不进入正式菜单，不代表玩家可用作弊或开局配置。
  sim.world.entities.clear();
  sim.world.events.length = 0;
  sim.world.nextEntityId = 1;
  sim.world.players[1].resources = 12000;
  sim.world.players[2].resources = 0;

  const placements = [
    { id: "core_hub", x: 16, z: 22 },
    { id: "rectifier", x: 26, z: 22 },
    { id: "power_array", x: 35, z: 22 },
    { id: "barracks_pod", x: 44, z: 22 },
    { id: "assembly_dock", x: 16, z: 34 },
    { id: "relay_pylon", x: 27, z: 34 },
    { id: "cutoff_tower", x: 36, z: 34 },
  ] as const satisfies readonly { id: (typeof buildingGalleryOrder)[number]; x: number; z: number }[];

  for (const id of buildingGalleryOrder) {
    const placement = placements.find((item) => item.id === id);
    if (!placement) throw new Error(`Missing building gallery placement for ${id}`);
    qaSpawnCompletedBuilding(sim.world, 1, id, placement);
  }

  // 保留远处敌方主控，防止 ObjectiveSystem 把视觉 QA 场景立即判为胜利。
  qaSpawnCompletedBuilding(sim.world, 2, "core_hub", { x: 78, z: 74 });

  // 让所有画廊建筑和功能叠加层在截图/手册 QA 中立即可见。
  sim.world.explored[1].fill(1);
  sim.step();
  return sim;
}
