import { definitions, weapons } from "../simulation/content";
import type { DefinitionId, Entity, EntityId, PlayerViewSnapshot, Vec2 } from "../simulation/types";

type UnitDefinitionId = Extract<DefinitionId, "vector_team" | "anchor_squad" | "military_dog" | "magnetic_soldier" | "machine_gunner" | "missile_trooper" | "line_skiff" | "mantle_tank" | "bulwark_car" | "sky_lancer" | "tide_cutter" | "silt_harvester">;

export type UnitRiskLevel = "stable" | "damaged" | "critical";

export type UnitReadabilityProfile = {
  entityId: EntityId;
  label: string;
  role: string;
  armor: string;
  range: string;
  speed: string;
  formationPace?: string;
  navigation?: string;
  task: string;
  tags: string[];
  riskLevel: UnitRiskLevel;
  riskLabel: string;
  hpRatio: number;
  target?: Vec2;
  targetEntityId?: EntityId;
};

const unitRoleCatalog: Record<UnitDefinitionId, { role: string; speed: string; tags: string[] }> = {
  vector_team: {
    role: "基础步兵",
    speed: "中速",
    tags: ["人员", "占线", "反人员"],
  },
  anchor_squad: {
    role: "反重型人员",
    speed: "低速",
    tags: ["反重型", "守线", "人员"],
  },
  military_dog: {
    role: "近战扑杀",
    speed: "高速",
    tags: ["军犬", "只攻击人员", "一口击杀"],
  },
  magnetic_soldier: {
    role: "磁电反装甲",
    speed: "低速",
    tags: ["高级步兵", "反重型", "控场"],
  },
  machine_gunner: {
    role: "持续火力压制",
    speed: "高速",
    tags: ["高级步兵", "反人员", "压制"],
  },
  missile_trooper: {
    role: "导弹支援",
    speed: "低速",
    tags: ["高级步兵", "反装甲", "防空"],
  },
  line_skiff: {
    role: "高速侦察压制",
    speed: "高速",
    tags: ["侦察", "反人员", "骚扰"],
  },
  mantle_tank: {
    role: "主战装甲",
    speed: "中速",
    tags: ["重型", "主战", "正面交火"],
  },
  bulwark_car: {
    role: "重装拆防",
    speed: "低速",
    tags: ["重型", "反轻型", "拆建筑"],
  },
  sky_lancer: {
    role: "空中截击",
    speed: "高速",
    tags: ["空中", "骚扰", "反空中"],
  },
  tide_cutter: {
    role: "潮汐炮艇",
    speed: "中速",
    tags: ["水面", "反地面", "沿岸压制"],
  },
  silt_harvester: {
    role: "资源采集",
    speed: "中速",
    tags: ["采集", "卸载", "经济"],
  },
};

export function selectedUnitReadability(snapshot: PlayerViewSnapshot, selectedIds: EntityId[]) {
  return snapshot.entities
    .filter((entity) => selectedIds.includes(entity.id))
    .map((entity) => deriveUnitReadability(snapshot, entity))
    .filter((profile): profile is UnitReadabilityProfile => Boolean(profile));
}

export function deriveUnitReadability(snapshot: PlayerViewSnapshot, entity: Entity): UnitReadabilityProfile | undefined {
  if (entity.kind !== "unit" || !isUnitDefinitionId(entity.defId)) return undefined;
  const def = definitions[entity.defId];
  const role = unitRoleCatalog[entity.defId];
  const target = commandTargetForUnit(snapshot, entity);
  const hpRatio = Math.max(0, Math.min(1, entity.hp / Math.max(1, def.hp)));
  const riskLevel = unitRiskLevel(hpRatio);
  const paceTicks = formationPaceTicks(entity);
  const navigation = navigationText(snapshot, entity);

  return {
    entityId: entity.id,
    label: def.label,
    role: role.role,
    armor: armorText(def.armor),
    range: def.weaponId ? String(weapons[def.weaponId].range) : "无武器",
    speed: role.speed,
    formationPace: paceTicks ? formationPaceText(entity.defId, paceTicks) : undefined,
    navigation,
    task: orderText(snapshot, entity),
    tags: [...(navigation ? [navigation] : []), ...(paceTicks ? ["编队配速"] : []), ...role.tags],
    riskLevel,
    riskLabel: riskText(riskLevel),
    hpRatio,
    target: target?.position,
    targetEntityId: target?.entityId,
  };
}

