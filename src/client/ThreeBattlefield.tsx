import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { definitions, weapons } from "../simulation/content";
import { isBuildable } from "../simulation/map";
import { MAP_SIZE, type DefinitionId, type Entity, type EntityId, type GameMap, type PlayerViewSnapshot, type Vec2 } from "../simulation/types";
import { isBuildingCatalogId } from "./buildingCatalog";
import { buildingVisualSpecFor } from "./assets/buildingVisualSpecs";
import { RuntimeGlbAssetLibrary, type RuntimeGlbAssetResolution } from "./assets/runtimeGlbLibrary";
import { isUnitVisualSpecId, unitVisualSpecFor } from "./assets/unitVisualSpecs";
import {
  buildingOverlayProfiles,
  buildNetworkRadiusFor,
  deriveBuildingStateProfile,
  type BuildingOverlayProfile,
  type BuildingStateProfile,
} from "./buildingPresentation";
import type { GuidanceFocus } from "./matchGuidance";
import { commandTargetForUnit, deriveUnitReadability } from "./unitReadability";

type Props = {
  map: GameMap;
  snapshot: PlayerViewSnapshot;
  selectedIds: EntityId[];
  blueprint: DefinitionId | null;
  guidanceFocus: GuidanceFocus;
  feedback: VisualFeedbackSettings;
  onWorldClick: (button: "primary" | "secondary", position: Vec2, entity?: Entity, additive?: boolean) => void;
  onBoxSelect: (ids: EntityId[], additive: boolean) => void;
};

export type VisualFeedbackSettings = {
  reducedFlash: boolean;
  cameraShake: boolean;
};

type Runtime = {
  mount: HTMLDivElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  raycaster: THREE.Raycaster;
  terrain: THREE.Group;
  terrainProps: THREE.Group;
  entities: THREE.Group;
  overlays: THREE.Group;
  effects: THREE.Group;
  blueprint: THREE.Group;
  fog: THREE.Group;
  fogMesh: THREE.InstancedMesh;
  plane: THREE.Mesh;
  assetLibrary: RuntimeGlbAssetLibrary;
  cameraTarget: Vec2;
  zoom: number;
};

const CELL = 1;

export function ThreeBattlefield({ map, snapshot, selectedIds, blueprint, guidanceFocus, feedback, onWorldClick, onBoxSelect }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const latestSnapshot = useRef(snapshot);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<null | { x: number; y: number; w: number; h: number }>(null);
  const [hoverCell, setHoverCell] = useState<Vec2 | null>(null);
  const [assetRevision, setAssetRevision] = useState(0);

  latestSnapshot.current = snapshot;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const runtime = createRuntime(mount, () => setAssetRevision((revision) => revision + 1));
    runtimeRef.current = runtime;
    buildTerrain(runtime, map);
    renderTerrainProps(runtime, map);
    void runtime.assetLibrary.loadManifest();
    const animate = () => {
      runtime.renderer.render(runtime.scene, runtime.camera);
    };
    runtime.renderer.setAnimationLoop(animate);

    const resize = () => resizeRuntime(runtime, mount);
    const keydown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      const amount = event.shiftKey ? 8 : 4;
      if (event.key === "ArrowUp") runtime.cameraTarget.z -= amount;
      else if (event.key === "ArrowDown") runtime.cameraTarget.z += amount;
      else if (event.key === "ArrowLeft") runtime.cameraTarget.x -= amount;
      else if (event.key === "ArrowRight") runtime.cameraTarget.x += amount;
      else return;
      clampCamera(runtime);
      applyCamera(runtime, mount);
    };
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", keydown);
      runtime.renderer.setAnimationLoop(null);
      disposeGroup(runtime.terrain);
      disposeGroup(runtime.terrainProps);
      disposeGroup(runtime.entities);
      disposeGroup(runtime.overlays);
      disposeGroup(runtime.effects);
      disposeGroup(runtime.blueprint);
      disposeGroup(runtime.fog);
      runtime.assetLibrary.dispose();
      runtime.renderer.dispose();
      mount.innerHTML = "";
      runtimeRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    renderTerrainProps(runtime, map);
  }, [assetRevision, map]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    renderEntities(runtime, snapshot, selectedIds);
    renderSelectionOverlays(runtime, map, snapshot, selectedIds, guidanceFocus);
    renderCombatEffects(runtime, map, snapshot, feedback);
    renderFog(runtime, snapshot);
  }, [assetRevision, feedback, guidanceFocus, map, snapshot, selectedIds]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    renderBlueprint(runtime, map, snapshot, blueprint, hoverCell);
  }, [blueprint, hoverCell, map, snapshot]);

  const cursor = useMemo(() => (blueprint ? "copy" : selectedIds.length ? "crosshair" : "default"), [blueprint, selectedIds.length]);
  const placementPreview = useMemo(
    () => (blueprint && hoverCell ? evaluatePlacementPreview(map, snapshot, blueprint, hoverCell) : null),
    [blueprint, hoverCell, map, snapshot],
  );

  return (
    <div
      ref={mountRef}
      className="battlefield"
      style={{ cursor }}
      onContextMenu={(event) => event.preventDefault()}
      onWheel={(event) => {
        event.preventDefault();
        const runtime = runtimeRef.current;
        const mount = mountRef.current;
        if (!runtime || !mount) return;
        runtime.zoom = Math.max(18, Math.min(64, runtime.zoom + Math.sign(event.deltaY) * 4));
        applyCamera(runtime, mount);
      }}
      onPointerDown={(event) => {
        if (event.button === 0) dragStart.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={(event) => {
        const runtime = runtimeRef.current;
        if (runtime) setHoverCell(pick(runtime, event.clientX, event.clientY, latestSnapshot.current).position);
        if (!dragStart.current) return;
        const x = Math.min(dragStart.current.x, event.clientX);
        const y = Math.min(dragStart.current.y, event.clientY);
        const w = Math.abs(dragStart.current.x - event.clientX);
        const h = Math.abs(dragStart.current.y - event.clientY);
        setDragBox(w > 4 || h > 4 ? { x, y, w, h } : null);
      }}
      onPointerLeave={() => {
        setHoverCell(null);
        setDragBox(null);
        dragStart.current = null;
      }}
      onPointerUp={(event) => {
        const runtime = runtimeRef.current;
        if (!runtime) return;
        const start = dragStart.current;
        dragStart.current = null;
        if (event.button === 0 && dragBox && start) {
          const ids = entitiesInScreenBox(runtime, latestSnapshot.current, dragBox).filter((id) =>
            latestSnapshot.current.entities.some((entity) => entity.id === id && entity.playerId === 1),
          );
          onBoxSelect(ids, event.shiftKey);
          setDragBox(null);
          return;
        }
        setDragBox(null);
        const hit = pick(runtime, event.clientX, event.clientY, latestSnapshot.current);
        onWorldClick(event.button === 2 ? "secondary" : "primary", hit.position, hit.entity, event.shiftKey);
      }}
    >
      {dragBox ? <div className="drag-box" style={{ left: dragBox.x, top: dragBox.y, width: dragBox.w, height: dragBox.h }} /> : null}
      {blueprint ? (
        <div className={`blueprint-tip ${placementPreview?.valid ? "valid" : "invalid"}`}>
          <strong>{definitions[blueprint].label}</strong>
          <span>{placementPreview?.reason ?? "移动鼠标选择建造位置"}</span>
        </div>
      ) : null}
    </div>
  );
}

function createRuntime(mount: HTMLDivElement, onAssetLibraryChange: () => void): Runtime {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111719);
  scene.fog = new THREE.Fog(0x111719, 60, 125);

  const camera = new THREE.OrthographicCamera(-40, 40, 24, -24, 0.1, 500);
  camera.position.set(48, 78, 86);
  camera.lookAt(48, 0, 48);

  const hemi = new THREE.HemisphereLight(0xd7fffa, 0x1c2424, 2.4);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2ce, 2.2);
  sun.position.set(-35, 80, 20);
  scene.add(sun);

  const terrain = new THREE.Group();
  const terrainProps = new THREE.Group();
  const entities = new THREE.Group();
  const overlays = new THREE.Group();
  const effects = new THREE.Group();
  const blueprint = new THREE.Group();
  const fog = new THREE.Group();
  const fogGeometry = new THREE.PlaneGeometry(2, 2);
  const fogMaterial = new THREE.MeshBasicMaterial({ color: 0x030506, transparent: true, opacity: 0.74, depthWrite: false, side: THREE.DoubleSide });
  const fogMesh = new THREE.InstancedMesh(fogGeometry, fogMaterial, Math.ceil(MAP_SIZE / 2) * Math.ceil(MAP_SIZE / 2));
  fog.add(fogMesh);
  scene.add(terrain, terrainProps, entities, overlays, effects, blueprint, fog);

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE), new THREE.MeshBasicMaterial({ visible: false }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(MAP_SIZE / 2 - 0.5, 0, MAP_SIZE / 2 - 0.5);
  scene.add(plane);

  return {
    mount,
    renderer,
    scene,
    camera,
    raycaster: new THREE.Raycaster(),
    terrain,
    terrainProps,
    entities,
    overlays,
    effects,
    blueprint,
    fog,
    fogMesh,
    plane,
    assetLibrary: new RuntimeGlbAssetLibrary(undefined, onAssetLibraryChange),
    cameraTarget: { x: 22, z: 24 },
    zoom: 30,
  };
}

