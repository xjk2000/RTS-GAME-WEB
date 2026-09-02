import type { FactionId, MatchModeId, PlayerColorId, PlayerId, TeamId } from "./types";

export type MatchSlot = {
  id: PlayerId;
  teamId: TeamId;
  isAi: boolean;
  factionId: FactionId;
  colorId: PlayerColorId;
  label: string;
};

const COLORS: PlayerColorId[] = ["cyan", "coral", "gold", "violet", "lime"];

const MODE_SLOTS: Record<MatchModeId, Array<{ teamId: TeamId; isAi: boolean }>> = {
  "1v1": [
    { teamId: 1, isAi: false },
    { teamId: 2, isAi: true },
  ],
  "1v2": [
    { teamId: 1, isAi: false },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
  ],
  "1v3": [
    { teamId: 1, isAi: false },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
  ],
  "1v4": [
    { teamId: 1, isAi: false },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
  ],
  "1v1v1": [
    { teamId: 1, isAi: false },
    { teamId: 2, isAi: true },
    { teamId: 3, isAi: true },
  ],
  "1v2v1": [
    { teamId: 1, isAi: false },
    { teamId: 2, isAi: true },
    { teamId: 2, isAi: true },
    { teamId: 3, isAi: true },
  ],
};

export const matchModeOrder: MatchModeId[] = ["1v1", "1v2", "1v3", "1v4", "1v1v1", "1v2v1"];

export const matchModeLabels: Record<MatchModeId, string> = {
  "1v1": "单挑遭遇战",
  "1v2": "双 AI 围攻",
  "1v3": "三 AI 围攻",
  "1v4": "四 AI 围攻",
  "1v1v1": "三方混战",
  "1v2v1": "混合队伍战",
};

export function matchSlotsForMode(mode: MatchModeId, factions: { player: FactionId; ai: FactionId }): MatchSlot[] {
  return MODE_SLOTS[mode].map((slot, index) => ({
    id: (index + 1) as PlayerId,
    teamId: slot.teamId,
    isAi: slot.isAi,
    factionId: slot.isAi ? factions.ai : factions.player,
    colorId: COLORS[index],
    label: slot.isAi ? `AI-${index}` : "玩家",
  }));
}

export function isMatchModeId(value: string | null | undefined): value is MatchModeId {
  return value !== undefined && value !== null && matchModeOrder.includes(value as MatchModeId);
}
