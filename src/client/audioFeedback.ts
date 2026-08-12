import type { MatchResult, PlayerViewSnapshot, SimEvent } from "../simulation/types";

export type AudioSettings = {
  enabled: boolean;
  masterVolume: number;
  alertVolume: number;
  combatVolume: number;
  uiVolume: number;
  reducedFlash: boolean;
  cameraShake: boolean;
};

export type AudioCueKind =
  | "commandOk"
  | "commandReject"
  | "buildingComplete"
  | "unitReady"
  | "upgradeComplete"
  | "weaponOwn"
  | "underAttack"
  | "lowPower"
  | "victory"
  | "defeat";

export type AudioCue = {
  kind: AudioCueKind;
  priority: "low" | "normal" | "high";
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  enabled: true,
  masterVolume: 0.55,
  alertVolume: 0.72,
  combatVolume: 0.36,
  uiVolume: 0.5,
  reducedFlash: false,
  cameraShake: true,
};

const STORAGE_KEY = "duskline.audio.settings.v1";

const commandEventKinds = new Set([
  "move",
  "attackMove",
  "attackEntity",
  "stop",
  "gather",
  "placeBuilding",
  "cancelConstruction",
  "enqueueProduction",
  "cancelProduction",
  "enqueueUpgrade",
  "cancelUpgrade",
  "setRallyPoint",
  "surrender",
]);

const cueCooldownMs: Record<AudioCueKind, number> = {
  commandOk: 90,
  commandReject: 220,
  buildingComplete: 700,
  unitReady: 420,
  upgradeComplete: 900,
  weaponOwn: 140,
  underAttack: 1800,
  lowPower: 5500,
  victory: 5000,
  defeat: 5000,
};

export function loadAudioSettings(): AudioSettings {
  if (typeof localStorage === "undefined") return DEFAULT_AUDIO_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_AUDIO_SETTINGS;
    return normalizeAudioSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }
}

export function saveAudioSettings(settings: AudioSettings) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeAudioSettings(settings)));
}

export function normalizeAudioSettings(input: Partial<AudioSettings>): AudioSettings {
  return {
    enabled: input.enabled ?? DEFAULT_AUDIO_SETTINGS.enabled,
    masterVolume: clampVolume(input.masterVolume ?? DEFAULT_AUDIO_SETTINGS.masterVolume),
    alertVolume: clampVolume(input.alertVolume ?? DEFAULT_AUDIO_SETTINGS.alertVolume),
    combatVolume: clampVolume(input.combatVolume ?? DEFAULT_AUDIO_SETTINGS.combatVolume),
    uiVolume: clampVolume(input.uiVolume ?? DEFAULT_AUDIO_SETTINGS.uiVolume),
    reducedFlash: input.reducedFlash ?? DEFAULT_AUDIO_SETTINGS.reducedFlash,
    cameraShake: input.cameraShake ?? DEFAULT_AUDIO_SETTINGS.cameraShake,
  };
}

export function audioCuesForEvents(snapshot: PlayerViewSnapshot, events: SimEvent[]): AudioCue[] {
  const entityById = new Map(snapshot.entities.map((entity) => [entity.id, entity]));
  const cues: AudioCue[] = [];

  for (const event of events) {
    if (event.resultCode !== "OK") {
      if (commandEventKinds.has(event.kind)) cues.push({ kind: "commandReject", priority: "high" });
      continue;
    }

    if (commandEventKinds.has(event.kind)) {
      cues.push({ kind: "commandOk", priority: "low" });
      continue;
    }

    const source = event.sourceId ? entityById.get(event.sourceId) : undefined;
    const target = event.targetId ? entityById.get(event.targetId) : undefined;
    const sourceIsOwn = source?.playerId === snapshot.playerId;
    const targetIsOwn = target?.playerId === snapshot.playerId;

    if (event.kind === "buildingComplete" && sourceIsOwn) cues.push({ kind: "buildingComplete", priority: "normal" });
    else if (event.kind === "unitReady" && sourceIsOwn) cues.push({ kind: "unitReady", priority: "normal" });
    else if (event.kind === "upgradeComplete" && sourceIsOwn) cues.push({ kind: "upgradeComplete", priority: "high" });
    else if (event.kind === "weaponFire" && sourceIsOwn) cues.push({ kind: "weaponOwn", priority: "low" });
    else if ((event.kind === "weaponFire" || event.kind === "damage") && targetIsOwn) cues.push({ kind: "underAttack", priority: "high" });
  }

  return collapseCues(cues);
}

export function audioCuesForSnapshotState(snapshot: PlayerViewSnapshot, previousResult: MatchResult | undefined, wasLowPower: boolean) {
  const cues: AudioCue[] = [];
  const isLowPower = snapshot.powerDemand > snapshot.powerSupply;
  if (isLowPower && !wasLowPower) cues.push({ kind: "lowPower", priority: "high" });
  if (previousResult === "running" && snapshot.result === "player1") cues.push({ kind: "victory", priority: "high" });
  if (previousResult === "running" && snapshot.result === "player2") cues.push({ kind: "defeat", priority: "high" });
  return { cues, isLowPower, result: snapshot.result };
}

export class ProceduralAudioEngine {
  private context?: AudioContext;
  private master?: GainNode;
  private settings = DEFAULT_AUDIO_SETTINGS;
  private lastCueAt = new Map<AudioCueKind, number>();

  setSettings(settings: AudioSettings) {
    this.settings = normalizeAudioSettings(settings);
    if (this.master) this.master.gain.value = this.settings.enabled ? this.settings.masterVolume : 0;
  }

