import * as THREE from "three";
import {
  DEFAULT_RUNTIME_GLB_MANIFEST_URL,
  prototypeRuntimeGlbManifest,
  validateRuntimeGlbManifest,
  type RuntimeGlbManifest,
  type RuntimeGlbManifestItem,
} from "./runtimeGlbManifest";

export type RuntimeGlbAssetStatus = "procedural" | "declared" | "missing-source" | "loading" | "ready" | "failed";

export type RuntimeGlbAssetResolution = {
  status: RuntimeGlbAssetStatus;
  item?: RuntimeGlbManifestItem;
  object?: THREE.Object3D;
  error?: string;
};

type CacheRecord = RuntimeGlbAssetResolution & {
  source?: THREE.Object3D;
};

export class RuntimeGlbAssetLibrary {
  private readonly manifestByAssetId = new Map<string, RuntimeGlbManifestItem>();
  private readonly cache = new Map<string, CacheRecord>();

  constructor(
    manifest: RuntimeGlbManifest = prototypeRuntimeGlbManifest,
    private readonly onChange?: () => void,
  ) {
    this.replaceManifest(manifest);
  }

  replaceManifest(manifest: RuntimeGlbManifest) {
    const validation = validateRuntimeGlbManifest(manifest);
    const previousManifestByAssetId = new Map(this.manifestByAssetId);
    this.manifestByAssetId.clear();
    if (!validation.ok) {
      this.cache.set("__manifest__", {
        status: "failed",
        error: validation.errors.join("; "),
      });
      this.onChange?.();
      return validation;
    }

    this.cache.delete("__manifest__");
    const mergedManifestByAssetId = new Map(previousManifestByAssetId);
    for (const item of manifest.assets) {
      // 外部 public manifest 允许覆盖本地原型 manifest；但不能用 missing-source
      // 降级已经由 Vite 发现并打包的 GLB，否则新增模型会被旧 manifest 静默遮蔽。
      const existing = previousManifestByAssetId.get(item.assetId);
      const resolvedItem = existing?.url && !item.url ? existing : item;
      mergedManifestByAssetId.set(resolvedItem.assetId, resolvedItem);
      if (!this.cache.has(item.assetId)) {
        this.cache.set(resolvedItem.assetId, { status: resolvedItem.url ? "declared" : "missing-source", item: resolvedItem });
      }
    }
    for (const item of mergedManifestByAssetId.values()) {
      this.manifestByAssetId.set(item.assetId, item);
      if (!this.cache.has(item.assetId)) {
        this.cache.set(item.assetId, { status: item.url ? "declared" : "missing-source", item });
      }
    }
    this.onChange?.();
    return validation;
  }

  async loadManifest(url = DEFAULT_RUNTIME_GLB_MANIFEST_URL) {
    try {
      const response = await fetch(url, { cache: "no-cache" });
      if (!response.ok) return;
      const manifest = (await response.json()) as RuntimeGlbManifest;
      this.replaceManifest(manifest);
    } catch {
      // 浏览器端资产 manifest 是可选增强；读取失败时保持程序化低模 fallback，不污染仿真状态。
    }
  }

  peek(assetId: string): RuntimeGlbAssetResolution {
    const item = this.manifestByAssetId.get(assetId);
    if (!item) return { status: "procedural" };
    const cached = this.cache.get(assetId);
    if (cached?.status === "ready" && cached.source) {
      return { status: "ready", item };
    }
    return { status: cached?.status ?? (item.url ? "declared" : "missing-source"), item, error: cached?.error };
  }

  request(assetId: string): RuntimeGlbAssetResolution {
    const item = this.manifestByAssetId.get(assetId);
    if (!item) return { status: "procedural" };
    if (!item.url) return { status: "missing-source", item };

    const cached = this.cache.get(assetId);
    if (cached?.status === "ready" && cached.source) {
      return { status: "ready", item, object: cloneRuntimeAsset(cached.source, item) };
    }
    if (cached?.status === "loading" || cached?.status === "failed") {
      return { status: cached.status, item, error: cached.error };
    }

    this.cache.set(assetId, { status: "loading", item });
    void this.loadAsset(item);
    return { status: "loading", item };
  }

  dispose() {
    for (const record of this.cache.values()) {
      if (!record.source) continue;
      disposeRuntimeAsset(record.source);
    }
    this.cache.clear();
    this.manifestByAssetId.clear();
  }

  private async loadAsset(item: RuntimeGlbManifestItem) {
    try {
      if (!item.url) return;
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const gltf = await new GLTFLoader().loadAsync(item.url);
      const source = prepareRuntimeAsset(gltf.scene, item);
      this.cache.set(item.assetId, { status: "ready", item, source });
      this.onChange?.();
    } catch (error: unknown) {
      this.cache.set(item.assetId, { status: "failed", item, error: error instanceof Error ? error.message : String(error) });
      this.onChange?.();
    }
  }
}

function prepareRuntimeAsset(source: THREE.Object3D, item: RuntimeGlbManifestItem) {
  source.name = item.assetId;
  source.userData.assetId = item.assetId;
  source.userData.runtimeAssetSource = true;
  source.traverse((child) => {
    child.userData.runtimeAssetSource = true;
    if (child.userData.aimsAtTarget === true || child.name.toUpperCase().includes("TURRET_AIM")) {
      child.userData.aimsAtTarget = true;
    }
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = item.castShadow;
    mesh.receiveShadow = item.receiveShadow;
  });
  return source;
}

function cloneRuntimeAsset(source: THREE.Object3D, item: RuntimeGlbManifestItem) {
  const clone = source.clone(true);
  clone.scale.multiplyScalar(item.scale);
  clone.position.y += item.yOffset;
  clone.userData.assetId = item.assetId;
  clone.userData.runtimeAssetClone = true;
  clone.traverse((child) => {
    child.userData.runtimeAssetClone = true;
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry = mesh.geometry.clone();
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((material) => material.clone());
    else mesh.material = mesh.material.clone();
  });
  return clone;
}

function disposeRuntimeAsset(source: THREE.Object3D) {
  source.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => item.dispose());
    else material?.dispose();
  });
}
