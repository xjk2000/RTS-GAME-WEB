import { BadgeDollarSign, BookOpen, CircleStop, Crosshair, Hammer, Home, Map as MapIcon, Move, Play, Power, RotateCcw, Shield, SlidersHorizontal, Swords, Volume2, VolumeX, Wrench, X, Zap } from "lucide-react";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { definitions, weapons } from "./simulation/content";
import { aiDifficultyDescriptions, aiDifficultyLabels, aiDifficultyOrder, isAiDifficultyId } from "./simulation/aiDifficulty";
import { factions } from "./simulation/factions";
import { hashWorld } from "./simulation/hash";
import { mapVariantForSeed } from "./simulation/map";
import { isMatchModeId, matchModeLabels, matchModeOrder } from "./simulation/modes";
import { createAlertPreviewSimulation } from "./simulation/scenarios/alertPreviewScenario";
import { createBuildingGallerySimulation } from "./simulation/scenarios/buildingGalleryScenario";
import { createCombatPreviewSimulation } from "./simulation/scenarios/combatPreviewScenario";
import { createCommandPathPreviewSimulation } from "./simulation/scenarios/commandPathPreviewScenario";
import { createHarvesterWorkPreviewSimulation } from "./simulation/scenarios/harvesterWorkPreviewScenario";
import { createInfantryActionPreviewSimulation } from "./simulation/scenarios/infantryActionPreviewScenario";
import { createProductionPreviewSimulation } from "./simulation/scenarios/productionPreviewScenario";
import { createPressurePreviewSimulation } from "./simulation/scenarios/pressurePreviewScenario";
import { createTrafficFollowPreviewSimulation } from "./simulation/scenarios/trafficFollowPreviewScenario";
import { createTrafficPriorityPreviewSimulation } from "./simulation/scenarios/trafficPriorityPreviewScenario";
import { createUnitReadabilityPreviewSimulation } from "./simulation/scenarios/unitReadabilityPreviewScenario";
import { createVictoryPreviewSimulation } from "./simulation/scenarios/victoryPreviewScenario";
import { createSimulation, getSelectedSummary, type SimulationHost } from "./simulation/world";
import { TICKS_PER_SECOND, type AiDifficulty, type Command, type DefinitionId, type Entity, type EntityId, type MatchModeId, type MatchResult, type PlayerViewSnapshot, type SimEvent, type StartingArmySize, type UpgradeId, type Vec2 } from "./simulation/types";
import { technologies, technologyOrder } from "./simulation/technology";
import {
  audioCuesForEvents,
  audioCuesForSnapshotState,
  loadAudioSettings,
  ProceduralAudioEngine,
  saveAudioSettings,
  type AudioCue,
  type AudioSettings,
} from "./client/audioFeedback";
import {
  buildingCatalog,
  buildingCatalogFor,
  buildingCatalogOrder,
  buildingHandbookFor,
  buildingStageSummaryRows,
  type BuildingCatalogEntry,
  type BuildingCatalogId,
} from "./client/buildingCatalog";
import { buildingVisualSpecFor } from "./client/assets/buildingVisualSpecs";
import { buildingOverlayLabels, deriveBuildingStateProfile, type BuildingStateProfile } from "./client/buildingPresentation";
import { deriveMatchGuidance, type GuidanceStep, type MatchGuidance } from "./client/matchGuidance";
import { minimapPositionPercent, selectedMinimapCommandLines } from "./client/minimapReadability";
import { alertPositionPercent, deriveTacticalAlerts, edgeIndicatorLabel, edgeIndicatorStyle, tacticalResponseHint, type TacticalAlert } from "./client/tacticalAlerts";
import { selectedUnitReadability, type UnitReadabilityProfile } from "./client/unitReadability";

const ThreeBattlefield = lazy(async () => {
  const module = await import("./client/ThreeBattlefield");
  return { default: module.ThreeBattlefield };
});

const SHOW_ADVANCED_TECH = true;
const buildingBlueprints = buildingCatalogOrder;
type BuildingBlueprintId = BuildingCatalogId;
const commandPages = [
  { id: "buildings", label: "普通建筑" },
  { id: "defense", label: "防御" },
  { id: "units", label: "兵车船" },
] as const;
type CommandPageId = (typeof commandPages)[number]["id"];
const buildingGroups = [
  { id: "base", label: "建筑", ids: ["rectifier", "power_array", "relay_pylon"] as const },
  { id: "defense", label: "防御", ids: ["cutoff_tower", "flak_tower", "missile_tower"] as const },
  { id: "infantry", label: "兵营", ids: ["barracks_pod"] as const },
  { id: "vehicles", label: "兵工厂", ids: ["assembly_dock"] as const },
  ...(SHOW_ADVANCED_TECH ? [{ id: "tech", label: "科技/升级", ids: ["watch_spire", "tech_foundry"] as const }] : []),
] as const;

const productionGroups = [
  { id: "infantry", label: "兵营：步兵/军犬/高级", ids: ["vector_team", "anchor_squad", "military_dog", "magnetic_soldier", "machine_gunner", "missile_trooper"] as const },
  { id: "vehicles", label: "兵工厂：陆战/空军/水面", ids: SHOW_ADVANCED_TECH ? (["line_skiff", "mantle_tank", "bulwark_car", "sky_lancer", "tide_cutter", "silt_harvester"] as const) : (["line_skiff", "mantle_tank", "sky_lancer", "tide_cutter", "silt_harvester"] as const) },
] as const;
const productionSourceGroups = [
  { id: "barracks_pod", label: "兵营队列" },
  { id: "assembly_dock", label: "兵工厂队列" },
  { id: "tech_foundry", label: "构型所研究队列" },
] as const;
type ProductionSourceId = (typeof productionSourceGroups)[number]["id"];

const productionButtons = ["vector_team", "anchor_squad", "military_dog", "magnetic_soldier", "machine_gunner", "missile_trooper", "line_skiff", "mantle_tank", "bulwark_car", "sky_lancer", "tide_cutter", "silt_harvester"] as const;
type ProductionUnitId = (typeof productionButtons)[number];

const productionMeta: Record<ProductionUnitId, { role: string; counter: string; source: BuildingBlueprintId; icon: string }> = {
  vector_team: { role: "基础步兵", counter: "兵营生产", source: "barracks_pod", icon: "personnel" },
  anchor_squad: { role: "反装甲步兵", counter: "兵营生产", source: "barracks_pod", icon: "personnel" },
  military_dog: { role: "近战扑杀", counter: "一口击杀人员", source: "barracks_pod", icon: "personnel" },
  magnetic_soldier: { role: "反装甲/控场", counter: "雷达后解锁", source: "barracks_pod", icon: "personnel" },
  machine_gunner: { role: "人员压制", counter: "雷达后解锁", source: "barracks_pod", icon: "personnel" },
  missile_trooper: { role: "反装甲/防空", counter: "雷达后解锁", source: "barracks_pod", icon: "personnel" },
  line_skiff: { role: "侦察车", counter: "兵工厂生产", source: "assembly_dock", icon: "skiff" },
  mantle_tank: { role: "坦克", counter: "兵工厂生产", source: "assembly_dock", icon: "tank" },
  bulwark_car: { role: "重装拆防", counter: "克巡线艇/建筑", source: "assembly_dock", icon: "bulwark" },
  sky_lancer: { role: "空中截击", counter: "空军/骚扰", source: "assembly_dock", icon: "air" },
  tide_cutter: { role: "潮汐炮艇", counter: "地面/舰艇", source: "assembly_dock", icon: "skiff" },
  silt_harvester: { role: "采集车", counter: "兵工厂生产", source: "assembly_dock", icon: "harvester" },
};