function resizeRuntime(runtime: Runtime, mount: HTMLDivElement) {
  applyCamera(runtime, mount);
}

function applyCamera(runtime: Runtime, mount: HTMLDivElement) {
  const width = mount.clientWidth;
  const height = mount.clientHeight;
  runtime.renderer.setSize(width, height, false);
  const aspect = width / Math.max(1, height);
  const zoom = width < 760 ? Math.max(runtime.zoom, 52) : runtime.zoom;
  runtime.camera.left = -zoom * aspect;
  runtime.camera.right = zoom * aspect;
  runtime.camera.top = zoom;
  runtime.camera.bottom = -zoom;
  runtime.camera.position.set(runtime.cameraTarget.x, 78, runtime.cameraTarget.z + 38);
  runtime.camera.lookAt(runtime.cameraTarget.x, 0, runtime.cameraTarget.z);
  runtime.camera.updateProjectionMatrix();
}

function clampCamera(runtime: Runtime) {
  runtime.cameraTarget.x = Math.max(10, Math.min(MAP_SIZE - 10, runtime.cameraTarget.x));
  runtime.cameraTarget.z = Math.max(10, Math.min(MAP_SIZE - 10, runtime.cameraTarget.z));
}

function terrainY(map: GameMap, x: number, z: number) {
  if (x < 0 || z < 0 || x >= map.size || z >= map.size) return 0;
  return map.cells[z * map.size + x].height * 0.16;
}

function buildTerrain(runtime: Runtime, map: GameMap) {
  const geometry = new THREE.BoxGeometry(CELL, 0.08, CELL);
  const materials = {
    open: new THREE.MeshStandardMaterial({ color: 0x6f776b, roughness: 0.9 }),
    rock: new THREE.MeshStandardMaterial({ color: 0x4d5652, roughness: 0.95 }),
    plateau: new THREE.MeshStandardMaterial({ color: 0x7f8c7d, roughness: 0.82 }),
    cliff: new THREE.MeshStandardMaterial({ color: 0x242b2d, roughness: 1 }),
  };
  for (let z = 0; z < MAP_SIZE; z += 1) {
    for (let x = 0; x < MAP_SIZE; x += 1) {
      const cell = map.cells[z * map.size + x];
      const mesh = new THREE.Mesh(geometry, materials[cell.terrain]);
      mesh.position.set(x, cell.height * 0.16 - 0.05, z);
      runtime.terrain.add(mesh);
    }
  }
  const grid = new THREE.GridHelper(MAP_SIZE, MAP_SIZE, 0x263536, 0x263536);
  grid.position.set(MAP_SIZE / 2 - 0.5, 0.02, MAP_SIZE / 2 - 0.5);
  runtime.terrain.add(grid);
}

function renderTerrainProps(runtime: Runtime, map: GameMap) {
  disposeGroup(runtime.terrainProps);
  for (const placement of terrainRidgePlacements(map)) {
    const asset = runtime.assetLibrary.request("terrain_ridge");
    const prop = asset.object ?? makeTerrainRidgeFallback();
    prop.position.set(placement.x, terrainY(map, placement.x, placement.z) + 0.12, placement.z);
    prop.rotation.y = placement.rotation;
    prop.scale.multiplyScalar(placement.scale);
    prop.userData.assetId = "terrain_ridge";
    prop.userData.assetRuntimeStatus = asset.status;
    prop.userData.terrainDecoration = true;
    if (asset.error) prop.userData.assetRuntimeError = asset.error;
    runtime.terrainProps.add(prop);
  }
}

function terrainRidgePlacements(map: GameMap) {
  const placements: { x: number; z: number; rotation: number; scale: number }[] = [];
  for (let z = 4; z < map.size - 4; z += 1) {
    for (let x = 4; x < map.size - 4; x += 1) {
      const cell = map.cells[z * map.size + x];
      const isRidgeTerrain = cell.terrain === "cliff" || cell.terrain === "rock";
      if (!isRidgeTerrain || !touchesOpenGround(map, x, z)) continue;
      if (cell.terrain === "cliff" && (x * 11 + z * 7) % 19 !== 0) continue;
      if (cell.terrain === "rock" && (x * 13 + z * 5) % 53 !== 0) continue;
      placements.push({
        x,
        z,
        rotation: ((x * 37 + z * 17) % 16) * (Math.PI / 8),
        scale: cell.terrain === "cliff" ? 0.9 : 0.68,
      });
      if (placements.length >= 36) return placements;
    }
  }
  return placements;
}

function touchesOpenGround(map: GameMap, x: number, z: number) {
  const neighbors = [
    { x: x + 1, z },
    { x: x - 1, z },
    { x, z: z + 1 },
    { x, z: z - 1 },
  ];
  return neighbors.some((neighbor) => {
    if (neighbor.x < 0 || neighbor.z < 0 || neighbor.x >= map.size || neighbor.z >= map.size) return false;
    return map.cells[neighbor.z * map.size + neighbor.x].passable;
  });
}

function makeTerrainRidgeFallback() {
  const group = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x182223, roughness: 0.92 });
  const face = new THREE.MeshStandardMaterial({ color: 0x354240, roughness: 0.86 });
  const cap = new THREE.MeshStandardMaterial({ color: 0x8aa099, roughness: 0.78 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x7be7dc, emissive: 0x1c6f68, roughness: 0.55 });
  addBox(group, 3.3, 0.12, 0.62, 0, 0.06, 0, dark);
  addCylinder(group, 0.34, 0.46, 0.94, -0.95, 0.54, -0.02, 5, face);
  addCylinder(group, 0.42, 0.58, 1.28, 0, 0.72, 0.02, 6, face);
  addCylinder(group, 0.28, 0.38, 0.72, 0.98, 0.44, -0.04, 5, face);
  addBox(group, 0.66, 0.10, 0.18, -0.95, 1.06, -0.05, cap);
  addBox(group, 0.82, 0.10, 0.20, 0, 1.42, 0.02, cap);
  addBox(group, 2.35, 0.05, 0.05, 0, 0.32, -0.34, glow);
  group.userData.assetRuntimeStatus = "procedural";
  return group;
}

