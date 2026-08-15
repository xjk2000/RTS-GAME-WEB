import { createSimulation, type SimulationHost } from "../world";

export function createHarvesterWorkPreviewSimulation(seed = 20260815): SimulationHost {
  const sim = createSimulation(seed);
  const harvester = [...sim.world.entities.values()].find((entity) => entity.playerId === 1 && entity.defId === "silt_harvester");
  const node = [...sim.world.entities.values()].find((entity) => entity.kind === "resource" && (entity.resources ?? 0) > 0);
  if (!harvester || !node) return sim;

  // Browser visual QA only: pin one harvester in its working phase so the procedural
  // intake/cargo animation can be checked without waiting for the economy loop.
  harvester.x = Math.round(node.x + 2);
  harvester.z = Math.round(node.z);
  harvester.movement = undefined;
  harvester.bodyHeading = -Math.PI / 2;
  harvester.turretHeading = harvester.bodyHeading;
  harvester.order = { kind: "gather", targetId: node.id, phase: "harvesting", timer: 999 };
  harvester.cargo = 180;
  sim.world.explored[1].fill(1);
  sim.step();
  return sim;
}
