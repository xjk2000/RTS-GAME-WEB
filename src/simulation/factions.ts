import type { FactionId } from "./types";

export type FactionDefinition = {
  id: FactionId;
  label: string;
  shortLabel: string;
  doctrine: string;
  traitLabel: string;
  traitDescription: string;
  powerSupplyMilli: number;
  harvesterIncomeMilli: number;
};

export const factions: Record<FactionId, FactionDefinition> = {
  dawn_union: {
    id: "dawn_union",
    label: "曙光联合",
    shortLabel: "曙光",
    doctrine: "稳定电网",
    traitLabel: "稳态电网",
    traitDescription: "发电阵列的供电量提高 10%。",
    powerSupplyMilli: 1100,
    harvesterIncomeMilli: 1000,
  },
  tide_syndicate: {
    id: "tide_syndicate",
    label: "潮汐同盟",
    shortLabel: "潮汐",
    doctrine: "高效采运",
    traitLabel: "潮汐采运",
    traitDescription: "采析机卸载时额外获得 10% 相壤。",
    powerSupplyMilli: 1000,
    harvesterIncomeMilli: 1100,
  },
};

export function factionFor(id: FactionId | undefined) {
  return factions[id ?? "dawn_union"];
}