function renderEntities(runtime: Runtime, snapshot: PlayerViewSnapshot, selectedIds: EntityId[]) {
  disposeGroup(runtime.entities);
  for (const entity of snapshot.entities) {
    const object = makeEntityObject(entity, selectedIds.includes(entity.id), runtime.assetLibrary);
    object.position.set(entity.x, 0.18, entity.z);
    object.userData.entityId = entity.id;
    object.traverse((child) => {
      child.userData.entityId = entity.id;
    });
    runtime.entities.add(object);
  }
}

function renderSelectionOverlays(runtime: Runtime, map: GameMap, snapshot: PlayerViewSnapshot, selectedIds: EntityId[], guidanceFocus: GuidanceFocus) {
  disposeGroup(runtime.overlays);
  const guidanceEntities = snapshot.entities.filter((entity) => guidanceFocus.entityIds.includes(entity.id));
  for (const entity of guidanceEntities) {
    runtime.overlays.add(makeGuidanceOverlay(map, entity));
  }
  const selected = snapshot.entities.filter((entity) => selectedIds.includes(entity.id));
  for (const entity of snapshot.entities) {
    if (entity.playerId !== snapshot.playerId || entity.kind !== "unit" || !entity.completed) continue;
    const profile = deriveUnitReadability(snapshot, entity);
    if (!profile || profile.riskLevel === "stable") continue;
    runtime.overlays.add(makeUnitRiskOverlay(map, entity, profile.riskLevel));
  }
  for (const entity of selected) {
    if (entity.kind === "unit") {
      const overlay = makeUnitCommandOverlay(map, snapshot, entity);
      if (overlay) runtime.overlays.add(overlay);
      continue;
    }

    if ((entity.kind !== "building" && entity.kind !== "construction") || entity.defId === "silt_vein") continue;
    const stateProfile = deriveBuildingStateProfile(snapshot, entity);
    if (stateProfile) {
      const statusOverlay = makeBuildingStateOverlay(map, entity, stateProfile);
      if (statusOverlay) runtime.overlays.add(statusOverlay);
    }
    if (entity.kind !== "building" || !entity.completed) continue;
    for (const profile of buildingOverlayProfiles(snapshot, entity)) {
      const overlay = makeBuildingFeatureOverlay(map, snapshot, entity, profile);
      if (overlay) runtime.overlays.add(overlay);
    }
  }
}

function makeGuidanceOverlay(map: GameMap, entity: Entity) {
  const group = new THREE.Group();
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const footprint = entity.kind === "resource" ? 2.6 : Math.max(1.6, (def?.footprint ?? 2) * 0.78);
  const y = terrainY(map, Math.round(entity.x), Math.round(entity.z)) + 0.2;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(footprint, footprint + 0.18, 48),
    new THREE.MeshBasicMaterial({
      color: entity.kind === "resource" ? 0x9fffee : 0xf6d47b,
      transparent: true,
      opacity: entity.kind === "resource" ? 0.76 : 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(entity.x, y, entity.z);
  ring.renderOrder = 9;
  group.add(ring);

  const halo = new THREE.Mesh(
    new THREE.RingGeometry(footprint + 0.35, footprint + 0.48, 48),
    new THREE.MeshBasicMaterial({
      color: entity.kind === "resource" ? 0x55d4bb : 0xf6d47b,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(entity.x, y + 0.02, entity.z);
  halo.renderOrder = 8;
  group.add(halo);

  const pointer = new THREE.Mesh(
    new THREE.ConeGeometry(0.34, 0.78, 4),
    new THREE.MeshBasicMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.92, depthWrite: false }),
  );
  pointer.rotation.x = Math.PI;
  pointer.rotation.y = Math.PI / 4;
  pointer.position.set(entity.x, terrainY(map, Math.round(entity.x), Math.round(entity.z)) + (def?.kind === "building" ? 4.2 : 2.9), entity.z);
  pointer.renderOrder = 10;
  group.add(pointer);
  group.userData.overlayLabel = "作战目标高亮";
  return group;
}

const COMBAT_EFFECT_TICKS = 30;
const REDUCED_COMBAT_EFFECT_TICKS = 12;

function renderCombatEffects(runtime: Runtime, map: GameMap, snapshot: PlayerViewSnapshot, feedback: VisualFeedbackSettings) {
  disposeGroup(runtime.effects);
  const entities = new Map(snapshot.entities.map((entity) => [entity.id, entity]));
  const effectTicks = feedback.reducedFlash ? REDUCED_COMBAT_EFFECT_TICKS : COMBAT_EFFECT_TICKS;
  const recentFire = snapshot.recentEvents.filter((event) => event.kind === "weaponFire" && snapshot.tick - event.tick <= effectTicks);
  for (const event of recentFire) {
    if (!event.sourceId || !event.targetId) continue;
    const source = entities.get(event.sourceId);
    const target = entities.get(event.targetId);
    if (!source || !target) continue;
    const alpha = Math.max(0.18, 1 - (snapshot.tick - event.tick) / effectTicks);
    runtime.effects.add(makeWeaponBeam(map, source, target, alpha, feedback.reducedFlash));
  }
  const recentCompletions = snapshot.recentEvents.filter((event) => event.kind === "buildingComplete" && snapshot.tick - event.tick <= effectTicks);
  for (const event of recentCompletions) {
    if (!event.sourceId) continue;
    const source = entities.get(event.sourceId);
    if (!source || source.kind !== "building") continue;
    const alpha = Math.max(0.16, 1 - (snapshot.tick - event.tick) / effectTicks);
    runtime.effects.add(makeBuildingCompletionPulse(map, source, alpha, feedback.reducedFlash));
  }
  applyCombatCameraFeedback(runtime, snapshot, entities, feedback);
}

function makeWeaponBeam(map: GameMap, source: Entity, target: Entity, alpha: number, reducedFlash: boolean) {
  const group = new THREE.Group();
  const color = source.playerId === 1 ? 0x9fffee : 0xffa18e;
  const intensity = reducedFlash ? 0.48 : 1;
  const dx = target.x - source.x;
  const dz = target.z - source.z;
  const length = Math.max(0.2, Math.hypot(dx, dz));
  const y = terrainY(map, source.x, source.z) + weaponMuzzleHeight(source);
  const beamAngle = -Math.atan2(dz, dx);
  const glowMaterial = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.28 * alpha * intensity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const beam = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.12, 0.34),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 * alpha * intensity, depthWrite: false, depthTest: false }),
  );
  beam.position.set((source.x + target.x) / 2, y, (source.z + target.z) / 2);
  beam.rotation.y = beamAngle;
  beam.renderOrder = 12;
  group.add(beam);

  if (!reducedFlash) {
    const glow = new THREE.Mesh(new THREE.BoxGeometry(length, 0.08, 0.82), glowMaterial);
    glow.position.copy(beam.position);
    glow.rotation.y = beamAngle;
    glow.renderOrder = 11;
    group.add(glow);

    const muzzle = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 8),
      glowMaterial.clone(),
    );
    muzzle.position.set(source.x, y, source.z);
    muzzle.renderOrder = 13;
    group.add(muzzle);
  }

  const impact = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 1.08, 32),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.84 * alpha * intensity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  );
  impact.rotation.x = -Math.PI / 2;
  impact.position.set(target.x, terrainY(map, target.x, target.z) + 0.32, target.z);
  impact.renderOrder = 12;
  group.add(impact);
  if (!reducedFlash) {
    const flare = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 8),
      glowMaterial.clone(),
    );
    flare.position.set(target.x, terrainY(map, target.x, target.z) + 0.76, target.z);
    flare.renderOrder = 13;
    group.add(flare);
  }
  return group;
}

