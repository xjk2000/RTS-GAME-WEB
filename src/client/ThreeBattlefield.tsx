import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { definitions, weapons } from "../simulation/content";
import { isBuildable } from "../simulation/map";
import { MAP_SIZE, TICKS_PER_SECOND, type DefinitionId, type Entity, type EntityId, type GameMap, type PlayerViewSnapshot, type Vec2 } from "../simulation/types";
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
import {
  commandPathRiskMarkers,
  continuousLocomotionPhase,
  hasIndependentVisualTurret,
  roundedVisualWaypoints,
  visualAimAlignment,
  visualBlendHeading,
  visualHeadingSlip,
  visualFacingFrame,
  visualFormationHeading,
  unitVisualMotionProfile,
  visualDamageEffect,
  visualReloadReadiness,
  visualInfantryFootfall,
  isCameraShakeEvent,
  visualSteeringPoint,
  visualTrackTreadMotion,
  visualMovementBlend as smoothVisualMovementBlend,
  type CommandPathRiskMarker,
} from "./visualMotion";

type Props = {
  map: GameMap;
  snapshot: PlayerViewSnapshot;
  selectedIds: EntityId[];
  blueprint: DefinitionId | null;
  guidanceFocus: GuidanceFocus;
  feedback: VisualFeedbackSettings;
  onWorldClick: (button: "primary" | "secondary", position: Vec2, entity?: Entity, additive?: boolean) => void;
  onBoxSelect: (ids: EntityId[], additive: boolean) => void;
  onRenderError?: (error: unknown) => void;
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
  entityRenderPoses: Map<EntityId, EntityRenderPose>;
  entityObjects: Map<EntityId, EntityObjectRecord>;
  cameraTarget: Vec2;
  zoom: number;
};

const CELL = 1;
const VISUAL_SNAPSHOT_MS = 1000 / TICKS_PER_SECOND;
const MIN_VISUAL_MOVE_MS = 50;
const VISUAL_PATH_LOOKAHEAD_CELLS = 7;
const COMMAND_PATH_PREVIEW_POINTS = 8;
const USE_GRAYBOX_VISUALS = true;
const GRAYBOX_LABELS: Partial<Record<DefinitionId | "silt_vein", string>> = {
  core_hub: "基地",
  rectifier: "矿场",
  power_array: "发电厂",
  barracks_pod: "兵营",
  assembly_dock: "兵工厂",
  watch_spire: "雷达塔",
  tech_foundry: "科技所",
  relay_pylon: "电网柱",
  cutoff_tower: "防御塔",
  flak_tower: "防空塔",
  missile_tower: "导弹塔",
  vector_team: "步兵",
  anchor_squad: "反甲兵",
  military_dog: "军犬",
  magnetic_soldier: "磁电兵",
  machine_gunner: "机枪兵",
  missile_trooper: "导弹兵",
  line_skiff: "轻型车",
  mantle_tank: "坦克",
  bulwark_car: "重型车",
  sky_lancer: "战机",
  tide_cutter: "潮汐艇",
  silt_harvester: "采集车",
  silt_vein: "矿脉",
};

type EntityRenderPose = {
  x: number;
  z: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  startedAt: number;
  durationMs: number;
  lastFrameAt: number;
  waypoints: Vec2[];
  speedCellsPerMs: number;
  bodyHeading: number;
  targetBodyHeading: number;
  turretHeading: number;
  targetTurretHeading: number;
  bodyTurnBlend: number;
  turretTurnBlend: number;
  turnLeanScale: number;
  locomotionRhythm: number;
  cornerSlowdown: number;
  cornerLookaheadCells: number;
  hasMoveTarget: boolean;
  visualTimeMs: number;
  visualTravelDistance: number;
  visualTurnIntensity: number;
  visualVelocityCellsPerMs: number;
  visualMovementBlend: number;
  visualVelocityHeading?: number;
  visualHeadingSlip: number;
  stopSettleMs: number;
  wasMoving: boolean;
  weaponRecoil: number;
  lastWeaponFireKey?: string;
  hitReact: number;
  underFireMs: number;
  lastHitEventKey?: string;
  activity: VisualActivity;
};

type EntityObjectRecord = {
  object: THREE.Group;
  renderKey: string;
};

type InfantryGaitRole = "body" | "pack" | "weapon" | "assetRoot";

type InfantryGaitCue = {
  role: InfantryGaitRole;
  index: number;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  phaseOffset: number;
  strideScale: number;
};

type InfantryFootfallCue = {
  index: number;
  side: -1 | 1;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
  phaseOffset: number;
  strideScale: number;
};

type VisualActivity = "idle" | "moving" | "attacking" | "harvesting" | "unloading";

type VehicleMotionRole = "assetRoot" | "hull" | "trackPad" | "trackRail" | "hoverPulse" | "frontCue";

type VehicleMotionCue = {
  role: VehicleMotionRole;
  index: number;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
  phaseOffset: number;
  strideScale: number;
  travelSpan: number;
  side: -1 | 0 | 1;
};

type CombatMotionRole = "weapon" | "turret" | "hull";

type CombatMotionCue = {
  role: CombatMotionRole;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  recoilScale: number;
  liftScale: number;
};

type HarvesterWorkRole = "intakePulse" | "cargoGlow";

type HitReactCue = {
  baseScale: THREE.Vector3;
};

type HarvesterWorkCue = {
  role: HarvesterWorkRole;
  index: number;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
  phaseOffset: number;
};

