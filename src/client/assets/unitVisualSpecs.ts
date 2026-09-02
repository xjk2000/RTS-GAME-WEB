import { definitions } from "../../simulation/content";
import type { DefinitionId } from "../../simulation/types";

export type UnitVisualSpecId = Extract<DefinitionId, "vector_team" | "anchor_squad" | "line_skiff" | "mantle_tank" | "bulwark_car" | "sky_lancer" | "tide_cutter" | "silt_harvester">;

export type UnitVisualSpec = {
  id: UnitVisualSpecId;
  assetId: `unit_${UnitVisualSpecId}`;
  blenderObjectPrefix: string;
  topSilhouette: string;
  primaryReadCues: readonly string[];
  motionReadCues: readonly string[];
  primitiveSignature: readonly string[];
  forwardAxis: "-Z";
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

export const unitVisualSpecOrder = ["silt_harvester", "vector_team", "anchor_squad", "line_skiff", "mantle_tank", "bulwark_car", "sky_lancer", "tide_cutter"] as const satisfies readonly UnitVisualSpecId[];

const visualSpecs = {
  silt_harvester: {
    blenderObjectPrefix: "DA_UNIT_silt_harvester",
    topSilhouette: "宽体采集车 + 前置采析头 + 后部料仓",
    primaryReadCues: ["前置采析头", "双侧履带", "后部料仓"],
    motionReadCues: ["朝向行驶", "履带尾迹", "采集往返"],
    primitiveSignature: ["front_sifter_head", "twin_treads", "rear_silo_hopper"],
    blenderBrief: "低矮宽体机具、前方梳齿式采析头、双侧履带和后部半封闭料仓；读作经济采集单位而不是武装战车。",
    originalityGuardrails: ["不复刻既有 RTS 采矿车/矿车轮廓", "不使用现实矿业公司或军工标识", "不加炮塔、长炮管或重装坦克炮座"],
    approximateHeight: 1.35,
    minimumDistinctParts: 6,
    meshBudget: { target: 11, max: 16 },
  },
  vector_team: {
    blenderObjectPrefix: "DA_UNIT_vector_team",
    topSilhouette: "四人轻装小组 + 背包灯点 + 短射束器",
    primaryReadCues: ["四人轻装", "短射束器", "背包灯点"],
    motionReadCues: ["四人错相步态", "身体上下起伏", "武器轻微摆动"],
    primitiveSignature: ["four_capsules", "short_emitters", "pack_lights"],
    blenderBrief: "四名抽象轻装人员，短射束器和背包灯点表现基础步兵职责；保持低细节、非写实军装。",
    originalityGuardrails: ["不复刻既有 RTS 基础步兵造型", "不使用现实军服、国旗或政治符号", "不做写实枪械细节"],
    approximateHeight: 0.98,
    minimumDistinctParts: 5,
    meshBudget: { target: 9, max: 14 },
  },
  anchor_squad: {
    blenderObjectPrefix: "DA_UNIT_anchor_squad",
    topSilhouette: "三人小队 + 锚枪长杆 + 三角站位",
    primaryReadCues: ["三人小队", "锚枪长杆", "小队阵形"],
    motionReadCues: ["三角阵形行进", "慢节奏错相步态", "长杆稳定指向"],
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
    motionReadCues: ["朝向滑行", "高速尾迹", "车身稳定"],
    primitiveSignature: ["slender_hull", "front_probe", "side_fins"],
    blenderBrief: "轻型高速巡线艇，细长低矮艇身、前伸探针与两侧稳定翼；读作侦察/骚扰轻型单位。",
    originalityGuardrails: ["不复刻既有 RTS 快车/ IFV / 飞行器轮廓", "不使用现实载具品牌或军徽", "不做坦克炮塔"],
    approximateHeight: 0.9,
    minimumDistinctParts: 5,
    meshBudget: { target: 8, max: 13 },
  },
  mantle_tank: {
    blenderObjectPrefix: "DA_UNIT_mantle_tank",
    topSilhouette: "低矮覆甲车体 + 中央旋座 + 短脉冲炮",
    primaryReadCues: ["覆甲车体", "中央旋座", "短脉冲炮"],
    motionReadCues: ["车体朝向行驶", "独立炮座转向", "履带尾迹"],
    primitiveSignature: ["low_armored_hull", "central_socket", "short_pulse_barrel"],
    blenderBrief: "中型主战车辆，低矮覆甲车体、中央旋座和短脉冲炮；读作主战坦克职责但不复刻现实坦克长炮塔。",
    originalityGuardrails: ["不复刻经典 RTS 坦克剪影或现实主战坦克炮塔", "不使用履带编号/军徽", "不与垒破车共用楔形破垒前板"],
    approximateHeight: 1.18,
    minimumDistinctParts: 6,
    meshBudget: { target: 10, max: 16 },
  },
  bulwark_car: {
    blenderObjectPrefix: "DA_UNIT_bulwark_car",
    topSilhouette: "重型楔形车体 + 前置破垒板 + 宽履带",
    primaryReadCues: ["破垒前板", "重型宽履带", "低矮厚车体"],
    motionReadCues: ["固定前向武器", "重型履带尾迹", "车体先转向再推进"],
    primitiveSignature: ["wedge_body", "breach_plate", "wide_treads"],
    blenderBrief: "重型拆防车辆，低矮楔形车体、宽履带和前置破垒板；强调拆建筑职责而不是现实坦克。",
    originalityGuardrails: ["不复刻天启/犀牛/灰熊等经典坦克轮廓", "不使用现实主战坦克炮塔或炮架", "不和采析机共用料仓剪影"],
    approximateHeight: 1.25,
    minimumDistinctParts: 6,
    meshBudget: { target: 10, max: 16 },
  },
  sky_lancer: {
    blenderObjectPrefix: "DA_UNIT_sky_lancer",
    topSilhouette: "悬浮棱翼 + 前向能束矛 + 下置稳定环",
    primaryReadCues: ["悬浮棱翼", "前向能束矛", "下置稳定环"],
    motionReadCues: ["空中悬停", "俯冲朝向", "地面投影影环"],
    primitiveSignature: ["floating_wing", "lance_emitter", "stabilizer_ring"],
    blenderBrief: "轻型空中战机，使用悬浮棱翼、前向能束矛和下置稳定环建立空中识别，不使用现实飞机或经典战机轮廓。",
    originalityGuardrails: ["不复刻现实飞机与经典 RTS 战机剪影", "不使用现实航空标识", "不做写实机翼铆接细节"],
    approximateHeight: 1.8,
    minimumDistinctParts: 5,
    meshBudget: { target: 9, max: 14 },
  },
  tide_cutter: {
    blenderObjectPrefix: "DA_UNIT_tide_cutter",
    topSilhouette: "低矮双浮体 + 前置弧炮 + 潮线尾迹",
    primaryReadCues: ["双浮体", "前置弧炮", "潮线尾迹"],
    motionReadCues: ["水面滑行", "转向侧倾", "水域专属路径"],
    primitiveSignature: ["twin_hulls", "arc_emitter", "wake_line"],
    blenderBrief: "轻型潮汐炮艇，双浮体和前置弧炮表达水面骚扰职责；保持低模抽象，不使用现实军舰轮廓。",
    originalityGuardrails: ["不复刻现实快艇或经典 RTS 舰船轮廓", "不使用现实海军标识", "不做写实舰桥和炮塔细节"],
    approximateHeight: 0.9,
    minimumDistinctParts: 5,
    meshBudget: { target: 9, max: 14 },
  },
} satisfies Record<UnitVisualSpecId, Omit<UnitVisualSpec, "id" | "assetId" | "footprintLabel" | "forwardAxis">>;

export const unitVisualSpecs = unitVisualSpecOrder.reduce(
  (specs, id) => {
    specs[id] = {
      id,
      assetId: `unit_${id}`,
      footprintLabel: `${definitions[id].footprint}×${definitions[id].footprint}`,
      forwardAxis: "-Z",
      ...visualSpecs[id],
    };
    return specs;
  },
  {} as Record<UnitVisualSpecId, UnitVisualSpec>,
);

export function isUnitVisualSpecId(id: string): id is UnitVisualSpecId {
  return id === "silt_harvester" || id === "vector_team" || id === "anchor_squad" || id === "line_skiff" || id === "mantle_tank" || id === "bulwark_car" || id === "sky_lancer" || id === "tide_cutter";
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
