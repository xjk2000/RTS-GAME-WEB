import type { DefinitionId, UpgradeId } from "./types";

export type TechnologyDefinition = {
  id: UpgradeId;
  label: string;
  branch: string;
  description: string;
  cost: number;
  researchTicks: number;
  prerequisites: DefinitionId[];
  upgradePrerequisites?: UpgradeId[];
  unlocks: string[];
};

export const technologies: Record<UpgradeId, TechnologyDefinition> = {
  reinforced_permit: {
    id: "reinforced_permit",
    label: "重构许可",
    branch: "重装分支",
    description: "允许装配坞生产垒破车，打开攻坚与拆防窗口。",
    cost: 900,
    researchTicks: 900,
    prerequisites: ["tech_foundry"],
    unlocks: ["垒破车"],
  },
  field_logistics: {
    id: "field_logistics",
    label: "野战后勤",
    branch: "经济分支",
    description: "采析机每次回收相壤时额外获得 10% 收益。",
    cost: 850,
    researchTicks: 800,
    prerequisites: ["tech_foundry", "rectifier"],
    unlocks: ["采集收益 +10%"],
  },
  signal_overwatch: {
    id: "signal_overwatch",
    label: "信号前哨",
    branch: "侦察分支",
    description: "望标塔视野提高 25%，更早发现敌方扩张和进攻波。",
    cost: 800,
    researchTicks: 760,
    prerequisites: ["tech_foundry", "watch_spire"],
    unlocks: ["望标塔视野 +25%"],
  },
  fortified_emplacement: {
    id: "fortified_emplacement",
    label: "阵地加固",
    branch: "防御分支 I",
    description: "为截流塔增加复合基座，让固定火力点更能承受拆防压力。",
    cost: 700,
    researchTicks: 620,
    prerequisites: ["tech_foundry", "cutoff_tower"],
    unlocks: ["截流塔生命 +25%"],
  },
  linked_fire_control: {
    id: "linked_fire_control",
    label: "联动火控",
    branch: "防御分支 II",
    description: "将望标塔的预警信息接入截流塔，扩大射程并提升有效伤害。",
    cost: 900,
    researchTicks: 760,
    prerequisites: ["tech_foundry", "cutoff_tower", "watch_spire"],
    upgradePrerequisites: ["fortified_emplacement"],
    unlocks: ["截流塔射程 +2", "截流塔伤害 +15%"],
  },
  pulse_overdrive: {
    id: "pulse_overdrive",
    label: "脉冲过载",
    branch: "防御分支 III",
    description: "短周期释放截流脉冲，缩短防御塔的开火间隔，但不改变电力消耗。",
    cost: 1100,
    researchTicks: 900,
    prerequisites: ["tech_foundry", "cutoff_tower"],
    upgradePrerequisites: ["linked_fire_control"],
    unlocks: ["截流塔射速 +20%"],
  },
};

export const technologyOrder: UpgradeId[] = [
  "reinforced_permit",
  "field_logistics",
  "signal_overwatch",
  "fortified_emplacement",
  "linked_fire_control",
  "pulse_overdrive",
];

export function technologyFor(id: UpgradeId) {
  return technologies[id];
}