export function ThreeBattlefield({ map, snapshot, selectedIds, blueprint, guidanceFocus, feedback, onWorldClick, onBoxSelect, onRenderError }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const latestSnapshot = useRef(snapshot);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [dragBox, setDragBox] = useState<null | { x: number; y: number; w: number; h: number }>(null);
  const [hoverCell, setHoverCell] = useState<Vec2 | null>(null);
  const [hoverEntityId, setHoverEntityId] = useState<EntityId | null>(null);
  const [assetRevision, setAssetRevision] = useState(0);

  latestSnapshot.current = snapshot;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const runtime = createRuntime(mount, map.starts[snapshot.playerId], () => setAssetRevision((revision) => revision + 1));
    runtimeRef.current = runtime;
    buildTerrain(runtime, map);
    renderTerrainProps(runtime, map);
    void runtime.assetLibrary.loadManifest();
    let renderFailed = false;
    const failRender = (error: unknown) => {
      if (renderFailed) return;
      renderFailed = true;
      runtime.renderer.setAnimationLoop(null);
      onRenderError?.(error);
    };
    const animate = () => {
      if (renderFailed) return;
      try {
        animateEntityPoses(runtime, performance.now());
        runtime.renderer.render(runtime.scene, runtime.camera);
      } catch (error) {
        failRender(error);
      }
    };
    runtime.renderer.setAnimationLoop(animate);

    const resize = () => resizeRuntime(runtime, mount);
    const contextLost = (event: Event) => {
      event.preventDefault();
      failRender("浏览器 WebGL 上下文丢失");
    };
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
    runtime.renderer.domElement.addEventListener("webglcontextlost", contextLost);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", keydown);
      runtime.renderer.domElement.removeEventListener("webglcontextlost", contextLost);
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
  }, [map, onRenderError, snapshot.playerId]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    renderTerrainProps(runtime, map);
  }, [assetRevision, map]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    renderEntities(runtime, map, snapshot, selectedIds);
    renderSelectionOverlays(runtime, map, snapshot, selectedIds, guidanceFocus, hoverEntityId);
    renderCombatEffects(runtime, map, snapshot, feedback);
    renderFog(runtime, snapshot);
  }, [assetRevision, feedback, guidanceFocus, hoverEntityId, map, snapshot, selectedIds]);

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
      data-testid="battlefield"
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
        if (runtime) {
          const hit = pick(runtime, event.clientX, event.clientY, latestSnapshot.current);
          setHoverCell(hit.position);
          setHoverEntityId(hit.entity && (hit.entity.kind === "building" || hit.entity.kind === "construction") ? hit.entity.id : null);
        }
        if (!dragStart.current) return;
        const x = Math.min(dragStart.current.x, event.clientX);
        const y = Math.min(dragStart.current.y, event.clientY);
        const w = Math.abs(dragStart.current.x - event.clientX);
        const h = Math.abs(dragStart.current.y - event.clientY);
        setDragBox(w > 4 || h > 4 ? { x, y, w, h } : null);
      }}
      onPointerLeave={() => {
        setHoverCell(null);
        setHoverEntityId(null);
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

function createRuntime(mount: HTMLDivElement, cameraTarget: Vec2, onAssetLibraryChange: () => void): Runtime {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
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
    entityRenderPoses: new Map(),
    entityObjects: new Map(),
    cameraTarget: { ...cameraTarget },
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
  const cx = Math.round(x);
  const cz = Math.round(z);
  if (cx < 0 || cz < 0 || cx >= map.size || cz >= map.size) return 0;
  return map.cells[cz * map.size + cx].height * 0.16;
}

function buildTerrain(runtime: Runtime, map: GameMap) {
  const geometry = new THREE.BoxGeometry(CELL, 0.08, CELL);
  const materials = {
    open: new THREE.MeshStandardMaterial({ color: 0x6f776b, roughness: 0.9 }),
    rock: new THREE.MeshStandardMaterial({ color: 0x4d5652, roughness: 0.95 }),
    plateau: new THREE.MeshStandardMaterial({ color: 0x7f8c7d, roughness: 0.82 }),
    cliff: new THREE.MeshStandardMaterial({ color: 0x242b2d, roughness: 1 }),
    tide: new THREE.MeshStandardMaterial({ color: 0x285d68, emissive: 0x0c242b, roughness: 0.42, metalness: 0.12 }),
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
  if (USE_GRAYBOX_VISUALS) return;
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

function renderEntities(runtime: Runtime, map: GameMap, snapshot: PlayerViewSnapshot, selectedIds: EntityId[]) {
  const now = performance.now();
  const liveIds = new Set<EntityId>();
  for (const entity of snapshot.entities) {
    liveIds.add(entity.id);
    const pose = updateEntityRenderPose(runtime, map, snapshot, entity, now);
    const selected = selectedIds.includes(entity.id);
    const renderKey = entityObjectRenderKey(runtime, entity, selected);
    let record = runtime.entityObjects.get(entity.id);
    if (!record || record.renderKey !== renderKey) {
      if (record) {
        runtime.entities.remove(record.object);
        disposeObject(record.object);
      }
      const object = makeEntityObject(entity, selected, runtime.assetLibrary);
      object.userData.entityId = entity.id;
      object.traverse((child) => {
        child.userData.entityId = entity.id;
      });
      runtime.entities.add(object);
      record = { object, renderKey };
      runtime.entityObjects.set(entity.id, record);
    }
    const object = record.object;
    object.position.set(pose.x, 0.18, pose.z);
    object.rotation.y = pose.bodyHeading;
    applyTurretHeading(object, pose);
  }
  for (const id of runtime.entityRenderPoses.keys()) {
    if (!liveIds.has(id)) runtime.entityRenderPoses.delete(id);
  }
  for (const [id, record] of runtime.entityObjects) {
    if (liveIds.has(id)) continue;
    runtime.entities.remove(record.object);
    disposeObject(record.object);
    runtime.entityObjects.delete(id);
  }
}

function entityObjectRenderKey(runtime: Runtime, entity: Entity, selected: boolean) {
  const hpBucket = Math.ceil((entity.hp / Math.max(1, entity.defId === "silt_vein" ? entity.hp : definitions[entity.defId].hp)) * 20);
  return [
    entity.defId,
    entity.kind,
    entity.playerId,
    entity.completed ? "done" : "build",
    selected ? "selected" : "plain",
    Math.max(0, Math.min(20, hpBucket)),
    runtimeAssetStatusForEntity(runtime, entity),
  ].join("|");
}

function runtimeAssetStatusForEntity(runtime: Runtime, entity: Entity) {
  if (USE_GRAYBOX_VISUALS) return "graybox";
  if (entity.kind === "resource") return runtime.assetLibrary.peek("terrain_silt_vein").status;
  if (isUnitVisualSpecId(entity.defId)) return runtime.assetLibrary.peek(unitVisualSpecFor(entity.defId).assetId).status;
  if (isBuildingCatalogId(entity.defId)) return runtime.assetLibrary.peek(buildingVisualSpecFor(entity.defId).assetId).status;
  return "procedural";
}

function animateEntityPoses(runtime: Runtime, now: number) {
  for (const object of runtime.entities.children) {
    const id = object.userData.entityId;
    if (typeof id !== "number") continue;
    const pose = runtime.entityRenderPoses.get(id);
    if (!pose) continue;
    advanceVisualPose(pose, now);
    const previousBodyHeading = pose.bodyHeading;
    pose.bodyHeading = lerpAngle(pose.bodyHeading, pose.targetBodyHeading, pose.bodyTurnBlend);
    const turnDelta = angleDeltaSigned(pose.bodyHeading, previousBodyHeading);
    pose.visualTurnIntensity = lerp(pose.visualTurnIntensity, Math.max(-1, Math.min(1, turnDelta * pose.turnLeanScale)), 0.34);
    pose.turretHeading = lerpAngle(pose.turretHeading, pose.targetTurretHeading, pose.turretTurnBlend);
    pose.visualHeadingSlip = visualHeadingSlip(pose.bodyHeading, pose.visualVelocityHeading, pose.visualMovementBlend);
    object.position.x = pose.x;
    object.position.y = 0.18;
    object.position.z = pose.z;
    object.rotation.x = 0;
    object.rotation.y = pose.bodyHeading;
    object.rotation.z = 0;
    object.scale.set(1, 1, 1);
    applyRootLocomotion(object, pose);
    applyRootHitReaction(object, pose, id);
    applyTurretHeading(object, pose);
  }
}

function advanceVisualPose(pose: EntityRenderPose, now: number) {
  const deltaMs = Math.min(80, Math.max(0, now - pose.lastFrameAt));
  pose.lastFrameAt = now;
  pose.visualTimeMs += deltaMs;
  pose.weaponRecoil = Math.max(0, pose.weaponRecoil - deltaMs / 220);
  pose.hitReact = Math.max(0, pose.hitReact - deltaMs / 260);
  pose.underFireMs = Math.max(0, pose.underFireMs - deltaMs);
  pose.stopSettleMs = Math.max(0, pose.stopSettleMs - deltaMs);
  const beforeX = pose.x;
  const beforeZ = pose.z;

  if (pose.waypoints.length > 0) {
    const steeringPoint = visualSteeringPoint(pose);
    if (steeringPoint) {
      const steerDx = steeringPoint.x - pose.x;
      const steerDz = steeringPoint.z - pose.z;
      if (Math.hypot(steerDx, steerDz) > 0.01) pose.targetBodyHeading = Math.atan2(-steerDx, -steerDz);
    }
  }

  // Position follows the latest authoritative movement segment. Waypoints
  // are only a steering hint; allowing them to advance the body independently
  // is what caused long paths to get ahead of the simulation and then snap.
  const progress = Math.min(1, Math.max(0, (now - pose.startedAt) / Math.max(1, pose.durationMs)));
  pose.x = lerp(pose.fromX, pose.toX, progress);
  pose.z = lerp(pose.fromZ, pose.toZ, progress);

  const frameTravel = Math.hypot(pose.x - beforeX, pose.z - beforeZ);
  pose.visualTravelDistance += frameTravel;
  const visualSpeed = deltaMs > 0 ? frameTravel / deltaMs : 0;
  pose.visualVelocityCellsPerMs = lerp(pose.visualVelocityCellsPerMs, visualSpeed, visualSpeed > pose.visualVelocityCellsPerMs ? 0.5 : 0.22);
  pose.visualMovementBlend = smoothVisualMovementBlend(pose.visualVelocityCellsPerMs, pose.visualMovementBlend, pose.hasMoveTarget);
  if (frameTravel > 0.002) pose.visualVelocityHeading = Math.atan2(-(pose.x - beforeX), -(pose.z - beforeZ));
}

function updateEntityRenderPose(runtime: Runtime, map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity, now: number) {
  const existing = runtime.entityRenderPoses.get(entity.id);
  const fallbackBodyHeading = existing?.bodyHeading ?? 0;
  const targetBodyHeading = desiredBodyHeading(snapshot, entity, fallbackBodyHeading);
  const targetTurretHeading = desiredTurretHeading(snapshot, entity, targetBodyHeading);
  const formationHeading = desiredFormationBodyHeading(snapshot, entity);
  const motionProfile = unitVisualMotionProfile(entity);
  const weaponFireKey = latestWeaponFireKey(snapshot, entity);
  const hitEventKey = latestHitEventKey(snapshot, entity);
  const activity = visualActivityFor(entity);
  if (!existing) {
    const target = visualTargetFor(entity);
    const pose = {
      x: entity.x,
      z: entity.z,
      fromX: entity.x,
      fromZ: entity.z,
      toX: target.x,
      toZ: target.z,
      startedAt: now,
      durationMs: visualMoveDurationMs(entity),
      lastFrameAt: now,
      waypoints: visualWaypointsFor(map, entity),
      speedCellsPerMs: visualSpeedCellsPerMs(entity),
      bodyHeading: visualBlendHeading(targetBodyHeading, formationHeading, entity.kind === "unit" ? 0.24 : 0),
      targetBodyHeading: visualBlendHeading(targetBodyHeading, formationHeading, entity.kind === "unit" ? 0.24 : 0),
      turretHeading: targetTurretHeading,
      targetTurretHeading,
      bodyTurnBlend: motionProfile.bodyTurnBlend,
      turretTurnBlend: motionProfile.turretTurnBlend,
      turnLeanScale: motionProfile.turnLeanScale,
      locomotionRhythm: motionProfile.locomotionRhythm,
      cornerSlowdown: motionProfile.cornerSlowdown,
      cornerLookaheadCells: motionProfile.cornerLookaheadCells,
      hasMoveTarget: hasVisualMoveTarget(entity),
      visualTimeMs: 0,
      visualTravelDistance: 0,
      visualTurnIntensity: 0,
      visualVelocityCellsPerMs: 0,
      visualMovementBlend: 0,
      visualVelocityHeading: undefined,
      visualHeadingSlip: 0,
      stopSettleMs: 0,
      wasMoving: hasVisualMoveTarget(entity),
      weaponRecoil: weaponFireKey ? 1 : 0,
      lastWeaponFireKey: weaponFireKey,
      hitReact: hitEventKey ? 1 : 0,
      underFireMs: hitEventKey ? 360 : 0,
      lastHitEventKey: hitEventKey,
      activity,
    };
    runtime.entityRenderPoses.set(entity.id, pose);
    return pose;
  }

  const target = visualTargetFor(entity);
  const moved = existing.toX !== target.x || existing.toZ !== target.z;
  if (moved) {
    const current = samplePose(existing, now);
    existing.x = current.x;
    existing.z = current.z;
    existing.fromX = current.x;
    existing.fromZ = current.z;
    existing.toX = target.x;
    existing.toZ = target.z;
    existing.startedAt = now;
    existing.durationMs = visualMoveDurationMs(entity);
  }
  existing.speedCellsPerMs = visualSpeedCellsPerMs(entity);
  existing.bodyTurnBlend = motionProfile.bodyTurnBlend;
  existing.turretTurnBlend = motionProfile.turretTurnBlend;
  existing.turnLeanScale = motionProfile.turnLeanScale;
  existing.locomotionRhythm = motionProfile.locomotionRhythm;
  existing.cornerSlowdown = motionProfile.cornerSlowdown;
  existing.cornerLookaheadCells = motionProfile.cornerLookaheadCells;
  syncVisualWaypoints(existing, map, entity);
  correctVisualDrift(existing, entity, now);
  existing.targetBodyHeading = desiredRenderPoseBodyHeading(existing, targetBodyHeading, formationHeading, entity);
  existing.targetTurretHeading = targetTurretHeading;
  const hasMoveTarget = hasVisualMoveTarget(entity);
  if (existing.wasMoving && !hasMoveTarget) existing.stopSettleMs = Math.max(existing.stopSettleMs, 180);
  existing.hasMoveTarget = hasMoveTarget;
  existing.wasMoving = hasMoveTarget;
  if (weaponFireKey && weaponFireKey !== existing.lastWeaponFireKey) {
    existing.weaponRecoil = 1;
    existing.lastWeaponFireKey = weaponFireKey;
  }
  if (hitEventKey && hitEventKey !== existing.lastHitEventKey) {
    existing.hitReact = 1;
    existing.underFireMs = Math.max(existing.underFireMs, 360);
    existing.lastHitEventKey = hitEventKey;
  }
  existing.activity = activity;
  return existing;
}

function latestWeaponFireKey(snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.kind !== "unit" && entity.kind !== "building") return undefined;
  const event = [...snapshot.recentEvents].reverse().find((item) => item.kind === "weaponFire" && item.sourceId === entity.id);
  if (!event || snapshot.tick - event.tick > COMBAT_EFFECT_TICKS) return undefined;
  return `${event.tick}:${event.ordinal}`;
}

function latestHitEventKey(snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.kind !== "unit" && entity.kind !== "building" && entity.kind !== "construction") return undefined;
  const event = [...snapshot.recentEvents]
    .reverse()
    .find((item) => (item.kind === "weaponFire" || item.kind === "damage") && item.targetId === entity.id);
  if (!event || snapshot.tick - event.tick > COMBAT_EFFECT_TICKS) return undefined;
  return `${event.tick}:${event.ordinal}`;
}

function visualActivityFor(entity: Entity): VisualActivity {
  if (entity.kind !== "unit") return "idle";
  if (entity.order.kind === "gather" && entity.order.phase === "harvesting") return "harvesting";
  if (entity.order.kind === "gather" && entity.order.phase === "unloading") return "unloading";
  if (entity.order.kind === "attack") return "attacking";
  if (entity.movement || entity.order.kind === "move" || entity.order.kind === "attackMove") return "moving";
  return "idle";
}

function samplePose(pose: EntityRenderPose, now: number) {
  if (pose.waypoints.length > 0) {
    return { x: pose.x, z: pose.z };
  }
  const eased = Math.min(1, Math.max(0, (now - pose.startedAt) / Math.max(1, pose.durationMs)));
  return {
    x: lerp(pose.fromX, pose.toX, eased),
    z: lerp(pose.fromZ, pose.toZ, eased),
  };
}

function desiredBodyHeading(snapshot: PlayerViewSnapshot, entity: Entity, fallback: number) {
  if (entity.kind !== "unit") return fallback;
  const point = desiredBodyFacingPoint(snapshot, entity);
  if (!point && typeof entity.bodyHeading === "number") return entity.bodyHeading;
  if (!point) return fallback;
  const dx = point.x - entity.x;
  const dz = point.z - entity.z;
  if (Math.hypot(dx, dz) < 0.05) return typeof entity.bodyHeading === "number" ? entity.bodyHeading : fallback;
  return Math.atan2(-dx, -dz);
}

function desiredRenderPoseBodyHeading(pose: EntityRenderPose, fallback: number, formationHeading: number | undefined, entity: Entity) {
  const point = visualSteeringPoint(pose);
  if (!point) return visualBlendHeading(fallback, formationHeading, 0.18);
  const dx = point.x - pose.x;
  const dz = point.z - pose.z;
  if (Math.hypot(dx, dz) < 0.05) return visualBlendHeading(fallback, formationHeading, 0.18);
  const localHeading = Math.atan2(-dx, -dz);
  return visualBlendHeading(localHeading, formationHeading, formationHeadingStrength(entity, pose.visualMovementBlend));
}

function desiredTurretHeading(snapshot: PlayerViewSnapshot, entity: Entity, fallback: number) {
  if (typeof entity.turretHeading === "number") return entity.turretHeading;
  if (entity.kind !== "unit" || !hasIndependentVisualTurret(entity)) return fallback;
  const point = desiredWeaponFacingPoint(snapshot, entity);
  if (!point) return fallback;
  const dx = point.x - entity.x;
  const dz = point.z - entity.z;
  if (Math.hypot(dx, dz) < 0.05) return fallback;
  return Math.atan2(-dx, -dz);
}

function desiredBodyFacingPoint(snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.movement) return entity.movement.to;
  const order = entity.order;
  if (order.kind === "move" || order.kind === "attackMove") {
    const next = order.path[order.cursor];
    const afterNext = order.path[order.cursor + 1];
    if (next && Math.hypot(next.x - entity.x, next.z - entity.z) > 0.2) return next;
    return afterNext ?? order.target;
  }
  if (!hasIndependentVisualTurret(entity)) return desiredWeaponFacingPoint(snapshot, entity);
  return undefined;
}

function desiredFormationBodyHeading(snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.kind !== "unit") return undefined;
  const order = entity.order;
  if (order.kind !== "move" && order.kind !== "attackMove") return undefined;
  const members = snapshot.entities
    .filter((candidate) => isFormationHeadingPeer(entity, order.kind, order.target, candidate))
    .map((candidate) => {
      const candidateOrder = candidate.order;
      return {
        x: candidate.x,
        z: candidate.z,
        target: candidateOrder.kind === "move" || candidateOrder.kind === "attackMove" ? candidateOrder.target : order.target,
      };
    });
  return visualFormationHeading(members);
}

function isFormationHeadingPeer(entity: Entity, kind: "move" | "attackMove", target: Vec2, candidate: Entity) {
  if (candidate.kind !== "unit" || candidate.playerId !== entity.playerId || candidate.defId === "silt_vein") return false;
  if (candidate.order.kind !== kind) return false;
  if (Math.hypot(candidate.x - entity.x, candidate.z - entity.z) > 13) return false;
  return Math.hypot(candidate.order.target.x - target.x, candidate.order.target.z - target.z) <= 8;
}

function formationHeadingStrength(entity: Entity, movementBlend: number) {
  if (entity.kind !== "unit" || movementBlend < 0.08) return 0;
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  if (!def) return 0.2;
  const weight = def.armor === "personnel" ? 0.2 : def.footprint >= 2 ? 0.42 : 0.32;
  return Math.min(0.48, weight * Math.max(0.35, movementBlend));
}

function desiredWeaponFacingPoint(snapshot: PlayerViewSnapshot, entity: Entity) {
  const order = entity.order;
  if (order.kind === "move" || order.kind === "attackMove") return order.path[order.cursor] ?? order.target;
  if (order.kind === "attack" || order.kind === "gather") {
    const target = snapshot.entities.find((item) => item.id === order.targetId);
    if (target) return { x: target.x, z: target.z };
  }
  return undefined;
}

function visualMoveDurationMs(entity: Entity) {
  if (entity.kind !== "unit" || entity.defId === "silt_vein") return MIN_VISUAL_MOVE_MS;
  if (!entity.movement) return MIN_VISUAL_MOVE_MS;
  // The snapshot carries the current position, not a promise to render the
  // whole next cell. Interpolate one fixed simulation interval at a time so
  // long paths cannot outrun or rewind against the authoritative state.
  return VISUAL_SNAPSHOT_MS;
}

