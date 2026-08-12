# Runtime unit GLB drop folder

Put project-original Blender exports for playable units here using the asset id from `src/client/assets/unitVisualSpecs.ts`.

```text
unit_silt_harvester.glb
unit_anchor_squad.glb
unit_line_skiff.glb
unit_bulwark_car.glb
```

The runtime manifest discovers files in this folder automatically. Missing files remain `missing-source` and keep using the Three.js procedural fallback.
