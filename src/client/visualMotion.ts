import type { DefinitionId, Entity, SimEvent, Vec2 } from "../simulation/types";

export function isCameraShakeEvent(event: Pick<SimEvent, "kind">) {
  return event.kind === "superweaponImpact";
}

type UnitMotionId = Extract<DefinitionId, "vector_team" | "anchor_squad" | "line_skiff" | "mantle_tank" | "bulwark_car" | "sky_lancer" | "tide_cutter" | "silt_harvester">;

export type VisualMotionProfile = {
  bodyTurnBlend: number;
  turretTurnBlend: number;
  turnLeanScale: number;
  locomotionRhythm: number;
  cornerSlowdown: number;
  cornerLookaheadCells: number;
};

export type VisualSteeringPose = {
  x: number;
  z: number;
  speedCellsPerMs: number;
  waypoints: Vec2[];
};

export type RoundedVisualPathOptions = {
  radius?: number;
  samplesPerCorner?: number;
  canRoundSegment?: (from: Vec2, to: Vec2) => boolean;
};

export type VisualCornerSpeedOptions = {
  slowdown?: number;
  influenceDistance?: number;
};

export type CommandPathRiskKind = "sharpTurn" | "narrowPassage";
export type CommandPathRiskSeverity = "medium" | "high";

export type CommandPathRiskMarker = {
  kind: CommandPathRiskKind;
  severity: CommandPathRiskSeverity;
  position: Vec2;
};

export type CommandPathRiskOptions = {
  footprint?: number;
  maxMarkers?: number;
  isPassableCell?: (x: number, z: number) => boolean;
};

export type VisualFormationMember = {
  x: number;
  z: number;
  target: Vec2;
};

const defaultMotionProfile: VisualMotionProfile = {
  bodyTurnBlend: 0.18,
  turretTurnBlend: 0.22,
  turnLeanScale: 7,
  locomotionRhythm: 1,
  cornerSlowdown: 0.12,
  cornerLookaheadCells: 0.9,
};

const unitMotionProfiles: Record<UnitMotionId, VisualMotionProfile> = {
  vector_team: { bodyTurnBlend: 0.34, turretTurnBlend: 0.34, turnLeanScale: 5.2, locomotionRhythm: 1.18, cornerSlowdown: 0.06, cornerLookaheadCells: 0.58 },
  anchor_squad: { bodyTurnBlend: 0.29, turretTurnBlend: 0.29, turnLeanScale: 5.8, locomotionRhythm: 0.92, cornerSlowdown: 0.08, cornerLookaheadCells: 0.68 },
  line_skiff: { bodyTurnBlend: 0.24, turretTurnBlend: 0.24, turnLeanScale: 6.6, locomotionRhythm: 1.34, cornerSlowdown: 0.14, cornerLookaheadCells: 0.86 },
  mantle_tank: { bodyTurnBlend: 0.12, turretTurnBlend: 0.34, turnLeanScale: 10.5, locomotionRhythm: 0.72, cornerSlowdown: 0.24, cornerLookaheadCells: 1.12 },
  bulwark_car: { bodyTurnBlend: 0.09, turretTurnBlend: 0.09, turnLeanScale: 12.5, locomotionRhythm: 0.52, cornerSlowdown: 0.32, cornerLookaheadCells: 1.28 },
  sky_lancer: { bodyTurnBlend: 0.2, turretTurnBlend: 0.28, turnLeanScale: 4.2, locomotionRhythm: 1.1, cornerSlowdown: 0.04, cornerLookaheadCells: 0.42 },
  tide_cutter: { bodyTurnBlend: 0.18, turretTurnBlend: 0.24, turnLeanScale: 6.2, locomotionRhythm: 1.18, cornerSlowdown: 0.1, cornerLookaheadCells: 0.82 },
  silt_harvester: { bodyTurnBlend: 0.1, turretTurnBlend: 0.1, turnLeanScale: 10.8, locomotionRhythm: 0.58, cornerSlowdown: 0.26, cornerLookaheadCells: 1.18 },
};

export function unitVisualMotionProfile(entity: Pick<Entity, "kind" | "defId">): VisualMotionProfile {
  if (entity.kind !== "unit" || !isUnitMotionId(entity.defId)) return defaultMotionProfile;
  return unitMotionProfiles[entity.defId];
}