function visualSpeedCellsPerMs(entity: Entity) {
  if (entity.kind !== "unit" || !entity.movement) return 1 / visualMoveDurationMs(entity);
  const distance = Math.max(0.001, Math.hypot(entity.movement.to.x - entity.movement.from.x, entity.movement.to.z - entity.movement.from.z));
  return distance / Math.max(MIN_VISUAL_MOVE_MS, entity.movement.durationTicks * (1000 / TICKS_PER_SECOND));
}

function entityFootprintForVisual(entity: Entity) {
  if (entity.kind !== "unit" || entity.defId === "silt_vein") return 1;
  return Math.max(1, Math.floor(definitions[entity.defId].footprint));
}

function visualTargetFor(entity: Entity): Vec2 {
  if (entity.kind === "unit" && entity.movement) {
    const progress = Math.max(0, Math.min(1, entity.movement.progressMilli / 1000));
    return {
      x: lerp(entity.movement.from.x, entity.movement.to.x, progress),
      z: lerp(entity.movement.from.z, entity.movement.to.z, progress),
    };
  }
  return { x: entity.x, z: entity.z };
}

function hasVisualMoveTarget(entity: Entity) {
  return Boolean(entity.kind === "unit" && entity.movement);
}

function visualWaypointsFor(map: GameMap, entity: Entity) {
  if (entity.kind !== "unit" || !entity.movement) return [];
  const points: Vec2[] = [{ x: entity.movement.to.x, z: entity.movement.to.z }];
  const order = entity.order;
  if (order.kind === "move" || order.kind === "attackMove") {
    const nextPathIndex = entity.movement.mode === "path" ? order.cursor + 1 : order.cursor;
    for (const point of order.path.slice(nextPathIndex, nextPathIndex + VISUAL_PATH_LOOKAHEAD_CELLS)) {
      points.push({ x: point.x, z: point.z });
    }
  }
  const start = { x: entity.x, z: entity.z };
  const anchors = smoothVisibleWaypoints(map, start, simplifyVisualWaypoints(dedupeConsecutiveWaypoints(points), entity));
  const footprint = entityFootprintForVisual(entity);
  return roundedVisualWaypoints(start, anchors, {
    radius: footprint >= 2 ? 0.44 : 0.28,
    samplesPerCorner: footprint >= 2 ? 3 : 2,
    canRoundSegment: (from, to) => hasVisualLineOfSight(map, from, to),
  }).slice(0, VISUAL_PATH_LOOKAHEAD_CELLS + 4);
}

function syncVisualWaypoints(pose: EntityRenderPose, map: GameMap, entity: Entity) {
  const next = visualWaypointsFor(map, entity);
  if (next.length === 0) {
    pose.waypoints = [];
    return;
  }
  const currentSignature = waypointSignature(pose.waypoints);
  const nextSignature = waypointSignature(next);
  if (currentSignature !== nextSignature) pose.waypoints = prunePassedWaypoints(next, pose);
}

function correctVisualDrift(pose: EntityRenderPose, entity: Entity, now: number) {
  const drift = Math.hypot(pose.x - entity.x, pose.z - entity.z);
  if (drift <= 2.25) return;
  pose.fromX = pose.x;
  pose.fromZ = pose.z;
  pose.toX = entity.x;
  pose.toZ = entity.z;
  pose.startedAt = now;
  pose.durationMs = MIN_VISUAL_MOVE_MS * 1.5;
  pose.waypoints = [];
}

function cloneWaypoints(points: Vec2[]) {
  return points.map((point) => ({ x: point.x, z: point.z }));
}

function dedupeConsecutiveWaypoints(points: Vec2[]) {
  const result: Vec2[] = [];
  for (const point of points) {
    const previous = result.at(-1);
    if (previous && Math.round(previous.x) === Math.round(point.x) && Math.round(previous.z) === Math.round(point.z)) continue;
    result.push(point);
  }
  return result;
}

function waypointSignature(points: Vec2[]) {
  return points.map((point) => `${Math.round(point.x * 100) / 100},${Math.round(point.z * 100) / 100}`).join(";");
}

function prunePassedWaypoints(points: Vec2[], pose: EntityRenderPose) {
  const result = cloneWaypoints(points);
  while (result.length > 1 && Math.hypot(result[0].x - pose.x, result[0].z - pose.z) < 0.18) result.shift();
  return result;
}

function simplifyVisualWaypoints(points: Vec2[], entity: Entity) {
  if (points.length <= 2) return points;
  const simplified: Vec2[] = [];
  let previous = { x: Math.round(entity.x), z: Math.round(entity.z) };
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    if (!next) {
      simplified.push(current);
      break;
    }
    const dxA = Math.sign(current.x - previous.x);
    const dzA = Math.sign(current.z - previous.z);
    const dxB = Math.sign(next.x - current.x);
    const dzB = Math.sign(next.z - current.z);
    if (dxA !== dxB || dzA !== dzB) simplified.push(current);
    previous = current;
  }
  return simplified;
}

function smoothVisibleWaypoints(map: GameMap, start: Vec2, points: Vec2[]) {
  if (points.length <= 1) return points;
  const anchors: Vec2[] = [];
  let cursor = { x: start.x, z: start.z };
  let index = 0;
  while (index < points.length) {
    let bestIndex = index;
    for (let candidate = Math.min(points.length - 1, index + 4); candidate > index; candidate -= 1) {
      if (hasVisualLineOfSight(map, cursor, points[candidate])) {
        bestIndex = candidate;
        break;
      }
    }
    anchors.push(points[bestIndex]);
    cursor = points[bestIndex];
    index = bestIndex + 1;
  }
  return anchors;
}

function hasVisualLineOfSight(map: GameMap, from: Vec2, to: Vec2) {
  const cells = sampledLineCells(from, to);
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index];
    if (!isPassableVisualCell(map, cell.x, cell.z)) return false;
    const previous = cells[index - 1];
    if (!previous) continue;
    const dx = cell.x - previous.x;
    const dz = cell.z - previous.z;
    if (Math.abs(dx) > 1 || Math.abs(dz) > 1) return false;
    if (dx !== 0 && dz !== 0 && (!isPassableVisualCell(map, previous.x + dx, previous.z) || !isPassableVisualCell(map, previous.x, previous.z + dz))) return false;
  }
  return true;
}

function sampledLineCells(from: Vec2, to: Vec2) {
  const start = { x: Math.round(from.x), z: Math.round(from.z) };
  const end = { x: Math.round(to.x), z: Math.round(to.z) };
  const steps = Math.max(Math.abs(end.x - start.x), Math.abs(end.z - start.z));
  const cells: Vec2[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const t = steps === 0 ? 1 : step / steps;
    const cell = {
      x: Math.round(lerp(start.x, end.x, t)),
      z: Math.round(lerp(start.z, end.z, t)),
    };
    const previous = cells.at(-1);
    if (!previous || previous.x !== cell.x || previous.z !== cell.z) cells.push(cell);
  }
  return cells;
}

function isPassableVisualCell(map: GameMap, x: number, z: number) {
  return x >= 0 && z >= 0 && x < map.size && z < map.size && map.cells[z * map.size + x].passable;
}

function lerp(from: number, to: number, t: number) {
  return from + (to - from) * t;
}

function lerpAngle(from: number, to: number, amount: number) {
  return from + angleDeltaSigned(to, from) * amount;
}

