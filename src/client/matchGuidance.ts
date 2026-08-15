import { definitions } from "../simulation/content";
import type { DefinitionId, Entity, EntityId, PlayerViewSnapshot } from "../simulation/types";
import type { BuildingCatalogId } from "./buildingCatalog";

export type GuidanceUpgradeId = "reinforced_permit";

export type GuidanceStepId =
  | "secure_core"
  | "assign_harvest"
  | "build_power"
  | "restore_power"
  | "build_barracks"
  | "field_squad"
  | "build_dock"
  | "build_spire"
  | "build_tech"
  | "research_permit"
  | "field_strike_group"
  | "destroy_enemy_core";

export type GuidanceStepStatus = "done" | "current" | "locked";

export type GuidanceStep = {
  id: GuidanceStepId;
  label: string;
  detail: string;
  status: GuidanceStepStatus;
  progress: string;
};

export type GuidanceFocus = {
  entityIds: EntityId[];
  blueprintIds: BuildingCatalogId[];
  productionIds: DefinitionId[];
  upgradeIds: GuidanceUpgradeId[];
  actionHint: string;
};

export type MatchGuidance = {
  headline: string;
  summary: string;
  phase: GuidancePhase;
  current?: GuidanceStep;
  focus: GuidanceFocus;
  completedCount: number;
  totalCount: number;
  steps: GuidanceStep[];
};

export type GuidancePhase = {
  id: "opening" | "economy" | "production" | "push" | "finish";
  label: string;
  detail: string;
  nextAction: string;
  recommendedBlueprintIds: BuildingCatalogId[];
};

type StepDraft = Omit<GuidanceStep, "status"> & {
  done: boolean;
  locked?: boolean;
};