export function App() {
  const initialMode = matchModeFromLocation();
  const initialDifficulty = aiDifficultyFromLocation();
  const initialStartingArmy = startingArmyFromLocation();
  const simRef = useRef<SimulationHost>(createAppSimulation(newSkirmishSeed(), initialMode, initialDifficulty, initialStartingArmy));
  const audioEngineRef = useRef<ProceduralAudioEngine | null>(null);
  if (!audioEngineRef.current) audioEngineRef.current = new ProceduralAudioEngine();
  const [snapshot, setSnapshot] = useState<PlayerViewSnapshot>(() => simRef.current.snapshot(1));
  const [selectedIds, setSelectedIds] = useState<EntityId[]>(() => initialSelectedIds(simRef.current.snapshot(1)));
  const [blueprint, setBlueprint] = useState<DefinitionId | null>(null);
  const [commandPage, setCommandPage] = useState<CommandPageId>("buildings");
  const [commandMode, setCommandMode] = useState<"normal" | "attackMove">("normal");
  const [controlGroups, setControlGroups] = useState<Record<string, EntityId[]>>({});
  const [started, setStarted] = useState(() => isScenarioMode());
  const [matchMode, setMatchMode] = useState<MatchModeId>(initialMode);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>(initialDifficulty);
  const [startingArmySize, setStartingArmySize] = useState<StartingArmySize>(initialStartingArmy);
  const [paused, setPaused] = useState(() => !isScenarioMode() || isInitialPaused());
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [battlefieldRevision, setBattlefieldRevision] = useState(0);
  const [gameSpeed, setGameSpeed] = useState(1);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => loadAudioSettings());
  const [audioPanelOpen, setAudioPanelOpen] = useState(false);
  const [buildingManualOpen, setBuildingManualOpen] = useState(() => isScenario("building-gallery"));
  const [audioStatus, setAudioStatus] = useState<"locked" | "ready" | "muted" | "unsupported">("locked");
  const selectedRef = useRef<EntityId[]>([]);
  const processedAudioEventsRef = useRef<Set<string>>(new Set());
  const previousAudioStateRef = useRef<{ result?: MatchResult; lowPower: boolean }>({ result: snapshot.result, lowPower: snapshot.powerDemand > snapshot.powerSupply });
  const runtimeErrorRef = useRef(false);

  selectedRef.current = selectedIds;

  const requestAudio = useCallback(async () => {
    const status = await audioEngineRef.current?.resume();
    if (status) setAudioStatus(status);
    return status;
  }, []);

  const playCue = useCallback((cue: AudioCue) => {
    audioEngineRef.current?.play(cue);
  }, []);

  const handleRuntimeError = useCallback((error: unknown) => {
    if (runtimeErrorRef.current) return;
    runtimeErrorRef.current = true;
    setPaused(true);
    setRuntimeError(runtimeErrorMessage(error));
  }, []);

  const startGame = useCallback((mode: MatchModeId, difficulty: AiDifficulty, armySize: StartingArmySize) => {
    simRef.current = createAppSimulation(newSkirmishSeed(), mode, difficulty, armySize);
    setSnapshot(simRef.current.snapshot(1));
    setSelectedIds([]);
    setBlueprint(null);
    setCommandPage("buildings");
    setCommandMode("normal");
    setControlGroups({});
    processedAudioEventsRef.current.clear();
    previousAudioStateRef.current = { result: "running", lowPower: false };
    runtimeErrorRef.current = false;
    setRuntimeError(null);
    setMatchMode(mode);
    setAiDifficulty(difficulty);
    setStartingArmySize(armySize);
    setStarted(true);
    setPaused(false);
    void requestAudio();
  }, [requestAudio]);

  const recoverBattlefield = useCallback(() => {
    runtimeErrorRef.current = false;
    setRuntimeError(null);
    setBattlefieldRevision((revision) => revision + 1);
  }, []);

  useEffect(() => {
    audioEngineRef.current?.setSettings(audioSettings);
    saveAudioSettings(audioSettings);
    setAudioStatus((current) => {
      if (!audioSettings.enabled) return "muted";
      return current === "muted" ? "locked" : current;
    });
  }, [audioSettings]);

  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      if (event.message === "ResizeObserver loop completed with undelivered notifications.") return;
      handleRuntimeError(event.error ?? event.message);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      handleRuntimeError(event.reason);
    };
    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, [handleRuntimeError]);

  useEffect(() => {
    let raf = 0;
    let previous = performance.now();
    let lastSnapshotAt = 0;
    let accumulator = 0;
    const fixedMs = 1000 / TICKS_PER_SECOND;
    const snapshotFrameMs = 1000 / 20;
    const loop = (now: number) => {
      const delta = Math.min(250, now - previous);
      previous = now;
      if (started && !paused && !runtimeErrorRef.current) {
        try {
          accumulator += delta * gameSpeed;
          let steps = 0;
          while (accumulator >= fixedMs && steps < 4) {
            simRef.current.step();
            accumulator -= fixedMs;
            steps += 1;
          }
          if (steps > 0 && now - lastSnapshotAt >= snapshotFrameMs) {
            lastSnapshotAt = now;
            setSnapshot(simRef.current.snapshot(1));
          }
        } catch (error) {
          handleRuntimeError(error);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [gameSpeed, handleRuntimeError, paused, started]);

  const selectedSummary = useMemo(() => getSelectedSummary(snapshot, selectedIds), [snapshot, selectedIds]);

  const enqueue = useCallback((command: Command) => {
    void requestAudio();
    simRef.current.enqueue(1, command);
  }, [requestAudio]);

  const restart = useCallback(() => {
    void requestAudio();
    simRef.current = createAppSimulation(newSkirmishSeed(), matchMode, aiDifficulty, startingArmySize);
    setSelectedIds([]);
    setBlueprint(null);
    setCommandPage("buildings");
    setCommandMode("normal");
    setControlGroups({});
    processedAudioEventsRef.current.clear();
    previousAudioStateRef.current = { result: "running", lowPower: false };
    runtimeErrorRef.current = false;
    setRuntimeError(null);
    setStarted(true);
    setPaused(false);
    setSnapshot(simRef.current.snapshot(1));
  }, [aiDifficulty, matchMode, requestAudio, startingArmySize]);
  const restartPlayableSkirmish = useCallback(() => {
    if (globalThis.location?.search.includes("scenario=")) {
      globalThis.history.replaceState(null, "", globalThis.location.pathname);
    }
    restart();
  }, [restart]);

  useEffect(() => {
    const processed = processedAudioEventsRef.current;
    const currentKeys = new Set(snapshot.recentEvents.map(audioEventKey));
    const newEvents = snapshot.recentEvents.filter((event) => !processed.has(audioEventKey(event)));
    for (const cue of audioCuesForEvents(snapshot, newEvents)) playCue(cue);
    for (const event of newEvents) processed.add(audioEventKey(event));
    if (processed.size > 120) {
      for (const key of [...processed]) {
        if (!currentKeys.has(key)) processed.delete(key);
      }
    }

    const stateCues = audioCuesForSnapshotState(snapshot, previousAudioStateRef.current.result, previousAudioStateRef.current.lowPower);
    for (const cue of stateCues.cues) playCue(cue);
    previousAudioStateRef.current = { result: stateCues.result, lowPower: stateCues.isLowPower };
  }, [playCue, snapshot]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      const digit = event.key.match(/^[0-9]$/)?.[0];
      if (digit && event.ctrlKey) {
        setControlGroups((current) => ({ ...current, [digit]: selectedRef.current }));
        return;
      }
      if (digit) {
        setSelectedIds(controlGroups[digit] ?? []);
        return;
      }
      if (event.key.toLowerCase() === "a") {
        setCommandMode("attackMove");
        setBlueprint(null);
      }
      if (event.key.toLowerCase() === "s" && selectedRef.current.length > 0) {
        void requestAudio();
        simRef.current.enqueue(1, { kind: "stop", entityIds: selectedRef.current });
        setCommandMode("normal");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controlGroups, requestAudio]);

  const handleWorldClick = useCallback(
    (button: "primary" | "secondary", position: Vec2, entity?: Entity, additive = false) => {
      if (button === "primary") {
        if (blueprint) {
          enqueue({ kind: "placeBuilding", playerId: 1, buildingId: blueprint, at: position });
          setBlueprint(null);
          return;
        }
        if (commandMode === "attackMove" && selectedIds.length > 0) {
          enqueue({ kind: "attackMove", entityIds: selectedIds, target: position });
          setCommandMode("normal");
          return;
        }
        if (entity && entity.playerId === 1) {
          setSelectedIds((current) => (additive ? toggleId(current, entity.id) : [entity.id]));
        } else if (!additive) {
          setSelectedIds([]);
        }
        return;
      }

      if (selectedIds.length === 0) return;
      const selectedProducer = snapshot.entities.find((item) => selectedIds.includes(item.id) && isProducer(item));
      const selectedUnitIds = snapshot.entities.filter((item) => selectedIds.includes(item.id) && item.playerId === 1 && item.kind === "unit").map((item) => item.id);
      if (entity && entity.playerId !== 0 && entity.playerId !== 1) {
        enqueue({ kind: "attackEntity", entityIds: selectedIds, targetId: entity.id });
      } else if (entity?.kind === "resource") {
        enqueue({ kind: "gather", entityIds: selectedIds, targetId: entity.id });
      } else if (selectedUnitIds.length > 0) {
        enqueue({ kind: "move", entityIds: selectedUnitIds, target: position });
      } else if (selectedProducer) {
        enqueue({ kind: "setRallyPoint", producerId: selectedProducer.id, target: position });
      } else {
        enqueue({ kind: "move", entityIds: selectedIds, target: position });
      }
    },
    [blueprint, commandMode, enqueue, selectedIds, snapshot.entities],
  );

  const handleBoxSelect = useCallback((ids: EntityId[], additive: boolean) => {
    setSelectedIds((current) => (additive ? [...new Set([...current, ...ids])] : ids));
  }, []);

  const producers = snapshot.entities.filter((entity) => entity.playerId === 1 && entity.completed && entity.queue);
  const producerQueueGroups = productionSourceGroups.map((group) => ({
    ...group,
    producers: producers.filter((entity) => entity.defId === group.id),
  }));
  const firstSelected = selectedSummary.first;
  const selectedOwnBuilding =
    firstSelected && firstSelected.playerId === 1 && firstSelected.kind === "building" && firstSelected.defId !== "silt_vein" ? firstSelected : undefined;
  const selectedOwnBuildingDef = selectedOwnBuilding ? definitions[selectedOwnBuilding.defId as DefinitionId] : undefined;
  const buildingCards = buildingBlueprints.map((id) => ({ id, status: blueprintStatus(snapshot, id) }));
  const pendingBuildingPlacements = buildingBlueprints
    .map((id) => ({ id, count: snapshot.pendingPlacements?.[id] ?? 0 }))
    .filter((item) => item.count > 0);
  const productionCards = productionButtons.map((id) => ({ id, status: productionStatus(snapshot, id, selectedIds) }));
  const upgradeCards = technologyOrder.map((id) => ({ id, status: technologyStatus(snapshot, id, selectedIds) }));
  const visibleBuildingGroups = buildingGroups.filter((group) => (commandPage === "defense" ? group.id === "defense" : group.id !== "defense"));
  const selectedBuildingProfile = firstSelected ? buildingCatalogFor(firstSelected.defId) : undefined;
  const selectedBuildingStateProfile = firstSelected ? deriveBuildingStateProfile(snapshot, firstSelected) : undefined;
  const selectedUnitProfiles = useMemo(() => selectedUnitReadability(snapshot, selectedIds), [snapshot, selectedIds]);
  const selectedUnitProfile = firstSelected?.kind === "unit" ? selectedUnitProfiles.find((profile) => profile.entityId === firstSelected.id) : undefined;
  const tacticalAlerts = useMemo(() => deriveTacticalAlerts(snapshot), [snapshot]);
  const matchGuidance = useMemo(() => deriveMatchGuidance(snapshot), [snapshot]);
  const primaryTacticalAlert = tacticalAlerts.find((alert) => alert.x !== undefined && alert.z !== undefined) ?? tacticalAlerts[0];
  const focusTacticalAlert = useCallback(
    (alert: TacticalAlert) => {
      if (alert.targetId && snapshot.entities.some((entity) => entity.id === alert.targetId && entity.playerId === snapshot.playerId)) {
        setSelectedIds([alert.targetId]);
      }
      setBlueprint(null);
      setCommandMode("normal");
      void requestAudio();
    },
    [requestAudio, snapshot.entities, snapshot.playerId],
  );
  const resultText =
    snapshot.result === "running" ? "交战中" : snapshot.result === "player1" ? "胜利" : snapshot.result === "player2" ? "失败" : "平局";
  const focusGuideTarget = useCallback(() => {
    const selectableIds = selectableGuideEntityIds(snapshot, matchGuidance);
    if (selectableIds.length > 0) setSelectedIds(selectableIds);

    const blueprintId = matchGuidance.focus.blueprintIds.find((id) => blueprintStatus(snapshot, id).kind === "pending");
    setBlueprint(blueprintId ?? null);
    setCommandMode(matchGuidance.current?.id === "destroy_enemy_core" && selectableIds.length > 0 ? "attackMove" : "normal");
    void requestAudio();
  }, [matchGuidance, requestAudio, snapshot]);

  return (
    <main className={buildingManualOpen ? "app-shell manual-open" : "app-shell"} data-testid="app-shell">
      <BattlefieldErrorBoundary key={battlefieldRevision} onRetry={recoverBattlefield}>
        <Suspense
          fallback={
            <div className="battlefield battlefield-loading" data-testid="battlefield-loading" aria-busy="true">
              <span>战场载入中</span>
            </div>
          }
        >
          <ThreeBattlefield
            map={simRef.current.world.map}
            snapshot={snapshot}
            selectedIds={selectedIds}
            blueprint={blueprint}
            guidanceFocus={matchGuidance.focus}
            feedback={{ reducedFlash: audioSettings.reducedFlash, cameraShake: audioSettings.cameraShake }}
            onWorldClick={handleWorldClick}
            onBoxSelect={handleBoxSelect}
            onRenderError={handleRuntimeError}
          />
        </Suspense>
      </BattlefieldErrorBoundary>

      {!started ? (
        <StartScreen
          mode={matchMode}
          difficulty={aiDifficulty}
          startingArmySize={startingArmySize}
          onModeChange={setMatchMode}
          onDifficultyChange={setAiDifficulty}
          onStartingArmyChange={setStartingArmySize}
          onStart={() => startGame(matchMode, aiDifficulty, startingArmySize)}
        />
      ) : null}
      {runtimeError ? <RuntimeFaultPanel message={runtimeError} onRestart={restart} onRecover={recoverBattlefield} /> : null}

      <header className="top-hud" data-testid="top-hud">
        <div className="brand-lockup">
          <span className="mark">DA</span>
          <div>
            <h1>暮环协议</h1>
            <p>
              本地人机 · {matchModeLabels[snapshot.matchMode ?? matchMode]} · AI {aiDifficultyLabels[snapshot.aiDifficulty ?? aiDifficulty]}
            </p>
          </div>
        </div>
        <MatchRoster players={snapshot.players} />
        <StatusPill icon={<Home size={15} />} label="阵营" value={factions[snapshot.factionId ?? "dawn_union"].shortLabel} />
        <StatusPill icon={<MapIcon size={15} />} label="地图" value={mapVariantLabel(snapshot.mapId)} />
        <StatusPill icon={<Zap size={15} />} label="相壤" value={snapshot.resources.toString()} />
        <StatusPill
          icon={<Power size={15} />}
          label="电力"
          value={`${snapshot.powerSupply}/${snapshot.powerDemand} · ${Math.round(snapshot.powerEfficiency / 10)}%`}
        />
        <StatusPill icon={<Swords size={15} />} label="状态" value={resultText} />
        <StatusPill icon={<Move size={15} />} label="单位" value={`${snapshot.diagnostics.unitCount}/${snapshot.diagnostics.entityCount}`} />
        <StatusPill
          icon={<Crosshair size={15} />}
          label="路径"
          value={`${snapshot.diagnostics.pathSearches}/${snapshot.diagnostics.pathRequests}`}
        />
        <StatusPill icon={<Shield size={15} />} label="哈希" value={hashWorld(simRef.current.world)} testId="status-hash" />
        <div className="hud-actions">
          <button type="button" className="icon-button" onClick={() => setPaused((value) => !value)} title={paused ? "继续" : "暂停"}>
            <Play size={17} />
          </button>
          <button type="button" className="icon-button" data-testid="restart-button" onClick={restart} title="重开">
            <RotateCcw size={17} />
          </button>
          <select value={gameSpeed} onChange={(event) => setGameSpeed(Number(event.target.value))} aria-label="速度">
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>
          <button
            type="button"
            className={audioPanelOpen ? "icon-button active" : "icon-button"}
            onClick={() => {
              setAudioPanelOpen((value) => !value);
              void requestAudio();
            }}
            title="反馈设置"
          >
            {audioSettings.enabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
          <button
            type="button"
            className={buildingManualOpen ? "icon-button active" : "icon-button"}
            onClick={() => setBuildingManualOpen((value) => !value)}
            title="建筑手册"
          >
            <BookOpen size={17} />
          </button>
        </div>
      </header>

      {audioPanelOpen ? (
        <aside className="audio-settings-panel">
          <div className="panel-title">
            <SlidersHorizontal size={15} />
            <span>反馈设置</span>
            <small>{audioStatusText(audioStatus)}</small>
          </div>
          <label className="audio-toggle">
            <input
              type="checkbox"
              checked={audioSettings.enabled}
              onChange={(event) => setAudioSettings((current) => ({ ...current, enabled: event.target.checked }))}
            />
            启用原创程序化音效
          </label>
          <AudioSlider label="主音量" value={audioSettings.masterVolume} disabled={!audioSettings.enabled} onChange={(value) => setAudioSettings((current) => ({ ...current, masterVolume: value }))} />
          <AudioSlider label="警报" value={audioSettings.alertVolume} disabled={!audioSettings.enabled} onChange={(value) => setAudioSettings((current) => ({ ...current, alertVolume: value }))} />
          <AudioSlider label="战斗" value={audioSettings.combatVolume} disabled={!audioSettings.enabled} onChange={(value) => setAudioSettings((current) => ({ ...current, combatVolume: value }))} />
          <AudioSlider label="指令" value={audioSettings.uiVolume} disabled={!audioSettings.enabled} onChange={(value) => setAudioSettings((current) => ({ ...current, uiVolume: value }))} />
          <label className="audio-toggle">
            <input
              type="checkbox"
              checked={audioSettings.reducedFlash}
              onChange={(event) => setAudioSettings((current) => ({ ...current, reducedFlash: event.target.checked }))}
            />
            降低高频闪光
          </label>
          <label className="audio-toggle">
            <input
              type="checkbox"
              checked={audioSettings.cameraShake}
              onChange={(event) => setAudioSettings((current) => ({ ...current, cameraShake: event.target.checked }))}
            />
            超级武器镜头震动
          </label>
          <div className="audio-actions">
            <button
              type="button"
              onClick={() => {
                void requestAudio().then(() => playCue({ kind: "unitReady", priority: "normal" }));
              }}
              disabled={!audioSettings.enabled}
            >
              测试确认音
            </button>
            <button
              type="button"
              onClick={() => {
                void requestAudio().then(() => playCue({ kind: "lowPower", priority: "high" }));
              }}
              disabled={!audioSettings.enabled}
            >
              测试警报
            </button>
          </div>
        </aside>
      ) : null}

      {buildingManualOpen ? (
        <BuildingManualPanel
          cards={buildingCards}
          focusedBlueprints={matchGuidance.focus.blueprintIds}
          onClose={() => setBuildingManualOpen(false)}
          onInspect={(id) => {
            if (!blueprintStatus(snapshot, id).disabled) setBlueprint(id);
            void requestAudio();
          }}
        />
      ) : null}

      <MissionGuidePanel guidance={matchGuidance} onFocus={focusGuideTarget} />

      <aside className="minimap-panel" data-testid="minimap-panel">
        <MiniMap snapshot={snapshot} selectedIds={selectedIds} alerts={tacticalAlerts} />
      </aside>

      <TacticalAlertOverlay alert={primaryTacticalAlert} onFocus={focusTacticalAlert} />

      {snapshot.result !== "running" ? <MatchResultPanel snapshot={snapshot} guidance={matchGuidance} onRestart={restartPlayableSkirmish} /> : null}

      <aside className="diagnostics-panel" data-testid="diagnostics-panel">
        <div className="panel-title">
          <Shield size={15} />
          <span>诊断</span>
        </div>
        <div className="diagnostics-grid">
          <span>Tick ms</span>
          <strong>{snapshot.diagnostics.lastStepMs.toFixed(3)}</strong>
          <span>Max ms</span>
          <strong>{snapshot.diagnostics.longestStepMs.toFixed(3)}</strong>
          <span>命令</span>
          <strong data-testid="diagnostics-commands">
            {snapshot.diagnostics.commandsExecuted}/{snapshot.diagnostics.commandsAccepted}
          </strong>
          <span>最长路径</span>
          <strong>{snapshot.diagnostics.maxPathLength}</strong>
          <span>路径缓存</span>
          <strong>
            {snapshot.diagnostics.pathCacheHits}/{snapshot.diagnostics.pathCacheSize}
          </strong>
        </div>
        <div className="ai-log">
          {snapshot.diagnostics.aiDecisions.slice(-3).map((decision) => (
            <span key={`${decision.tick}-${decision.action}`}>
              T{decision.tick} {decision.action}
            </span>
          ))}
        </div>
      </aside>

      <section className="selection-panel" data-testid="selection-panel">
        <div className="panel-title">
          <Move size={16} />
          <span>{selectedSummary.label}</span>
        </div>
        <div className="selection-stats">
          <span>数量 {selectedSummary.count}</span>
          <span>Tick {snapshot.tick}</span>
          <span>{commandMode === "attackMove" ? "攻击移动" : firstSelected ? `HP ${firstSelected.hp}` : "等待指令"}</span>
        </div>
        {firstSelected ? (
          <div className="building-cues">
            {buildingCues(snapshot, firstSelected).map((cue) => (
              <span key={cue}>{cue}</span>
            ))}
          </div>
        ) : null}
        {selectedUnitProfile ? <UnitReadabilityPanel profile={selectedUnitProfile} groupCount={selectedUnitProfiles.length} /> : null}
        {selectedBuildingProfile ? <BuildingProfilePanel entry={selectedBuildingProfile} entity={firstSelected} stateProfile={selectedBuildingStateProfile} /> : null}
        <div className="selection-actions">
          <button type="button" className={commandMode === "attackMove" ? "mini-command active" : "mini-command"} onClick={() => setCommandMode("attackMove")} title="攻击移动">
            <Crosshair size={15} />
          </button>
          <button
            type="button"
            className="mini-command"
            onClick={() => {
              if (selectedIds.length > 0) enqueue({ kind: "stop", entityIds: selectedIds });
              setCommandMode("normal");
            }}
            title="停止"
          >
            <CircleStop size={15} />
          </button>
          {selectedOwnBuilding && selectedOwnBuildingDef ? (
            <>
              <button
                type="button"
                className="mini-command"
                disabled={selectedOwnBuilding.hp >= selectedOwnBuildingDef.hp || snapshot.resources <= 0}
                onClick={() => enqueue({ kind: "repairBuilding", targetId: selectedOwnBuilding.id })}
                title={selectedOwnBuilding.hp >= selectedOwnBuildingDef.hp ? "建筑已满血" : "花费相壤修理建筑"}
              >
                <Wrench size={15} />
              </button>
              <button
                type="button"
                className="mini-command"
                disabled={selectedOwnBuilding.defId === "core_hub"}
                onClick={() => {
                  enqueue({ kind: "sellBuilding", targetId: selectedOwnBuilding.id });
                  setSelectedIds([]);
                }}
                title={selectedOwnBuilding.defId === "core_hub" ? "主基地不能出售" : "出售建筑并返还部分相壤"}
              >
                <BadgeDollarSign size={15} />
              </button>
            </>
          ) : null}
        </div>
        <div className="event-strip">
          {snapshot.recentEvents.filter(isHudEvent).slice(-4).map((event) => (
            <span key={`${event.tick}-${event.ordinal}`} className={event.resultCode === "OK" ? "event-ok" : "event-bad"}>
              {event.message ?? event.kind}
            </span>
          ))}
        </div>
        {Boolean(snapshot.buildingQueue?.length || pendingBuildingPlacements.length) ? (
          <div className="queue-strip building-queue-strip" data-testid="building-queue">
            {snapshot.buildingQueue?.map((item, index) => (
              <span key={`building-${item.id}-${index}`}>
                <span className="queue-item-copy">
                  建造 · {queueItemLabel(item.id)}
                  <small>
                    {queueItemProgress(item)}% · {queueItemEta(item)}
                  </small>
                </span>
                <button
                  type="button"
                  className="queue-cancel-item"
                  title={`取消建造${queueItemLabel(item.id)}并退还部分费用`}
                  aria-label={`取消建造${queueItemLabel(item.id)}并退还部分费用`}
                  data-testid={`cancel-building-${index}`}
                  onClick={() => enqueue({ kind: "cancelBuilding", playerId: 1, queueIndex: index })}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
            {pendingBuildingPlacements.map(({ id, count }) => (
              <span key={`pending-building-${id}`}>
                <span className="queue-item-copy">
                  待放置 · {definitions[id].label} ×{count}
                  <small>完成 · 全额退款</small>
                </span>
                <button
                  type="button"
                  className="queue-cancel-item"
                  title={`取消待放置${definitions[id].label}并全额退款`}
                  aria-label={`取消待放置${definitions[id].label}并全额退款`}
                  data-testid={`cancel-pending-building-${id}`}
                  onClick={() => enqueue({ kind: "cancelBuilding", playerId: 1, buildingId: id })}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {firstSelected?.queue.length ? (
          <div className="queue-strip">
            {firstSelected.queue.slice(0, 3).map((item, index) => (
              <span key={`${item.id}-${index}`}>
                <span className="queue-item-copy">
                  {queueItemLabel(item.id)}
                  <small>
                    {queueItemProgress(item)}% · {queueItemEta(item)}
                  </small>
                </span>
                <button
                  type="button"
                  className="queue-cancel-item"
                  title={`取消${queueItemLabel(item.id)}`}
                  aria-label={`取消${queueItemLabel(item.id)}`}
                  onClick={() => {
                    enqueue({
                      kind: item.kind === "upgrade" ? "cancelUpgrade" : "cancelProduction",
                      producerId: firstSelected.id,
                      queueIndex: index,
                    });
                  }}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        {firstSelected?.kind === "construction" ? (
          <button type="button" className="queue-action" onClick={() => enqueue({ kind: "cancelConstruction", siteId: firstSelected.id })}>
            取消施工
          </button>
        ) : firstSelected && isProducer(firstSelected) ? (
          <button
            type="button"
            className="queue-action"
            disabled={firstSelected.queue.length === 0}
            onClick={() => {
              const item = firstSelected.queue[0];
              if (!item) return;
              enqueue({
                kind: item.kind === "upgrade" ? "cancelUpgrade" : "cancelProduction",
                producerId: firstSelected.id,
                queueIndex: 0,
              });
            }}
          >
            取消当前队列
          </button>
        ) : null}
      </section>

      <aside className="command-drawer" data-testid="command-drawer" aria-label="建造与生产侧栏">
        <nav className="command-page-tabs" data-testid="command-page-tabs" role="tablist" aria-label="建造与生产分类">
          {commandPages.map((page) => (
            <button
              key={page.id}
              type="button"
              role="tab"
              aria-selected={commandPage === page.id}
              aria-controls={`command-page-${page.id}`}
              data-testid={`command-page-${page.id}`}
              className={commandPage === page.id ? "command-page-tab active" : "command-page-tab"}
              onClick={() => {
                setCommandPage(page.id);
                setBlueprint(null);
              }}
            >
              {page.id === "buildings" ? <Home size={14} /> : page.id === "defense" ? <Shield size={14} /> : <Hammer size={14} />}
              <span>{page.label}</span>
            </button>
          ))}
        </nav>

        {commandPage !== "units" ? (
          <div id={`command-page-${commandPage}`} className="drawer-group blueprint-grid" role="tabpanel" aria-label={commandPage === "defense" ? "防御建筑" : "普通建筑"}>
            <div className="drawer-label">
              <Home size={15} />
              {commandPage === "defense" ? "防御建筑" : "普通建筑"}
            </div>
          {visibleBuildingGroups.map((group) => (
            <section key={group.id} className="side-category">
              <div className="side-category-label">{group.label}</div>
              {group.ids.map((id) => {
                const status = buildingCards.find((card) => card.id === id)?.status ?? blueprintStatus(snapshot, id);
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`blueprint-card-${id}`}
                    className={["blueprint-card", blueprint === id ? "active" : "", matchGuidance.focus.blueprintIds.includes(id) ? "guided" : "", status.kind]
                      .filter(Boolean)
                      .join(" ")}
                    disabled={status.disabled}
                    title={status.reason}
                    onClick={() => handleBlueprintClick(id, status, enqueue, setBlueprint)}
                  >
                    <span className={`blueprint-glyph ${buildingCatalog[id].icon}`} aria-hidden="true">
                      <span />
                    </span>
                    <span className="blueprint-copy">
                      <span className="blueprint-name">{definitions[id].label}</span>
                      <span className="blueprint-role">
                        {buildingCatalog[id].role} · {buildingCatalog[id].stage}
                      </span>
                      <span className="blueprint-tags">
                        {blueprintTags(id).map((tag) => (
                          <small key={tag}>{tag}</small>
                        ))}
                      </span>
                    </span>
                    <span className="blueprint-side">
                      <strong>{definitions[id].cost}</strong>
                      <em>{status.progress ?? buildTimeText(id)}</em>
                      <em>{blueprint === id ? "放置中" : status.label}</em>
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
          {commandPage === "buildings" && SHOW_ADVANCED_TECH ? (
            <section className="side-category upgrade-category">
              <div className="side-category-label">科技升级</div>
              {upgradeCards.map(({ id, status }) => {
                const technology = technologies[id];
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`upgrade-card-${id}`}
                    className={["production-card", "upgrade", status.kind, status.selectedSource ? "selected-source" : "", matchGuidance.focus.upgradeIds.includes(id) ? "guided" : ""]
                      .filter(Boolean)
                      .join(" ")}
                    disabled={status.disabled}
                    title={status.reason}
                    onClick={() => {
                      if (!status.disabled) enqueueUpgradeForSelection(id, producers, selectedIds, enqueue);
                    }}
                  >
                    <span className="production-glyph permit" aria-hidden="true">
                      <span />
                    </span>
                    <span className="production-copy">
                      <span className="production-name">{technology.label}</span>
                      <span className="production-role">{technology.branch}</span>
                      <span className="production-tags">
                        <small>构型所</small>
                        <small>{Math.round(technology.researchTicks / TICKS_PER_SECOND)}s</small>
                        {technology.upgradePrerequisites?.map((prerequisite) => (
                          <small key={prerequisite}>前置:{technologies[prerequisite].label}</small>
                        ))}
                        {technology.unlocks.map((unlock) => (
                          <small key={unlock}>{unlock}</small>
                        ))}
                      </span>
                    </span>
                    <span className="production-side">
                      <strong>{technology.cost}</strong>
                      <em>研究</em>
                      <em>{status.label}</em>
                    </span>
                  </button>
                );
              })}
            </section>
          ) : null}
          </div>
        ) : null}

        {commandPage === "units" ? (
        <div id="command-page-units" className="drawer-group production-grid" role="tabpanel" aria-label="兵车船生产">
          <div className="drawer-label">
            <Hammer size={15} />
            兵车船生产
          </div>
          {productionGroups.map((group) => (
            <section key={group.id} className="side-category">
              <div className="side-category-label">{group.label}</div>
              {group.ids.map((id) => {
                const status = productionCards.find((card) => card.id === id)?.status ?? productionStatus(snapshot, id, selectedIds);
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`production-card-${id}`}
                    className={["production-card", status.kind, status.selectedSource ? "selected-source" : "", matchGuidance.focus.productionIds.includes(id) ? "guided" : ""]
                      .filter(Boolean)
                      .join(" ")}
                    disabled={status.disabled}
                    title={status.reason}
                    onClick={() => {
                      if (!status.disabled) enqueueProductionForSelection(id, producers, selectedIds, enqueue);
                    }}
                  >
                    <span className={`production-glyph ${productionMeta[id].icon}`} aria-hidden="true">
                      <span />
                    </span>
                    <span className="production-copy">
                      <span className="production-name">{definitions[id].label}</span>
                      <span className="production-role">{productionMeta[id].role}</span>
                      <span className="production-tags">
                        {productionTags(id).map((tag) => (
                          <small key={tag}>{tag}</small>
                        ))}
                      </span>
                    </span>
                    <span className="production-side">
                      <strong>{definitions[id].cost}</strong>
                      <em>{status.progress ?? buildTimeText(id)}</em>
                      <em>{status.label}</em>
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
          <div className="producer-queues" data-testid="producer-queues">
            {producerQueueGroups.map((group) =>
              group.producers.length > 0 ? (
                <section key={group.id} className="producer-queue-group">
                  <div className="producer-queue-head">
                    <span>{group.label}</span>
                    <small>{producerSpeedText(group.producers.length)}</small>
                  </div>
                  {group.producers.map((producer, index) => (
                    <div
                      key={producer.id}
                      className={["producer-queue-row", selectedIds.includes(producer.id) ? "selected" : ""].filter(Boolean).join(" ")}
                    >
                      <button type="button" className="producer-queue-select" onClick={() => setSelectedIds([producer.id])} title="点击选中该产线">
                        <span className="producer-queue-name">
                          {definitions[producer.defId as ProductionSourceId].label} #{index + 1}
                        </span>
                      </button>
                      <span className="producer-queue-items">
                        {producer.queue.length > 0 ? (
                          producer.queue.slice(0, 5).map((item, queueIndex) => (
                            <span key={`${item.id}-${queueIndex}`} className="producer-queue-item">
                              <small>
                                {queueItemLabel(item.id)}
                                {queueIndex === 0 ? ` ${queueItemProgress(item)}% · ${queueItemEta(item)}` : ""}
                              </small>
                              <button
                                type="button"
                                className="producer-queue-cancel"
                                title={`取消${queueItemLabel(item.id)}`}
                                aria-label={`取消${queueItemLabel(item.id)}`}
                                onClick={() => {
                                  enqueue({
                                    kind: item.kind === "upgrade" ? "cancelUpgrade" : "cancelProduction",
                                    producerId: producer.id,
                                    queueIndex,
                                  });
                                }}
                              >
                                <X size={10} />
                              </button>
                            </span>
                          ))
                        ) : (
                          <small>队列为空</small>
                        )}
                      </span>
                    </div>
                  ))}
                </section>
              ) : null,
            )}
          </div>
        </div>
        ) : null}
      </aside>
    </main>
  );
}

function audioEventKey(event: SimEvent) {
  return `${event.tick}:${event.ordinal}:${event.kind}:${event.sourceId ?? "-"}:${event.targetId ?? "-"}:${event.resultCode}:${event.value ?? "-"}`;
}

function createAppSimulation(seed?: number, requestedMode?: MatchModeId, requestedDifficulty?: AiDifficulty, requestedStartingArmy?: StartingArmySize) {
  if (globalThis.location?.search.includes("scenario=building-gallery")) {
    return createBuildingGallerySimulation();
  }
  if (globalThis.location?.search.includes("scenario=alert-preview")) {
    return createAlertPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=combat-preview")) {
    return createCombatPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=command-path-preview")) {
    return createCommandPathPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=harvester-work-preview")) {
    return createHarvesterWorkPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=infantry-action-preview")) {
    return createInfantryActionPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=production-preview")) {
    return createProductionPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=pressure-preview")) {
    return createPressurePreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=traffic-follow-preview")) {
    return createTrafficFollowPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=traffic-priority-preview")) {
    return createTrafficPriorityPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=unit-readability-preview")) {
    return createUnitReadabilityPreviewSimulation();
  }
  if (globalThis.location?.search.includes("scenario=victory-preview")) {
    return createVictoryPreviewSimulation();
  }
  const matchSeed = seed ?? newSkirmishSeed();
  const mode = requestedMode ?? matchModeFromLocation();
  const difficulty = requestedDifficulty ?? aiDifficultyFromLocation();
  const startingArmySize = requestedStartingArmy ?? startingArmyFromLocation();
  return createSimulation(matchSeed, {
    randomizeStarts: true,
    startingBase: "coreOnly",
    mapVariant: mapVariantForSeed(matchSeed),
    matchMode: mode,
    aiDifficulty: difficulty,
    startingArmySize,
  });
}

function newSkirmishSeed() {
  return Math.floor(Date.now() % 1_000_000);
}

function mapVariantLabel(mapId?: string) {
  if (mapId === "four_passes") return "四门隘口";
  if (mapId === "open_basin") return "开阔盆地";
  return "鸣溪高原";
}

function matchModeFromLocation(): MatchModeId {
  const mode = new URLSearchParams(globalThis.location?.search ?? "").get("mode");
  return isMatchModeId(mode) ? mode : "1v1";
}

function aiDifficultyFromLocation(): AiDifficulty {
  const difficulty = new URLSearchParams(globalThis.location?.search ?? "").get("difficulty");
  return isAiDifficultyId(difficulty) ? difficulty : "normal";
}

function startingArmyFromLocation(): StartingArmySize {
  const army = Number(new URLSearchParams(globalThis.location?.search ?? "").get("army"));
  return army === 2 || army === 4 || army === 6 ? army : 0;
}

function MatchResultPanel({ snapshot, guidance, onRestart }: { snapshot: PlayerViewSnapshot; guidance: MatchGuidance; onRestart: () => void }) {
  const units = snapshot.entities.filter((entity) => entity.playerId === snapshot.playerId && entity.kind === "unit").length;
  const label = snapshot.result === "player1" ? "胜利" : snapshot.result === "player2" ? "失败" : "平局";
  return (
    <aside className={`match-result-panel ${snapshot.result}`} data-testid="match-result-panel" aria-live="assertive">
      <div className="panel-title result-title">
        <Swords size={16} />
        <span>{label}</span>
        <small>Tick {snapshot.tick}</small>
      </div>
      <strong>{guidance.headline}</strong>
      <p>{guidance.summary}</p>
      <div className="result-stats">
        <span>相壤 {snapshot.resources}</span>
        <span>单位 {units}</span>
        <span>完成 {guidance.completedCount}/{guidance.totalCount}</span>
      </div>
      <button type="button" className="result-restart" data-testid="result-restart-button" onClick={onRestart}>
        重开一局
      </button>
    </aside>
  );
}

function MissionGuidePanel({ guidance, onFocus }: { guidance: MatchGuidance; onFocus: () => void }) {
  const currentIndex = guidance.current ? guidance.steps.findIndex((step) => step.id === guidance.current?.id) : -1;
  const previewSteps =
    guidance.steps.length <= 8 || currentIndex < 8
      ? guidance.steps.slice(0, 8)
      : [...guidance.steps.slice(0, 7), guidance.steps[currentIndex]];
  return (
    <aside className="match-guide-panel" data-testid="match-guide" aria-live="polite">
      <div className="panel-title guide-title">
        <span>作战目标</span>
        <small>
          {guidance.completedCount}/{guidance.totalCount}
        </small>
      </div>
      <div className="guide-phase">
        <strong>{guidance.phase.label}</strong>
        <p>{guidance.phase.detail}</p>
        <small>下一步：{guidance.phase.nextAction}</small>
        <div className="guide-phase-blueprints">
          {guidance.phase.recommendedBlueprintIds.map((id) => (
            <span key={id}>{buildingHandbookFor(id).label}</span>
          ))}
        </div>
      </div>
      <div className="guide-current">
        <strong>{guidance.headline}</strong>
        <p>{guidance.summary}</p>
        {guidance.current ? <small>{guidance.current.progress}</small> : null}
        <em>{guidance.focus.actionHint}</em>
        <button type="button" className="guide-focus-action" data-testid="guide-focus-action" onClick={onFocus} title="只选择或打开目标，不自动下达采集、建造、生产或攻击命令。">
          定位/打开目标
        </button>
      </div>
      <div className="guide-steps">
        {previewSteps.map((step) => (
          <GuideStepChip key={step.id} step={step} />
        ))}
      </div>
    </aside>
  );
}

function GuideStepChip({ step }: { step: GuidanceStep }) {
  const marker = step.status === "done" ? "✓" : step.status === "current" ? "●" : "·";
  return (
    <span className={`guide-step ${step.status}`} title={`${step.label}：${step.detail}`}>
      <strong>{marker}</strong>
      {step.label}
    </span>
  );
}

function BuildingManualPanel({
  cards,
  focusedBlueprints,
  onClose,
  onInspect,
}: {
  cards: { id: BuildingBlueprintId; status: ReturnType<typeof blueprintStatus> }[];
  focusedBlueprints: readonly BuildingCatalogId[];
  onClose: () => void;
  onInspect: (id: BuildingBlueprintId) => void;
}) {
  const stageRows = buildingStageSummaryRows();
  return (
    <aside className="building-manual-panel" data-testid="building-manual" aria-label="建筑手册">
      <div className="panel-title manual-title">
        <span>建筑手册</span>
        <small>7 座冻结建筑 · 只读说明</small>
        <button type="button" className="manual-close" onClick={onClose} title="关闭建筑手册">
          <X size={14} />
        </button>
      </div>
      <p className="manual-summary">按“生存/收入 → 供电 → 生产 → 扩张 → 防御”的顺序理解建筑。这里展示的是玩家决策，不会自动下达建造命令。</p>
      <div className="manual-flow" aria-label="推荐学习顺序">
        <span>主控</span>
        <span>整流</span>
        <span>发电</span>
        <span>营备</span>
        <span>装配</span>
        <span>中继</span>
        <span>截流</span>
      </div>
      <section className="manual-stage-summary" aria-label="建筑阶段总览">
        <div className="manual-stage-summary-head">
          <strong>阶段总览</strong>
          <span>先看节奏，再看单楼。</span>
        </div>
        <div className="manual-stage-grid">
          {stageRows.map((row) => (
            <article key={row.id} className="manual-stage-card">
              <strong>{row.milestone}</strong>
              <span>{row.label}</span>
              <small>{row.decision} {row.timing}</small>
            </article>
          ))}
        </div>
      </section>
      <div className="manual-list">
        {cards.map(({ id, status }) => (
          <BuildingManualRow
            key={id}
            id={id}
            entry={buildingCatalog[id]}
            status={status}
            guided={focusedBlueprints.includes(id)}
            onInspect={() => onInspect(id)}
          />
        ))}
      </div>
    </aside>
  );
}

function BuildingManualRow({
  id,
  entry,
  status,
  guided,
  onInspect,
}: {
  id: BuildingBlueprintId;
  entry: BuildingCatalogEntry;
  status: ReturnType<typeof blueprintStatus>;
  guided: boolean;
  onInspect: () => void;
}) {
  const handbook = buildingHandbookFor(id);
  return (
    <article className={`manual-building ${status.kind} ${guided ? "guided" : ""}`}>
      <div className="manual-building-head">
        <span className={`blueprint-glyph ${entry.icon}`} aria-hidden="true">
          <span />
        </span>
        <div>
          <strong>{handbook.label}</strong>
          <small>
            {entry.role} · {entry.loop} · {entry.milestone}
          </small>
        </div>
        <button type="button" onClick={onInspect} disabled={status.disabled} title={status.reason}>
          {status.disabled ? status.label : "选择蓝图"}
        </button>
      </div>
      <p>{entry.decision}</p>
      <dl className="manual-building-grid">
        <dt>战场身份</dt>
        <dd>{entry.clarity.battlefieldRole}</dd>
        <dt>摆放规则</dt>
        <dd>{entry.clarity.placementRule}</dd>
        <dt>一眼读法</dt>
        <dd>{entry.clarity.instantRead}</dd>
        <dt>投入</dt>
        <dd>{handbook.costLabel} / {handbook.buildTimeLabel}</dd>
        <dt>空间</dt>
        <dd>{handbook.footprintLabel} · {handbook.powerLabel}</dd>
        <dt>前置</dt>
        <dd>{handbook.prerequisites.join("、")}</dd>
        <dt>生产</dt>
        <dd>{handbook.produces.join("、")}</dd>
        <dt>解锁</dt>
        <dd>{handbook.unlocks.join("、")}</dd>
        <dt>时机</dt>
        <dd>{handbook.timing}</dd>
        <dt>识别</dt>
        <dd>{handbook.scoutingTell}</dd>
        <dt>反制</dt>
        <dd>{handbook.counterplay}</dd>
        <dt>风险信号</dt>
        <dd>{entry.clarity.riskTell}</dd>
      </dl>
      <div className="manual-building-tags">
        {blueprintTags(id).map((tag) => (
          <small key={tag}>{tag}</small>
        ))}
        {entry.uiCues.slice(0, 3).map((cue) => (
          <small key={cue}>{cue}</small>
        ))}
      </div>
    </article>
  );
}

function selectableGuideEntityIds(snapshot: PlayerViewSnapshot, guidance: MatchGuidance) {
  return guidance.focus.entityIds.filter((id) =>
    snapshot.entities.some(
      (entity) =>
        entity.id === id &&
        entity.playerId === snapshot.playerId &&
        (entity.kind === "unit" || entity.kind === "building" || entity.kind === "construction"),
    ),
  );
}

function initialSelectedIds(snapshot: PlayerViewSnapshot) {
  if (isScenario("building-gallery")) {
    const core = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "core_hub");
    return core ? [core.id] : [];
  }
  if (globalThis.location?.search.includes("scenario=harvester-work-preview")) {
    const harvester = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "silt_harvester");
    return harvester ? [harvester.id] : [];
  }
  if (globalThis.location?.search.includes("scenario=infantry-action-preview")) {
    return snapshot.entities
      .filter((entity) => entity.playerId === snapshot.playerId && (entity.defId === "vector_team" || entity.defId === "anchor_squad"))
      .map((entity) => entity.id);
  }
  if (globalThis.location?.search.includes("scenario=command-path-preview")) {
    return snapshot.entities
      .filter((entity) => entity.playerId === snapshot.playerId && (entity.defId === "line_skiff" || entity.defId === "mantle_tank"))
      .map((entity) => entity.id);
  }
  if (globalThis.location?.search.includes("scenario=traffic-follow-preview")) {
    const follower = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "line_skiff");
    return follower ? [follower.id] : [];
  }
  if (globalThis.location?.search.includes("scenario=traffic-priority-preview")) {
    const waiting = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "line_skiff");
    return waiting ? [waiting.id] : [];
  }
  if (!globalThis.location?.search.includes("scenario=unit-readability-preview")) return [];
  const unit = snapshot.entities.find((entity) => entity.playerId === snapshot.playerId && entity.defId === "line_skiff");
  return unit ? [unit.id] : [];
}

function isScenario(name: string) {
  return globalThis.location?.search.includes(`scenario=${name}`) ?? false;
}

function isInitialPaused() {
  return new URLSearchParams(globalThis.location?.search ?? "").get("paused") === "1";
}

function isScenarioMode() {
  return globalThis.location?.search.includes("scenario=") ?? false;
}

function runtimeErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "运行时出现未知异常";
}

type BattlefieldErrorBoundaryProps = {
  children: ReactNode;
  onRetry: () => void;
};

type BattlefieldErrorBoundaryState = {
  hasError: boolean;
};

class BattlefieldErrorBoundary extends Component<BattlefieldErrorBoundaryProps, BattlefieldErrorBoundaryState> {
  state: BattlefieldErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): BattlefieldErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="battlefield battlefield-fault" data-testid="battlefield-fault">
          <div>
            <strong>战场渲染暂时不可用</strong>
            <span>仿真仍可通过右侧控制恢复；可以重新挂载战场渲染器。</span>
            <button type="button" onClick={this.props.onRetry}>
              重新载入战场
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function StartScreen({
  mode,
  difficulty,
  startingArmySize,
  onModeChange,
  onDifficultyChange,
  onStartingArmyChange,
  onStart,
}: {
  mode: MatchModeId;
  difficulty: AiDifficulty;
  startingArmySize: StartingArmySize;
  onModeChange: (mode: MatchModeId) => void;
  onDifficultyChange: (difficulty: AiDifficulty) => void;
  onStartingArmyChange: (size: StartingArmySize) => void;
  onStart: () => void;
}) {
  return (
    <section className="start-screen" data-testid="start-screen" aria-label="开始游戏">
      <div className="start-screen-panel">
        <div className="start-kicker">LOCAL SKIRMISH / 1V1</div>
        <h2>暮环协议</h2>
        <p>准备进入灰盒遭遇战。双方从单一主控枢纽开始，建立经济、生产部队并摧毁敌方核心。</p>
        <label className="match-mode-picker">
          <span>遭遇战模式</span>
          <select value={mode} data-testid="match-mode-select" onChange={(event) => onModeChange(event.target.value as MatchModeId)}>
            {matchModeOrder.map((modeId) => (
              <option key={modeId} value={modeId}>
                {matchModeLabels[modeId]}
              </option>
            ))}
          </select>
        </label>
        <label className="match-mode-picker">
          <span>AI 难度</span>
          <select value={difficulty} data-testid="ai-difficulty-select" onChange={(event) => onDifficultyChange(event.target.value as AiDifficulty)}>
            {aiDifficultyOrder.map((difficultyId) => (
              <option key={difficultyId} value={difficultyId}>
                {aiDifficultyLabels[difficultyId]}
              </option>
            ))}
          </select>
          <small>{aiDifficultyDescriptions[difficulty]}</small>
        </label>
        <label className="match-mode-picker">
          <span>初始部队数（双方）</span>
          <select value={startingArmySize} data-testid="starting-army-select" onChange={(event) => onStartingArmyChange(Number(event.target.value) as StartingArmySize)}>
            <option value={0}>0 支</option>
            <option value={2}>2 支</option>
            <option value={4}>4 支</option>
            <option value={6}>6 支</option>
          </select>
          <small>玩家与 AI 使用相同的初始部队编制。</small>
        </label>
        <button type="button" className="start-game-button" data-testid="start-game-button" onClick={onStart}>
          <Play size={17} />
          开始游戏
        </button>
        <small>多颜色阵营 · 随机地图布局 · 按队伍判定胜负 · 本局种子启动后生成</small>
      </div>
    </section>
  );
}

function RuntimeFaultPanel({ message, onRestart, onRecover }: { message: string; onRestart: () => void; onRecover: () => void }) {
  return (
    <aside className="runtime-fault-panel" data-testid="runtime-fault-panel" role="alert">
      <strong>对局已暂停</strong>
      <span>{message}</span>
      <div>
        <button type="button" onClick={onRecover}>
          恢复战场
        </button>
        <button type="button" onClick={onRestart}>
          重开一局
        </button>
      </div>
    </aside>
  );
}

function StatusPill({ icon, label, value, testId }: { icon: React.ReactNode; label: string; value: string; testId?: string }) {
  return (
    <div className="status-pill" data-testid={testId}>
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MatchRoster({ players }: { players?: PlayerViewSnapshot["players"] }) {
  if (!players || players.length < 3) return null;
  return (
    <div className="match-roster" data-testid="match-roster" aria-label="参战队伍">
      {players.map((player) => (
        <span key={player.id} className={`roster-player ${player.colorId}`} title={`队伍 ${player.teamId}`}>
          <i aria-hidden="true" />
          {player.label}
        </span>
      ))}
    </div>
  );
}

function BuildingProfilePanel({ entry, entity, stateProfile }: { entry: BuildingCatalogEntry; entity?: Entity; stateProfile?: BuildingStateProfile }) {
  const state = stateProfile?.stateLabel ?? (entity?.kind === "construction" ? "施工中" : entity?.completed ? "已完工" : "未完工");
  const visualSpec = buildingVisualSpecFor(entry.id);
  return (
    <div className={`building-profile ${stateProfile?.healthState ?? "stable"}`}>
      <div className="building-profile-head">
        <strong>{entry.role}</strong>
        <span>
          {entry.stage} · {state}
        </span>
      </div>
      {stateProfile?.progressRatio !== undefined ? (
        <div className="building-progress" aria-label={`施工进度 ${Math.round(stateProfile.progressRatio * 100)}%`}>
          <span style={{ width: `${Math.round(stateProfile.progressRatio * 100)}%` }} />
          <em>{Math.round(stateProfile.progressRatio * 100)}%</em>
        </div>
      ) : null}
      <p>{entry.decision}</p>
      <div className="building-profile-grid">
        {stateProfile ? (
          <>
            <span>状态</span>
            <em>
              结构 {Math.round(stateProfile.healthRatio * 100)}%
              {stateProfile.powerLimited ? " · 低电降效" : ""}
            </em>
          </>
        ) : null}
        <span>剪影</span>
        <em>{entry.silhouette}</em>
        <span>战场身份</span>
        <em>{entry.clarity.battlefieldRole}</em>
        <span>摆放</span>
        <em>{entry.clarity.placementRule}</em>
        <span>一眼读法</span>
        <em>{entry.clarity.instantRead}</em>
        <span>资产</span>
        <em>{visualSpec.assetId} · {visualSpec.topSilhouette}</em>
        <span>Blender</span>
        <em>{visualSpec.blenderObjectPrefix} · {visualSpec.blenderBrief}</em>
        <span>预算</span>
        <em>目标 {visualSpec.meshBudget.target} / 上限 {visualSpec.meshBudget.max} 个主要部件</em>
        <span>反制</span>
        <em>{entry.counterplay}</em>
        <span>原创禁区</span>
        <em>{visualSpec.originalityGuardrails.join("；")}</em>
      </div>
      <div className="building-profile-checks">
        {[...(stateProfile?.statusTags ?? []), ...entry.acceptance.slice(0, 3)].map((item) => (
          <small key={item}>{item}</small>
        ))}
      </div>
    </div>
  );
}

function UnitReadabilityPanel({ profile, groupCount }: { profile: UnitReadabilityProfile; groupCount: number }) {
  return (
    <div className={`unit-readability ${profile.riskLevel}`} data-testid="unit-readability">
      <div className="unit-readability-head">
        <strong>{profile.role}</strong>
        <span>
          {groupCount > 1 ? `编队 ${groupCount} 单位 · ` : ""}
          {profile.riskLabel} · HP {Math.round(profile.hpRatio * 100)}%
        </span>
      </div>
      <div className="unit-readability-grid">
        <span>任务</span>
        <em>{profile.task}</em>
        <span>护甲</span>
        <em>{profile.armor}</em>
        <span>射程</span>
        <em>{profile.range}</em>
        <span>机动</span>
        <em>{profile.formationPace ? `${profile.speed} · ${profile.formationPace}` : profile.speed}</em>
        {profile.navigation ? (
          <>
            <span>导航</span>
            <em>{profile.navigation}</em>
          </>
        ) : null}
      </div>
      <div className="unit-readability-tags">
        {profile.tags.map((tag) => (
          <small key={tag}>{tag}</small>
        ))}
        {profile.target ? <small>目标 {Math.round(profile.target.x)},{Math.round(profile.target.z)}</small> : null}
      </div>
    </div>
  );
}

function AudioSlider({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (value: number) => void }) {
  return (
    <label className="audio-slider">
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <strong>{Math.round(value * 100)}%</strong>
    </label>
  );
}

function audioStatusText(status: "locked" | "ready" | "muted" | "unsupported") {
  if (status === "ready") return "已启用";
  if (status === "muted") return "已静音";
  if (status === "unsupported") return "浏览器不支持";
  return "待点击解锁";
}

function MiniMap({ snapshot, selectedIds, alerts }: { snapshot: PlayerViewSnapshot; selectedIds: EntityId[]; alerts: TacticalAlert[] }) {
  const dots = snapshot.entities.filter((entity) => entity.kind !== "resource" || (entity.resources ?? 0) > 0);
  const commandLines = selectedMinimapCommandLines(snapshot, selectedIds);
  return (
    <div className="minimap">
      <div className="minimap-alert-strip" aria-live="polite">
        {alerts.slice(0, 2).map((alert) => (
          <span key={alert.id} className={`minimap-alert-label ${alert.kind}`}>
            {edgeIndicatorLabel(alert)}
          </span>
        ))}
      </div>
      {commandLines.length > 0 ? (
        <svg className="minimap-command-lines" viewBox="0 0 96 96" preserveAspectRatio="none" aria-hidden="true">
          {commandLines.map((line) => (
            <line key={`${line.id}-${line.kind}`} className={`minimap-command-line ${line.kind}`} x1={line.from.x} y1={line.from.z} x2={line.to.x} y2={line.to.z} />
          ))}
        </svg>
      ) : null}
      {commandLines.map((line) => (
        <span key={`${line.id}-${line.kind}-target`} className={`minimap-command-target ${line.kind}`} style={minimapPositionPercent(line.to)} />
      ))}
      {dots.map((entity) => (
        <span
          key={entity.id}
          className={`dot p${entity.playerId} ${selectedIds.includes(entity.id) ? "selected" : ""}`}
          style={{ left: `${(entity.x / 96) * 100}%`, top: `${(entity.z / 96) * 100}%` }}
        />
      ))}
      {alerts
        .filter((alert) => alert.x !== undefined && alert.z !== undefined)
        .slice(0, 5)
        .map((alert) => (
          <span
            key={alert.id}
            className={`minimap-alert-ping ${alert.kind}`}
            style={alertPositionPercent(alert)}
            title={edgeIndicatorLabel(alert)}
          />
        ))}
    </div>
  );
}

function TacticalAlertOverlay({ alert, onFocus }: { alert?: TacticalAlert; onFocus: (alert: TacticalAlert) => void }) {
  if (!alert) return null;
  const style = edgeIndicatorStyle(alert);
  const label = edgeIndicatorLabel(alert);
  if (style) {
    return (
      <div className={`edge-alert ${alert.kind}`} data-testid="tactical-alert" style={style} aria-live="polite">
        <span className="edge-alert-arrow" />
        <span className="edge-alert-copy">
          <strong>{label}</strong>
          <small>{tacticalResponseHint(alert)}</small>
        </span>
        {alert.targetId ? (
          <button type="button" onClick={() => onFocus(alert)} title="只选中并定位警报目标，不自动下达移动或攻击命令。">
            定位
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`global-alert ${alert.kind}`} data-testid="tactical-alert" aria-live="polite">
      <strong>{label}</strong>
      <small>{tacticalResponseHint(alert)}</small>
    </div>
  );
}

function toggleId(ids: EntityId[], id: EntityId) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

function enqueueProductionForSelection(
  unitId: DefinitionId,
  producers: Entity[],
  selectedIds: EntityId[],
  enqueue: (command: Command) => void,
) {
  const selectedProducer = producers.find((entity) => selectedIds.includes(entity.id) && canProduce(entity, unitId));
  const producer = selectedProducer ?? producers.filter((entity) => canProduce(entity, unitId)).sort((a, b) => a.queue.length - b.queue.length || a.id - b.id)[0];
  if (producer) enqueue({ kind: "enqueueProduction", producerId: producer.id, unitId });
}

function enqueueUpgradeForSelection(upgradeId: UpgradeId, producers: Entity[], selectedIds: EntityId[], enqueue: (command: Command) => void) {
  const producer = producers.find((entity) => selectedIds.includes(entity.id) && entity.defId === "tech_foundry") ?? producers.find((entity) => entity.defId === "tech_foundry");
  if (producer) enqueue({ kind: "enqueueUpgrade", producerId: producer.id, upgradeId });
}

function handleBlueprintClick(
  id: BuildingBlueprintId,
  status: ReturnType<typeof blueprintStatus>,
  enqueue: (command: Command) => void,
  setBlueprint: (id: DefinitionId | null) => void,
) {
  if (status.disabled) return;
  if (status.kind === "pending") {
    setBlueprint(id);
    return;
  }
  enqueue({ kind: "enqueueBuilding", playerId: 1, buildingId: id });
}

function canProduce(entity: Entity, id: DefinitionId) {
  if (entity.defId === "silt_vein") return false;
  return definitions[entity.defId].canProduce?.includes(id) ?? false;
}

function isProducer(entity: Entity) {
  if (entity.defId === "silt_vein") return false;
  return entity.defId === "tech_foundry" || Boolean(definitions[entity.defId].canProduce?.length);
}

function isHudEvent(event: PlayerViewSnapshot["recentEvents"][number]) {
  return event.kind !== "weaponFire" && event.kind !== "damage";
}

function blueprintStatus(snapshot: PlayerViewSnapshot, id: BuildingBlueprintId) {
  if (id === "core_hub") {
    return { disabled: true, kind: "locked", label: "初始核心", reason: "主控枢纽是开局核心，本切片不支持重建。" };
  }
  const def = definitions[id];
  const pending = snapshot.pendingPlacements?.[id] ?? 0;
  if (pending > 0) {
    return {
      disabled: false,
      kind: "pending",
      label: pending > 1 ? `待放置×${pending}` : "待放置",
      reason: `${def.label} 已完成，点击后在建造网络内放置。`,
      progress: "完成",
    };
  }
  const queued = snapshot.buildingQueue?.find((item) => item.id === id);
  if (queued) {
    return {
      disabled: true,
      kind: "queued",
      label: "建造中",
      reason: `${def.label} 正在主控施工队列中。`,
      progress: `${Math.round(((queued.totalTicks - queued.remainingTicks) / queued.totalTicks) * 100)}%`,
    };
  }
  const missingPrereq = (def.prerequisites ?? []).find((prereq) => !hasCompletedDefinition(snapshot, prereq));
  if (missingPrereq) {
    return {
      disabled: true,
      kind: "locked",
      label: `缺${definitions[missingPrereq].label}`,
      reason: `需要先完成 ${definitions[missingPrereq].label}。`,
    };
  }
  if (snapshot.resources < def.cost) {
    return { disabled: true, kind: "shortage", label: "缺相壤", reason: `相壤不足：需要 ${def.cost}。` };
  }
  return { disabled: false, kind: "ready", label: "可建", reason: `${definitions[id].label} 蓝图。` };
}

function hasCompletedDefinition(snapshot: PlayerViewSnapshot, id: DefinitionId) {
  return snapshot.entities.some((entity) => entity.playerId === snapshot.playerId && entity.defId === id && entity.completed);
}

function powerText(id: DefinitionId) {
  const def = definitions[id];
  if (def.powerSupply) return `电 +${def.powerSupply}`;
  if (def.powerDemand) return `电 -${def.powerDemand}`;
  return "电 0";
}

function blueprintTags(id: BuildingBlueprintId) {
  const def = definitions[id];
  const tags = [`${def.footprint}×${def.footprint}`, powerText(id), buildingCatalog[id].loop];
  if (id === "core_hub") tags.push("网络 11");
  if (id === "relay_pylon") tags.push("网络 9");
  if ((id === "cutoff_tower" || id === "flak_tower" || id === "missile_tower") && def.weaponId) tags.push(`射程 ${weapons[def.weaponId].range}`);
  if (id === "flak_tower") tags.push("只打空军");
  if (id === "missile_tower") tags.push("地空双用");
  if (id === "rectifier") tags.push("卸载点");
  if (id === "barracks_pod") tags.push("产锚枪班");
  if (id === "assembly_dock") tags.push("产机具");
  return tags;
}

function buildTimeText(id: DefinitionId) {
  const ticks = definitions[id].buildTicks;
  if (ticks === 0) return "开局";
  return `${Math.round(ticks / TICKS_PER_SECOND)}s`;
}

function queueItemLabel(id: DefinitionId | UpgradeId) {
  return id in technologies ? technologies[id as UpgradeId].label : definitions[id as DefinitionId].label;
}

function queueItemProgress(item: Entity["queue"][number]) {
  return Math.round(((item.totalTicks - item.remainingTicks) / item.totalTicks) * 100);
}

function queueItemEta(item: Entity["queue"][number]) {
  const seconds = Math.ceil(item.remainingTicks / TICKS_PER_SECOND);
  return seconds <= 0 ? "完成" : `${seconds}s`;
}

function producerSpeedText(count: number) {
  const bonus = Math.max(0, count - 1) * 0.5;
  return bonus > 0 ? `${count} 座 · +${bonus.toFixed(1)}%` : `${count} 座`;
}

function productionStatus(snapshot: PlayerViewSnapshot, id: ProductionUnitId, selectedIds: EntityId[]) {
  const sourceId = productionMeta[id].source;
  const sourceLabel = definitions[sourceId].label;
  const sources = completedProducersFor(snapshot, id);
  const selectedSource = sources.some((entity) => selectedIds.includes(entity.id));
  const def = definitions[id];

  if (!hasCompletedDefinition(snapshot, sourceId)) {
    return { disabled: true, kind: "locked", label: `缺${sourceLabel}`, reason: `需要先完成 ${sourceLabel}。`, selectedSource };
  }
  const missingUnitPrerequisite = (def.prerequisites ?? []).find((prerequisite) => !hasCompletedDefinition(snapshot, prerequisite));
  if (missingUnitPrerequisite) {
    return {
      disabled: true,
      kind: "locked",
      label: `缺${definitions[missingUnitPrerequisite].label}`,
      reason: `需要先完成 ${definitions[missingUnitPrerequisite].label}。`,
      selectedSource,
    };
  }
  if (id === "bulwark_car" && !hasCompletedDefinition(snapshot, "tech_foundry")) {
    return { disabled: true, kind: "locked", label: "缺构型所", reason: "需要先完成构型所。", selectedSource };
  }
  if (id === "bulwark_car" && !snapshot.upgrades.reinforced_permit) {
    return { disabled: true, kind: "locked", label: "缺许可", reason: "需要在构型所完成重构许可。", selectedSource };
  }
  if (sources.length === 0) {
    return { disabled: true, kind: "locked", label: "无产线", reason: `没有可用的 ${sourceLabel}。`, selectedSource };
  }
  if (snapshot.resources < def.cost) {
    return { disabled: true, kind: "shortage", label: "缺相壤", reason: `相壤不足：需要 ${def.cost}。`, selectedSource };
  }

  const chosen = sources.find((entity) => selectedIds.includes(entity.id)) ?? [...sources].sort((a, b) => a.queue.length - b.queue.length || a.id - b.id)[0];
  const queued = chosen.queue.find((item) => item.id === id);
  return {
    disabled: false,
    kind: "ready",
    label: queued ? "排队中" : selectedSource ? "选中产线" : "可生产",
    reason: `${definitions[id].label} 将由 ${sourceLabel} 生产。`,
    selectedSource,
    progress: queued ? `${Math.round(((queued.totalTicks - queued.remainingTicks) / queued.totalTicks) * 100)}%` : undefined,
  };
}

function technologyStatus(snapshot: PlayerViewSnapshot, id: UpgradeId, selectedIds: EntityId[]) {
  const technology = technologies[id];
  const foundries = snapshot.entities.filter((entity) => entity.playerId === snapshot.playerId && entity.defId === "tech_foundry" && entity.completed);
  const selectedSource = foundries.some((entity) => selectedIds.includes(entity.id));
  const queued = foundries.some((entity) => entity.queue.some((item) => item.id === id));
  const missingPrerequisite = technology.prerequisites.find((prerequisite) => !hasCompletedDefinition(snapshot, prerequisite));
  if (missingPrerequisite) {
    return { disabled: true, kind: "locked", label: `缺${definitions[missingPrerequisite].label}`, reason: `需要先完成 ${definitions[missingPrerequisite].label}。`, selectedSource };
  }
  const missingUpgrade = technology.upgradePrerequisites?.find((prerequisite) => !snapshot.upgrades[prerequisite]);
  if (missingUpgrade) {
    return { disabled: true, kind: "locked", label: `缺${technologies[missingUpgrade].label}`, reason: `需要先完成 ${technologies[missingUpgrade].label}。`, selectedSource };
  }
  if (snapshot.upgrades[id]) {
    return { disabled: true, kind: "locked", label: "已完成", reason: `${technology.label} 已完成。`, selectedSource };
  }
  if (foundries.length === 0) {
    return { disabled: true, kind: "locked", label: "缺构型所", reason: "需要先完成构型所。", selectedSource };
  }
  if (queued) {
    return { disabled: true, kind: "ready", label: "研究中", reason: `${technology.label} 已在构型所队列中。`, selectedSource };
  }
  if (snapshot.resources < technology.cost) {
    return { disabled: true, kind: "shortage", label: "缺相壤", reason: `相壤不足：需要 ${technology.cost}。`, selectedSource };
  }
  return { disabled: false, kind: "ready", label: selectedSource ? "选中研究所" : "可研究", reason: `在构型所研究${technology.label}。`, selectedSource };
}

function completedProducersFor(snapshot: PlayerViewSnapshot, id: DefinitionId) {
  return snapshot.entities.filter((entity) => entity.playerId === snapshot.playerId && entity.completed && canProduce(entity, id));
}

function productionTags(id: ProductionUnitId) {
  const def = definitions[id];
  const meta = productionMeta[id];
  const tags = [`源:${definitions[meta.source].label}`, buildTimeText(id), meta.counter];
  if (def.weaponId) tags.push(`射程 ${weapons[def.weaponId].range}`);
  if (def.canHarvest) tags.push("采集");
  if (def.domain === "air") tags.push("空中");
  if (def.domain === "water") tags.push("水面");
  if (id === "magnetic_soldier") tags.push("重甲克制");
  if (id === "machine_gunner") tags.push("人员压制");
  if (id === "missile_trooper") tags.push("地空双用");
  if (id === "military_dog") tags.push("只打人员");
  tags.push(armorText(def.armor));
  return tags;
}

function armorText(armor: string) {
  if (armor === "personnel") return "人员";
  if (armor === "light") return "轻型";
  if (armor === "heavy") return "重型";
  if (armor === "utility") return "机具";
  return "结构";
}

function buildingCues(snapshot: PlayerViewSnapshot, entity: Entity) {
  if (entity.defId === "silt_vein") return [];
  const def = definitions[entity.defId];
  const cues: string[] = [...(buildingCatalogFor(entity.defId)?.uiCues ?? [])];
  cues.push(...buildingOverlayLabels(snapshot, entity));
  if (entity.defId === "core_hub") cues.push("建造网络 11");
  if (entity.defId === "rectifier") cues.push("采析卸载点");
  if (entity.defId === "relay_pylon") cues.push("建造网络 9");
  if (def.weaponId) cues.push(`射程 ${weapons[def.weaponId].range}`);
  if (def.canProduce?.some((id) => definitions[id].kind === "unit") && entity.rally) cues.push(`集结点 ${entity.rally.x},${entity.rally.z}`);
  if (def.powerSupply) cues.push(`供电 +${def.powerSupply}`);
  if (def.powerDemand) cues.push(`耗电 -${def.powerDemand}`);
  return [...new Set(cues)];
}