function angleDeltaSigned(to: number, from: number) {
  let delta = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function applyTurretHeading(object: THREE.Object3D, pose: EntityRenderPose) {
  const localHeading = pose.turretHeading - pose.bodyHeading;
  object.traverse((child) => {
    if (child.userData.aimsAtTarget) child.rotation.y = localHeading;
    if (child.userData.infantryGait) applyInfantryGait(child, pose);
    if (child.userData.infantryFootfall) applyInfantryFootfall(child, pose);
    if (child.userData.vehicleMotion) applyVehicleMotion(child, pose);
    if (child.userData.combatMotion) applyCombatMotion(child, pose);
    if (child.userData.harvesterWork) applyHarvesterWork(child, pose);
    if (child.userData.hitReactCue) applyHitReactCue(child, pose);
    if (child.userData.motionCue) applyMotionCue(child, pose);
  });
}

function applyRootHitReaction(object: THREE.Object3D, pose: EntityRenderPose, entityId: EntityId) {
  const hit = easeOutBack(pose.hitReact);
  const pressure = pose.underFireMs > 0 ? Math.min(1, pose.underFireMs / 360) : 0;
  if (hit <= 0 && pressure <= 0) return;

  const phase = pose.visualTimeMs * 0.038 + entityId * 1.73;
  const shove = hit * 0.045;
  const pressureShake = Math.sin(phase) * pressure * 0.006;
  object.position.y += hit * 0.035 - pressure * 0.008;
  object.rotation.x += Math.sin(entityId * 2.1) * shove;
  object.rotation.z += Math.cos(entityId * 1.4) * shove + pressureShake;
  object.scale.set(1 + hit * 0.018, 1 - hit * 0.022, 1 + hit * 0.018);
}

function applyRootLocomotion(object: THREE.Object3D, pose: EntityRenderPose) {
  const moving = isVisualPoseMoving(pose);
  const settleBlend = pose.stopSettleMs > 0 ? Math.sin((pose.stopSettleMs / 180) * Math.PI) : 0;
  const movementBlend = moving ? visualLocomotionBlend(pose) : settleBlend * 0.35;
  if (movementBlend <= 0) return;

  const stridePhase = pose.visualTravelDistance * Math.PI * 2 * pose.locomotionRhythm;
  const bob = Math.sin(stridePhase);
  const weight = Math.cos(stridePhase * 0.5);
  object.position.y += Math.max(0, bob) * 0.012 * movementBlend - settleBlend * 0.02;
  object.rotation.x += weight * 0.008 * movementBlend + settleBlend * 0.012;
  object.rotation.z += (pose.visualTurnIntensity * 0.028 + pose.visualHeadingSlip * 0.045) * movementBlend;
}

function applyHitReactCue(object: THREE.Object3D, pose: EntityRenderPose) {
  const cue = object.userData.hitReactCue as HitReactCue;
  const hit = easeOutBack(pose.hitReact);
  const pressure = pose.underFireMs > 0 ? Math.min(1, pose.underFireMs / 360) : 0;
  const visible = hit > 0.01 || pressure > 0.08;
  object.visible = visible;
  object.scale.copy(cue.baseScale);
  if (!visible) {
    setObjectOpacity(object, 0);
    return;
  }

  const pulse = Math.sin(pose.visualTimeMs * 0.024) * 0.5 + 0.5;
  const scale = 1 + hit * 0.28 + pressure * 0.08 * pulse;
  object.scale.multiplyScalar(scale);
  setObjectOpacity(object, Math.min(0.72, hit * 0.54 + pressure * 0.16));
}

function isVisualPoseMoving(pose: EntityRenderPose) {
  return pose.visualMovementBlend > 0.04 || (pose.hasMoveTarget && (pose.waypoints.length > 0 || Math.hypot(pose.toX - pose.x, pose.toZ - pose.z) > 0.04));
}

function visualLocomotionBlend(pose: EntityRenderPose) {
  return Math.max(0, Math.min(1, pose.visualMovementBlend));
}

function applyMotionCue(object: THREE.Object3D, pose: EntityRenderPose) {
  const moving = isVisualPoseMoving(pose);
  object.visible = moving;
  const mesh = object as THREE.Mesh;
  const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
  const opacity = moving ? Math.min(0.5, 0.12 + visualLocomotionBlend(pose) * 0.4) : 0;
  for (const item of Array.isArray(material) ? material : material ? [material] : []) {
    if ("opacity" in item) item.opacity = opacity;
  }
}

function applyInfantryGait(object: THREE.Object3D, pose: EntityRenderPose) {
  const cue = object.userData.infantryGait as InfantryGaitCue;
  const moving = isVisualPoseMoving(pose);
  const standingAttack = pose.activity === "attacking" && !moving;
  const movementBlend = moving ? visualLocomotionBlend(pose) : 0;
  const attackBlend = standingAttack ? Math.max(0.42, pose.weaponRecoil) : 0;
  const idleBlend = Math.max(0, 1 - Math.max(movementBlend, attackBlend));
  const idleBreath = Math.sin(pose.visualTimeMs * 0.002 + cue.phaseOffset) * idleBlend;
  const phase = pose.visualTravelDistance * Math.PI * 2 * cue.strideScale * pose.locomotionRhythm + cue.phaseOffset;
  const stride = Math.sin(phase);
  const counterStride = Math.cos(phase);
  const stepLift = Math.max(0, Math.sin(phase * 2)) * movementBlend;
  const braceSide = cue.index % 2 === 0 ? -1 : 1;
  const attackSway = Math.sin(pose.visualTimeMs * 0.009 + cue.phaseOffset) * attackBlend;
  const attackCycle = standingAttack ? (Math.sin(pose.visualTimeMs * 0.014 + cue.phaseOffset) + 1) * 0.5 : 0;

  object.position.copy(cue.basePosition);
  object.rotation.copy(cue.baseRotation);

  if (cue.role === "assetRoot") {
    object.position.y += stepLift * 0.018 + idleBreath * 0.006;
    object.rotation.x += counterStride * 0.018 * movementBlend;
    object.rotation.z += stride * 0.02 * movementBlend;
    if (standingAttack) {
      object.position.y -= attackBlend * 0.012;
      object.position.z -= attackCycle * 0.025;
      object.position.z += pose.weaponRecoil * 0.04;
      object.rotation.x -= attackBlend * 0.025 + pose.weaponRecoil * 0.045;
      object.rotation.z += attackSway * 0.026;
    }
    return;
  }

  if (cue.role === "body") {
    object.position.x += counterStride * 0.018 * movementBlend;
    object.position.y += stepLift * 0.045 + idleBreath * 0.008;
    object.position.z += stride * 0.012 * movementBlend;
    object.rotation.x += counterStride * 0.052 * movementBlend;
    object.rotation.z += stride * 0.09 * movementBlend;
    if (standingAttack) {
      object.position.x += braceSide * 0.026 * attackBlend;
      object.position.y -= attackBlend * 0.035 + attackCycle * 0.018;
      object.position.z -= attackBlend * 0.04 + attackCycle * 0.028;
      object.position.z += pose.weaponRecoil * 0.055;
      object.rotation.x -= attackBlend * 0.11 + attackCycle * 0.045 + pose.weaponRecoil * 0.06;
      object.rotation.z += braceSide * 0.045 * attackBlend + attackSway * 0.032;
    }
    return;
  }

  if (cue.role === "pack") {
    object.position.y += stepLift * 0.028 + idleBreath * 0.006;
    object.position.z -= stride * 0.018 * movementBlend;
    object.rotation.x -= stride * 0.045 * movementBlend;
    object.rotation.z -= counterStride * 0.035 * movementBlend;
    if (standingAttack) {
      object.position.y -= attackBlend * 0.012 + attackCycle * 0.012;
      object.position.z += attackBlend * 0.018 + attackCycle * 0.026 + pose.weaponRecoil * 0.035;
      object.rotation.x += attackBlend * 0.035 + attackCycle * 0.026;
      object.rotation.z -= braceSide * 0.025 * attackBlend;
    }
    return;
  }

  object.position.x -= counterStride * 0.014 * movementBlend;
  object.position.y += stepLift * 0.026 + idleBreath * 0.004;
  object.rotation.x += stride * 0.06 * movementBlend;
  object.rotation.y += counterStride * 0.035 * movementBlend;
  if (standingAttack) {
    object.position.x += braceSide * 0.01 * attackBlend;
    object.position.y += attackBlend * 0.018 + attackCycle * 0.03;
    object.position.z -= attackBlend * 0.085 + attackCycle * 0.065;
    object.position.z += pose.weaponRecoil * 0.18 * cue.strideScale;
    object.rotation.x -= attackBlend * 0.08 + attackCycle * 0.06 + pose.weaponRecoil * 0.14;
    object.rotation.y += attackSway * 0.085;
  }
}

function applyInfantryFootfall(object: THREE.Object3D, pose: EntityRenderPose) {
  const cue = object.userData.infantryFootfall as InfantryFootfallCue;
  const moving = isVisualPoseMoving(pose);
  const movementBlend = moving ? visualLocomotionBlend(pose) : 0;
  const phase = pose.visualTravelDistance * pose.locomotionRhythm * cue.strideScale + cue.phaseOffset;
  const footfall = visualInfantryFootfall(phase, movementBlend, cue.side);

  object.visible = movementBlend > 0.04;
  object.position.copy(cue.basePosition);
  object.rotation.copy(cue.baseRotation);
  object.scale.copy(cue.baseScale);
  if (!object.visible) {
    setObjectOpacity(object, 0);
    return;
  }

  object.position.x += cue.side * 0.018 * movementBlend;
  object.position.y += footfall.lift;
  object.position.z += footfall.strideZ;
  object.rotation.x += cue.side * footfall.strideZ * 0.22;
  object.rotation.z += cue.side * movementBlend * 0.045;
  object.scale.x *= footfall.scale;
  object.scale.z *= 1.04 + movementBlend * 0.1;
  setObjectOpacity(object, footfall.opacity);
}

function applyVehicleMotion(object: THREE.Object3D, pose: EntityRenderPose) {
  const cue = object.userData.vehicleMotion as VehicleMotionCue;
  const moving = isVisualPoseMoving(pose);
  const settleBlend = pose.stopSettleMs > 0 ? Math.sin((pose.stopSettleMs / 180) * Math.PI) : 0;
  const movementBlend = moving ? visualLocomotionBlend(pose) : settleBlend * 0.28;
  const turnSignal = Math.max(-1, Math.min(1, pose.visualTurnIntensity + pose.visualHeadingSlip * 0.85));
  const turnSideBias = cue.side === 0 ? 0 : cue.side * turnSignal;
  const facingFrame = visualFacingFrame(pose.bodyHeading, 16);
  const facingLock = facingFrame.lockStrength * movementBlend;
  const strideScale =
    cue.role === "trackPad" || cue.role === "trackRail" ? cue.strideScale * Math.max(0.25, 1 + turnSideBias * 0.55) : cue.strideScale;
  const cycle = continuousLocomotionPhase(pose.visualTravelDistance, pose.locomotionRhythm, strideScale, cue.phaseOffset + turnSideBias * 0.18);
  const wave = Math.sin(cycle * Math.PI * 2);
  const counterWave = Math.cos(cycle * Math.PI * 2);

  object.visible = cue.role !== "trackPad" || movementBlend > 0.03;
  object.position.copy(cue.basePosition);
  object.rotation.copy(cue.baseRotation);
  object.scale.copy(cue.baseScale);

  if (cue.role === "assetRoot") {
    object.position.y += wave * 0.012 * movementBlend - settleBlend * 0.035;
    object.rotation.x += counterWave * 0.018 * movementBlend;
    object.rotation.z += (wave * 0.012 + turnSignal * 0.04) * movementBlend;
    return;
  }

  if (cue.role === "hull") {
    object.position.y += Math.max(0, wave) * 0.018 * movementBlend - settleBlend * 0.045;
    object.rotation.x += counterWave * 0.025 * movementBlend + settleBlend * 0.018;
    object.rotation.y += pose.visualHeadingSlip * 0.045 * movementBlend;
    object.rotation.z += (wave * 0.018 + turnSignal * 0.065) * movementBlend;
    return;
  }

  if (cue.role === "trackPad") {
    const tread = visualTrackTreadMotion(cycle, movementBlend, turnSideBias);
    object.position.z += tread.travel * cue.travelSpan;
    object.position.y += tread.lift;
    object.rotation.x += (cue.side * 0.08 + turnSideBias * 0.12) * movementBlend;
    object.scale.z *= tread.scaleZ;
    setObjectOpacity(object, tread.opacity);
    return;
  }

  if (cue.role === "trackRail") {
    object.position.y += Math.max(0, wave) * 0.006 * movementBlend - settleBlend * 0.012;
    setObjectOpacity(object, 0.28 + movementBlend * 0.32 + Math.abs(turnSideBias) * 0.08);
    return;
  }

  if (cue.role === "frontCue") {
    object.position.y += (Math.max(0, counterWave) * 0.025 + Math.abs(pose.visualTurnIntensity) * 0.018 + facingLock * 0.016) * movementBlend;
    object.position.z -= (0.025 + Math.max(0, wave) * 0.035 + facingLock * 0.018) * movementBlend;
    object.rotation.y += pose.visualHeadingSlip * 0.12 * movementBlend;
    object.rotation.z += turnSignal * 0.1 * movementBlend;
    object.scale.x += movementBlend * (0.04 + Math.abs(turnSignal) * 0.05 + facingLock * 0.04);
    object.scale.z += movementBlend * (0.06 + Math.max(0, wave) * 0.12 + facingLock * 0.08);
    setObjectOpacity(object, 0.58 + movementBlend * 0.34 + facingLock * 0.08);
    return;
  }

  object.position.y += (0.012 + Math.max(0, wave) * 0.025) * movementBlend - settleBlend * 0.018;
  object.scale.x += movementBlend * (0.06 + Math.max(0, counterWave) * 0.08);
  object.scale.z += movementBlend * (0.04 + Math.max(0, wave) * 0.1);
  object.rotation.z += turnSignal * 0.045 * movementBlend;
  setObjectOpacity(object, 0.12 + movementBlend * 0.35);
}

function applyCombatMotion(object: THREE.Object3D, pose: EntityRenderPose) {
  const cue = object.userData.combatMotion as CombatMotionCue;
  const recoil = easeOutBack(pose.weaponRecoil);
  const workBlend = pose.activity === "harvesting" || pose.activity === "unloading" ? 1 : 0;
  const workPhase = pose.visualTimeMs * (pose.activity === "harvesting" ? 0.018 : 0.012);
  const workWave = Math.sin(workPhase);
  const unloadWave = Math.max(0, Math.sin(workPhase * 1.6));

  object.position.copy(cue.basePosition);
  object.rotation.copy(cue.baseRotation);

  if (cue.role === "turret") {
    object.position.y += recoil * cue.liftScale * 0.035;
    object.rotation.x -= recoil * cue.recoilScale * 0.035;
    return;
  }

  if (cue.role === "hull") {
    object.position.y += recoil * cue.liftScale * 0.012;
    object.rotation.x += recoil * cue.recoilScale * 0.018;
    return;
  }

  object.position.z += recoil * cue.recoilScale * 0.2;
  object.position.y += recoil * cue.liftScale * 0.025;
  object.rotation.x -= recoil * cue.recoilScale * 0.08;

  if (workBlend > 0) {
    object.position.y += Math.max(0, workWave) * 0.04 * cue.liftScale;
    object.rotation.x += workWave * 0.22 * cue.recoilScale;
    object.rotation.z += Math.cos(workPhase * 0.7) * 0.08 * cue.recoilScale;
    if (pose.activity === "unloading") object.position.z += unloadWave * 0.12 * cue.recoilScale;
  }
}

function applyHarvesterWork(object: THREE.Object3D, pose: EntityRenderPose) {
  const cue = object.userData.harvesterWork as HarvesterWorkCue;
  const harvesting = pose.activity === "harvesting";
  const unloading = pose.activity === "unloading";
  const active = harvesting || unloading;
  object.visible = active;
  object.position.copy(cue.basePosition);
  object.rotation.copy(cue.baseRotation);
  object.scale.copy(cue.baseScale);
  if (!active) return;

  const phase = pose.visualTimeMs * (harvesting ? 0.011 : 0.015) + cue.phaseOffset;
  const pulse = (Math.sin(phase) + 1) * 0.5;
  if (cue.role === "intakePulse") {
    object.position.z -= pulse * 0.28;
    object.position.y += pulse * 0.05;
    object.scale.z += pulse * 0.7;
    object.scale.x += pulse * 0.18;
    setObjectOpacity(object, harvesting ? 0.26 + pulse * 0.42 : 0.12 + pulse * 0.16);
    return;
  }

  object.position.y += pulse * 0.045;
  object.scale.x += (harvesting ? 0.18 : -0.08) * pulse;
  object.scale.z += (unloading ? 0.32 : 0.12) * pulse;
  setObjectOpacity(object, harvesting ? 0.34 + pulse * 0.4 : 0.22 + pulse * 0.5);
}

function setObjectOpacity(object: THREE.Object3D, opacity: number) {
  const mesh = object as THREE.Mesh;
  const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  for (const item of Array.isArray(material) ? material : material ? [material] : []) {
    if ("opacity" in item) item.opacity = clampedOpacity;
  }
}

function easeOutBack(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return 1 - Math.pow(1 - t, 3);
}

function renderSelectionOverlays(
  runtime: Runtime,
  map: GameMap,
  snapshot: PlayerViewSnapshot,
  selectedIds: EntityId[],
  guidanceFocus: GuidanceFocus,
  hoverEntityId: EntityId | null,
) {
  disposeGroup(runtime.overlays);
  const guidanceEntities = snapshot.entities.filter((entity) => guidanceFocus.entityIds.includes(entity.id));
  for (const entity of guidanceEntities) {
    runtime.overlays.add(makeGuidanceOverlay(map, entity));
  }
  const hovered = hoverEntityId ? snapshot.entities.find((entity) => entity.id === hoverEntityId) : undefined;
  if (hovered && (hovered.kind === "building" || hovered.kind === "construction") && hovered.defId !== "silt_vein") {
    runtime.overlays.add(makeBuildingHoverHealthOverlay(map, hovered));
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
      const trafficOverlay = makeUnitTrafficQueueOverlay(map, snapshot, entity);
      if (trafficOverlay) runtime.overlays.add(trafficOverlay);
      const overlay = makeUnitCommandOverlay(map, snapshot, entity);
      if (overlay) runtime.overlays.add(overlay);
      const aimOverlay = makeUnitWeaponAimOverlay(map, snapshot, entity);
      if (aimOverlay) runtime.overlays.add(aimOverlay);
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

function makeBuildingHoverHealthOverlay(map: GameMap, entity: Entity) {
  const group = new THREE.Group();
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const maxHp = Math.max(1, def?.hp ?? entity.hp);
  const hpRatio = Math.max(0, Math.min(1, entity.hp / maxHp));
  const width = Math.max(2.4, (def?.footprint ?? 2) * 0.86);
  const y = terrainY(map, entity.x, entity.z) + hoverHealthBarHeight(entity) + 0.5;
  const color = hpRatio > 0.5 ? 0x7ee787 : hpRatio > 0.25 ? 0xf6d47b : 0xff6761;
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.18, 0.16, 0.22),
    new THREE.MeshBasicMaterial({ color: 0x050808, transparent: true, opacity: 0.84, depthWrite: false }),
  );
  const fill = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(0.08, width * hpRatio), 0.18, 0.24),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.96, depthWrite: false }),
  );
  const tickMaterial = new THREE.MeshBasicMaterial({ color: 0xdffbf7, transparent: true, opacity: 0.72, depthWrite: false });
  frame.position.set(entity.x, y, entity.z - width * 0.42);
  fill.position.set(entity.x - width * 0.5 + (width * hpRatio) * 0.5, y + 0.02, entity.z - width * 0.42);
  frame.renderOrder = 20;
  fill.renderOrder = 21;
  group.add(frame, fill);
  for (const offset of [-0.25, 0, 0.25]) {
    const tick = addBox(group, 0.035, 0.2, 0.27, entity.x + width * offset, y + 0.04, entity.z - width * 0.42, tickMaterial.clone());
    tick.renderOrder = 22;
  }
  group.userData.overlayLabel = `${def?.label ?? "建筑"} HP ${entity.hp}/${maxHp}`;
  return group;
}

