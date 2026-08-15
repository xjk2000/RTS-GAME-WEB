import { definitions, weapons } from "../simulation/content";
import type { Entity, PlayerViewSnapshot } from "../simulation/types";
import { buildingCatalogFor, type BuildingCatalogId } from "./buildingCatalog";

export type BuildingOverlayKind =
  | "construction-network"
  | "unload-pad"
  | "power-field"
  | "production-exit"
  | "rally-line"
  | "relay-link"
  | "command-vision"
  | "tech-unlock"
  | "weapon-range"
  | "low-power-warning";

export type BuildingOverlayProfile = {
  kind: BuildingOverlayKind;
  label: string;
  radius?: number;
};

export type BuildingHealthState = "stable" | "damaged" | "critical";

export type BuildingStateProfile = {
  stateLabel: "施工中" | "已完工" | "未完工";
  progressRatio?: number;
  healthRatio: number;
  healthState: BuildingHealthState;
  powerLimited: boolean;
  recentCompletionAge?: number;
  recentDamageAge?: number;
  statusTags: string[];
};

const NETWORK_RADIUS: Partial<Record<BuildingCatalogId, number>> = {
  core_hub: 11,
  relay_pylon: 9,
};

export function buildNetworkRadiusFor(defId: Entity["defId"]) {
  if (defId === "silt_vein") return 0;
  return NETWORK_RADIUS[defId as BuildingCatalogId] ?? 0;
}

export function buildingOverlayProfiles(snapshot: PlayerViewSnapshot, entity: Entity): BuildingOverlayProfile[] {
  const catalog = buildingCatalogFor(entity.defId);
  if (!catalog || entity.kind !== "building" || !entity.completed) return [];

  const def = definitions[catalog.id];
  const profiles: BuildingOverlayProfile[] = [];
  const networkRadius = buildNetworkRadiusFor(entity.defId);

  if (networkRadius > 0) {
    profiles.push({ kind: "construction-network", label: "建造网络", radius: networkRadius });
  }
  if (entity.defId === "rectifier") {
    profiles.push({ kind: "unload-pad", label: "采析卸载坡道" });
  }
  if (entity.defId === "power_array") {
    profiles.push({ kind: "power-field", label: "供电场" });
  }
  if (entity.defId === "relay_pylon") {
    profiles.push({ kind: "relay-link", label: "网络中继线" });
  }
  if (entity.defId === "watch_spire") {
    profiles.push({ kind: "command-vision", label: "指挥视野", radius: def.vision });
  }
  if (entity.defId === "tech_foundry") {
    profiles.push({ kind: "tech-unlock", label: "高级科技解锁" });
  }
  if (def.canProduce?.some((id) => definitions[id].kind === "unit")) {
    profiles.push({ kind: "production-exit", label: "产线出口" });
    if (entity.rally) profiles.push({ kind: "rally-line", label: "集结点" });
  }
  if (def.weaponId) {
    profiles.push({ kind: "weapon-range", label: "武器射程", radius: weapons[def.weaponId].range });
  }
  if ((def.powerDemand || def.weaponId) && snapshot.powerEfficiency < 1000) {
    profiles.push({ kind: "low-power-warning", label: "低电降效" });
  }

  return profiles;
}

export function buildingOverlayLabels(snapshot: PlayerViewSnapshot, entity: Entity) {
  return buildingOverlayProfiles(snapshot, entity).map((profile) => profile.label);
}

export function deriveBuildingStateProfile(snapshot: PlayerViewSnapshot, entity: Entity): BuildingStateProfile | undefined {
  const catalog = buildingCatalogFor(entity.defId);
  if (!catalog || (entity.kind !== "building" && entity.kind !== "construction")) return undefined;

  const def = definitions[catalog.id];
  const healthRatio = clamp01(entity.hp / Math.max(1, def.hp));
  const progressRatio = entity.kind === "construction" ? constructionProgressRatio(entity) : undefined;
  const powerLimited = entity.completed && (def.powerDemand !== undefined || def.weaponId !== undefined) && snapshot.powerEfficiency < 1000;
  const recentCompletionAge = recentEventAge(snapshot, entity.id, "buildingComplete", "sourceId", 90);
  const recentDamageAge = recentEventAge(snapshot, entity.id, "damage", "targetId", 50);
  const statusTags: string[] = [];

  if (progressRatio !== undefined) statusTags.push(`施工 ${Math.round(progressRatio * 100)}%`);
  if (healthRatio <= 0.25) statusTags.push("结构危急");
  else if (healthRatio <= 0.55) statusTags.push("结构受损");
  if (powerLimited) statusTags.push("低电降效");
  if (recentCompletionAge !== undefined) statusTags.push("刚刚完工");
  if (recentDamageAge !== undefined) statusTags.push("刚受攻击");

  return {
    stateLabel: entity.kind === "construction" ? "施工中" : entity.completed ? "已完工" : "未完工",
    progressRatio,
    healthRatio,
    healthState: healthStateFor(healthRatio),
    powerLimited,
    recentCompletionAge,
    recentDamageAge,
    statusTags,
  };
}

function constructionProgressRatio(entity: Entity) {
  const item = entity.queue.find((queueItem) => queueItem.kind === "building");
  if (!item) return 0;
  if (item.totalTicks <= 0) return 1;
  const completedTicks = item.totalTicks - item.remainingTicks + item.progressMilli / 1000;
  return clamp01(completedTicks / item.totalTicks);
}

function healthStateFor(ratio: number): BuildingHealthState {
  if (ratio <= 0.25) return "critical";
  if (ratio <= 0.55) return "damaged";
  return "stable";
}

function recentEventAge(
  snapshot: PlayerViewSnapshot,
  entityId: Entity["id"],
  kind: string,
  idField: "sourceId" | "targetId",
  maxAgeTicks: number,
) {
  const event = [...snapshot.recentEvents]
    .reverse()
    .find((item) => item.kind === kind && item.resultCode === "OK" && item[idField] === entityId && snapshot.tick - item.tick <= maxAgeTicks);
  return event ? snapshot.tick - event.tick : undefined;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}