function applyCombatCameraFeedback(
  runtime: Runtime,
  snapshot: PlayerViewSnapshot,
  entities: Map<EntityId, Entity>,
  feedback: VisualFeedbackSettings,
) {
  applyCamera(runtime, runtime.mount);
  if (!feedback.cameraShake) return;

  const hit = [...snapshot.recentEvents]
    .reverse()
    .find((event) => {
      if ((event.kind !== "weaponFire" && event.kind !== "damage") || !event.targetId) return false;
      const target = entities.get(event.targetId);
      return target?.playerId === snapshot.playerId && snapshot.tick - event.tick <= 8;
    });
  if (!hit) return;

  // 震动只作用于当前帧相机，且完全由表现事件派生，不进入权威仿真。
  const age = snapshot.tick - hit.tick;
  const strength = Math.max(0, 1 - age / 8) * 0.18;
  const phase = (hit.tick * 17 + hit.ordinal * 31) * 0.37;
  runtime.camera.position.x += Math.sin(phase) * strength;
  runtime.camera.position.z += Math.cos(phase) * strength;
  runtime.camera.updateProjectionMatrix();
}

function weaponMuzzleHeight(entity: Entity) {
  if (entity.kind === "building") return 2.25;
  if (entity.defId === "bulwark_car") return 1.15;
  if (entity.defId === "line_skiff") return 0.72;
  return 0.95;
}

function makeBuildingStateOverlay(map: GameMap, entity: Entity, profile: BuildingStateProfile) {
  if (entity.defId === "silt_vein") return undefined;
  const group = new THREE.Group();
  if (profile.progressRatio !== undefined) {
    group.add(makeConstructionProgressOverlay(map, entity, profile.progressRatio));
  }
  if (profile.healthState !== "stable") {
    group.add(makeBuildingRiskOverlay(map, entity, profile.healthState));
  }
  if (profile.powerLimited) {
    const lowPowerOverlay = makeLowPowerFacilityOverlay(map, entity);
    if (lowPowerOverlay) group.add(lowPowerOverlay);
  }
  return group.children.length ? group : undefined;
}

function makeConstructionProgressOverlay(map: GameMap, entity: Entity, progressRatio: number) {
  const group = new THREE.Group();
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const radius = Math.max(1.2, (def?.footprint ?? 2) * 0.62);
  const y = terrainY(map, entity.x, entity.z) + 0.31;
  const base = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.12, 48),
    new THREE.MeshBasicMaterial({ color: 0x263536, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(entity.x, y, entity.z);
  base.renderOrder = 5;
  group.add(base);

  const progress = new THREE.Mesh(
    new THREE.RingGeometry(radius + 0.15, radius + 0.29, Math.max(8, Math.ceil(48 * Math.max(0.08, progressRatio))), 1, 0, Math.PI * 2 * Math.max(0.04, progressRatio)),
    new THREE.MeshBasicMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }),
  );
  progress.rotation.x = -Math.PI / 2;
  progress.rotation.z = -Math.PI / 2;
  progress.position.set(entity.x, y + 0.02, entity.z);
  progress.renderOrder = 6;
  group.add(progress);

  group.userData.overlayLabel = "施工进度";
  return group;
}

function makeBuildingRiskOverlay(map: GameMap, entity: Entity, healthState: "damaged" | "critical") {
  const group = new THREE.Group();
  const color = healthState === "critical" ? 0xff6761 : 0xf6d47b;
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const radius = Math.max(1.35, (def?.footprint ?? 2) * 0.64);
  const y = terrainY(map, entity.x, entity.z) + 0.36;
  const warning = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.14, healthState === "critical" ? 3 : 4),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: healthState === "critical" ? 0.94 : 0.68, depthWrite: false, side: THREE.DoubleSide }),
  );
  warning.rotation.x = -Math.PI / 2;
  warning.rotation.z = healthState === "critical" ? Math.PI / 3 : Math.PI / 4;
  warning.position.set(entity.x, y, entity.z);
  warning.renderOrder = 8;
  group.add(warning);

  const marker = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 3), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
  marker.rotation.x = Math.PI;
  marker.position.set(entity.x, terrainY(map, entity.x, entity.z) + (healthState === "critical" ? 3.55 : 3.15), entity.z);
  marker.renderOrder = 9;
  group.add(marker);
  group.userData.overlayLabel = `建筑生命:${healthState}`;
  return group;
}

function makeBuildingCompletionPulse(map: GameMap, entity: Entity, alpha: number, reducedFlash: boolean) {
  const group = new THREE.Group();
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const radius = Math.max(1.6, (def?.footprint ?? 2) * (reducedFlash ? 0.62 : 0.78));
  const y = terrainY(map, entity.x, entity.z) + 0.42;
  const pulse = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.34, 64),
    new THREE.MeshBasicMaterial({
      color: 0x9fffee,
      transparent: true,
      opacity: alpha * (reducedFlash ? 0.32 : 0.58),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    }),
  );
  pulse.rotation.x = -Math.PI / 2;
  pulse.position.set(entity.x, y, entity.z);
  pulse.renderOrder = 12;
  group.add(pulse);

  if (!reducedFlash) {
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.22, 2.6, 8),
      new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: alpha * 0.44, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }),
    );
    beacon.position.set(entity.x, y + 1.3, entity.z);
    beacon.renderOrder = 13;
    group.add(beacon);
  }

  group.userData.overlayLabel = "建筑完工脉冲";
  return group;
}

function makeBuildingFeatureOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity, profile: BuildingOverlayProfile) {
  const y = terrainY(map, entity.x, entity.z) + 0.24;
  if (profile.kind === "construction-network" && profile.radius) {
    return makeRangeOverlay(entity, profile.radius, y, 0x55d4bb, 0.11, profile.label);
  }
  if (profile.kind === "weapon-range" && profile.radius) {
    return makeRangeOverlay(entity, profile.radius, y + 0.02, 0xf6d47b, 0.13, profile.label);
  }
  if (profile.kind === "rally-line" && entity.rally) {
    return makeRallyOverlay(map, entity, entity.rally);
  }
  if (profile.kind === "unload-pad") {
    return makeUnloadPadOverlay(map, snapshot, entity);
  }
  if (profile.kind === "power-field") {
    return makePowerFieldOverlay(map, snapshot, entity);
  }
  if (profile.kind === "production-exit") {
    return makeProductionExitOverlay(map, entity);
  }
  if (profile.kind === "relay-link") {
    return makeRelayLinkOverlay(map, snapshot, entity);
  }
  if (profile.kind === "low-power-warning") {
    return makeLowPowerFacilityOverlay(map, entity);
  }
  return undefined;
}

function makeRangeOverlay(entity: Entity, radius: number, y: number, color: number, opacity: number, label: string) {
  const group = new THREE.Group();
  const disk = new THREE.Mesh(
    new THREE.RingGeometry(Math.max(0.5, radius - 0.16), radius, 96),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }),
  );
  disk.rotation.x = -Math.PI / 2;
  disk.position.set(entity.x, y, entity.z);
  disk.renderOrder = 2;
  group.add(disk);

  const rim = new THREE.Mesh(
    new THREE.RingGeometry(radius - 0.04, radius + 0.04, 96),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: Math.min(0.86, opacity * 5), depthWrite: false, side: THREE.DoubleSide }),
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(entity.x, y + 0.01, entity.z);
  rim.renderOrder = 3;
  rim.userData.overlayLabel = label;
  group.add(rim);
  return group;
}

function makeUnloadPadOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.74, depthWrite: false });
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const footprint = def?.footprint ?? 4;
  const padZ = entity.z + footprint * 0.5 + 0.65;
  const y = terrainY(map, Math.round(entity.x), Math.round(padZ)) + 0.18;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(footprint * 0.72, 0.05, 0.86), material);
  pad.position.set(entity.x, y, padZ);
  pad.renderOrder = 5;
  group.add(pad);

  for (const offset of [-0.42, 0, 0.42]) {
    const stripe = addBox(group, footprint * 0.52, 0.06, 0.06, entity.x, y + 0.05, padZ + offset, new THREE.MeshBasicMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.78, depthWrite: false }));
    stripe.rotation.y = 0.52;
    stripe.renderOrder = 6;
  }

  const nearestNode = snapshot.entities
    .filter((item) => item.kind === "resource" && (item.resources ?? 1) > 0)
    .sort((a, b) => Math.hypot(a.x - entity.x, a.z - entity.z) - Math.hypot(b.x - entity.x, b.z - entity.z))[0];
  if (nearestNode) {
    const nodeY = terrainY(map, Math.round(nearestNode.x), Math.round(nearestNode.z)) + 0.34;
    const lane = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(entity.x, y + 0.08, padZ), new THREE.Vector3(nearestNode.x, nodeY, nearestNode.z)]),
      new THREE.LineBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.48, depthWrite: false }),
    );
    lane.renderOrder = 4;
    group.add(lane);
  }

  group.userData.overlayLabel = "采析卸载坡道";
  return group;
}

function makePowerFieldOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.defId === "silt_vein") return undefined;
  const lowPower = snapshot.powerEfficiency < 1000;
  const color = lowPower ? 0xffa18e : 0x9fffee;
  const group = new THREE.Group();
  const radius = Math.max(2.0, definitions[entity.defId].footprint * 0.82);
  const y = terrainY(map, entity.x, entity.z) + 0.28;
  const field = new THREE.Mesh(
    new THREE.RingGeometry(radius - 0.22, radius + 0.08, 64),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: lowPower ? 0.34 : 0.28, depthWrite: false, side: THREE.DoubleSide }),
  );
  field.rotation.x = -Math.PI / 2;
  field.position.set(entity.x, y, entity.z);
  field.renderOrder = 4;
  group.add(field);

  const spokeMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: lowPower ? 0.74 : 0.58, depthWrite: false });
  for (let i = 0; i < 4; i += 1) {
    const spoke = addBox(group, radius * 1.24, 0.04, 0.08, entity.x, y + 0.05, entity.z, spokeMaterial);
    spoke.rotation.y = (Math.PI / 4) * i;
    spoke.renderOrder = 5;
  }

  group.userData.overlayLabel = lowPower ? "供电场:低电" : "供电场";
  return group;
}

function makeProductionExitOverlay(map: GameMap, entity: Entity) {
  if (entity.defId === "silt_vein") return undefined;
  const group = new THREE.Group();
  const def = definitions[entity.defId];
  const y = terrainY(map, entity.x, entity.z) + 0.25;
  const exitZ = entity.z - def.footprint * 0.5 - 0.48;
  const material = new THREE.MeshBasicMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.82, depthWrite: false });
  const gate = addBox(group, Math.max(1.2, def.footprint * 0.42), 0.06, 0.28, entity.x, y, exitZ, material);
  gate.renderOrder = 6;

  const arrow = addBox(group, 0.26, 0.07, 0.86, entity.x, y + 0.08, exitZ - 0.46, new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.78, depthWrite: false }));
  arrow.renderOrder = 7;
  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.58, 3), new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.84, depthWrite: false }));
  arrowHead.rotation.x = Math.PI / 2;
  arrowHead.rotation.z = Math.PI;
  arrowHead.position.set(entity.x, y + 0.12, exitZ - 1.0);
  arrowHead.renderOrder = 7;
  group.add(arrowHead);

  group.userData.overlayLabel = "产线出口";
  return group;
}

function makeRelayLinkOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity) {
  const source = snapshot.entities
    .filter((candidate) => candidate.id !== entity.id && candidate.playerId === entity.playerId && candidate.completed && buildNetworkRadiusFor(candidate.defId) > 0)
    .sort((a, b) => Math.hypot(a.x - entity.x, a.z - entity.z) - Math.hypot(b.x - entity.x, b.z - entity.z))[0];
  if (!source) return undefined;

  const group = new THREE.Group();
  const fromY = terrainY(map, entity.x, entity.z) + 2.55;
  const toY = terrainY(map, source.x, source.z) + 1.1;
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(entity.x, fromY, entity.z), new THREE.Vector3(source.x, toY, source.z)]),
    new THREE.LineBasicMaterial({ color: 0x55d4bb, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  line.renderOrder = 6;
  group.add(line);

  const linkNode = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.52, 18),
    new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.84, depthWrite: false, side: THREE.DoubleSide }),
  );
  linkNode.rotation.x = -Math.PI / 2;
  linkNode.position.set(source.x, terrainY(map, source.x, source.z) + 0.32, source.z);
  linkNode.renderOrder = 7;
  group.add(linkNode);

  group.userData.overlayLabel = "网络中继线";
  return group;
}

function makeLowPowerFacilityOverlay(map: GameMap, entity: Entity) {
  if (entity.defId === "silt_vein") return undefined;
  const group = new THREE.Group();
  const color = 0xffa18e;
  const y = terrainY(map, entity.x, entity.z) + 0.32;
  const radius = Math.max(1.3, definitions[entity.defId].footprint * 0.58);
  const warning = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius + 0.12, 3),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
  );
  warning.rotation.x = -Math.PI / 2;
  warning.rotation.z = Math.PI / 3;
  warning.position.set(entity.x, y, entity.z);
  warning.renderOrder = 8;
  group.add(warning);

  const marker = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 3), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false }));
  marker.rotation.x = Math.PI;
  marker.position.set(entity.x, terrainY(map, entity.x, entity.z) + 2.85, entity.z);
  marker.renderOrder = 9;
  group.add(marker);
  group.userData.overlayLabel = "低电降效";
  return group;
}

function makeRallyOverlay(map: GameMap, entity: Entity, rally: Vec2) {
  const group = new THREE.Group();
  const y0 = terrainY(map, entity.x, entity.z) + 0.42;
  const y1 = terrainY(map, Math.round(rally.x), Math.round(rally.z)) + 0.42;
  const points = [new THREE.Vector3(entity.x, y0, entity.z), new THREE.Vector3(rally.x, y1, rally.z)];
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.86, depthWrite: false }),
  );
  line.renderOrder = 4;
  group.add(line);

  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.72, 24),
    new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide }),
  );
  marker.rotation.x = -Math.PI / 2;
  marker.position.set(Math.round(rally.x), y1 + 0.04, Math.round(rally.z));
  marker.renderOrder = 4;
  group.add(marker);

  const flagPole = addCylinder(group, 0.04, 0.06, 1.1, Math.round(rally.x), y1 + 0.58, Math.round(rally.z), 6, new THREE.MeshBasicMaterial({ color: 0x9fffee }));
  flagPole.renderOrder = 5;
  const flag = addBox(group, 0.62, 0.28, 0.05, Math.round(rally.x) + 0.28, y1 + 1.0, Math.round(rally.z), new THREE.MeshBasicMaterial({ color: 0xf6d47b }));
  flag.renderOrder = 5;
  group.userData.overlayLabel = "集结点";
  return group;
}

function makeUnitCommandOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity) {
  const target = commandTargetForUnit(snapshot, entity);
  if (!target) return undefined;
  const color = unitCommandColor(entity.order.kind);
  const group = new THREE.Group();
  const fromY = terrainY(map, entity.x, entity.z) + 0.34;
  const toX = Math.round(target.position.x);
  const toZ = Math.round(target.position.z);
  const toY = terrainY(map, toX, toZ) + 0.34;
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(entity.x, fromY, entity.z), new THREE.Vector3(target.position.x, toY, target.position.z)]),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.82, depthWrite: false }),
  );
  line.renderOrder = 6;
  group.add(line);

  const targetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.62, 28),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }),
  );
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.position.set(toX, toY + 0.03, toZ);
  targetRing.renderOrder = 7;
  group.add(targetRing);

  if (entity.order.kind === "attackMove" || entity.order.kind === "attack") {
    const crossA = addBox(group, 1.0, 0.05, 0.12, toX, toY + 0.08, toZ, new THREE.MeshBasicMaterial({ color }));
    const crossB = addBox(group, 0.12, 0.05, 1.0, toX, toY + 0.08, toZ, new THREE.MeshBasicMaterial({ color }));
    crossA.renderOrder = 8;
    crossB.renderOrder = 8;
  }

  group.userData.overlayLabel = "单位命令目标";
  return group;
}