function hoverHealthBarHeight(entity: Entity) {
  if (isBuildingCatalogId(entity.defId)) return buildingVisualSpecFor(entity.defId).approximateHeight;
  if (entity.defId !== "silt_vein") return Math.max(2.1, definitions[entity.defId].footprint * 0.65);
  return 2.2;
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
    runtime.effects.add(
      makeWeaponBeam(
        map,
        source,
        target,
        alpha,
        feedback.reducedFlash,
        combatImpactProfile(event.message, target),
        runtime.entityRenderPoses.get(source.id),
        runtime.entityRenderPoses.get(target.id),
      ),
    );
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

type CombatImpactProfile = ReturnType<typeof visualDamageEffect> & { color?: number };

function makeWeaponBeam(
  map: GameMap,
  source: Entity,
  target: Entity,
  alpha: number,
  reducedFlash: boolean,
  impactProfile: CombatImpactProfile = visualDamageEffect(1),
  sourcePose?: EntityRenderPose,
  targetPose?: EntityRenderPose,
) {
  const group = new THREE.Group();
  const color = impactProfile.color ?? (source.playerId === 1 ? 0x9fffee : 0xffa18e);
  const intensity = (reducedFlash ? 0.48 : 1) * impactProfile.intensity;
  const muzzle = weaponMuzzlePoint(map, source, sourcePose);
  const targetX = targetPose?.x ?? target.x;
  const targetZ = targetPose?.z ?? target.z;
  const dx = targetX - muzzle.x;
  const dz = targetZ - muzzle.z;
  const length = Math.max(0.2, Math.hypot(dx, dz));
  const y = muzzle.y;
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
    new THREE.BoxGeometry(length, 0.1 + impactProfile.radiusScale * 0.04, 0.22 + impactProfile.radiusScale * 0.18),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 * alpha * intensity, depthWrite: false, depthTest: false }),
  );
  beam.position.set((muzzle.x + targetX) / 2, y, (muzzle.z + targetZ) / 2);
  beam.rotation.y = beamAngle;
  beam.renderOrder = 12;
  group.add(beam);

  if (!reducedFlash) {
    const glow = new THREE.Mesh(new THREE.BoxGeometry(length, 0.07, 0.52 + impactProfile.radiusScale * 0.42), glowMaterial);
    glow.position.copy(beam.position);
    glow.rotation.y = beamAngle;
    glow.renderOrder = 11;
    group.add(glow);

    const muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.18 + impactProfile.radiusScale * 0.08, 12, 8),
      glowMaterial.clone(),
    );
    muzzleFlash.position.set(muzzle.x, y, muzzle.z);
    muzzleFlash.renderOrder = 13;
    group.add(muzzleFlash);
  }

  const impact = new THREE.Mesh(
    new THREE.RingGeometry(0.34 * impactProfile.radiusScale, 0.92 * impactProfile.radiusScale, impactProfile.tier === "resisted" ? 4 : 32),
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
  impact.position.set(targetX, terrainY(map, targetX, targetZ) + 0.32, targetZ);
  impact.renderOrder = 12;
  group.add(impact);
  if (!reducedFlash) {
    const flare = new THREE.Mesh(
      new THREE.SphereGeometry(0.18 + impactProfile.radiusScale * 0.1, 12, 8),
      glowMaterial.clone(),
    );
    flare.position.set(targetX, terrainY(map, targetX, targetZ) + 0.76, targetZ);
    flare.renderOrder = 13;
    group.add(flare);
  }
  return group;
}

function combatImpactProfile(weaponId: string | undefined, target: Entity): CombatImpactProfile {
  const weapon = weaponId ? weapons[weaponId] : undefined;
  const targetDef = target.defId === "silt_vein" ? undefined : definitions[target.defId];
  const multiplier = weapon && targetDef ? weapon.multipliers[targetDef.armor] ?? 1 : 1;
  const effect = visualDamageEffect(multiplier);
  const color = effect.tier === "effective" ? 0x9fffee : effect.tier === "resisted" ? 0xf6d47b : undefined;
  return { ...effect, color };
}

function weaponMuzzlePoint(map: GameMap, source: Entity, pose?: EntityRenderPose) {
  const offset = weaponMuzzleOffset(source);
  const bodyHeading = pose?.bodyHeading ?? source.bodyHeading ?? 0;
  const turretHeading = pose?.turretHeading ?? source.turretHeading ?? bodyHeading;
  const heading = hasIndependentVisualTurret(source) ? turretHeading : bodyHeading;
  const x = pose?.x ?? source.x;
  const z = pose?.z ?? source.z;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  return {
    x: x + offset.x * cos + offset.z * sin,
    y: terrainY(map, x, z) + offset.y,
    z: z - offset.x * sin + offset.z * cos,
  };
}

function weaponMuzzleOffset(source: Entity) {
  if (source.defId === "mantle_tank") return { x: 0, y: 1.24, z: -1.58 };
  if (source.defId === "bulwark_car") return { x: 0, y: 0.76, z: -1.05 };
  if (source.defId === "line_skiff") return { x: 0, y: 0.62, z: -1.12 };
  if (source.defId === "anchor_squad") return { x: 0, y: 0.82, z: -0.62 };
  if (source.defId === "vector_team") return { x: 0, y: 0.72, z: -0.5 };
  return { x: 0, y: weaponMuzzleHeight(source), z: -0.45 };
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
      if (!isCameraShakeEvent(event) || !event.targetId) return false;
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
  if (profile.kind === "command-vision" && profile.radius) {
    return makeRangeOverlay(entity, profile.radius, y + 0.03, 0x9fffee, 0.07, profile.label);
  }
  if (profile.kind === "tech-unlock") {
    return makeTechUnlockOverlay(map, entity);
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

function makeTechUnlockOverlay(map: GameMap, entity: Entity) {
  const group = new THREE.Group();
  const y = terrainY(map, entity.x, entity.z) + 0.32;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.4, 1.72, 6),
    new THREE.MeshBasicMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.rotation.z = Math.PI / 6;
  ring.position.set(entity.x, y, entity.z);
  ring.renderOrder = 6;
  group.add(ring);
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.28, 1.15, 8),
    new THREE.MeshBasicMaterial({ color: 0x9fffee, transparent: true, opacity: 0.78, depthWrite: false }),
  );
  core.position.set(entity.x, y + 0.68, entity.z);
  core.renderOrder = 7;
  group.add(core);
  group.userData.overlayLabel = "高级科技解锁";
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
  const toX = Math.round(target.position.x);
  const toZ = Math.round(target.position.z);
  const toY = terrainY(map, toX, toZ) + 0.34;
  const pathWorldPoints = unitCommandPathWorldPoints(map, entity, target.position);
  const pathPoints = pathWorldPoints.map((point) => commandPathVector(map, point));
  if (pathPoints.length >= 2) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pathPoints),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.82, depthWrite: false }),
    );
    line.renderOrder = 6;
    group.add(line);
    addUnitCommandDetourSegment(group, pathPoints, entity);
    addUnitCommandDirectionMarkers(group, pathPoints, color);
    addUnitCommandRiskMarkers(group, map, commandPathRiskMarkers(pathWorldPoints, { footprint: unitCommandFootprint(entity), isPassableCell: (x, z) => isPassableVisualCell(map, x, z) }));
  }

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

function makeUnitWeaponAimOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.kind !== "unit" || entity.order.kind !== "attack" || entity.defId === "silt_vein") return undefined;
  const order = entity.order;
  const def = definitions[entity.defId];
  if (!def.weaponId) return undefined;
  const target = snapshot.entities.find((item) => item.id === order.targetId);
  if (!target || target.kind === "resource" || !target.completed || target.playerId === entity.playerId) return undefined;

  const desiredHeading = headingBetweenPoints(entity, target);
  const currentHeading = hasIndependentVisualTurret(entity) ? entity.turretHeading ?? entity.bodyHeading ?? desiredHeading : entity.bodyHeading ?? desiredHeading;
  const aim = visualAimAlignment(currentHeading, desiredHeading, visualAimTolerance(entity));
  const weapon = weapons[def.weaponId];
  const reload = visualReloadReadiness(entity.cooldown, weapon.cooldownTicks);
  const readyColor = 0x9fffee;
  const aligningColor = 0xf6d47b;
  const reloadColor = 0x7db7ff;
  const color = aim.ready ? (reload.ready ? readyColor : reloadColor) : aligningColor;
  const y = terrainY(map, entity.x, entity.z) + 0.58;
  const group = new THREE.Group();

  const range = Math.min(2.4, Math.max(1.1, weapon.range * 0.28));
  const currentEnd = pointFromHeading(entity, currentHeading, range);
  const targetEnd = pointFromHeading(entity, desiredHeading, range * 0.88);
  const currentLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(entity.x, y + 0.08, entity.z), new THREE.Vector3(currentEnd.x, y + 0.08, currentEnd.z)]),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: aim.ready ? 0.9 : 0.68, depthWrite: false }),
  );
  currentLine.renderOrder = 10;
  group.add(currentLine);

  if (!aim.ready) {
    const desiredLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(entity.x, y + 0.04, entity.z), new THREE.Vector3(targetEnd.x, y + 0.04, targetEnd.z)]),
      new THREE.LineDashedMaterial({ color: readyColor, transparent: true, opacity: 0.44, depthWrite: false, dashSize: 0.18, gapSize: 0.14 }),
    );
    desiredLine.computeLineDistances();
    desiredLine.renderOrder = 9;
    group.add(desiredLine);
  }

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.72 + aim.progress * 0.2, 0.84 + aim.progress * 0.2, aim.ready ? 28 : 5),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: aim.ready ? 0.72 : 0.86, depthWrite: false, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.rotation.z = aim.ready ? 0 : Math.PI / 5;
  ring.position.set(entity.x, y, entity.z);
  ring.renderOrder = 9;
  group.add(ring);

  const reloadBase = new THREE.Mesh(
    new THREE.RingGeometry(1.02, 1.12, 32),
    new THREE.MeshBasicMaterial({ color: 0x1b3030, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
  );
  reloadBase.rotation.x = -Math.PI / 2;
  reloadBase.position.set(entity.x, y + 0.02, entity.z);
  reloadBase.renderOrder = 8;
  group.add(reloadBase);

  if (reload.ready || reload.progress > 0.03) {
    const reloadArc = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.12, 32, 1, -Math.PI / 2, Math.PI * 2 * Math.max(0.04, reload.progress)),
      new THREE.MeshBasicMaterial({ color: reload.ready ? readyColor : reloadColor, transparent: true, opacity: reload.ready ? 0.8 : 0.92, depthWrite: false, side: THREE.DoubleSide }),
    );
    reloadArc.rotation.x = -Math.PI / 2;
    reloadArc.position.set(entity.x, y + 0.04, entity.z);
    reloadArc.renderOrder = 10;
    group.add(reloadArc);
  }

  const targetMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.52, aim.ready ? 24 : 3),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: aim.ready ? 0.66 : 0.9, depthWrite: false, side: THREE.DoubleSide }),
  );
  targetMarker.rotation.x = -Math.PI / 2;
  targetMarker.rotation.z = aim.ready ? 0 : Math.PI / 3;
  targetMarker.position.set(target.x, terrainY(map, target.x, target.z) + 0.46, target.z);
  targetMarker.renderOrder = 10;
  group.add(targetMarker);

  group.userData.overlayLabel = aim.ready ? (reload.ready ? "武器已就绪" : "装填中") : "武器对准中";
  return group;
}

function makeUnitTrafficQueueOverlay(map: GameMap, snapshot: PlayerViewSnapshot, entity: Entity) {
  const blockedTicks = entity.navigation?.blockedTicks ?? 0;
  if (blockedTicks <= 0 || entity.movement?.mode === "detour") return undefined;
  const blocker = entity.navigation?.blockedBy ? snapshot.entities.find((item) => item.id === entity.navigation?.blockedBy) : undefined;
  const waitingForReservation = entity.navigation?.blockedReason === "reservation";
  const friendlyBlocker = blocker?.playerId === entity.playerId;
  const color = waitingForReservation ? 0xf6d47b : friendlyBlocker ? 0x9fffee : 0xffa26e;
  const y = terrainY(map, entity.x, entity.z) + 0.46;
  const group = new THREE.Group();
  const opacity = Math.min(0.92, 0.48 + blockedTicks * 0.05);
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.58, 0.76, 28), material);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(entity.x, y, entity.z);
  ring.renderOrder = 11;
  group.add(ring);

  const barMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity + 0.12), depthWrite: false });
  const left = addBox(group, 0.1, 0.06, 0.52, entity.x - 0.17, y + 0.08, entity.z, barMaterial.clone());
  const right = addBox(group, 0.1, 0.06, 0.52, entity.x + 0.17, y + 0.08, entity.z, barMaterial.clone());
  left.renderOrder = 12;
  right.renderOrder = 12;

  const target = commandTargetForUnit(snapshot, entity);
  const next = entity.order.kind === "move" || entity.order.kind === "attackMove" ? entity.order.path[entity.order.cursor] ?? target?.position : target?.position;
  if (next) {
    const marker = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.38, 4), material.clone());
    const nx = Math.round(next.x);
    const nz = Math.round(next.z);
    marker.rotation.x = -Math.PI / 2;
    marker.rotation.z = Math.PI / 4;
    marker.position.set(nx, terrainY(map, nx, nz) + 0.5, nz);
    marker.renderOrder = 11;
    group.add(marker);
  }

  group.userData.overlayLabel = waitingForReservation ? "等待通行权" : friendlyBlocker ? "等待友军让路" : "路径受阻";
  return group;
}