export function deriveMatchGuidance(snapshot: PlayerViewSnapshot): MatchGuidance {
  if (snapshot.result !== "running") return resultGuidance(snapshot);

  const own = snapshot.entities.filter((entity) => entity.playerId === snapshot.playerId);
  const enemy = snapshot.entities.filter((entity) => entity.playerId !== 0 && entity.playerId !== snapshot.playerId);
  const ownCompleted = own.filter((entity) => entity.completed);
  const has = (id: DefinitionId) => ownCompleted.some((entity) => entity.defId === id);
  const count = (id: DefinitionId) => ownCompleted.filter((entity) => entity.defId === id).length;
  const queued = (id: DefinitionId | "reinforced_permit") =>
    own.some((entity) => entity.queue.some((item) => item.id === id)) ||
    snapshot.buildingQueue?.some((item) => item.id === id) ||
    (id !== "reinforced_permit" && (snapshot.pendingPlacements?.[id] ?? 0) > 0);
  const militaryCount = ownCompleted.filter(isCombatUnit).length;
  const enemyCore = enemy.find((entity) => entity.defId === "core_hub");
  const enemyCoreHpRatio = enemyCore && enemyCore.defId !== "silt_vein" ? enemyCore.hp / definitions.core_hub.hp : 0;
  const lowPower = snapshot.powerDemand > snapshot.powerSupply || snapshot.powerEfficiency < 1000;
  const hasActiveHarvester = ownCompleted.some(
    (entity) =>
      entity.defId === "silt_harvester" &&
      (entity.order.kind === "gather" || (entity.cargo ?? 0) > 0 || snapshot.resources > 3600),
  );

  const steps: StepDraft[] = [
    {
      id: "secure_core",
      label: "确认主控枢纽",
      detail: "主控枢纽是施工入口和胜负核心；保护它，摧毁敌方枢纽即可获胜。",
      done: has("core_hub"),
      progress: has("core_hub") ? "核心在线" : "核心丢失",
    },
    {
      id: "assign_harvest",
      label: "让采析机采集相壤",
      detail: "选中采析机，右键资源脉；资源需要回整流站卸载后才入账。",
      done: hasActiveHarvester,
      locked: !has("rectifier"),
      progress: hasActiveHarvester ? "采集链路已启动" : `${count("silt_harvester")} 台采析机待命`,
    },
    {
      id: "build_power",
      label: "补一座发电阵列",
      detail: "发电阵列提高供电余量；低电会拖慢生产、升级和防御塔。",
      done: has("power_array") || queued("power_array"),
      progress: has("power_array") ? "发电阵列已完工" : queued("power_array") ? "施工中" : `${snapshot.resources}/${definitions.power_array.cost} 相壤`,
    },
    {
      id: "restore_power",
      label: "恢复电力效率",
      detail: "当前电力不足，先补发电阵列；低电会拖慢生产、升级和防御塔。",
      done: !lowPower || queued("power_array"),
      locked: !hasActiveHarvester,
      progress: lowPower ? `效率 ${Math.round(snapshot.powerEfficiency / 10)}% · ${snapshot.powerSupply}/${snapshot.powerDemand}` : "供电稳定",
    },
    {
      id: "build_barracks",
      label: "建造营备舱",
      detail: "营备舱生产锚枪班，是早期防守和反重型窗口。",
      done: has("barracks_pod") || queued("barracks_pod"),
      progress: has("barracks_pod") ? "营备舱已完工" : queued("barracks_pod") ? "施工中" : `${snapshot.resources}/${definitions.barracks_pod.cost} 相壤`,
    },
    {
      id: "field_squad",
      label: "扩充锚枪班",
      detail: "至少拥有两支锚枪班再转中期，能更稳地守住矿线和反制重装。",
      done: count("anchor_squad") >= 2 || queued("anchor_squad"),
      locked: !has("barracks_pod"),
      progress: `${Math.min(2, count("anchor_squad"))}/2`,
    },
    {
      id: "build_dock",
      label: "建造装配坞",
      detail: "装配坞打开巡线艇、采析机和重装路线；这是从防守转进攻的门槛。",
      done: has("assembly_dock") || queued("assembly_dock"),
      locked: !has("barracks_pod"),
      progress: has("assembly_dock") ? "装配坞已完工" : queued("assembly_dock") ? "施工中" : `${snapshot.resources}/${definitions.assembly_dock.cost} 相壤`,
    },
    {
      id: "build_spire",
      label: "建造望标塔",
      detail: "望标塔提供更远指挥视野，也是高级科技建筑的前置。",
      done: has("watch_spire") || queued("watch_spire"),
      locked: !has("assembly_dock"),
      progress: has("watch_spire") ? "望标塔已完工" : queued("watch_spire") ? "施工中/待放置" : `${snapshot.resources}/${definitions.watch_spire.cost} 相壤`,
    },
    {
      id: "build_tech",
      label: "建造构型所",
      detail: "构型所打开高级装配路线，之后才能研究重构许可并生产重型拆防单位。",
      done: has("tech_foundry") || queued("tech_foundry"),
      locked: !has("watch_spire"),
      progress: has("tech_foundry") ? "构型所已完工" : queued("tech_foundry") ? "施工中/待放置" : `${snapshot.resources}/${definitions.tech_foundry.cost} 相壤`,
    },
    {
      id: "research_permit",
      label: "研究重构许可",
      detail: "在装配坞研究重构许可，解锁垒破车，让第一波进攻拥有拆建筑能力。",
      done: Boolean(snapshot.upgrades.reinforced_permit) || queued("reinforced_permit"),
      locked: !has("tech_foundry"),
      progress: snapshot.upgrades.reinforced_permit ? "许可已完成" : queued("reinforced_permit") ? "研究中" : `${snapshot.resources}/900 相壤`,
    },
    {
      id: "field_strike_group",
      label: "组织第一波打击群",
      detail: snapshot.upgrades.reinforced_permit
        ? "推荐至少 4 个作战单位，混入巡线艇和垒破车后再进攻。"
        : "推荐至少 4 个作战单位，混入巡线艇后再进攻。",
      done: militaryCount >= 4 || hasAttackingArmy(ownCompleted),
      locked: !has("assembly_dock"),
      progress: `${Math.min(4, militaryCount)}/4 作战单位`,
    },
    {
      id: "destroy_enemy_core",
      label: "进攻敌方主控枢纽",
      detail: "用攻击移动推进到敌方基地，优先拆主控枢纽结束对局。",
      done: false,
      locked: militaryCount < 3 && !hasAttackingArmy(ownCompleted),
      progress: enemyCore ? `敌方核心 HP ${Math.round(enemyCoreHpRatio * 100)}%` : "敌方核心未侦察",
    },
  ];

  const finalSteps = steps.map<GuidanceStep>((step, index) => {
    const previousIncomplete = steps.slice(0, index).some((item) => !item.done);
    const locked = Boolean(step.locked || previousIncomplete);
    return {
      id: step.id,
      label: step.label,
      detail: step.detail,
      progress: step.progress,
      status: step.done ? "done" : locked ? "locked" : "current",
    };
  });
  const current = finalSteps.find((step) => step.status === "current") ?? finalSteps.find((step) => step.status === "locked");
  const completedCount = finalSteps.filter((step) => step.status === "done").length;
  const phase = derivePhase(current?.id);

  return {
    headline: current ? current.label : "推进并摧毁敌方核心",
    summary: current?.detail ?? "经济、生产和进攻链路已经建立，继续扩大优势。",
    phase,
    current,
    focus: current ? focusForStep(snapshot, current.id) : emptyFocus("继续扩大经济和部队规模。"),
    completedCount,
    totalCount: finalSteps.length,
    steps: finalSteps,
  };
}

