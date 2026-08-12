import { createSimulation, qaSpawnCompletedUnit, type SimulationHost } from "../world";

export function createUnitReadabilityPreviewSimulation(seed = 20260813): SimulationHost {
  const sim = createSimulation(seed);
  const skiff = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "line_skiff");
  if (!skiff) return sim;

  // QA-only asset/readability preview: keep the skiff selected, but place the heavy unit nearby
  // so runtime GLB loading can be smoke-tested for the full playable unit set.
  qaSpawnCompletedUnit(sim.world, 1, "bulwark_car", { x: skiff.x + 3, z: skiff.z - 2 });
  skiff.hp = Math.max(1, Math.floor(skiff.hp * 0.4));
  sim.enqueue(1, { kind: "attackMove", entityIds: [skiff.id], target: { x: 42, z: 39 } });
  sim.step();
  return sim;
}