function unitCommandPathWorldPoints(map: GameMap, entity: Entity, target: Vec2) {
  const raw: Vec2[] = [{ x: entity.x, z: entity.z }];
  if (entity.movement) raw.push({ x: entity.movement.to.x, z: entity.movement.to.z });
  if (entity.order.kind === "move" || entity.order.kind === "attackMove") {
    const startIndex = entity.movement?.mode === "path" ? entity.order.cursor + 1 : entity.order.cursor;
    raw.push(...entity.order.path.slice(startIndex, startIndex + COMMAND_PATH_PREVIEW_POINTS));
    raw.push(entity.order.target);
  } else {
    raw.push(target);
  }
  const deduped = dedupeConsecutiveWaypoints(raw).slice(0, COMMAND_PATH_PREVIEW_POINTS + 2);
  const [start, ...rest] = deduped;
  const smoothed = start ? [start, ...smoothVisibleWaypoints(map, start, rest)] : deduped;
  return smoothed;
}

function commandPathVector(map: GameMap, point: Vec2) {
  return new THREE.Vector3(point.x, terrainY(map, point.x, point.z) + 0.36, point.z);
}

function unitCommandFootprint(entity: Entity) {
  if (entity.kind !== "unit" || entity.defId === "silt_vein") return 1;
  return definitions[entity.defId].footprint;
}

function addUnitCommandDirectionMarkers(group: THREE.Group, points: THREE.Vector3[], color: number) {
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide });
  for (let index = 1; index < Math.min(points.length, 4); index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.25) continue;
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 3), material.clone());
    marker.rotation.x = Math.PI / 2;
    marker.rotation.z = Math.atan2(dx, dz);
    marker.position.set(lerp(from.x, to.x, 0.68), Math.max(from.y, to.y) + 0.05, lerp(from.z, to.z, 0.68));
    marker.renderOrder = 8;
    group.add(marker);
  }
}

function addUnitCommandRiskMarkers(group: THREE.Group, map: GameMap, markers: CommandPathRiskMarker[]) {
  for (const marker of markers) {
    const color = marker.kind === "sharpTurn" ? 0xf6d47b : 0x9fffee;
    const opacity = marker.severity === "high" ? 0.92 : 0.68;
    const x = Math.round(marker.position.x);
    const z = Math.round(marker.position.z);
    const y = terrainY(map, x, z) + 0.48;
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    const geometry = marker.kind === "sharpTurn" ? new THREE.RingGeometry(0.32, 0.52, 3) : new THREE.RingGeometry(0.34, 0.56, 4);
    const shape = new THREE.Mesh(geometry, material);
    shape.rotation.x = -Math.PI / 2;
    shape.rotation.z = marker.kind === "sharpTurn" ? Math.PI / 6 : Math.PI / 4;
    shape.position.set(x, y, z);
    shape.renderOrder = 9;
    group.add(shape);

    const barMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opacity * 0.85, depthWrite: false });
    if (marker.kind === "sharpTurn") {
      const turnA = addBox(group, 0.62, 0.05, 0.08, x - 0.18, y + 0.04, z, barMaterial.clone());
      const turnB = addBox(group, 0.62, 0.05, 0.08, x + 0.18, y + 0.04, z, barMaterial.clone());
      turnA.rotation.y = Math.PI / 4;
      turnB.rotation.y = -Math.PI / 4;
      turnA.renderOrder = 10;
      turnB.renderOrder = 10;
    }

    if (marker.kind === "narrowPassage") {
      const barA = addBox(group, 0.72, 0.05, 0.07, x, y + 0.04, z - 0.22, barMaterial.clone());
      const barB = addBox(group, 0.72, 0.05, 0.07, x, y + 0.04, z + 0.22, barMaterial.clone());
      barA.renderOrder = 10;
      barB.renderOrder = 10;
    }
  }
}

function addUnitCommandDetourSegment(group: THREE.Group, points: THREE.Vector3[], entity: Entity) {
  if (entity.movement?.mode !== "detour" || points.length < 2) return;
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points.slice(0, 2)),
    new THREE.LineDashedMaterial({ color: 0x9fffee, transparent: true, opacity: 0.94, depthWrite: false, dashSize: 0.24, gapSize: 0.16 }),
  );
  line.computeLineDistances();
  line.renderOrder = 9;
  group.add(line);
}

function unitCommandColor(kind: Entity["order"]["kind"]) {
  if (kind === "attack" || kind === "attackMove") return 0xffa18e;
  if (kind === "gather") return 0x9fffee;
  return 0xf6d47b;
}

function headingBetweenPoints(from: Vec2, to: Vec2) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return Math.hypot(dx, dz) < 0.001 ? 0 : Math.atan2(-dx, -dz);
}

function pointFromHeading(origin: Vec2, heading: number, distanceCells: number) {
  return {
    x: origin.x - Math.sin(heading) * distanceCells,
    z: origin.z - Math.cos(heading) * distanceCells,
  };
}

function visualAimTolerance(entity: Entity) {
  if (hasIndependentVisualTurret(entity)) return 0.2;
  if (entity.defId === "bulwark_car") return 0.18;
  if (entity.defId === "line_skiff") return 0.52;
  if (entity.defId === "vector_team") return 0.58;
  if (entity.defId === "anchor_squad") return 0.5;
  return 0.45;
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

  if ((snapshot.pendingPlacements?.[buildingId] ?? 0) <= 0) {
    valid = false;
    reason = "蓝图尚未就绪";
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
  if (USE_GRAYBOX_VISUALS) {
    addGrayboxBuildingPlaceholder(group, defId, {
      color: valid ? 0x55d4bb : 0xe36b57,
      dark: valid ? 0x153f39 : 0x4c201a,
      label: definitions[defId].label,
      opacity: 0.48,
      completed: true,
    });
    group.traverse((child) => {
      child.renderOrder = 3;
    });
    return group;
  }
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

const PLAYER_PALETTES = {
  cyan: { color: 0x55d4bb, dark: 0x153f39, glow: 0x9fffee },
  coral: { color: 0xe36b57, dark: 0x4c201a, glow: 0xffa18e },
  gold: { color: 0xd8ae45, dark: 0x4a3812, glow: 0xffe2a0 },
  violet: { color: 0x9a7de0, dark: 0x302452, glow: 0xd9c9ff },
  lime: { color: 0x7fc95c, dark: 0x263c1b, glow: 0xc8ff9e },
} as const;

function paletteForEntity(entity: Entity) {
  if (entity.colorId && entity.colorId in PLAYER_PALETTES) return PLAYER_PALETTES[entity.colorId];
  return entity.playerId === 1 ? PLAYER_PALETTES.cyan : entity.playerId === 2 ? PLAYER_PALETTES.coral : PLAYER_PALETTES.lime;
}

function makeEntityObject(entity: Entity, selected: boolean, assetLibrary?: RuntimeGlbAssetLibrary) {
  const group = new THREE.Group();
  const { color, dark, glow } = paletteForEntity(entity);
  if (entity.kind === "resource") {
    if (USE_GRAYBOX_VISUALS) {
      addGrayboxResourcePlaceholder(group);
      return group;
    }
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
  if (USE_GRAYBOX_VISUALS) {
    addGrayboxEntityPlaceholder(group, entity, color, dark, glow);
  } else if (def?.kind === "building" || entity.kind === "construction") {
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
  if (entity.kind === "unit" || entity.kind === "building" || entity.kind === "construction") {
    addHitReactFlash(group, entity, def);
  }
  return group;
}

function addGrayboxEntityPlaceholder(group: THREE.Group, entity: Entity, color: number, dark: number, glow: number) {
  if (entity.defId === "silt_vein") return;
  const def = definitions[entity.defId];
  if (def.kind === "building" || entity.kind === "construction") {
    addGrayboxBuildingPlaceholder(group, entity.defId, {
      color,
      dark,
      label: `${grayboxLabelFor(entity.defId)}${entity.kind === "construction" ? "\n施工中" : ""}`,
      completed: entity.completed,
    });
    return;
  }
  addGrayboxUnitPlaceholder(group, entity, color, dark, glow);
}

function addGrayboxBuildingPlaceholder(
  group: THREE.Group,
  defId: DefinitionId,
  options: { color: number; dark: number; label: string; completed: boolean; opacity?: number },
) {
  const def = definitions[defId];
  const footprint = Math.max(1, def.footprint);
  const height = Math.max(0.72, Math.min(1.45, 0.62 + footprint * 0.16));
  const opacity = options.opacity ?? (options.completed ? 0.92 : 0.56);
  const baseMaterial = new THREE.MeshStandardMaterial({
    color: options.color,
    emissive: options.completed ? options.dark : 0x151515,
    transparent: opacity < 1,
    opacity,
    roughness: 0.78,
    metalness: 0.02,
  });
  const padMaterial = new THREE.MeshStandardMaterial({
    color: options.dark,
    transparent: true,
    opacity: Math.min(0.86, opacity),
    roughness: 0.95,
  });
  const edgeMaterial = new THREE.LineBasicMaterial({
    color: 0xf3fbf8,
    transparent: true,
    opacity: Math.min(0.78, opacity + 0.12),
  });
  addBox(group, footprint * 0.98, 0.14, footprint * 0.98, 0, 0.08, 0, padMaterial);
  const body = addBox(group, footprint * 0.82, height, footprint * 0.82, 0, 0.16 + height * 0.5, 0, baseMaterial);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), edgeMaterial);
  edges.position.copy(body.position);
  edges.renderOrder = 7;
  group.add(edges);

  if (!options.completed) {
    const scaffoldMaterial = new THREE.MeshBasicMaterial({ color: 0xf6d47b, transparent: true, opacity: 0.7, depthWrite: false });
    addBox(group, footprint * 0.92, 0.08, 0.12, 0, height + 0.34, -footprint * 0.38, scaffoldMaterial);
    addBox(group, 0.12, 0.08, footprint * 0.92, -footprint * 0.38, height + 0.34, 0, scaffoldMaterial);
  }

  const label = makeGrayboxTextSprite(options.label, {
    background: "#111719",
    color: "#f6fbf8",
    width: Math.max(3.2, footprint * 0.9),
    height: options.label.includes("\n") ? 1.08 : 0.72,
  });
  label.position.set(0, height + 0.78, 0);
  group.add(label);
}

function addGrayboxUnitPlaceholder(group: THREE.Group, entity: Entity, color: number, dark: number, glow: number) {
  if (entity.defId === "silt_vein") return;
  const def = definitions[entity.defId];
  const isAir = def.domain === "air";
  const isWater = def.domain === "water";
  const isPersonnel = def.armor === "personnel";
  const radius = isPersonnel ? 0.52 : Math.max(0.72, Math.min(1.22, def.footprint * 0.48));
  const height = isPersonnel ? 0.18 : 0.28;
  const baseMaterial = new THREE.MeshStandardMaterial({
    color,
    emissive: dark,
    roughness: 0.72,
    metalness: 0.02,
  });
  const rimMaterial = new THREE.MeshBasicMaterial({
    color: glow,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 32), baseMaterial);
  body.position.y = isAir ? 1.72 : height * 0.5 + 0.06;
  group.add(body);

  const rim = new THREE.Mesh(new THREE.RingGeometry(radius * 0.82, radius, 32), rimMaterial);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = isAir ? 1.72 : height + 0.08;
  rim.renderOrder = 6;
  group.add(rim);

  const front = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.34, radius * 0.78, 3), rimMaterial.clone());
  front.rotation.x = -Math.PI / 2;
  front.position.set(0, isAir ? 1.84 : height + 0.13, -radius * 0.78);
  front.renderOrder = 7;
  group.add(front);

  const label = makeGrayboxTextSprite(grayboxLabelFor(entity.defId), {
    background: isAir ? "#1f2940" : isWater ? "#163b4a" : isPersonnel ? "#263536" : "#111719",
    color: "#f6fbf8",
    width: isPersonnel ? 2.1 : 2.55,
    height: 0.62,
  });
  label.position.set(0, isAir ? 2.55 : isPersonnel ? 0.78 : 0.92, 0);
  group.add(label);

  if (isAir || isWater) {
    const shadow = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.55, radius * 0.82, 24),
      new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: isWater ? 0.24 : 0.32, depthWrite: false, side: THREE.DoubleSide }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    group.add(shadow);
  }
}

