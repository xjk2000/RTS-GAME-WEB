import { definitions } from "../../simulation/content";
import type { BuildingCatalogId } from "../buildingCatalog";
import { buildingCatalog, buildingCatalogOrder } from "../buildingCatalog";

export type BuildingVisualSpec = {
  id: BuildingCatalogId;
  assetId: `building_${BuildingCatalogId}_lowpoly`;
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

const visualSpecs = {
  core_hub: {
    blenderObjectPrefix: "DA_BLD_core_hub",
    topSilhouette: "高核心 + 四向支架 + 角部信标",
    primaryReadCues: ["基地最高点", "胜负核心光", "四向施工支架"],
    primitiveSignature: ["octagonal_core_stack", "cross_braces", "corner_beacons"],
    blenderBrief: "八边形分层基座、细高能量芯、四向施工支架和四角信标；阵营色只作为发光槽位，保持远景唯一核心感。",
    originalityGuardrails: ["不使用圆顶宫殿剪影", "不使用现实国徽/鹰徽/镰锤等政治符号", "不做可联想到既有 RTS 主基地的侧翼组合"],
    approximateHeight: 4.2,
    minimumDistinctParts: 7,
    meshBudget: { target: 12, max: 18 },
  },
  rectifier: {
    blenderObjectPrefix: "DA_BLD_rectifier",
    topSilhouette: "双罐体 + 横向管线 + 卸载坡道",
    primaryReadCues: ["资源处理双罐", "卸载坡道", "矿线管道"],
    primitiveSignature: ["twin_tanks", "cross_pipe", "unload_ramp"],
    blenderBrief: "低矮处理平台、两个竖向储罐、粗横向管线和斜坡卸载口；整体读作相壤处理/卸载设施。",
    originalityGuardrails: ["不复刻既有 RTS 矿厂/精炼设施的标志性轮廓", "不使用传送带矿石堆作为主视觉", "不照搬高识别度工业贴花组合"],
    approximateHeight: 3.1,
    minimumDistinctParts: 6,
    meshBudget: { target: 11, max: 16 },
  },
  power_array: {
    blenderObjectPrefix: "DA_BLD_power_array",
    topSilhouette: "展开板面 + 中央能量柱 + 斜撑",
    primaryReadCues: ["展开板面", "供电场", "低亮导线"],
    primitiveSignature: ["tilted_panels", "central_coil", "support_spine"],
    blenderBrief: "三片倾斜阵列板围绕中央转换芯，配细斜撑和低亮导线；强调供电场而不是燃烧或烟囱。",
    originalityGuardrails: ["不使用核辐射标志", "不做现实电厂烟囱", "不复刻经典 RTS 电厂的双塔/锅炉布局"],
    approximateHeight: 2.7,
    minimumDistinctParts: 6,
    meshBudget: { target: 9, max: 14 },
  },
  barracks_pod: {
    blenderObjectPrefix: "DA_BLD_barracks_pod",
    topSilhouette: "分段长舱 + 侧门 + 队列灯条",
    primaryReadCues: ["人员集结长舱", "侧门", "队列灯条"],
    primitiveSignature: ["segmented_pods", "side_doors", "queue_light_bar"],
    blenderBrief: "三个模块化人员舱、低矮连接梁、侧门和队列灯条；比例小于装配坞，重点是人员集结。",
    originalityGuardrails: ["不做现实兵营楼房", "不使用训练场旗帜/军徽作为主要识别", "不与装配坞共用 U 型出厂口"],
    approximateHeight: 1.9,
    minimumDistinctParts: 6,
    meshBudget: { target: 10, max: 15 },
  },
  assembly_dock: {
    blenderObjectPrefix: "DA_BLD_assembly_dock",
    topSilhouette: "开口 U 型坞 + 吊臂 + 底部轨道",
    primaryReadCues: ["U 型出厂口", "吊臂", "车辆轨道"],
    primitiveSignature: ["u_dock_walls", "gantry_arm", "floor_tracks"],
    blenderBrief: "开放 U 型装配空间、两侧厚墙、底部双轨和偏置吊臂；开口必须明确指向车辆出厂方向。",
    originalityGuardrails: ["不做坦克工厂/战争工厂的门脸复刻", "不使用现实军工厂标识", "不把营备舱直接放大"],
    approximateHeight: 2.4,
    minimumDistinctParts: 7,
    meshBudget: { target: 13, max: 20 },
  },
  watch_spire: {
    blenderObjectPrefix: "DA_BLD_watch_spire",
    topSilhouette: "扇形接收面 + 三脚基座 + 脉冲灯",
    primaryReadCues: ["雷达扇面", "预警灯", "三脚支撑"],
    primitiveSignature: ["fan_receiver", "tripod_base", "pulse_lamp"],
    blenderBrief: "三脚支撑上的扇形接收面和顶部脉冲灯；读作原创指挥/预警设施，不做现实雷达车或经典雷达楼。",
    originalityGuardrails: ["不复刻既有 RTS 雷达建筑轮廓", "不使用现实军用雷达型号", "不加阵营徽标或政治符号"],
    approximateHeight: 3.4,
    minimumDistinctParts: 5,
    meshBudget: { target: 8, max: 13 },
  },
  tech_foundry: {
    blenderObjectPrefix: "DA_BLD_tech_foundry",
    topSilhouette: "中央构型台 + 四角反应炉 + 悬臂环",
    primaryReadCues: ["中央构型台", "四角反应炉", "悬臂科技环"],
    primitiveSignature: ["central_forge", "corner_reactors", "overhead_ring"],
    blenderBrief: "方形高级科技设施，中央构型台、四角低矮反应炉和半悬臂环；强调解锁职责而不是现实工厂。",
    originalityGuardrails: ["不复刻高科/作战实验室等标志性组合", "不使用现实实验室标志", "不和装配坞共用 U 型门脸"],
    approximateHeight: 3.2,
    minimumDistinctParts: 7,
    meshBudget: { target: 12, max: 18 },
  },
  relay_pylon: {
    blenderObjectPrefix: "DA_BLD_relay_pylon",
    topSilhouette: "细高信标 + 环形基座 + 投射天线",
    primaryReadCues: ["细高信标", "网络光环", "中继横梁"],
    primitiveSignature: ["thin_beacon", "ring_base", "projector_cross"],
    blenderBrief: "细高六边柱、低矮环形基座、顶部信号环和交叉导线；读作脆弱扩张网络节点。",
    originalityGuardrails: ["不出现炮管或厚重装甲块", "不做现实通讯塔复刻", "不使用可识别阵营徽标"],
    approximateHeight: 3.8,
    minimumDistinctParts: 5,
    meshBudget: { target: 8, max: 12 },
  },
  cutoff_tower: {
    blenderObjectPrefix: "DA_BLD_cutoff_tower",
    topSilhouette: "武器塔身 + 可朝向炮头 + 警戒环",
    primaryReadCues: ["炮头", "射程圈", "低电射速提示"],
    primitiveSignature: ["tower_shaft", "turret_head", "short_emitter_slot"],
    blenderBrief: "八边形低基座、短塔身、横向武器头和短发射槽；抽象为截流器，不写实成现实炮塔。",
    originalityGuardrails: ["不复刻既有 RTS 光塔/哨戒炮/转管炮等标志性外形", "不使用真实火炮炮架细节", "不与中继柱共享细高信标轮廓"],
    approximateHeight: 3.0,
    minimumDistinctParts: 5,
    meshBudget: { target: 9, max: 14 },
  },
  flak_tower: {
    blenderObjectPrefix: "DA_BLD_flak_tower",
    topSilhouette: "双联拦截炮头 + 低矮塔身 + 空域警戒环",
    primaryReadCues: ["向上炮头", "双联拦截器", "空域警戒环"],
    primitiveSignature: ["flak_twin_emitters", "low_tower_shaft", "air_warning_ring"],
    blenderBrief: "低矮防空塔、双联向上拦截器和空域警戒环；灰盒阶段优先读出只负责防空。",
    originalityGuardrails: ["不复刻现实高射炮", "不使用经典 RTS 防空炮塔轮廓", "不添加现实军标"],
    approximateHeight: 2.6,
    minimumDistinctParts: 5,
    meshBudget: { target: 9, max: 14 },
  },
  missile_tower: {
    blenderObjectPrefix: "DA_BLD_missile_tower",
    topSilhouette: "高位导弹舱 + 旋转基座 + 追迹灯带",
    primaryReadCues: ["高位导弹舱", "旋转基座", "追迹灯带"],
    primitiveSignature: ["missile_pod", "tracking_base", "targeting_strip"],
    blenderBrief: "高位综合导弹舱、旋转基座和追迹灯带；读作地空双用的高级防区节点。",
    originalityGuardrails: ["不复刻经典 RTS 爱国者/导弹塔轮廓", "不使用现实导弹型号", "不添加现实军标"],
    approximateHeight: 3.5,
    minimumDistinctParts: 6,
    meshBudget: { target: 11, max: 17 },
  },
} satisfies Record<
  BuildingCatalogId,
  Omit<BuildingVisualSpec, "id" | "assetId" | "footprintLabel">
>;

export const buildingVisualSpecs = buildingCatalogOrder.reduce(
  (specs, id) => {
    specs[id] = {
      id,
      assetId: `building_${id}_lowpoly`,
      footprintLabel: `${definitions[id].footprint}×${definitions[id].footprint}`,
      ...visualSpecs[id],
    };
    return specs;
  },
  {} as Record<BuildingCatalogId, BuildingVisualSpec>,
);

export function buildingVisualSpecFor(id: BuildingCatalogId) {
  return buildingVisualSpecs[id];
}

export function buildingVisualSpecRows() {
  return buildingCatalogOrder.map((id) => ({
    ...buildingVisualSpecs[id],
    label: definitions[id].label,
    role: buildingCatalog[id].role,
    decision: buildingCatalog[id].decision,
  }));
}