function unitCommandColor(kind: Entity["order"]["kind"]) {
  if (kind === "attack" || kind === "attackMove") return 0xffa18e;
  if (kind === "gather") return 0x9fffee;
  return 0xf6d47b;
}

function makeUnitRiskOverlay(map: GameMap, entity: Entity, risk: "damaged" | "critical") {
  const group = new THREE.Group();
  const color = risk === "critical" ? 0xff6761 : 0xf6d47b;
  const y = terrainY(map, entity.x, entity.z) + 0.2;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.92, 1.12, 26),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: risk === "critical" ? 0.82 : 0.56, depthWrite: false, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(entity.x, y, entity.z);
  ring.renderOrder = 5;
  group.add(ring);

  const marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.25, 0.58, 3),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }),
  );
  marker.rotation.x = Math.PI;
  marker.position.set(entity.x, terrainY(map, entity.x, entity.z) + 2.35, entity.z);
  marker.renderOrder = 7;
  group.add(marker);
  group.userData.overlayLabel = `单位生命:${risk}`;
  return group;
}

function renderBlueprint(
  runtime: Runtime,
  map: GameMap,
  snapshot: PlayerViewSnapshot,
  blueprint: DefinitionId | null,
  hoverCell: Vec2 | null,
) {
  disposeGroup(runtime.blueprint);
  if (!blueprint || !hoverCell) return;
  const def = definitions[blueprint];
  if (def.kind !== "building") return;

  const placement = evaluatePlacementPreview(map, snapshot, blueprint, hoverCell);
  const color = placement.valid ? 0x6cf0ba : 0xff6761;
  const cellMaterial = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const edgeMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
  const cellGeometry = new THREE.PlaneGeometry(0.92, 0.92);
  for (const cell of placement.cells) {
    const tile = new THREE.Mesh(cellGeometry, cellMaterial);
    tile.rotation.x = -Math.PI / 2;
    tile.position.set(cell.x, terrainY(map, cell.x, cell.z) + 0.16, cell.z);
    runtime.blueprint.add(tile);
  }

  const footprint = def.footprint;
  const outline = new THREE.Mesh(new THREE.RingGeometry(footprint * 0.64, footprint * 0.72, 40), edgeMaterial);
  outline.rotation.x = -Math.PI / 2;
  outline.position.set(Math.round(hoverCell.x), terrainY(map, Math.round(hoverCell.x), Math.round(hoverCell.z)) + 0.2, Math.round(hoverCell.z));
  runtime.blueprint.add(outline);

  const ghost = makeBlueprintObject(blueprint, placement.valid);
  ghost.position.set(Math.round(hoverCell.x), terrainY(map, Math.round(hoverCell.x), Math.round(hoverCell.z)) + 0.28, Math.round(hoverCell.z));
  ghost.userData.blueprintReason = placement.reason;
  runtime.blueprint.add(ghost);
}

function evaluatePlacementPreview(map: GameMap, snapshot: PlayerViewSnapshot, buildingId: DefinitionId, at: Vec2) {
  const def = definitions[buildingId];
  const x = Math.round(at.x);
  const z = Math.round(at.z);
  const x0 = Math.round(x - Math.floor(def.footprint / 2));
  const z0 = Math.round(z - Math.floor(def.footprint / 2));
  const cells: Vec2[] = [];
  let reason = "可建造";
  let valid = true;

  for (let cz = z0; cz < z0 + def.footprint; cz += 1) {
    for (let cx = x0; cx < x0 + def.footprint; cx += 1) {
      cells.push({ x: cx, z: cz });
      if (!isBuildable(map, cx, cz)) {
        valid = false;
        reason = "地形不可建造";
      }
      if (snapshot.entities.some((entity) => entity.completed && Math.abs(entity.x - cx) < 2 && Math.abs(entity.z - cz) < 2)) {
        valid = false;
        reason = "占地被阻挡";
      }
    }
  }

  if (snapshot.resources < def.cost) {
    valid = false;
    reason = "资源不足";
  }
  if (!(def.prerequisites ?? []).every((prereq) => hasOwnCompleted(snapshot, prereq))) {
    valid = false;
    reason = "缺少前置建筑";
  }
  if (!hasBuildNetwork(snapshot, at)) {
    valid = false;
    reason = "超出建造网络";
  }

  return { valid, reason, cells };
}

function hasOwnCompleted(snapshot: PlayerViewSnapshot, defId: DefinitionId) {
  return snapshot.entities.some((entity) => entity.playerId === 1 && entity.defId === defId && entity.completed);
}

function hasBuildNetwork(snapshot: PlayerViewSnapshot, at: Vec2) {
  return snapshot.entities.some((entity) => {
    if (entity.playerId !== 1 || !entity.completed || entity.defId === "silt_vein") return false;
    const network = buildNetworkRadiusFor(entity.defId);
    return network > 0 && Math.hypot(entity.x - at.x, entity.z - at.z) <= network;
  });
}

function makeBlueprintObject(defId: DefinitionId, valid: boolean) {
  const group = new THREE.Group();
  const baseColor = valid ? 0x55d4bb : 0xe36b57;
  const material = new THREE.MeshStandardMaterial({ color: baseColor, transparent: true, opacity: 0.44, roughness: 0.65, metalness: 0.08 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.52, roughness: 0.45 });
  const accent = new THREE.MeshStandardMaterial({ color: valid ? 0x9fffee : 0xffa18e, transparent: true, opacity: 0.62, roughness: 0.38 });
  const shadow = new THREE.MeshStandardMaterial({ color: valid ? 0x183d38 : 0x4c201a, transparent: true, opacity: 0.36, roughness: 0.9 });
  addBuildingModel(
    group,
    {
      id: -1,
      defId,
      kind: "building",
      playerId: 1,
      x: 0,
      z: 0,
      hp: definitions[defId].hp,
      completed: true,
      order: { kind: "idle" },
      queue: [],
    },
    material,
    trim,
    accent,
    shadow,
  );
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.material) mesh.renderOrder = 3;
  });
  return group;
}

