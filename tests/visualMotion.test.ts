import { describe, expect, it } from "vitest";
import {
  commandPathRiskMarkers,
  continuousLocomotionPhase,
  hasIndependentVisualTurret,
  isCameraShakeEvent,
  roundedVisualWaypoints,
  unitVisualMotionProfile,
  visualAimAlignment,
  visualBlendHeading,
  visualCornerSpeedMultiplier,
  visualDamageEffect,
  visualFacingFrame,
  visualFormationHeading,
  visualHeadingSlip,
  visualInfantryFootfall,
  visualMovementBlend,
  visualReloadReadiness,
  visualSteeringPoint,
  visualTrackTreadMotion,
} from "../src/client/visualMotion";

describe("visual motion helpers", () => {
  it("keeps ordinary attacks local and reserves camera shake for superweapon impacts", () => {
    expect(isCameraShakeEvent({ kind: "weaponFire" })).toBe(false);
    expect(isCameraShakeEvent({ kind: "damage" })).toBe(false);
    expect(isCameraShakeEvent({ kind: "superweaponImpact" })).toBe(true);
  });

  it("keeps turret and fixed-front visual rules aligned by unit role", () => {
    expect(hasIndependentVisualTurret({ kind: "unit", defId: "mantle_tank" })).toBe(true);
    expect(hasIndependentVisualTurret({ kind: "unit", defId: "line_skiff" })).toBe(false);
    expect(hasIndependentVisualTurret({ kind: "building", defId: "cutoff_tower" })).toBe(false);
  });

  it("gives heavy vehicles slower hull turn but faster turret tracking", () => {
    const tank = unitVisualMotionProfile({ kind: "unit", defId: "mantle_tank" });
    const skiff = unitVisualMotionProfile({ kind: "unit", defId: "line_skiff" });
    const bulwark = unitVisualMotionProfile({ kind: "unit", defId: "bulwark_car" });

    expect(tank.bodyTurnBlend).toBeLessThan(skiff.bodyTurnBlend);
    expect(tank.turretTurnBlend).toBeGreaterThan(tank.bodyTurnBlend);
    expect(bulwark.bodyTurnBlend).toBeLessThan(tank.bodyTurnBlend);
    expect(skiff.locomotionRhythm).toBeGreaterThan(tank.locomotionRhythm);
    expect(bulwark.cornerSlowdown).toBeGreaterThan(skiff.cornerSlowdown);
  });

  it("looks past the immediate waypoint so turns begin before the corner", () => {
    const point = visualSteeringPoint({
      x: 0,
      z: 0,
      speedCellsPerMs: 0.004,
      waypoints: [
        { x: 1, z: 0 },
        { x: 1, z: 1 },
      ],
    });

    expect(point?.x).toBeCloseTo(1, 5);
    expect(point?.z).toBeGreaterThan(0.5);
  });

  it("drives locomotion as a continuous distance phase instead of a per-cell state flip", () => {
    const beforeCell = continuousLocomotionPhase(0.98, 1, 1);
    const afterCell = continuousLocomotionPhase(1.02, 1, 1);
    const offset = continuousLocomotionPhase(1.02, 1, 1, 0.25);

    expect(beforeCell).toBeCloseTo(0.98, 5);
    expect(afterCell).toBeCloseTo(0.02, 5);
    expect(offset).toBeCloseTo(0.27, 5);
  });

  it("smooths movement intensity from actual visual speed instead of flipping on a command flag", () => {
    const accelerating = visualMovementBlend(0.003, 0, true);
    const coasting = visualMovementBlend(0.003, accelerating, true);
    const settling = visualMovementBlend(0, coasting, false);

    expect(accelerating).toBeGreaterThan(0.5);
    expect(coasting).toBeGreaterThan(accelerating);
    expect(settling).toBeGreaterThan(0);
    expect(settling).toBeLessThan(coasting);
  });

  it("measures body-to-velocity slip for stronger turning cues without idle jitter", () => {
    expect(visualHeadingSlip(0, 0, 1)).toBeCloseTo(0, 5);
    expect(visualHeadingSlip(0, Math.PI / 2, 1)).toBeCloseTo(1, 5);
    expect(visualHeadingSlip(0, -Math.PI / 2, 0.5)).toBeCloseTo(-0.5, 5);
    expect(visualHeadingSlip(0, Math.PI / 2, 0)).toBe(0);
    expect(visualHeadingSlip(0, undefined, 1)).toBe(0);
  });

  it("reports weapon aim readiness with angular wraparound", () => {
    const ready = visualAimAlignment(0.04, 0, 0.08);
    const turning = visualAimAlignment(0, Math.PI / 2, 0.2);
    const wrapped = visualAimAlignment(Math.PI - 0.04, -Math.PI + 0.02, 0.08);

    expect(ready.ready).toBe(true);
    expect(ready.progress).toBe(1);
    expect(turning.ready).toBe(false);
    expect(turning.progress).toBe(0);
    expect(wrapped.ready).toBe(true);
    expect(wrapped.delta).toBeLessThan(0.08);
  });

  it("converts weapon cooldown into readable reload progress", () => {
    expect(visualReloadReadiness(undefined, 20)).toMatchObject({ ready: true, progress: 1, remaining: 0 });
    expect(visualReloadReadiness(20, 20)).toMatchObject({ ready: false, progress: 0, remaining: 20 });
    expect(visualReloadReadiness(5, 20)).toMatchObject({ ready: false, progress: 0.75, remaining: 5 });
    expect(visualReloadReadiness(30, 20)).toMatchObject({ ready: false, progress: 0, remaining: 20 });
  });

  it("classifies damage effectiveness for hit feedback", () => {
    expect(visualDamageEffect(1.65)).toMatchObject({ tier: "effective" });
    expect(visualDamageEffect(1)).toMatchObject({ tier: "standard", intensity: 1, radiusScale: 1 });
    expect(visualDamageEffect(0.45)).toMatchObject({ tier: "resisted" });
    expect(visualDamageEffect(1.65).radiusScale).toBeGreaterThan(visualDamageEffect(0.45).radiusScale);
  });

  it("keeps track treads moving as a continuous scroll with turn emphasis", () => {
    const early = visualTrackTreadMotion(0.18, 0.8, -0.6);
    const later = visualTrackTreadMotion(0.68, 0.8, 0.6);

    expect(early.travel).toBeCloseTo(-0.32, 5);
    expect(later.travel).toBeCloseTo(0.18, 5);
    expect(early.opacity).toBeGreaterThan(0.7);
    expect(later.scaleZ).toBeGreaterThan(1);
  });

  it("alternates infantry footfalls so squads do not slide as static capsules", () => {
    const left = visualInfantryFootfall(0.25, 1, -1);
    const right = visualInfantryFootfall(0.25, 1, 1);

    expect(left.strideZ).toBeGreaterThan(0);
    expect(right.strideZ).toBeLessThan(0);
    expect(right.opacity).toBeGreaterThan(left.opacity);
    expect(left.lift).toBeGreaterThan(0);
  });

  it("maps continuous hull angles onto stable RTS-style facing frames", () => {
    const north = visualFacingFrame(0, 16);
    const nearNorth = visualFacingFrame(0.03, 16);
    const diagonal = visualFacingFrame(Math.PI / 4, 16);

    expect(north.index).toBe(8);
    expect(north.lockStrength).toBe(1);
    expect(nearNorth.index).toBe(north.index);
    expect(nearNorth.lockStrength).toBeGreaterThan(0.8);
    expect(diagonal.index).not.toBe(north.index);
    expect(diagonal.residual).toBeCloseTo(0, 5);
  });

  it("derives a shared formation heading from the squad center instead of each local detour", () => {
    const heading = visualFormationHeading([
      { x: 0, z: 0, target: { x: 5, z: 0 } },
      { x: 0, z: 2, target: { x: 5, z: 2 } },
      { x: -1, z: 1, target: { x: 4, z: 1 } },
    ]);

    expect(heading).toBeCloseTo(-Math.PI / 2, 5);
    expect(visualFormationHeading([{ x: 0, z: 0, target: { x: 1, z: 0 } }])).toBeUndefined();
  });

  it("blends local detours back toward the formation marching direction", () => {
    const blended = visualBlendHeading(0, -Math.PI / 2, 0.5);

    expect(blended).toBeCloseTo(-Math.PI / 4, 5);
    expect(visualBlendHeading(0, undefined, 1)).toBe(0);
  });

  it("slows visual movement near a coming corner without changing straight-line speed", () => {
    const straight = visualCornerSpeedMultiplier(
      {
        x: 0,
        z: 0,
        waypoints: [
          { x: 1, z: 0 },
          { x: 2, z: 0 },
        ],
      },
      { slowdown: 0.3, influenceDistance: 1.2 },
    );
    const corner = visualCornerSpeedMultiplier(
      {
        x: 0.8,
        z: 0,
        waypoints: [
          { x: 1, z: 0 },
          { x: 1, z: 1 },
        ],
      },
      { slowdown: 0.3, influenceDistance: 1.2 },
    );
    const distantCorner = visualCornerSpeedMultiplier(
      {
        x: -2,
        z: 0,
        waypoints: [
          { x: 1, z: 0 },
          { x: 1, z: 1 },
        ],
      },
      { slowdown: 0.3, influenceDistance: 1.2 },
    );

    expect(straight).toBe(1);
    expect(corner).toBeLessThan(0.8);
    expect(distantCorner).toBe(1);
  });

  it("rounds visual path corners so vehicles do not snap through hard elbows", () => {
    const points = roundedVisualWaypoints(
      { x: 0, z: 0 },
      [
        { x: 2, z: 0 },
        { x: 2, z: 2 },
      ],
      { radius: 0.5, samplesPerCorner: 2 },
    );

    expect(points.length).toBeGreaterThan(2);
    expect(points[0]).toEqual({ x: 1.5, z: 0 });
    expect(points.at(-1)).toEqual({ x: 2, z: 2 });
    expect(points.some((point) => point.x > 1.5 && point.x < 2 && point.z > 0 && point.z < 0.5)).toBe(true);
  });

  it("keeps the original elbow when a rounded visual shortcut would cross blocked terrain", () => {
    const points = roundedVisualWaypoints(
      { x: 0, z: 0 },
      [
        { x: 2, z: 0 },
        { x: 2, z: 2 },
      ],
      { radius: 0.5, samplesPerCorner: 2, canRoundSegment: () => false },
    );

    expect(points).toEqual([
      { x: 2, z: 0 },
      { x: 2, z: 2 },
    ]);
  });

  it("marks sharp command path turns before a heavy unit reaches them", () => {
    const markers = commandPathRiskMarkers(
      [
        { x: 0, z: 0 },
        { x: 3, z: 0 },
        { x: 3, z: 3 },
      ],
      { footprint: 2 },
    );

    expect(markers).toContainEqual({ kind: "sharpTurn", severity: "high", position: { x: 3, z: 0 } });
  });

  it("marks narrow passages only when surrounding cells are tight for large vehicles", () => {
    const openCells = new Set(["3,1", "3,2", "3,3"]);
    const markers = commandPathRiskMarkers(
      [
        { x: 3, z: 0 },
        { x: 3, z: 1 },
        { x: 3, z: 2 },
        { x: 3, z: 3 },
      ],
      { footprint: 2, isPassableCell: (x, z) => openCells.has(`${x},${z}`) },
    );

    expect(markers.some((marker) => marker.kind === "narrowPassage" && marker.severity === "high")).toBe(true);
    const infantryMarkers = commandPathRiskMarkers(
      [
        { x: 3, z: 0 },
        { x: 3, z: 1 },
        { x: 3, z: 2 },
        { x: 3, z: 3 },
      ],
      { footprint: 1, isPassableCell: (x, z) => openCells.has(`${x},${z}`) },
    );
    expect(infantryMarkers.some((marker) => marker.kind === "narrowPassage")).toBe(false);
  });
});
