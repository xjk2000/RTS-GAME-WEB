import type { DefinitionId } from "../../simulation/types";
import { buildingVisualSpecRows } from "./buildingVisualSpecs";
import { unitVisualSpecRows } from "./unitVisualSpecs";

export type AssetRegistryItem = {
  id: string;
  kind: "procedural-three" | "procedural-audio" | "glb-placeholder";
  label: string;
  license: "project-original";
  blenderReady: boolean;
  scope: "unit" | "building" | "terrain" | "audio";
  definitionId?: DefinitionId;
  blenderObjectPrefix?: string;
};

export const assetRegistry: AssetRegistryItem[] = [
  ...unitVisualSpecRows().map<AssetRegistryItem>((spec) => ({
    id: spec.assetId,
    kind: "procedural-three",
    label: `${spec.label}低模单位资产`,
    license: "project-original",
    blenderReady: true,
    scope: "unit",
    definitionId: spec.id,
    blenderObjectPrefix: spec.blenderObjectPrefix,
  })),
  ...buildingVisualSpecRows().map<AssetRegistryItem>((spec) => ({
    id: spec.assetId,
    kind: "procedural-three",
    label: `${spec.label}低模建筑资产`,
    license: "project-original",
    blenderReady: true,
    scope: "building",
    definitionId: spec.id,
    blenderObjectPrefix: spec.blenderObjectPrefix,
  })),
  { id: "terrain_mingxi_plateau", kind: "procedural-three", label: "鸣隙台地地形块", license: "project-original", blenderReady: true, scope: "terrain" },
  {
    id: "terrain_silt_vein",
    kind: "procedural-three",
    label: "相壤矿脉低模资源资产",
    license: "project-original",
    blenderReady: true,
    scope: "terrain",
    blenderObjectPrefix: "DA_TERRAIN_silt_vein",
  },
  {
    id: "terrain_ridge",
    kind: "procedural-three",
    label: "盐玻岩脊低模地形资产",
    license: "project-original",
    blenderReady: true,
    scope: "terrain",
    blenderObjectPrefix: "DA_TERRAIN_ridge",
  },
  { id: "audio_procedural_feedback", kind: "procedural-audio", label: "原创程序化指令/战斗/警报音效", license: "project-original", blenderReady: false, scope: "audio" },
];
