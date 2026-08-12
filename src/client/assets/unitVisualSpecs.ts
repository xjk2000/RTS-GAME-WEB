import { definitions } from "../../simulation/content";
import type { DefinitionId } from "../../simulation/types";

export type UnitVisualSpecId = Extract<DefinitionId, "anchor_squad" | "line_skiff" | "bulwark_car" | "silt_harvester">;

export type UnitVisualSpec = {
  id: UnitVisualSpecId;
  assetId: `unit_${UnitVisualSpecId}`;
  blenderObjectPrefix: string;
  topSilhouette: string;
  primaryReadCues: readonly string[];
  primitiveSignature: readonly string[];
  blenderBrief: string;
  originalityGuardrails: readonly string[];
  footprintLabel: string;
  approximateHeight: number;
  minimumDistinctParts: number;
  meshBudget: {
    target: number;
    max: number;
  };
};

export const unitVisualSpecOrder = ["silt_harvester", "anchor_squad", "line_skiff", "bulwark_car"] as const satisfies readonly UnitVisualSpecId[];

const visualSpecs = {
  silt_harvester: {
    blenderObjectPrefix: "DA_UNIT_silt_harvester",
    topSilhouette: "宽体采集车 + 前置采析头 + 后部料仓",
    primaryReadCues: ["前置采析头", "双侧履带", "后部料仓"],
    primitiveSignature: ["front_sifter_head", "twin_treads", "rear_silo_hopper"],
    blenderBrief: "低矮宽体机具、前方梳齿式采析头、双侧履带和后部半封闭料仓；读作经济采集单位而不是武装战车。",
    originalityGuardrails: ["不复刻既有 RTS 采矿车/矿车轮廓", "不使用现实矿业公司或军工标识", "不加炮塔、长炮管或重装坦克炮座"],
    approximateHeight: 1.35,
    minimumDistinctParts: 6,
    meshBudget: { target: 11, max: 16 },
  },
  anchor_squad: {
    blenderObjectPrefix: "DA_UNIT_anchor_squad",
    topSilhouette: "三人小队 + 锚枪长杆 + 三角站位",
    primaryReadCues: ["三人小队", "锚枪长杆", "小队阵形"],
    primitiveSignature: ["three_capsules", "anchor_lances", "triangle_formation"],
    blenderBrief: "三名抽象人员胶囊体，以细长锚枪和三角站位表达反重型人员；不做写实士兵、国旗或阵营徽章。",
    originalityGuardrails: ["不复刻既有 RTS 步兵/动员兵/磁暴兵造型", "不使用现实军服、国旗或政治符号", "不做写实枪械细节"],
    approximateHeight: 1.05,
    minimumDistinctParts: 5,
    meshBudget: { target: 9, max: 14 },
  },
  line_skiff: {
    blenderObjectPrefix: "DA_UNIT_line_skiff",
    topSilhouette: "细长滑艇 + 前伸探针 + 侧向稳定翼",
    primaryReadCues: ["高速细长艇身", "前伸探针", "侧翼"],
    primitiveSignature: ["slender_hull", "front_probe", "side_fins"],
    blenderBrief: "轻型高速巡线艇，细长低矮艇身、前伸探针与两侧稳定翼；读作侦察/骚扰轻型单位。",
    originalityGuardrails: ["不复刻既有 RTS 快车/ IFV / 飞行器轮廓", "不使用现实载具品牌或军徽", "不做坦克炮塔"],
    approximateHeight: 0.9,
    minimumDistinctParts: 5,
    meshBudget: { target: 8, max: 13 },
  },
  bulwark_car: {
    blenderObjectPrefix: "DA_UNIT_bulwark_car",
    topSilhouette: "重型楔形车体 + 前置破垒板 + 宽履带",
    primaryReadCues: ["破垒前板", "重型宽履带", "低矮厚车体"],
    primitiveSignature: ["wedge_body", "breach_plate", "wide_treads"],
    blenderBrief: "重型拆防车辆，低矮楔形车体、宽履带和前置破垒板；强调拆建筑职责而不是现实坦克。",
    originalityGuardrails: ["不复刻天启/犀牛/灰熊等经典坦克轮廓", "不使用现实主战坦克炮塔或炮架", "不和采析机共用料仓剪影"],
    approximateHeight: 1.25,
    minimumDistinctParts: 6,
    meshBudget: { target: 10, max: 16 },
  },
} satisfies Record<UnitVisualSpecId, Omit<UnitVisualSpec, "id" | "assetId" | "footprintLabel">>;

export const unitVisualSpecs = unitVisualSpecOrder.reduce(
  (specs, id) => {
    specs[id] = {
      id,
      assetId: `unit_${id}`,
      footprintLabel: `${definitions[id].footprint}×${definitions[id].footprint}`,
      ...visualSpecs[id],
    };
    return specs;
  },
  {} as Record<UnitVisualSpecId, UnitVisualSpec>,
);

export function isUnitVisualSpecId(id: string): id is UnitVisualSpecId {
  return id === "silt_harvester" || id === "anchor_squad" || id === "line_skiff" || id === "bulwark_car";
}

export function unitVisualSpecFor(id: UnitVisualSpecId) {
  return unitVisualSpecs[id];
}

export function unitVisualSpecRows() {
  return unitVisualSpecOrder.map((id) => ({
    ...unitVisualSpecs[id],
    label: definitions[id].label,
    role: definitions[id].canHarvest ? "经济采集" : definitions[id].weaponId ? "作战单位" : "机具单位",
  }));
}
