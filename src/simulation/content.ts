import { z } from "zod";
import type { DefinitionId, EntityDefinition, WeaponDefinition } from "./types";

const weaponSchema = z.object({
  id: z.string().min(1),
  range: z.number().int().positive(),
  cooldownTicks: z.number().int().positive(),
  damage: z.number().int().positive(),
  multipliers: z.record(z.number().positive()),
});

const entitySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: z.union([z.literal("unit"), z.literal("building")]),
  cost: z.number().int().nonnegative(),
  buildTicks: z.number().int().nonnegative(),
  hp: z.number().int().positive(),
  armor: z.union([
    z.literal("personnel"),
    z.literal("light"),
    z.literal("heavy"),
    z.literal("structure"),
    z.literal("utility"),
  ]),
  footprint: z.number().int().positive(),
  vision: z.number().int().positive(),
  speedTicksPerCell: z.number().int().positive().optional(),
  powerSupply: z.number().int().optional(),
  powerDemand: z.number().int().optional(),
  weaponId: z.string().optional(),
  canHarvest: z.boolean().optional(),
  canProduce: z.array(z.string()).optional(),
  prerequisites: z.array(z.string()).optional(),
});

export const weapons: Record<string, WeaponDefinition> = {
  anchor_lance: {
    id: "anchor_lance",
    range: 7,
    cooldownTicks: 26,
    damage: 48,
    multipliers: { personnel: 0.8, light: 0.8, heavy: 1.65, structure: 0.65, utility: 0.8 },
  },
  skiff_arc: {
    id: "skiff_arc",
    range: 5,
    cooldownTicks: 18,
    damage: 28,
    multipliers: { personnel: 1.7, light: 0.7, heavy: 0.45, structure: 0.35, utility: 0.6 },
  },
  bulwark_shear: {
    id: "bulwark_shear",
    range: 6,
    cooldownTicks: 34,
    damage: 88,
    multipliers: { personnel: 0.55, light: 1.6, heavy: 0.85, structure: 1.25, utility: 0.8 },
  },
  tower_cutoff: {
    id: "tower_cutoff",
    range: 8,
    cooldownTicks: 24,
    damage: 38,
    multipliers: { personnel: 1.4, light: 1.1, heavy: 0.7, structure: 0.35, utility: 0.9 },
  },
};

export const definitions: Record<DefinitionId, EntityDefinition> = {
  core_hub: {
    id: "core_hub",
    label: "主控枢纽",
    kind: "building",
    cost: 0,
    buildTicks: 0,
    hp: 3200,
    armor: "structure",
    footprint: 5,
    vision: 11,
    powerSupply: 30,
    canProduce: ["power_array", "rectifier", "relay_pylon", "barracks_pod", "cutoff_tower"],
  },
  rectifier: {
    id: "rectifier",
    label: "整流站",
    kind: "building",
    cost: 1450,
    buildTicks: 900,
    hp: 1450,
    armor: "structure",
    footprint: 4,
    vision: 8,
    powerDemand: 12,
  },
  power_array: {
    id: "power_array",
    label: "发电阵列",
    kind: "building",
    cost: 650,
    buildTicks: 600,
    hp: 900,
    armor: "structure",
    footprint: 3,
    vision: 7,
    powerSupply: 35,
  },
  barracks_pod: {
    id: "barracks_pod",
    label: "营备舱",
    kind: "building",
    cost: 650,
    buildTicks: 600,
    hp: 1050,
    armor: "structure",
    footprint: 3,
    vision: 8,
    powerDemand: 6,
    canProduce: ["anchor_squad"],
  },
  assembly_dock: {
    id: "assembly_dock",
    label: "装配坞",
    kind: "building",
    cost: 1200,
    buildTicks: 900,
    hp: 1500,
    armor: "structure",
    footprint: 4,
    vision: 8,
    powerDemand: 14,
    canProduce: ["line_skiff", "silt_harvester", "bulwark_car"],
    prerequisites: ["barracks_pod"],
  },
  relay_pylon: {
    id: "relay_pylon",
    label: "中继柱",
    kind: "building",
    cost: 450,
    buildTicks: 400,
    hp: 620,
    armor: "structure",
    footprint: 2,
    vision: 9,
    powerDemand: 2,
  },
  cutoff_tower: {
    id: "cutoff_tower",
    label: "截流塔",
    kind: "building",
    cost: 700,
    buildTicks: 700,
    hp: 980,
    armor: "structure",
    footprint: 2,
    vision: 9,
    powerDemand: 8,
    weaponId: "tower_cutoff",
  },
  anchor_squad: {
    id: "anchor_squad",
    label: "锚枪班",
    kind: "unit",
    cost: 260,
    buildTicks: 280,
    hp: 155,
    armor: "personnel",
    footprint: 1,
    vision: 8,
    speedTicksPerCell: 8,
    weaponId: "anchor_lance",
  },
  line_skiff: {
    id: "line_skiff",
    label: "巡线艇",
    kind: "unit",
    cost: 340,
    buildTicks: 360,
    hp: 250,
    armor: "light",
    footprint: 1,
    vision: 10,
    speedTicksPerCell: 5,
    weaponId: "skiff_arc",
  },
  bulwark_car: {
    id: "bulwark_car",
    label: "垒破车",
    kind: "unit",
    cost: 820,
    buildTicks: 720,
    hp: 620,
    armor: "heavy",
    footprint: 2,
    vision: 9,
    speedTicksPerCell: 11,
    weaponId: "bulwark_shear",
    prerequisites: ["assembly_dock"],
  },
  silt_harvester: {
    id: "silt_harvester",
    label: "采析机",
    kind: "unit",
    cost: 1000,
    buildTicks: 900,
    hp: 760,
    armor: "utility",
    footprint: 2,
    vision: 8,
    speedTicksPerCell: 9,
    canHarvest: true,
  },
};

export function validateContent() {
  for (const weapon of Object.values(weapons)) {
    weaponSchema.parse(weapon);
  }
  for (const def of Object.values(definitions)) {
    entitySchema.parse(def);
    if (def.weaponId && !weapons[def.weaponId]) {
      throw new Error(`Bad content reference: ${def.id}.weaponId -> ${def.weaponId}`);
    }
    for (const id of def.canProduce ?? []) {
      if (!definitions[id]) throw new Error(`Bad production reference: ${def.id}.canProduce -> ${id}`);
    }
    for (const id of def.prerequisites ?? []) {
      if (!definitions[id]) throw new Error(`Bad prerequisite reference: ${def.id}.prerequisites -> ${id}`);
    }
  }
}