function addGrayboxResourcePlaceholder(group: THREE.Group) {
  const material = new THREE.MeshStandardMaterial({ color: 0x9cc8bf, emissive: 0x203f3a, roughness: 0.86 });
  const node = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.18, 0.34, 16), material);
  node.position.y = 0.2;
  group.add(node);
  const label = makeGrayboxTextSprite(grayboxLabelFor("silt_vein"), { background: "#1e302d", color: "#e9fffb", width: 1.9, height: 0.58 });
  label.position.set(0, 0.78, 0);
  group.add(label);
}

function grayboxLabelFor(defId: DefinitionId | "silt_vein") {
  if (GRAYBOX_LABELS[defId]) return GRAYBOX_LABELS[defId]!;
  return defId === "silt_vein" ? "矿脉" : definitions[defId].label;
}

function makeGrayboxTextSprite(text: string, options: { background: string; color: string; width: number; height: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = text.includes("\n") ? 144 : 96;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = options.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "rgba(246, 212, 123, 0.92)";
    context.lineWidth = 8;
    context.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
    context.fillStyle = options.color;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const lines = text.split("\n");
    context.font = lines.length > 1 ? "bold 42px sans-serif" : "bold 52px sans-serif";
    const gap = lines.length > 1 ? 42 : 0;
    lines.forEach((line, index) => {
      context.fillText(line, canvas.width / 2, canvas.height / 2 + (index - (lines.length - 1) / 2) * gap);
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(options.width, options.height, 1);
  sprite.renderOrder = 20;
  return sprite;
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
    if (entity.defId !== "silt_vein" && definitions[entity.defId].armor === "personnel") {
      markInfantryGait(runtimeAsset.object, "assetRoot", 0, 0.72);
      markCombatMotion(runtimeAsset.object, "hull", 0.16, 0.18);
    } else {
      markVehicleMotion(runtimeAsset.object, "assetRoot", 0, 0.86);
      markCombatMotion(runtimeAsset.object, "hull", entity.defId === "silt_harvester" ? 0.2 : 0.3, 0.22);
    }
    group.add(runtimeAsset.object);
    addVehicleMotionRig(group, entity);
    addUnitActionRig(group, entity, trim, accent);
    addUnitFacingCue(group, entity, trim, accent);
    addUnitMotionCue(group, entity);
    group.userData.assetRuntimeStatus = "ready";
    return;
  }

  if (entity.defId === "vector_team") {
    for (let i = 0; i < 4; i += 1) {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.48, 3, 5), material);
      body.position.set((i - 1.5) * 0.38, 0.44, i % 2 === 0 ? -0.18 : 0.18);
      markInfantryGait(body, "body", i, 1.08);
      group.add(body);
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.12), accent);
      pack.position.set((i - 1.5) * 0.38, 0.75, 0.28);
      markInfantryGait(pack, "pack", i, 1.08);
      group.add(pack);
      const emitter = addBox(group, 0.07, 0.07, 0.38, (i - 1.5) * 0.38, 0.65, -0.36, trim);
      markInfantryGait(emitter, "weapon", i, 1.08);
    }
  } else if (entity.defId === "anchor_squad") {
    for (let i = 0; i < 3; i += 1) {
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 3, 5), material);
      body.position.set((i - 1) * 0.48, 0.48, i === 1 ? -0.12 : 0.16);
      markInfantryGait(body, "body", i, 0.88);
      group.add(body);
      const lance = addBox(group, 0.08, 0.08, 0.72, (i - 1) * 0.48, 0.68, -0.46, trim);
      markInfantryGait(lance, "weapon", i, 0.88);
    }
  } else if (entity.defId === "line_skiff") {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.42, 1.9), material);
    hull.position.y = 0.42;
    markVehicleMotion(hull, "hull", 0, 1.35);
    group.add(hull);
    const probeMount = new THREE.Group();
    probeMount.userData.aimsAtTarget = true;
    group.add(probeMount);
    const prow = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.8, 5), trim);
    prow.rotation.x = -Math.PI / 2;
    prow.position.set(0, 0.43, -1.25);
    markVehicleMotion(prow, "hull", 1, 1.35);
    markCombatMotion(prow, "weapon", 0.55, 0.45);
    probeMount.add(prow);
    markCombatMotion(addBox(group, 1.25, 0.08, 0.18, 0, 0.48, 0.42, accent), "hull", 0.28, 0.24);
  } else if (entity.defId === "mantle_tank") {
    const lowerHull = addBox(group, 1.95, 0.42, 1.45, 0, 0.26, 0, trim);
    markVehicleMotion(lowerHull, "hull", 0, 0.72);
    markCombatMotion(lowerHull, "hull", 0.28, 0.2);
    const upperHull = addBox(group, 1.68, 0.72, 1.18, 0, 0.72, 0, material);
    markVehicleMotion(upperHull, "hull", 1, 0.72);
    markCombatMotion(upperHull, "hull", 0.34, 0.24);
    const turret = new THREE.Group();
    turret.userData.aimsAtTarget = true;
    group.add(turret);
    markCombatMotion(addCylinder(turret, 0.38, 0.48, 0.45, 0, 1.24, 0, 10, accent), "turret", 0.8, 0.52);
    const emitter = addBox(turret, 0.34, 0.26, 1.75, 0, 1.24, -1.0, trim);
    emitter.rotation.x = -0.04;
    markCombatMotion(emitter, "weapon", 1.15, 0.7);
    markVehicleMotion(addBox(group, 0.18, 0.12, 1.72, -1.05, 0.34, 0, accent), "trackRail", 0, 1.1, 1.6, -1);
    markVehicleMotion(addBox(group, 0.18, 0.12, 1.72, 1.05, 0.34, 0, accent), "trackRail", 1, 1.1, 1.6, 1);
  } else if (entity.defId === "bulwark_car") {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.78, 1.35), material);
    body.position.y = 0.55;
    markVehicleMotion(body, "hull", 0, 0.56);
    markCombatMotion(body, "hull", 0.4, 0.28);
    group.add(body);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.38, 1.65), trim);
    slab.position.y = 1.05;
    markVehicleMotion(slab, "hull", 1, 0.56);
    markCombatMotion(slab, "weapon", 0.62, 0.48);
    group.add(slab);
    const breachPlate = addBox(group, 1.75, 0.22, 0.18, 0, 0.62, -0.82, accent);
    breachPlate.rotation.x = 0.22;
    markVehicleMotion(breachPlate, "hull", 2, 0.56);
    markCombatMotion(breachPlate, "weapon", 0.88, 0.52);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.85, 1.25), material);
    body.position.y = 0.55;
    markVehicleMotion(body, "hull", 0, entity.defId === "silt_harvester" ? 0.62 : 0.8);
    if (entity.defId === "silt_harvester") markCombatMotion(body, "hull", 0.18, 0.24);
    group.add(body);
    if (entity.defId === "silt_harvester") {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.34, 0.3), accent);
      intake.position.set(0, 0.54, -0.82);
      markVehicleMotion(intake, "hull", 1, 0.62);
      markCombatMotion(intake, "weapon", 0.85, 0.75);
      group.add(intake);
    }
  }
  addVehicleMotionRig(group, entity);
  addUnitActionRig(group, entity, trim, accent);
  addUnitFacingCue(group, entity, trim, accent);
  addUnitMotionCue(group, entity);
}

function markInfantryGait(object: THREE.Object3D, role: InfantryGaitRole, index: number, strideScale = 1) {
  object.userData.infantryGait = {
    role,
    index,
    basePosition: object.position.clone(),
    baseRotation: object.rotation.clone(),
    phaseOffset: index * 1.83 + (role === "pack" ? 0.68 : role === "weapon" ? 1.12 : 0),
    strideScale,
  } satisfies InfantryGaitCue;
}

function markInfantryFootfall(object: THREE.Object3D, index: number, side: -1 | 1, strideScale = 1) {
  object.userData.infantryFootfall = {
    index,
    side,
    basePosition: object.position.clone(),
    baseRotation: object.rotation.clone(),
    baseScale: object.scale.clone(),
    phaseOffset: index * 0.29,
    strideScale,
  } satisfies InfantryFootfallCue;
}

function markVehicleMotion(
  object: THREE.Object3D,
  role: VehicleMotionRole,
  index: number,
  strideScale = 1,
  travelSpan = 1.25,
  side: -1 | 0 | 1 = 0,
) {
  object.userData.vehicleMotion = {
    role,
    index,
    basePosition: object.position.clone(),
    baseRotation: object.rotation.clone(),
    baseScale: object.scale.clone(),
    phaseOffset: index * 0.37 + (side === -1 ? 0.18 : side === 1 ? 0.58 : 0),
    strideScale,
    travelSpan,
    side,
  } satisfies VehicleMotionCue;
}

function markCombatMotion(object: THREE.Object3D, role: CombatMotionRole, recoilScale = 1, liftScale = 1) {
  object.userData.combatMotion = {
    role,
    basePosition: object.position.clone(),
    baseRotation: object.rotation.clone(),
    recoilScale,
    liftScale,
  } satisfies CombatMotionCue;
}

function markHarvesterWork(object: THREE.Object3D, role: HarvesterWorkRole, index: number) {
  object.userData.harvesterWork = {
    role,
    index,
    basePosition: object.position.clone(),
    baseRotation: object.rotation.clone(),
    baseScale: object.scale.clone(),
    phaseOffset: index * 1.17,
  } satisfies HarvesterWorkCue;
}

function addVehicleMotionRig(group: THREE.Group, entity: Entity) {
  if (entity.kind !== "unit" || entity.defId === "silt_vein") return;
  const def = definitions[entity.defId];
  if (def.armor === "personnel") return;
  const color = paletteForEntity(entity).glow;
  const railMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.34, depthWrite: false });
  const padMaterial = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.58, depthWrite: false });

  if (entity.defId === "line_skiff") {
    for (const [index, x] of [-0.42, 0.42].entries()) {
      const pulse = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.035, 1.16), railMaterial.clone());
      pulse.position.set(x, 0.17, 0.24);
      pulse.renderOrder = 5;
      markVehicleMotion(pulse, "hoverPulse", index, 1.8, 1.1, x < 0 ? -1 : 1);
      group.add(pulse);
    }
    return;
  }

  const footprint = Math.max(1, def.footprint);
  const width = Math.max(1.05, Math.min(2.25, footprint * 0.78));
  const trackLength = entity.defId === "bulwark_car" || entity.defId === "silt_harvester" ? 1.72 : 1.46;
  const trackY = entity.defId === "silt_harvester" ? 0.23 : 0.18;
  const sideX = width * 0.58;

  for (const side of [-1, 1] as const) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, trackLength + 0.22), railMaterial.clone());
    rail.position.set(side * sideX, trackY, 0.02);
    rail.renderOrder = 5;
    markVehicleMotion(rail, "trackRail", side < 0 ? 0 : 1, 1.05, trackLength, side);
    group.add(rail);

    const padCount = entity.defId === "mantle_tank" ? 7 : 6;
    for (let index = 0; index < padCount; index += 1) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.14), padMaterial.clone());
      pad.position.set(side * sideX, trackY + 0.04, -trackLength * 0.5 + (index / Math.max(1, padCount - 1)) * trackLength);
      pad.renderOrder = 6;
      markVehicleMotion(pad, "trackPad", index, entity.defId === "bulwark_car" ? 0.92 : 1.18, trackLength, side);
      group.add(pad);
    }
  }
}

function addUnitActionRig(group: THREE.Group, entity: Entity, trim: THREE.Material, accent: THREE.Material) {
  if (entity.kind !== "unit" || entity.defId === "silt_vein") return;
  const def = definitions[entity.defId];
  if (def.armor === "personnel") {
    const y = entity.defId === "anchor_squad" ? 0.72 : 0.64;
    const z = entity.defId === "anchor_squad" ? -0.58 : -0.48;
    const count = entity.defId === "anchor_squad" ? 3 : 4;
    const footMaterial = new THREE.MeshBasicMaterial({
      color: paletteForEntity(entity).glow,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    for (let index = 0; index < count; index += 1) {
      const x = (index - (count - 1) / 2) * (entity.defId === "anchor_squad" ? 0.48 : 0.38);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, entity.defId === "anchor_squad" ? 0.46 : 0.28), trim);
      brace.position.set(x, y, z);
      brace.renderOrder = 4;
      markInfantryGait(brace, "weapon", index, entity.defId === "anchor_squad" ? 0.88 : 1.08);
      group.add(brace);
      for (const side of [-1, 1] as const) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.026, 0.32), footMaterial.clone());
        foot.position.set(x + side * 0.08, 0.12, entity.defId === "anchor_squad" ? -0.04 : 0.02);
        foot.rotation.y = side * 0.08;
        foot.renderOrder = 6;
        foot.visible = false;
        markInfantryFootfall(foot, index, side, entity.defId === "anchor_squad" ? 0.88 : 1.08);
        group.add(foot);
      }
    }
    return;
  }

  if (entity.defId === "silt_harvester") {
    const pulseMaterial = new THREE.MeshBasicMaterial({
      color: paletteForEntity(entity).glow,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const [index, x] of [-0.36, 0, 0.36].entries()) {
      const tine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.62), accent);
      tine.position.set(x, 0.48, -1.02);
      tine.rotation.x = 0.16;
      tine.renderOrder = 4;
      markCombatMotion(tine, "weapon", 0.72 + index * 0.08, 0.8);
      group.add(tine);

      const pulse = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.42), pulseMaterial.clone());
      pulse.position.set(x, 0.31, -1.24 - index * 0.06);
      pulse.rotation.x = -0.08;
      pulse.renderOrder = 9;
      markHarvesterWork(pulse, "intakePulse", index);
      group.add(pulse);
    }
    const hopperPulse = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.08, 0.38), trim);
    hopperPulse.position.set(0, 0.94, 0.48);
    hopperPulse.renderOrder = 4;
    markCombatMotion(hopperPulse, "weapon", 0.38, 0.55);
    group.add(hopperPulse);

    for (const [index, z] of [0.24, 0.52, 0.8].entries()) {
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.72 - index * 0.08, 0.055, 0.1), pulseMaterial.clone());
      glow.position.set(0, 1.0 + index * 0.035, z);
      glow.renderOrder = 8;
      markHarvesterWork(glow, "cargoGlow", index);
      group.add(glow);
    }
    return;
  }

  if (entity.defId === "mantle_tank") {
    const turretMount = new THREE.Group();
    turretMount.userData.aimsAtTarget = true;
    const recoilSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.58), accent);
    recoilSleeve.position.set(0, 1.24, -1.55);
    markCombatMotion(recoilSleeve, "weapon", 1.05, 0.72);
    turretMount.add(recoilSleeve);
    group.add(turretMount);
    return;
  }

  const offset = weaponMuzzleOffset(entity);
  const sleeveLength = entity.defId === "bulwark_car" ? 0.64 : entity.defId === "line_skiff" ? 0.46 : 0.38;
  const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, sleeveLength), accent);
  sleeve.position.set(offset.x, offset.y, offset.z + sleeveLength * 0.18);
  sleeve.renderOrder = 4;
  markCombatMotion(sleeve, "weapon", entity.defId === "bulwark_car" ? 0.95 : 0.62, 0.56);
  if (entity.defId === "line_skiff") {
    const probeMount = new THREE.Group();
    probeMount.userData.aimsAtTarget = true;
    probeMount.add(sleeve);
    group.add(probeMount);
    return;
  }
  group.add(sleeve);
}