function resultGuidance(snapshot: PlayerViewSnapshot): MatchGuidance {
  const won = snapshot.result === `player${snapshot.playerId}`;
  const headline = snapshot.result === "draw" ? "平局：复盘双方主控" : won ? "胜利：敌方主控已失效" : "失败：主控枢纽被摧毁";
  const summary =
    snapshot.result === "draw"
      ? "双方核心几乎同时失效；复盘最后一波进攻与防守调度。"
      : won
        ? "本局闭环已经完成：采集、建造、生产、推进和胜负都跑通了。"
        : "下一局优先保护主控、补电，并更早建立营备舱与装配坞。";
  const step: GuidanceStep = {
    id: "destroy_enemy_core",
    label: headline,
    detail: summary,
    progress: "对局结束",
    status: "current",
  };
  return {
    headline,
    summary,
    phase: {
      id: "finish",
      label: won ? "胜利收束" : snapshot.result === "draw" ? "平局复盘" : "失败复盘",
      detail:
        snapshot.result === "draw"
          ? "双方核心几乎同时失效，下一局应更早补电和扩兵。"
          : won
            ? "本局闭环已经完成：采集、建造、生产、推进和胜负都跑通了。"
            : "下一局优先保护主控，并更早建立营备舱与装配坞。",
      nextAction: snapshot.result === "player1" ? "点击重开，复现开局路径。" : "点击重开，先稳住主控与经济。",
      recommendedBlueprintIds: ["core_hub", "rectifier", "power_array", "barracks_pod", "assembly_dock", "relay_pylon", "cutoff_tower"],
    },
    current: step,
    focus: emptyFocus(snapshot.result === "player1" ? "点击重开可以再跑一局验证开局路径。" : "点击重开，优先跟随作战目标重建经济和产线。"),
    completedCount: won ? 12 : 0,
    totalCount: 12,
    steps: [step],
  };
}

