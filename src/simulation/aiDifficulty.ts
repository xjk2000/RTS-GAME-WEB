import type { AiDifficulty } from "./types";

export type AiDifficultySettings = {
  startingResources: number;
  decisionIntervalTicks: number;
  productionEfficiencyMilli: number;
  firstPressureWaveTicks: number;
  pressureWaveIntervalTicks: number;
  attackUnitThreshold: number;
};

export const PLAYER_STARTING_RESOURCES = 3600;

export const aiDifficultyOrder: AiDifficulty[] = ["easy", "normal", "hard"];

export const aiDifficultyLabels: Record<AiDifficulty, string> = {
  easy: "简单",
  normal: "标准",
  hard: "困难",
};

export const aiDifficultyDescriptions: Record<AiDifficulty, string> = {
  easy: "AI 资源较少，决策和进攻节奏较慢，不会训练军犬。",
  normal: "AI 开局经济、建造速度和部队数与玩家相同，不会训练军犬。",
  hard: "AI 资源更多，产线更快，更早组织进攻，并会训练军犬。",
};

export const aiDifficultySettings: Record<AiDifficulty, AiDifficultySettings> = {
  easy: {
    startingResources: 3000,
    decisionIntervalTicks: 40,
    productionEfficiencyMilli: 900,
    firstPressureWaveTicks: 180 * 20,
    pressureWaveIntervalTicks: 180 * 20,
    attackUnitThreshold: 10,
  },
  normal: {
    startingResources: 3600,
    decisionIntervalTicks: 20,
    productionEfficiencyMilli: 1000,
    firstPressureWaveTicks: 120 * 20,
    pressureWaveIntervalTicks: 120 * 20,
    attackUnitThreshold: 8,
  },
  hard: {
    startingResources: 4500,
    decisionIntervalTicks: 20,
    productionEfficiencyMilli: 1100,
    firstPressureWaveTicks: 90 * 20,
    pressureWaveIntervalTicks: 90 * 20,
    attackUnitThreshold: 6,
  },
};

export function isAiDifficultyId(value: string | null | undefined): value is AiDifficulty {
  return value !== undefined && value !== null && aiDifficultyOrder.includes(value as AiDifficulty);
}
