import { createSimulation, qaSpawnCompletedBuilding } from "../world";

export function createCombatPreviewSimulation() {
  const sim = createSimulation(20260811);
  const skiff = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "line_skiff");
  if (!skiff) return sim;

  // 仅供浏览器视觉 QA：使用高耐久、无武器的静态建筑靶标，让页面加载后仍能稳定看到光束与命中脉冲。
  qaSpawnCompletedBuilding(sim.world, 2, "rectifier", { x: skiff.x + 4, z: skiff.z });
  return sim;
}