function focusForStep(snapshot: PlayerViewSnapshot, id: GuidanceStepId): GuidanceFocus {
  const own = snapshot.entities.filter((entity) => entity.playerId === snapshot.playerId);
  const ownCompleted = own.filter((entity) => entity.completed);
  if (id === "secure_core") {
    return {
      entityIds: idsByDef(ownCompleted, "core_hub"),
      blueprintIds: [],
      productionIds: [],
      upgradeIds: [],
      actionHint: "选中主控枢纽，观察建造网络范围和基地核心位置。",
    };
  }
  if (id === "assign_harvest") {
    return {
      entityIds: [...idsByDef(ownCompleted, "silt_harvester"), ...availableResourceIds(snapshot)],
      blueprintIds: [],
      productionIds: [],
      upgradeIds: [],
      actionHint: "选中采析机，然后右键发光资源脉开始采集。",
    };
  }
  if (id === "build_power") {
    return {
      entityIds: idsByDef(ownCompleted, "core_hub"),
      blueprintIds: ["power_array"],
      productionIds: [],
      upgradeIds: [],
      actionHint: "点击右下角被高亮的发电阵列卡，再在主控附近放置。",
    };
  }
  if (id === "restore_power") {
    return {
      entityIds: [...idsByDef(ownCompleted, "core_hub"), ...idsByDef(ownCompleted, "power_array")],
      blueprintIds: ["power_array"],
      productionIds: [],
      upgradeIds: [],
      actionHint:
        snapshot.resources >= definitions.power_array.cost
          ? "点击高亮的发电阵列卡，在建造网络内补电后再继续扩产。"
          : "先维持采集链路，资源够 650 后优先补发电阵列。",
    };
  }
  if (id === "build_barracks") {
    return {
      entityIds: idsByDef(ownCompleted, "core_hub"),
      blueprintIds: ["barracks_pod"],
      productionIds: [],
      upgradeIds: [],
      actionHint: "点击高亮的营备舱卡，给早期部队建立产线。",
    };
  }
  if (id === "field_squad") {
    return {
      entityIds: idsByDef(ownCompleted, "barracks_pod"),
      blueprintIds: [],
      productionIds: ["anchor_squad"],
      upgradeIds: [],
      actionHint: "点击高亮的锚枪班生产卡；营备舱会自动作为产线。",
    };
  }
  if (id === "build_dock") {
    return {
      entityIds: idsByDef(ownCompleted, "barracks_pod"),
      blueprintIds: ["assembly_dock"],
      productionIds: [],
      upgradeIds: [],
      actionHint: "点击高亮的装配坞卡，放置在建造网络内进入中期。",
    };
  }
  if (id === "build_spire") {
    return {
      entityIds: idsByDef(ownCompleted, "assembly_dock"),
      blueprintIds: ["watch_spire"],
      productionIds: [],
      upgradeIds: [],
      actionHint: "点击高亮的望标塔卡，完成后在基地安全位置放置。",
    };
  }
  if (id === "build_tech") {
    return {
      entityIds: idsByDef(ownCompleted, "watch_spire"),
      blueprintIds: ["tech_foundry"],
      productionIds: [],
      upgradeIds: [],
      actionHint: "点击高亮的构型所卡，完成后放在主控内圈保护起来。",
    };
  }
  if (id === "research_permit") {
    return {
      entityIds: idsByDef(ownCompleted, "assembly_dock"),
      blueprintIds: [],
      productionIds: [],
      upgradeIds: ["reinforced_permit"],
      actionHint:
        snapshot.resources >= 900
          ? "选中装配坞，点击高亮的重构许可卡，解锁垒破车。"
          : "保护装配坞并维持采集，资源够 900 后研究重构许可。",
    };
  }
  if (id === "field_strike_group") {
    const recommendedProduction: DefinitionId[] = snapshot.upgrades.reinforced_permit
      ? ["bulwark_car", "mantle_tank", "line_skiff", "anchor_squad"]
      : ["mantle_tank", "line_skiff", "anchor_squad"];
    return {
      entityIds: ownCompleted.filter(isCombatUnit).map((entity) => entity.id),
      blueprintIds: [],
      productionIds: recommendedProduction,
      upgradeIds: [],
      actionHint: snapshot.upgrades.reinforced_permit
        ? "继续生产作战单位；混合锚枪班、巡线艇和垒破车后准备攻击移动。"
        : "继续生产作战单位；混合锚枪班和巡线艇后准备攻击移动。",
    };
  }
  return {
    entityIds: [...ownCompleted.filter(isCombatUnit).map((entity) => entity.id), ...enemyCoreIds(snapshot)],
    blueprintIds: [],
    productionIds: [],
    upgradeIds: [],
    actionHint: "框选部队，按 A 后点击敌方基地方向执行攻击移动。",
  };
}