function makeEntityObject(entity: Entity, selected: boolean, assetLibrary?: RuntimeGlbAssetLibrary) {
  const group = new THREE.Group();
  const color = entity.playerId === 1 ? 0x55d4bb : entity.playerId === 2 ? 0xe36b57 : 0xbad5cc;
  const dark = entity.playerId === 1 ? 0x153f39 : entity.playerId === 2 ? 0x4c201a : 0x374341;
  const glow = entity.playerId === 1 ? 0x9fffee : entity.playerId === 2 ? 0xffa18e : 0xd3fff7;
  if (entity.kind === "resource") {
    const runtimeAsset = assetLibrary?.request("terrain_silt_vein");
    group.userData.assetId = "terrain_silt_vein";
    group.userData.blenderObjectPrefix = "DA_TERRAIN_silt_vein";
    group.userData.assetRuntimeStatus = runtimeAsset?.status ?? "procedural";
    if (runtimeAsset?.error) group.userData.assetRuntimeError = runtimeAsset.error;
    if (runtimeAsset?.object) {
      group.add(runtimeAsset.object);
      group.userData.assetRuntimeStatus = "ready";
      return group;
    }
    const vein = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 0), new THREE.MeshStandardMaterial({ color: 0xb8e6e0, emissive: 0x254d48, roughness: 0.55 }));
    vein.scale.set(1.5, 0.45, 1.5);
    group.add(vein);
    return group;
  }
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const material = new THREE.MeshStandardMaterial({ color, emissive: entity.completed ? dark : 0x272727, roughness: 0.72, metalness: 0.08 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xf6d47b, emissive: 0x34290c, roughness: 0.45 });
  const accent = new THREE.MeshStandardMaterial({ color: glow, emissive: dark, roughness: 0.38, metalness: 0.18 });
  const shadow = new THREE.MeshStandardMaterial({ color: 0x182326, roughness: 0.9, metalness: 0.02 });
  if (def?.kind === "building" || entity.kind === "construction") {
    addBuildingModel(group, entity, material, trim, accent, shadow, assetLibrary);
  } else if (def?.kind === "unit") {
    addUnitModel(group, entity, material, trim, accent, assetLibrary);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.85, 1.25), material);
    body.position.y = 0.55;
    group.add(body);
  }
  if (selected) {
    const radius = Math.max(1.25, (def?.footprint ?? 2) * 0.68);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius, radius + 0.13, 36),
      new THREE.MeshBasicMaterial({ color: 0xf6d47b, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ring);
  }
  const hp = Math.max(0.08, Math.min(1, entity.hp / Math.max(1, def?.hp ?? entity.hp)));
  if ((entity.kind === "unit" || entity.kind === "building" || entity.kind === "construction") && hp <= 0.45) {
    addLowHealthMarker(group, hp <= 0.25);
  }
  const barWidth = Math.max(1.8, (def?.footprint ?? 2) * 0.72);
  const visualSpec = isBuildingCatalogId(entity.defId) ? buildingVisualSpecFor(entity.defId) : undefined;
  const barHeight = visualSpec ? visualSpec.approximateHeight + 0.35 : def?.kind === "building" || entity.kind === "construction" ? 3.2 : 2.2;
  const barBack = new THREE.Mesh(new THREE.BoxGeometry(barWidth, 0.08, 0.12), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  const bar = new THREE.Mesh(new THREE.BoxGeometry(barWidth * hp, 0.09, 0.14), new THREE.MeshBasicMaterial({ color: hp > 0.5 ? 0x7ee787 : 0xf6d47b }));
  barBack.position.set(0, barHeight, -barWidth * 0.5);
  bar.position.set(-barWidth * 0.5 + (barWidth * hp) * 0.5, barHeight + 0.02, -barWidth * 0.5);
  group.add(barBack, bar);
  return group;
}

function addUnitModel(
  group: THREE.Group,
  entity: Entity,
  material: THREE.Material,
  trim: THREE.Material,
  accent: THREE.Material,
  assetLibrary?: RuntimeGlbAssetLibrary,
) {
  let runtimeAsset: RuntimeGlbAssetResolution | undefined;
  if (isUnitVisualSpecId(entity.defId)) {
    const spec = unitVisualSpecFor(entity.defId);
    group.userData.assetId = spec.assetId;
    group.userData.blenderObjectPrefix = spec.blenderObjectPrefix;
    group.userData.visualSignature = spec.primitiveSignature.join("+");
    group.userData.meshBudget = `${spec.meshBudget.target}/${spec.meshBudget.max}`;
    runtimeAsset = assetLibrary?.request(spec.assetId);
    group.userData.assetRuntimeStatus = runtimeAsset?.status ?? "procedural";
    if (runtimeAsset?.error) group.userData.assetRuntimeError = runtimeAsset.error;
  }

  if (runtimeAsset?.object) {
    group.add(runtimeAsset.object);
    group.userData.assetRuntimeStatus = "ready";
    return;
  }

  if (entity.defId === "anchor_squad") {
    for (let i = 0; i < 3; i += 1) {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 3, 5), material);
      body.position.set((i - 1) * 0.48, 0.48, 0);
      group.add(body);
    }
  } else if (entity.defId === "line_skiff") {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.72), material);
    hull.position.y = 0.42;
    group.add(hull);
    const prow = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.8, 5), trim);
    prow.rotation.z = Math.PI / 2;
    prow.position.set(1.25, 0.43, 0);
    group.add(prow);
  } else if (entity.defId === "bulwark_car") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.78, 1.35), material);
    body.position.y = 0.55;
    group.add(body);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.38, 1.65), trim);
    slab.position.y = 1.05;
    group.add(slab);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.85, 1.25), material);
    body.position.y = 0.55;
    group.add(body);
    if (entity.defId === "silt_harvester") {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.34, 0.3), accent);
      intake.position.set(0, 0.54, -0.82);
      group.add(intake);
    }
  }
}

function addLowHealthMarker(group: THREE.Group, critical: boolean) {
  const color = critical ? 0xff6761 : 0xf6d47b;
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: critical ? 0.98 : 0.84, depthWrite: false, side: THREE.DoubleSide });
  const warningRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1.12, 3), material);
  warningRing.rotation.x = -Math.PI / 2;
  warningRing.rotation.z = Math.PI / 3;
  warningRing.position.y = 0.08;
  warningRing.renderOrder = 9;
  group.add(warningRing);

  const mast = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.48, 3), material);
  mast.position.set(0, 2.7, 0);
  mast.rotation.z = Math.PI;
  mast.renderOrder = 10;
  group.add(mast);
}

function addBuildingModel(
  group: THREE.Group,
  entity: Entity,
  material: THREE.Material,
  trim: THREE.Material,
  accent: THREE.Material,
  shadow: THREE.Material,
  assetLibrary?: RuntimeGlbAssetLibrary,
) {
  let runtimeAsset: RuntimeGlbAssetResolution | undefined;
  if (isBuildingCatalogId(entity.defId)) {
    const spec = buildingVisualSpecFor(entity.defId);
    group.userData.assetId = spec.assetId;
    group.userData.blenderObjectPrefix = spec.blenderObjectPrefix;
    group.userData.visualSignature = spec.primitiveSignature.join("+");
    group.userData.meshBudget = `${spec.meshBudget.target}/${spec.meshBudget.max}`;
    runtimeAsset = entity.kind === "construction" ? { status: "procedural" } : assetLibrary?.request(spec.assetId);
    group.userData.assetRuntimeStatus = runtimeAsset?.status ?? "procedural";
    if (runtimeAsset?.error) group.userData.assetRuntimeError = runtimeAsset.error;
  }

  if (entity.kind === "construction") {
    addConstructionScaffold(group, entity, material, trim, shadow);
    return;
  }

  if (runtimeAsset?.object) {
    group.add(runtimeAsset.object);
    group.userData.assetRuntimeStatus = "ready";
    return;
  }

  if (entity.defId === "core_hub") addCoreHub(group, material, trim, accent, shadow);
  else if (entity.defId === "rectifier") addRectifier(group, material, trim, accent, shadow);
  else if (entity.defId === "power_array") addPowerArray(group, material, trim, accent, shadow);
  else if (entity.defId === "barracks_pod") addBarracksPod(group, material, trim, accent, shadow);
  else if (entity.defId === "assembly_dock") addAssemblyDock(group, material, trim, accent, shadow);
  else if (entity.defId === "relay_pylon") addRelayPylon(group, material, trim, accent, shadow);
  else if (entity.defId === "cutoff_tower") addCutoffTower(group, material, trim, accent, shadow);
}

function addCoreHub(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addBox(group, 4.8, 0.55, 4.8, 0, 0.28, 0, shadow);
  addCylinder(group, 2.25, 2.55, 0.95, 0, 0.98, 0, 8, material);
  addCylinder(group, 1.18, 1.45, 1.15, 0, 1.95, 0, 8, trim);
  addCylinder(group, 0.36, 0.52, 2.1, 0, 3.15, 0, 6, accent);
  addBox(group, 1.0, 0.36, 4.8, 0, 1.35, 0, material);
  addBox(group, 4.8, 0.36, 1.0, 0, 1.35, 0, material);
  for (const [x, z] of [[-2.25, -2.25], [2.25, -2.25], [-2.25, 2.25], [2.25, 2.25]]) {
    addCylinder(group, 0.24, 0.34, 0.95, x, 0.9, z, 5, accent);
  }
}