export function commandTargetForUnit(snapshot: PlayerViewSnapshot, entity: Entity): { position: Vec2; entityId?: EntityId } | undefined {
  if (entity.kind !== "unit") return undefined;
  const order = entity.order;
  if (order.kind === "move" || order.kind === "attackMove") return { position: order.target };
  if (order.kind !== "attack" && order.kind !== "gather") return undefined;
  const target = snapshot.entities.find((item) => item.id === order.targetId);
  return target ? { position: { x: target.x, z: target.z }, entityId: target.id } : undefined;
}

function orderText(snapshot: PlayerViewSnapshot, entity: Entity) {
  const order = entity.order;
  if (order.kind === "idle") return "待命";
  if (order.kind === "move") return `移动 ${formatVec(order.target)}`;
  if (order.kind === "attackMove") return `攻击移动 ${formatVec(order.target)}`;
  if (order.kind === "attack") {
    const target = snapshot.entities.find((item) => item.id === order.targetId);
    return `攻击 ${target ? entityLabel(target) : `#${order.targetId}`}`;
  }
  if (order.phase === "to_node") return "前往矿脉";
  if (order.phase === "harvesting") return "采集中";
  if (order.phase === "to_refinery") return "返航卸载";
  return "卸载中";
}

function formationPaceTicks(entity: Entity) {
  const order = entity.order;
  if (order.kind !== "move" && order.kind !== "attackMove") return undefined;
  return order.paceTicksPerCell;
}

function formationPaceText(defId: UnitDefinitionId, paceTicks: number) {
  const ownTicks = definitions[defId].speedTicksPerCell ?? paceTicks;
  if (paceTicks > ownTicks) return "跟随最慢单位";
  return "保持队形间距";
}

function navigationText(snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.movement?.mode === "detour") return "临时绕行";
  const blockedTicks = entity.navigation?.blockedTicks ?? 0;
  if (blockedTicks <= 0) return undefined;
  if (entity.navigation?.blockedReason === "reservation") return "等待通行权";
  const blocker = entity.navigation?.blockedBy ? snapshot.entities.find((item) => item.id === entity.navigation?.blockedBy) : undefined;
  if (blocker?.playerId === entity.playerId) return "等待友军让路";
  if (entity.order.kind === "move" || entity.order.kind === "attackMove") return "等待通行权";
  return "路径受阻";
}

function isUnitDefinitionId(defId: Entity["defId"]): defId is UnitDefinitionId {
  return defId === "vector_team" || defId === "anchor_squad" || defId === "military_dog" || defId === "magnetic_soldier" || defId === "machine_gunner" || defId === "missile_trooper" || defId === "line_skiff" || defId === "mantle_tank" || defId === "bulwark_car" || defId === "sky_lancer" || defId === "tide_cutter" || defId === "silt_harvester";
}

function unitRiskLevel(hpRatio: number): UnitRiskLevel {
  if (hpRatio <= 0.25) return "critical";
  if (hpRatio <= 0.5) return "damaged";
  return "stable";
}

function riskText(risk: UnitRiskLevel) {
  if (risk === "critical") return "濒危";
  if (risk === "damaged") return "受损";
  return "稳定";
}

function armorText(armor: string) {
  if (armor === "personnel") return "人员护甲";
  if (armor === "light") return "轻型护甲";
  if (armor === "heavy") return "重型护甲";
  if (armor === "utility") return "机具护甲";
  return "结构护甲";
}

function entityLabel(entity: Entity) {
  if (entity.defId === "silt_vein") return "相壤矿脉";
  return definitions[entity.defId].label;
}

function formatVec(point: Vec2) {
  return `${Math.round(point.x)},${Math.round(point.z)}`;
}