function derivePhase(stepId?: GuidanceStepId): GuidancePhase {
  if (!stepId || stepId === "secure_core" || stepId === "assign_harvest") {
    return {
      id: "opening",
      label: "开局阶段",
      detail: "先稳住主控、让采析机开始回本。",
      nextAction: "优先确认主控在线并接上采集链路。",
      recommendedBlueprintIds: ["core_hub", "rectifier"],
    };
  }
  if (stepId === "build_power" || stepId === "restore_power" || stepId === "build_barracks") {
    return {
      id: "economy",
      label: stepId === "restore_power" ? "低电恢复" : "经济阶段",
      detail: stepId === "restore_power" ? "电力已经限制生产或防御，先恢复效率。" : "用电力把生产和防守从被动拖慢里拉回来。",
      nextAction: stepId === "restore_power" ? "补一座发电阵列，让效率回到 100%。" : "补电后再铺营备舱，避免产线卡死。",
      recommendedBlueprintIds: ["power_array", "barracks_pod", "rectifier"],
    };
  }
  if (stepId === "field_squad" || stepId === "build_dock" || stepId === "build_spire" || stepId === "build_tech" || stepId === "research_permit") {
    return {
      id: "production",
      label: "产兵阶段",
      detail: stepId === "research_permit" || stepId === "build_tech" ? "接上指挥和高级科技，准备真正拆建筑。" : "开始把经济转成兵力和中期机动。",
      nextAction: stepId === "research_permit" ? "研究重构许可，解锁垒破车。" : stepId === "build_spire" ? "建造望标塔，打开高级科技前置。" : stepId === "build_tech" ? "建造构型所，准备研究许可。" : "把营备舱和装配坞连成稳定产线。",
      recommendedBlueprintIds: ["barracks_pod", "assembly_dock", "watch_spire", "tech_foundry", "power_array"],
    };
  }
  if (stepId === "field_strike_group") {
    return {
      id: "push",
      label: "进攻阶段",
      detail: "兵力已经够用，开始用攻击移动争夺地图。",
      nextAction: "组织打击群，向敌方主控推进。",
      recommendedBlueprintIds: ["assembly_dock", "relay_pylon", "cutoff_tower"],
    };
  }
  return {
    id: "finish",
    label: "收束阶段",
    detail: "胜负已经接近完成，优先结束对局或复盘。",
    nextAction: "压主控、收残局、准备重开。",
    recommendedBlueprintIds: ["core_hub", "rectifier", "power_array", "barracks_pod", "assembly_dock", "relay_pylon", "cutoff_tower"],
  };
}

function emptyFocus(actionHint: string): GuidanceFocus {
  return { entityIds: [], blueprintIds: [], productionIds: [], upgradeIds: [], actionHint };
}

function idsByDef(entities: Entity[], defId: DefinitionId) {
  return entities.filter((entity) => entity.defId === defId).map((entity) => entity.id);
}

function availableResourceIds(snapshot: PlayerViewSnapshot) {
  return snapshot.entities
    .filter((entity) => entity.kind === "resource" && (entity.resources ?? 0) > 0)
    .slice(0, 3)
    .map((entity) => entity.id);
}

function enemyCoreIds(snapshot: PlayerViewSnapshot) {
  return snapshot.entities
    .filter((entity) => entity.playerId !== 0 && entity.playerId !== snapshot.playerId && entity.defId === "core_hub")
    .map((entity) => entity.id);
}

function isCombatUnit(entity: Entity) {
  return entity.kind === "unit" && entity.completed && entity.defId !== "silt_harvester";
}

function hasAttackingArmy(entities: Entity[]) {
  return entities.some((entity) => isCombatUnit(entity) && (entity.order.kind === "attack" || entity.order.kind === "attackMove"));
}