function addUnitFacingCue(group: THREE.Group, entity: Entity, trim: THREE.Material, accent: THREE.Material) {
  if (entity.kind !== "unit") return;
  const def = entity.defId === "silt_vein" ? undefined : definitions[entity.defId];
  const isPersonnel = def?.armor === "personnel";
  const width = Math.max(0.62, Math.min(1.55, (def?.footprint ?? 1.2) * 0.62));
  const y = isPersonnel ? 1.08 : 0.92;
  const frontMaterial = new THREE.MeshBasicMaterial({ color: paletteForEntity(entity).glow, transparent: true, opacity: 0.96, depthWrite: false });
  const spine = addBox(group, width * (isPersonnel ? 0.44 : 0.7), 0.06, isPersonnel ? 0.78 : 0.58, 0, y, isPersonnel ? -0.43 : -0.56, accent);
  spine.renderOrder = 6;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(width * (isPersonnel ? 0.28 : 0.34), isPersonnel ? 0.58 : 0.72, 3), frontMaterial);
  nose.rotation.x = -Math.PI / 2;
  nose.rotation.z = Math.PI / 6;
  nose.position.set(0, y + (isPersonnel ? 0.08 : 0.02), isPersonnel ? -0.98 : -0.93);
  nose.renderOrder = 8;
  if (isPersonnel) {
    markInfantryGait(nose, "pack", 0, 0.76);
  } else {
    markVehicleMotion(nose, "frontCue", 0, 0.92, 0.8, 0);
  }
  group.add(nose);
  const left = addBox(group, width * 0.46, 0.06, 0.12, -width * 0.22, y + 0.02, isPersonnel ? -0.82 : -0.76, trim);
  const right = addBox(group, width * 0.46, 0.06, 0.12, width * 0.22, y + 0.02, isPersonnel ? -0.82 : -0.76, trim);
  left.rotation.y = -0.62;
  right.rotation.y = 0.62;
  left.renderOrder = 6;
  right.renderOrder = 6;
  if (!isPersonnel) {
    markVehicleMotion(left, "frontCue", 1, 0.86, 0.8, -1);
    markVehicleMotion(right, "frontCue", 2, 0.86, 0.8, 1);
  }
  const rear = addBox(group, width * 0.58, 0.05, 0.08, 0, y - 0.01, 0.5, frontMaterial);
  rear.renderOrder = 5;
}

function addUnitMotionCue(group: THREE.Group, entity: Entity) {
  if (entity.kind !== "unit" || entity.defId === "silt_vein") return;
  const def = definitions[entity.defId];
  const width = Math.max(0.48, Math.min(1.8, def.footprint * 0.72));
  const color = paletteForEntity(entity).glow;
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
  const trail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.035, def.armor === "personnel" ? 0.62 : 1.05), material);
  trail.position.set(0, def.domain === "air" ? 1.72 : 0.16, def.armor === "personnel" ? 0.48 : 0.76);
  trail.renderOrder = 5;
  trail.visible = false;
  trail.userData.motionCue = true;
  group.add(trail);

  if (def.armor !== "personnel") {
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 1.24), material.clone());
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 1.24), material.clone());
    left.position.set(-width * 0.46, 0.13, 0.56);
    right.position.set(width * 0.46, 0.13, 0.56);
    left.visible = false;
    right.visible = false;
    left.renderOrder = 5;
    right.renderOrder = 5;
    left.userData.motionCue = true;
    right.userData.motionCue = true;
    group.add(left, right);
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

function addHitReactFlash(group: THREE.Group, entity: Entity, def: (typeof definitions)[DefinitionId] | undefined) {
  const radius = Math.max(0.78, (def?.footprint ?? (entity.kind === "unit" ? 1.2 : 2)) * 0.52);
  const material = new THREE.MeshBasicMaterial({
    color: paletteForEntity(entity).glow,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
  });
  const flash = new THREE.Mesh(new THREE.RingGeometry(radius, radius + 0.16, 36), material);
  flash.rotation.x = -Math.PI / 2;
  flash.position.y = 0.12;
  flash.renderOrder = 12;
  flash.visible = false;
  flash.userData.hitReactCue = {
    baseScale: flash.scale.clone(),
  } satisfies HitReactCue;
  group.add(flash);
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
  else if (entity.defId === "watch_spire") addWatchSpire(group, material, trim, accent, shadow);
  else if (entity.defId === "tech_foundry") addTechFoundry(group, material, trim, accent, shadow);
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

function addWatchSpire(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addCylinder(group, 1.05, 1.25, 0.38, 0, 0.2, 0, 8, shadow);
  for (const [x, z] of [[-0.85, 0.58], [0.85, 0.58], [0, -0.92]]) {
    const leg = addBox(group, 0.16, 2.2, 0.16, x, 1.12, z, material);
    leg.rotation.z = x * 0.12;
  }
  const mast = addCylinder(group, 0.12, 0.18, 2.9, 0, 1.65, 0, 6, trim);
  mast.rotation.z = 0.02;
  const dish = addBox(group, 2.35, 0.18, 1.05, 0, 2.95, -0.3, accent);
  dish.rotation.x = -0.34;
  addBox(group, 0.18, 0.32, 1.35, -1.0, 2.95, -0.3, trim).rotation.x = -0.34;
  addBox(group, 0.18, 0.32, 1.35, 1.0, 2.95, -0.3, trim).rotation.x = -0.34;
  addCylinder(group, 0.18, 0.26, 0.42, 0, 3.55, 0.05, 10, accent);
}

function addTechFoundry(group: THREE.Group, material: THREE.Material, trim: THREE.Material, accent: THREE.Material, shadow: THREE.Material) {
  addBox(group, 4.2, 0.45, 4.2, 0, 0.24, 0, shadow);
  addBox(group, 2.25, 0.85, 2.25, 0, 0.82, 0, material);
  addCylinder(group, 0.78, 0.92, 1.25, 0, 1.55, 0, 8, accent);
  for (const [x, z] of [[-1.55, -1.55], [1.55, -1.55], [-1.55, 1.55], [1.55, 1.55]]) {
    addCylinder(group, 0.34, 0.48, 1.2, x, 0.9, z, 8, trim);
    addBox(group, 0.62, 0.08, 0.62, x, 1.56, z, accent);
  }
  const ringA = addBox(group, 3.5, 0.16, 0.18, 0, 2.72, -1.55, trim);
  ringA.rotation.z = 0.08;
  const ringB = addBox(group, 0.18, 0.16, 3.5, 1.55, 2.72, 0, trim);
  ringB.rotation.z = -0.08;
  addCylinder(group, 0.18, 0.24, 0.68, 0, 2.62, 0, 8, accent);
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
    disposeObject(object);
  }
  group.clear();
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const disposable = child as THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    if (disposable.userData.runtimeAssetClone) return;
    if (disposable.geometry) disposable.geometry.dispose();
    const disposeMaterial = (material: THREE.Material) => {
      const mapped = material as THREE.Material & { map?: THREE.Texture };
      if (mapped.map) mapped.map.dispose();
      material.dispose();
    };
    const material = disposable.material;
    if (Array.isArray(material)) material.forEach(disposeMaterial);
    else if (material) disposeMaterial(material);
  });
}

function pick(runtime: Runtime, clientX: number, clientY: number, snapshot: PlayerViewSnapshot) {
  const rect = runtime.renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
  runtime.raycaster.setFromCamera(mouse, runtime.camera);
  const entityHit = runtime.raycaster.intersectObjects(runtime.entities.children, true)[0];
  const entityId = entityHit?.object.parent?.userData.entityId ?? entityHit?.object.userData.entityId;
  const planeHit = runtime.raycaster.intersectObject(runtime.plane)[0];
  const point = planeHit?.point ?? new THREE.Vector3(48, 0, 48);
  const position = { x: Math.round(point.x), z: Math.round(point.z) };
  const entity = typeof entityId === "number" ? snapshot.entities.find((item) => item.id === entityId) : undefined;
  return { entity: entityAtWorldPosition(snapshot, point) ?? entityAtScreenPosition(runtime, snapshot, clientX, clientY, point) ?? entity, position };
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

function entityAtWorldPosition(snapshot: PlayerViewSnapshot, point: THREE.Vector3) {
  const candidates = snapshot.entities
    .filter((entity) => entity.completed)
    .map((entity) => ({ entity, score: pickScore(entity, point) }))
    .filter((item) => Number.isFinite(item.score))
    .sort((a, b) => a.score - b.score || a.entity.id - b.entity.id);
  return candidates[0]?.entity;
}

function pickScore(entity: Entity, point: THREE.Vector3) {
  const footprint = entity.defId === "silt_vein" ? 2 : Math.max(1, definitions[entity.defId].footprint);
  const half = Math.max(0.62, footprint * 0.5 + (entity.kind === "unit" ? 0.22 : 0.08));
  const dx = Math.abs(point.x - entity.x);
  const dz = Math.abs(point.z - entity.z);
  if (dx > half || dz > half) return Number.POSITIVE_INFINITY;
  const kindBias = entity.kind === "unit" ? 0 : entity.kind === "building" || entity.kind === "construction" ? 0.2 : 0.4;
  return Math.hypot(dx, dz) + kindBias;
}

function entityAtScreenPosition(runtime: Runtime, snapshot: PlayerViewSnapshot, clientX: number, clientY: number, point: THREE.Vector3) {
  const rect = runtime.renderer.domElement.getBoundingClientRect();
  const candidates = snapshot.entities
    .filter((entity) => entity.completed)
    .filter((entity) => screenPickWorldReach(entity, point))
    .flatMap((entity) => {
      const radius = screenPickRadius(entity);
      const kindBias = entity.kind === "unit" ? 0 : entity.kind === "building" || entity.kind === "construction" ? 8 : 16;
      return screenPickHeights(entity).map((height) => {
        const projected = new THREE.Vector3(entity.x, height, entity.z).project(runtime.camera);
        const sx = rect.left + ((projected.x + 1) / 2) * rect.width;
        const sy = rect.top + ((-projected.y + 1) / 2) * rect.height;
        const distancePx = Math.hypot(clientX - sx, clientY - sy);
        return { entity, score: distancePx + kindBias, radius };
      });
    })
    .filter((item) => item.score <= item.radius)
    .sort((a, b) => a.score - b.score || a.entity.id - b.entity.id);
  return candidates[0]?.entity;
}

function screenPickWorldReach(entity: Entity, point: THREE.Vector3) {
  const footprint = entity.defId === "silt_vein" ? 2 : Math.max(1, definitions[entity.defId].footprint);
  const margin = entity.kind === "building" || entity.kind === "construction" ? 1.45 : entity.kind === "resource" ? 1.1 : 1.25;
  const half = footprint * 0.5 + margin;
  return Math.abs(point.x - entity.x) <= half && Math.abs(point.z - entity.z) <= half;
}

function screenPickHeights(entity: Entity) {
  if (entity.kind === "building" || entity.kind === "construction") {
    const footprint = entity.defId === "silt_vein" ? 2 : Math.max(1, definitions[entity.defId].footprint);
    const bodyHeight = Math.max(0.72, Math.min(1.45, 0.62 + footprint * 0.16));
    // Graybox labels sit above the body, so use multiple anchors instead of a single ground point.
    return [0.45, bodyHeight, bodyHeight + 0.78, bodyHeight + 1.18];
  }
  if (entity.kind === "resource") return [0.35, 0.78];
  return [0.28, 0.92];
}

function screenPickRadius(entity: Entity) {
  const footprint = entity.defId === "silt_vein" ? 2 : Math.max(1, definitions[entity.defId].footprint);
  if (entity.kind === "building" || entity.kind === "construction") return Math.max(64, Math.min(124, footprint * 18 + 42));
  if (entity.kind === "resource") return 58;
  return Math.max(28, Math.min(54, footprint * 14 + 22));
}