export function hasIndependentVisualTurret(entity: Pick<Entity, "kind" | "defId">) {
  return entity.kind === "unit" && entity.defId === "mantle_tank";
}

export function visualSteeringPoint(pose: VisualSteeringPose) {
  if (pose.waypoints.length === 0) return undefined;
  let from = { x: pose.x, z: pose.z };
  let remainingLookahead = Math.max(0.55, Math.min(1.65, pose.speedCellsPerMs * 860));
  for (const point of pose.waypoints) {
    const dx = point.x - from.x;
    const dz = point.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= 0.001) {
      from = point;
      continue;
    }
    if (remainingLookahead <= distance) {
      const t = remainingLookahead / distance;
      return { x: from.x + dx * t, z: from.z + dz * t };
    }
    remainingLookahead -= distance;
    from = point;
  }
  return pose.waypoints.at(-1);
}

export function continuousLocomotionPhase(distanceCells: number, rhythm: number, strideScale = 1, phaseOffset = 0) {
  const phase = distanceCells * rhythm * strideScale + phaseOffset;
  return ((phase % 1) + 1) % 1;
}

export function visualMovementBlend(speedCellsPerMs: number, previousBlend: number, hasMoveTarget: boolean) {
  const target = Math.max(0, Math.min(1, speedCellsPerMs * 620 + (hasMoveTarget ? 0.08 : 0)));
  const rate = target > previousBlend ? 0.55 : 0.18;
  return previousBlend + (target - previousBlend) * rate;
}

export function visualHeadingSlip(bodyHeading: number, velocityHeading: number | undefined, movementBlend: number) {
  if (velocityHeading === undefined || movementBlend <= 0.02) return 0;
  const delta = normalizeAngle(velocityHeading - bodyHeading);
  return Math.max(-1, Math.min(1, delta / (Math.PI * 0.5))) * Math.max(0, Math.min(1, movementBlend));
}

export function visualAimAlignment(currentHeading: number, desiredHeading: number, tolerance: number) {
  const delta = Math.abs(normalizeAngle(desiredHeading - currentHeading));
  const limit = Math.max(tolerance + 0.001, Math.PI * 0.5);
  return {
    delta,
    ready: delta <= tolerance,
    progress: Math.max(0, Math.min(1, 1 - Math.max(0, delta - tolerance) / (limit - tolerance))),
  };
}

export function visualReloadReadiness(remainingTicks: number | undefined, totalTicks: number) {
  const total = Math.max(1, totalTicks);
  const remaining = Math.max(0, Math.min(total, remainingTicks ?? 0));
  const progress = Math.max(0, Math.min(1, 1 - remaining / total));
  return {
    ready: remaining <= 0,
    progress,
    remaining,
  };
}

export function visualDamageEffect(multiplier: number) {
  if (multiplier >= 1.25) return { tier: "effective" as const, intensity: 1.22, radiusScale: 1.22 };
  if (multiplier <= 0.7) return { tier: "resisted" as const, intensity: 0.68, radiusScale: 0.78 };
  return { tier: "standard" as const, intensity: 1, radiusScale: 1 };
}

export function visualTrackTreadMotion(cycle: number, movementBlend: number, turnSideBias = 0) {
  const phase = continuousLocomotionPhase(cycle, 1);
  const blend = clamp01(movementBlend);
  const turn = Math.max(-1, Math.min(1, turnSideBias));
  const contact = Math.sin(phase * Math.PI);
  return {
    travel: phase - 0.5,
    lift: Math.max(0, contact) * 0.028 * blend,
    opacity: 0.24 + blend * 0.72 + Math.abs(turn) * 0.16,
    scaleZ: 1 + blend * (0.12 + Math.abs(turn) * 0.12),
  };
}

export function visualInfantryFootfall(phase: number, movementBlend: number, side: -1 | 1) {
  const cycle = continuousLocomotionPhase(phase + (side > 0 ? 0.5 : 0), 1);
  const blend = clamp01(movementBlend);
  const swing = Math.sin(cycle * Math.PI * 2);
  const planted = Math.max(0, -swing);
  const lift = Math.max(0, swing) * 0.04 * blend;
  return {
    strideZ: swing * 0.15 * blend,
    lift,
    opacity: blend * (0.28 + planted * 0.66),
    scale: 0.86 + planted * 0.34,
  };
}

