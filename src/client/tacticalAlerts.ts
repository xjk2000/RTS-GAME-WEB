import { MAP_SIZE, type Entity, type PlayerViewSnapshot } from "../simulation/types";

export type TacticalAlertKind = "underAttack" | "enemyWave" | "lowPower" | "victory" | "defeat" | "draw";

export type TacticalAlert = {
  id: string;
  kind: TacticalAlertKind;
  label: string;
  ageTicks: number;
  targetId?: number;
  targetKind?: Entity["kind"];
  targetDefId?: Entity["defId"];
  x?: number;
  z?: number;
};

const ATTACK_ALERT_TICKS = 360;
const ENEMY_WAVE_ALERT_TICKS = 420;

export function deriveTacticalAlerts(snapshot: PlayerViewSnapshot): TacticalAlert[] {
  const entities = new Map(snapshot.entities.map((entity) => [entity.id, entity]));
  const alerts: TacticalAlert[] = [];
  const seenTargets = new Set<number>();

  for (const event of [...snapshot.recentEvents].reverse()) {
    if ((event.kind !== "weaponFire" && event.kind !== "damage") || !event.targetId || event.resultCode !== "OK") continue;
    const ageTicks = snapshot.tick - event.tick;
    if (ageTicks < 0 || ageTicks > ATTACK_ALERT_TICKS) continue;
    const target = entities.get(event.targetId);
    if (!target || target.playerId !== snapshot.playerId || seenTargets.has(target.id)) continue;
    seenTargets.add(target.id);
    alerts.push({
      id: `under-attack-${target.id}-${event.tick}-${event.ordinal}`,
      kind: "underAttack",
      label: `${entityLabel(target)}受击`,
      ageTicks,
      targetId: target.id,
      targetKind: target.kind,
      targetDefId: target.defId,
      x: target.x,
      z: target.z,
    });
    if (alerts.filter((alert) => alert.kind === "underAttack").length >= 4) break;
  }

  const incomingWave = [...snapshot.diagnostics.aiDecisions]
    .reverse()
    .find(
      (decision) =>
        decision.playerId !== snapshot.playerId &&
        decision.reason === "attack_threshold_met" &&
        decision.action.startsWith("attack_wave_") &&
        snapshot.tick - decision.tick >= 0 &&
        snapshot.tick - decision.tick <= ENEMY_WAVE_ALERT_TICKS,
    );
  if (incomingWave) {
    const hub = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "core_hub");
    const waveSize = incomingWave.action.match(/^attack_wave_(\d+)$/)?.[1];
    alerts.push({
      id: `enemy-wave-${incomingWave.tick}-${incomingWave.action}`,
      kind: "enemyWave",
      label: waveSize ? `敌袭集结 · ${waveSize}队` : "敌袭集结",
      ageTicks: snapshot.tick - incomingWave.tick,
      targetId: hub?.id,
      targetKind: hub?.kind,
      targetDefId: hub?.defId,
      x: hub?.x,
      z: hub?.z,
    });
  }

  if (snapshot.powerDemand > snapshot.powerSupply) {
    const hub = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "core_hub");
    alerts.push({
      id: "low-power",
      kind: "lowPower",
      label: "低电力",
      ageTicks: 0,
      x: hub?.x,
      z: hub?.z,
    });
  }

  if (snapshot.result !== "running") {
    alerts.push({
      id: `match-${snapshot.result}`,
      kind: snapshot.result === "player1" ? "victory" : snapshot.result === "player2" ? "defeat" : "draw",
      label: snapshot.result === "player1" ? "胜利" : snapshot.result === "player2" ? "失败" : "平局",
      ageTicks: 0,
    });
  }

  return alerts;
}

export function alertPositionPercent(alert: TacticalAlert) {
  if (alert.x === undefined || alert.z === undefined) return undefined;
  return {
    left: `${clampPercent((alert.x / MAP_SIZE) * 100)}%`,
    top: `${clampPercent((alert.z / MAP_SIZE) * 100)}%`,
  };
}

export function edgeIndicatorStyle(alert: TacticalAlert) {
  if (alert.x === undefined || alert.z === undefined) return undefined;
  const dx = alert.x - MAP_SIZE / 2;
  const dz = alert.z - MAP_SIZE / 2;
  if (Math.abs(dx) >= Math.abs(dz)) {
    return {
      left: dx >= 0 ? "calc(100% - 22px)" : "10px",
      top: `${clampPercent(50 + (dz / MAP_SIZE) * 84)}%`,
    };
  }
  return {
    left: `${clampPercent(50 + (dx / MAP_SIZE) * 84)}%`,
    top: dz >= 0 ? "calc(100% - 22px)" : "86px",
  };
}

export function edgeIndicatorLabel(alert: TacticalAlert) {
  if (alert.x === undefined || alert.z === undefined) return alert.label;
  const horizontal = alert.x < MAP_SIZE * 0.36 ? "西" : alert.x > MAP_SIZE * 0.64 ? "东" : "";
  const vertical = alert.z < MAP_SIZE * 0.36 ? "北" : alert.z > MAP_SIZE * 0.64 ? "南" : "";
  const direction = horizontal && vertical ? `${horizontal}${vertical}` : `${vertical}${horizontal}` || "中央";
  return `${direction} · ${alert.label}`;
}

export function tacticalResponseHint(alert: TacticalAlert) {
  if (alert.kind === "underAttack" && (alert.targetKind === "building" || alert.targetKind === "construction")) {
    return "定位受击建筑，查看结构状态；派附近部队拦截骚扰。";
  }
  if (alert.kind === "underAttack") {
    return "定位受击单位，必要时回撤或组织反击。";
  }
  if (alert.kind === "lowPower") {
    return "补发电阵列或暂停高耗电生产，恢复效率。";
  }
  if (alert.kind === "enemyWave") {
    return "敌方主力正在离开基地；集结防守单位并保护主控。";
  }
  if (alert.kind === "victory") return "对局已胜利，可以复盘经济和进攻时机。";
  if (alert.kind === "defeat") return "主控已失效，建议重开并复盘基地防守。";
  return "双方关键目标同时失效，复盘最后一波交战。";
}

function entityLabel(entity: Entity) {
  if (entity.kind === "building" || entity.kind === "construction") return "建筑";
  return "单位";
}

function clampPercent(value: number) {
  return Math.max(5, Math.min(95, value));
}