  async resume() {
    if (!this.settings.enabled) return "muted" as const;
    const context = this.ensureContext();
    if (!context) return "unsupported" as const;
    if (context.state !== "running") await context.resume();
    return context.state === "running" ? ("ready" as const) : ("locked" as const);
  }

  play(cue: AudioCue) {
    if (!this.settings.enabled) return;
    const context = this.ensureContext();
    if (!context || context.state !== "running") return;

    const nowMs = performance.now();
    const lastAt = this.lastCueAt.get(cue.kind) ?? Number.NEGATIVE_INFINITY;
    if (nowMs - lastAt < cueCooldownMs[cue.kind]) return;
    this.lastCueAt.set(cue.kind, nowMs);

    if (cue.priority === "high") {
      // 高优先级警报不抢占仿真，只通过更高音量和更长包络保证可听性。
      this.master?.gain.setTargetAtTime(this.settings.masterVolume, context.currentTime, 0.01);
    }

    switch (cue.kind) {
      case "commandOk":
        this.tone(420, 0.055, "triangle", this.settings.uiVolume * 0.22);
        this.tone(610, 0.07, "sine", this.settings.uiVolume * 0.14, 0.025);
        break;
      case "commandReject":
        this.tone(180, 0.09, "sawtooth", this.settings.alertVolume * 0.28);
        this.tone(132, 0.12, "square", this.settings.alertVolume * 0.12, 0.07);
        break;
      case "buildingComplete":
        this.tone(260, 0.16, "triangle", this.settings.alertVolume * 0.16);
        this.tone(390, 0.18, "triangle", this.settings.alertVolume * 0.18, 0.08);
        this.tone(520, 0.22, "sine", this.settings.alertVolume * 0.16, 0.16);
        break;
      case "unitReady":
        this.tone(520, 0.075, "square", this.settings.uiVolume * 0.16);
        this.tone(740, 0.075, "triangle", this.settings.uiVolume * 0.14, 0.1);
        break;
      case "upgradeComplete":
        this.tone(330, 0.18, "sine", this.settings.alertVolume * 0.18);
        this.tone(495, 0.2, "sine", this.settings.alertVolume * 0.16, 0.08);
        this.tone(660, 0.24, "triangle", this.settings.alertVolume * 0.15, 0.18);
        break;
      case "weaponOwn":
        this.tone(820, 0.045, "square", this.settings.combatVolume * 0.13);
        this.noise(0.055, this.settings.combatVolume * 0.035);
        break;
      case "underAttack":
        this.noise(0.16, this.settings.alertVolume * 0.16);
        this.tone(210, 0.2, "sawtooth", this.settings.alertVolume * 0.18);
        this.tone(150, 0.18, "triangle", this.settings.alertVolume * 0.16, 0.17);
        break;
      case "lowPower":
        this.tone(240, 0.18, "triangle", this.settings.alertVolume * 0.18);
        this.tone(190, 0.22, "triangle", this.settings.alertVolume * 0.18, 0.19);
        break;
      case "victory":
        this.tone(392, 0.22, "sine", this.settings.alertVolume * 0.18);
        this.tone(523, 0.24, "sine", this.settings.alertVolume * 0.16, 0.18);
        this.tone(784, 0.36, "triangle", this.settings.alertVolume * 0.16, 0.36);
        break;
      case "defeat":
        this.tone(260, 0.28, "triangle", this.settings.alertVolume * 0.18);
        this.tone(196, 0.36, "sawtooth", this.settings.alertVolume * 0.14, 0.2);
        this.tone(130, 0.45, "sine", this.settings.alertVolume * 0.12, 0.42);
        break;
    }
  }

  private ensureContext() {
    if (typeof window === "undefined") return undefined;
    if (!this.context) {
      const AudioContextCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return undefined;
      this.context = new AudioContextCtor();
      this.master = this.context.createGain();
      this.master.gain.value = this.settings.enabled ? this.settings.masterVolume : 0;
      this.master.connect(this.context.destination);
    }
    return this.context;
  }

  private tone(frequency: number, durationSeconds: number, type: OscillatorType, gainValue: number, delaySeconds = 0) {
    const context = this.context;
    const master = this.master;
    if (!context || !master) return;
    const start = context.currentTime + delaySeconds;
    const end = start + durationSeconds;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainValue), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
  }

  private noise(durationSeconds: number, gainValue: number, delaySeconds = 0) {
    const context = this.context;
    const master = this.master;
    if (!context || !master) return;
    const sampleCount = Math.max(1, Math.floor(context.sampleRate * durationSeconds));
    const buffer = context.createBuffer(1, sampleCount, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }
    const source = context.createBufferSource();
    const gain = context.createGain();
    const start = context.currentTime + delaySeconds;
    gain.gain.setValueAtTime(gainValue, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSeconds);
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(master);
    source.start(start);
    source.stop(start + durationSeconds + 0.02);
  }
}

function collapseCues(cues: AudioCue[]) {
  const rank: Record<AudioCue["priority"], number> = { low: 0, normal: 1, high: 2 };
  const byKind = new Map<AudioCueKind, AudioCue>();
  for (const cue of cues) {
    const existing = byKind.get(cue.kind);
    if (!existing || rank[cue.priority] > rank[existing.priority]) byKind.set(cue.kind, cue);
  }
  return [...byKind.values()].sort((a, b) => rank[b.priority] - rank[a.priority]);
}

function clampVolume(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