export function visualFacingFrame(heading: number, facings = 16) {
  const frameCount = Math.max(1, Math.floor(facings));
  const step = (Math.PI * 2) / frameCount;
  const normalized = normalizeAngle(heading);
  const wrapped = ((normalized + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  const index = Math.round(wrapped / step) % frameCount;
  const snappedHeading = normalizeAngle(index * step - Math.PI);
  const residual = normalizeAngle(normalized - snappedHeading);
  return {
    index,
    facings: frameCount,
    snappedHeading,
    residual,
    lockStrength: 1 - clamp01(Math.abs(residual) / (step * 0.5)),
  };
}

export function visualFormationHeading(members: VisualFormationMember[]) {
  if (members.length < 2) return undefined;
  const centroid = members.reduce(
    (acc, member) => ({ x: acc.x + member.x, z: acc.z + member.z, targetX: acc.targetX + member.target.x, targetZ: acc.targetZ + member.target.z }),
    { x: 0, z: 0, targetX: 0, targetZ: 0 },
  );
  const inv = 1 / members.length;
  const dx = centroid.targetX * inv - centroid.x * inv;
  const dz = centroid.targetZ * inv - centroid.z * inv;
  if (Math.hypot(dx, dz) < 0.18) return undefined;
  return Math.atan2(-dx, -dz);
}

export function visualBlendHeading(localHeading: number, formationHeading: number | undefined, strength: number) {
  if (formationHeading === undefined) return localHeading;
  const blend = clamp01(strength);
  return normalizeAngle(localHeading + normalizeAngle(formationHeading - localHeading) * blend);
}

export function visualCornerSpeedMultiplier(pose: Pick<VisualSteeringPose, "x" | "z" | "waypoints">, options: VisualCornerSpeedOptions = {}) {
  if (pose.waypoints.length < 2) return 1;
  const current = { x: pose.x, z: pose.z };
  const corner = pose.waypoints[0];
  const next = pose.waypoints[1];
  const angle = turnAngle(current, corner, next);
  if (angle < 0.28) return 1;

  const influenceDistance = Math.max(0.2, options.influenceDistance ?? 1);
  const proximity = clamp01(1 - distance(current, corner) / influenceDistance);
  if (proximity <= 0) return 1;

  const angleWeight = clamp01((angle - 0.28) / (Math.PI * 0.5 - 0.28));
  const slowdown = clamp01(options.slowdown ?? 0.16);
  return Math.max(0.48, 1 - slowdown * angleWeight * proximity);
}

export function roundedVisualWaypoints(start: Vec2, points: Vec2[], options: RoundedVisualPathOptions = {}) {
  if (points.length < 2) return points.map(clonePoint);
  const radius = options.radius ?? 0.34;
  const samplesPerCorner = Math.max(1, Math.floor(options.samplesPerCorner ?? 2));
  const result: Vec2[] = [];
  let previous = start;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    if (!next) {
      pushDistinctPoint(result, current);
      break;
    }

    const incomingLength = distance(previous, current);
    const outgoingLength = distance(current, next);
    if (incomingLength < 0.08 || outgoingLength < 0.08) {
      pushDistinctPoint(result, current);
      previous = current;
      continue;
    }

    const cornerAngle = turnAngle(previous, current, next);
    if (cornerAngle < 0.24 || Math.abs(Math.PI - cornerAngle) < 0.12) {
      pushDistinctPoint(result, current);
      previous = current;
      continue;
    }

    const cut = Math.min(radius, incomingLength * 0.45, outgoingLength * 0.45);
    const entry = pointToward(current, previous, cut);
    const exit = pointToward(current, next, cut);
    if (options.canRoundSegment && !options.canRoundSegment(entry, exit)) {
      pushDistinctPoint(result, current);
      previous = current;
      continue;
    }

    pushDistinctPoint(result, entry);
    for (let sample = 1; sample <= samplesPerCorner; sample += 1) {
      const t = sample / (samplesPerCorner + 1);
      pushDistinctPoint(result, quadraticBezier(entry, current, exit, t));
    }
    pushDistinctPoint(result, exit);
    previous = current;
  }

  return result;
}

export function commandPathRiskMarkers(points: Vec2[], options: CommandPathRiskOptions = {}): CommandPathRiskMarker[] {
  const maxMarkers = options.maxMarkers ?? 5;
  const markers: CommandPathRiskMarker[] = [];
  const footprint = options.footprint ?? 1;
  for (let index = 1; index < points.length - 1 && markers.length < maxMarkers; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const next = points[index + 1];
    const turnSeverity = commandPathTurnSeverity(previous, current, next, footprint);
    if (turnSeverity) markers.push({ kind: "sharpTurn", severity: turnSeverity, position: current });
    if (markers.length >= maxMarkers) break;

    const passageSeverity = commandPathPassageSeverity(current, footprint, options.isPassableCell);
    if (passageSeverity && !markers.some((marker) => sameCell(marker.position, current) && marker.kind === "narrowPassage")) {
      markers.push({ kind: "narrowPassage", severity: passageSeverity, position: current });
    }
  }
  return markers;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function clonePoint(point: Vec2) {
  return { x: point.x, z: point.z };
}

function pushDistinctPoint(points: Vec2[], point: Vec2) {
  const previous = points.at(-1);
  if (previous && distance(previous, point) < 0.025) return;
  points.push({ x: roundVisualCoord(point.x), z: roundVisualCoord(point.z) });
}

function pointToward(from: Vec2, to: Vec2, distanceCells: number) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.max(0.001, Math.hypot(dx, dz));
  return {
    x: from.x + (dx / length) * distanceCells,
    z: from.z + (dz / length) * distanceCells,
  };
}

function quadraticBezier(from: Vec2, control: Vec2, to: Vec2, t: number) {
  const inverse = 1 - t;
  return {
    x: inverse * inverse * from.x + 2 * inverse * t * control.x + t * t * to.x,
    z: inverse * inverse * from.z + 2 * inverse * t * control.z + t * t * to.z,
  };
}

function turnAngle(previous: Vec2, current: Vec2, next: Vec2) {
  const ax = current.x - previous.x;
  const az = current.z - previous.z;
  const bx = next.x - current.x;
  const bz = next.z - current.z;
  const aLength = Math.hypot(ax, az);
  const bLength = Math.hypot(bx, bz);
  if (aLength < 0.001 || bLength < 0.001) return 0;
  const dot = (ax * bx + az * bz) / (aLength * bLength);
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

function distance(a: Vec2, b: Vec2) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function normalizeAngle(value: number) {
  let angle = value;
  while (angle <= -Math.PI) angle += Math.PI * 2;
  while (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}

function roundVisualCoord(value: number) {
  return Math.round(value * 1000) / 1000;
}

function commandPathTurnSeverity(previous: Vec2, current: Vec2, next: Vec2, footprint: number): CommandPathRiskSeverity | undefined {
  const ax = current.x - previous.x;
  const az = current.z - previous.z;
  const bx = next.x - current.x;
  const bz = next.z - current.z;
  const aLength = Math.hypot(ax, az);
  const bLength = Math.hypot(bx, bz);
  if (aLength < 0.001 || bLength < 0.001) return undefined;
  const dot = (ax * bx + az * bz) / (aLength * bLength);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
  const heavyBias = footprint >= 2 ? 0.16 : 0;
  if (angle >= 1.36 - heavyBias) return "high";
  if (angle >= 0.86 - heavyBias) return "medium";
  return undefined;
}

function commandPathPassageSeverity(point: Vec2, footprint: number, isPassableCell?: (x: number, z: number) => boolean): CommandPathRiskSeverity | undefined {
  if (!isPassableCell || footprint < 2) return undefined;
  const x = Math.round(point.x);
  const z = Math.round(point.z);
  let open = 0;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      if (isPassableCell(x + dx, z + dz)) open += 1;
    }
  }
  if (open <= 3) return "high";
  if (open <= 5) return "medium";
  return undefined;
}

function sameCell(a: Vec2, b: Vec2) {
  return Math.round(a.x) === Math.round(b.x) && Math.round(a.z) === Math.round(b.z);
}

function isUnitMotionId(defId: Entity["defId"]): defId is UnitMotionId {
  return (
    defId === "vector_team" ||
    defId === "anchor_squad" ||
    defId === "line_skiff" ||
    defId === "mantle_tank" ||
    defId === "bulwark_car" ||
    defId === "sky_lancer" ||
    defId === "tide_cutter" ||
    defId === "silt_harvester"
  );
}