function addRectifier(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addBox(group, 4.1, 0.45, 3.4, 0, 0.23, 0, shadow);
  addBox(group, 3.6, 0.85, 2.2, 0, 0.8, 0.25, material);
  for (const x of [-1.05, 1.05]) {
    addCylinder(group, 0.55, 0.7, 2.25, x, 1.65, -0.7, 12, trim);
    addCylinder(group, 0.3, 0.38, 0.35, x, 2.95, -0.7, 12, accent);
  }
  addBox(group, 3.0, 0.22, 0.26, 0, 1.25, -1.85, accent);
  addBox(group, 0.26, 0.22, 1.45, -1.75, 0.78, 0.5, trim);
  addBox(group, 0.26, 0.22, 1.45, 1.75, 0.78, 0.5, trim);
}

function addPowerArray(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addCylinder(group, 1.25, 1.55, 0.45, 0, 0.24, 0, 10, shadow);
  addCylinder(group, 0.72, 0.95, 1.45, 0, 1.0, 0, 10, accent);
  for (const [x, rot] of [[-1.55, -0.34], [0, 0], [1.55, 0.34]]) {
    const panel = addBox(group, 1.15, 0.16, 3.2, x, 1.55, 0, material);
    panel.rotation.z = rot;
    panel.rotation.x = -0.18;
    addBox(group, 0.12, 0.2, 3.35, x, 1.56, 0, trim).rotation.z = rot;
  }
  addCylinder(group, 0.16, 0.2, 2.2, 0, 1.45, 0, 6, trim);
}

function addBarracksPod(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addBox(group, 3.25, 0.38, 2.8, 0, 0.2, 0, shadow);
  for (const x of [-1.05, 0, 1.05]) {
    addBox(group, 0.95, 0.92, 2.35, x, 0.88, 0, material);
    addBox(group, 0.78, 0.25, 2.6, x, 1.46, 0, trim);
  }
  addBox(group, 3.6, 0.22, 0.36, 0, 1.15, -1.45, accent);
  addBox(group, 0.34, 0.42, 0.28, -1.55, 0.72, -1.46, trim);
  addBox(group, 0.34, 0.42, 0.28, 1.55, 0.72, -1.46, trim);
}

function addAssemblyDock(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addBox(group, 4.8, 0.4, 4.2, 0, 0.22, 0, shadow);
  addBox(group, 0.8, 1.15, 3.6, -1.85, 0.92, 0, material);
  addBox(group, 0.8, 1.15, 3.6, 1.85, 0.92, 0, material);
  addBox(group, 3.7, 0.85, 0.85, 0, 0.82, 1.38, material);
  addBox(group, 3.9, 0.18, 0.22, 0, 1.75, -1.55, trim);
  addBox(group, 0.22, 1.55, 0.22, -1.95, 1.55, -1.55, trim);
  addBox(group, 0.22, 1.55, 0.22, 1.95, 1.55, -1.55, trim);
  addBox(group, 1.2, 0.18, 0.32, 0.7, 1.43, -0.35, accent);
  addBox(group, 0.16, 0.16, 3.7, -0.65, 0.48, -0.15, trim);
  addBox(group, 0.16, 0.16, 3.7, 0.65, 0.48, -0.15, trim);
}

function addRelayPylon(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addCylinder(group, 0.85, 1.05, 0.32, 0, 0.18, 0, 8, shadow);
  addCylinder(group, 0.14, 0.22, 2.7, 0, 1.55, 0, 6, material);
  addBox(group, 2.3, 0.16, 0.16, 0, 1.3, 0, trim);
  addBox(group, 0.16, 0.16, 2.3, 0, 1.85, 0, trim);
  addCylinder(group, 0.34, 0.42, 0.22, 0, 3.0, 0, 12, accent);
  addCylinder(group, 0.12, 0.18, 0.65, 0, 3.35, 0, 6, accent);
}

function addCutoffTower(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addCylinder(group, 1.0, 1.18, 0.45, 0, 0.24, 0, 8, shadow);
  addCylinder(group, 0.56, 0.76, 1.75, 0, 1.1, 0, 8, material);
  addBox(group, 1.65, 0.48, 1.15, 0, 2.15, 0, trim);
  addBox(group, 0.34, 0.32, 1.85, 0, 2.18, -1.25, accent);
  addCylinder(group, 0.18, 0.24, 0.75, 0, 2.68, 0.2, 8, accent);
}

function addConstructionScaffold(group: THREE.Group, entity: Entity, material: THREE.Material, trim: THREE.Material, shadow: THREE.Material) {
  const footprint = entity.defId === "silt_vein" ? 2 : definitions[entity.defId].footprint;
  addBox(group, footprint, 0.26, footprint, 0, 0.14, 0, shadow);
  addBox(group, footprint * 0.82, 0.38, footprint * 0.82, 0, 0.48, 0, material);
  for (const [x, z] of [
    [-footprint * 0.42, -footprint * 0.42],
    [footprint * 0.42, -footprint * 0.42],
    [-footprint * 0.42, footprint * 0.42],
    [footprint * 0.42, footprint * 0.42],
  ]) {
    addBox(group, 0.12, 1.3, 0.12, x, 0.98, z, trim);
  }
  addBox(group, footprint * 0.95, 0.12, 0.12, 0, 1.6, -footprint * 0.42, trim);
  addBox(group, 0.12, 0.12, footprint * 0.95, -footprint * 0.42, 1.6, 0, trim);
}

function addBox(group: THREE.Group, width: number, height: number, depth: number, x: number, y: number, z: number, material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function addCylinder(
  group: THREE.Group,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  x: number,
  y: number,
  z: number,
  radialSegments: number,
  material: THREE.Material,
) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments), material);
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

function renderFog(runtime: Runtime, snapshot: PlayerViewSnapshot) {
  const dummy = new THREE.Object3D();
  let count = 0;
  for (let z = 0; z < MAP_SIZE; z += 2) {
    for (let x = 0; x < MAP_SIZE; x += 2) {
      const i = z * MAP_SIZE + x;
      if (snapshot.visibleCells[i]) continue;
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.position.set(x + 0.5, 0.08, z + 0.5);
      dummy.updateMatrix();
      runtime.fogMesh.setMatrixAt(count, dummy.matrix);
      count += 1;
    }
  }
  runtime.fogMesh.count = count;
  runtime.fogMesh.instanceMatrix.needsUpdate = true;
}

function disposeGroup(group: THREE.Group) {
  for (const object of group.children) {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.userData.runtimeAssetClone) return;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else if (material) material.dispose();
    });
  }
  group.clear();
}

function pick(runtime: Runtime, clientX: number, clientY: number, snapshot: PlayerViewSnapshot) {
  const rect = runtime.renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
  runtime.raycaster.setFromCamera(mouse, runtime.camera);
  const entityHit = runtime.raycaster.intersectObjects(runtime.entities.children, true)[0];
  const entityId = entityHit?.object.parent?.userData.entityId ?? entityHit?.object.userData.entityId;
  const entity = typeof entityId === "number" ? snapshot.entities.find((item) => item.id === entityId) : undefined;
  const planeHit = runtime.raycaster.intersectObject(runtime.plane)[0];
  const point = planeHit?.point ?? new THREE.Vector3(48, 0, 48);
  return { entity, position: { x: Math.round(point.x), z: Math.round(point.z) } };
}

function entitiesInScreenBox(runtime: Runtime, snapshot: PlayerViewSnapshot, box: { x: number; y: number; w: number; h: number }) {
  const rect = runtime.renderer.domElement.getBoundingClientRect();
  return snapshot.entities
    .filter((entity) => entity.kind === "unit")
    .filter((entity) => {
      const projected = new THREE.Vector3(entity.x, 0, entity.z).project(runtime.camera);
      const sx = rect.left + ((projected.x + 1) / 2) * rect.width;
      const sy = rect.top + ((-projected.y + 1) / 2) * rect.height;
      return sx >= box.x && sy >= box.y && sx <= box.x + box.w && sy <= box.y + box.h;
    })
    .map((entity) => entity.id);
}
