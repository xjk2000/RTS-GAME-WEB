# Runtime terrain/resource GLB drop folder

Put project-original Blender exports for terrain and resource readability assets here using stable `assetId` names.

```text
terrain_silt_vein.glb
terrain_ridge.glb
```

The runtime manifest discovers files in this folder automatically. Missing files keep using the Three.js procedural fallback and never change resource amounts, harvesting, passability, pathing, fog, AI, combat or replay hashes.
