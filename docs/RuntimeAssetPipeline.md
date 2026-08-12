# Three.js / Blender 运行时资产管线

| 状态 | 内容 |
| --- | --- |
| 当前目标 | 让浏览器战场可以按 `assetId` 接入 Blender 导出的 `.glb`，同时保留程序化低模 fallback |
| 默认 manifest | 代码内 `prototypeRuntimeGlbManifest`；浏览器可选读取 `public/assets/runtime-glb-manifest.json` 覆盖 |
| GLB 首选投放目录 | `src/client/assets/buildings/`、`src/client/assets/units/`、`src/client/assets/terrain/` |
| 类型与校验 | `src/client/assets/runtimeGlbManifest.ts` |
| 浏览器加载器 | `src/client/assets/runtimeGlbLibrary.ts` |
| 渲染接入点 | `src/client/ThreeBattlefield.tsx` |

## 1. 运行方式

当前游戏仍以 Three.js 程序化低模作为安全 fallback。7 座冻结建筑：主控枢纽 `building_core_hub_lowpoly`、整流站 `building_rectifier_lowpoly`、发电阵列 `building_power_array_lowpoly`、营备舱 `building_barracks_pod_lowpoly`、装配坞 `building_assembly_dock_lowpoly`、中继柱 `building_relay_pylon_lowpoly` 与截流塔 `building_cutoff_tower_lowpoly` 均已经由 Blender CLI 生成 `.blend/.glb` 并会被 Vite 发现为 `bundled`。单位资产管线也已接入：4 个可玩单位均有 GLB 槽位，当前采析机 `unit_silt_harvester`、锚枪班 `unit_anchor_squad`、巡线艇 `unit_line_skiff` 与垒破车 `unit_bulwark_car` 已由 Blender CLI 生成 `.blend/.glb` 并会被发现为 `bundled`。地形/资源可读性资产开始接入：相壤矿脉 `terrain_silt_vein` 和盐玻岩脊 `terrain_ridge` 已有 Blender `.blend/.glb`，仅替换资源点和 cliff/rock 装饰表现，不改变资源数、采集、通行或寻路。代码内 manifest 会通过 Vite 发现：

```text
src/client/assets/buildings/{assetId}.glb
src/client/assets/units/{assetId}.glb
src/client/assets/terrain/{assetId}.glb
```

当前已生成文件：

- `art/source/buildings/building_core_hub_lowpoly.blend`
- `src/client/assets/buildings/building_core_hub_lowpoly.glb`
- `art/reviews/buildings/building_core_hub_lowpoly.png`
- `art/reviews/buildings/building_gallery_core_hub_glb_smoke.png`
- `art/source/buildings/building_rectifier_lowpoly.blend`
- `src/client/assets/buildings/building_rectifier_lowpoly.glb`
- `art/reviews/buildings/building_rectifier_lowpoly.png`
- `art/source/buildings/building_power_array_lowpoly.blend`
- `src/client/assets/buildings/building_power_array_lowpoly.glb`
- `art/reviews/buildings/building_power_array_lowpoly.png`
- `art/source/buildings/building_barracks_pod_lowpoly.blend`
- `src/client/assets/buildings/building_barracks_pod_lowpoly.glb`
- `art/reviews/buildings/building_barracks_pod_lowpoly.png`
- `art/reviews/buildings/building_gallery_barracks_pod_glb_smoke.png`
- `art/source/buildings/building_assembly_dock_lowpoly.blend`
- `src/client/assets/buildings/building_assembly_dock_lowpoly.glb`
- `art/reviews/buildings/building_assembly_dock_lowpoly.png`
- `art/source/buildings/building_relay_pylon_lowpoly.blend`
- `src/client/assets/buildings/building_relay_pylon_lowpoly.glb`
- `art/reviews/buildings/building_relay_pylon_lowpoly.png`
- `art/source/buildings/building_cutoff_tower_lowpoly.blend`
- `src/client/assets/buildings/building_cutoff_tower_lowpoly.glb`
- `art/reviews/buildings/building_cutoff_tower_lowpoly.png`
- `art/source/units/unit_silt_harvester.blend`
- `src/client/assets/units/unit_silt_harvester.glb`
- `art/reviews/units/unit_silt_harvester.png`
- `art/source/units/unit_anchor_squad.blend`
- `src/client/assets/units/unit_anchor_squad.glb`
- `art/reviews/units/unit_anchor_squad.png`
- `art/source/units/unit_line_skiff.blend`
- `src/client/assets/units/unit_line_skiff.glb`
- `art/reviews/units/unit_line_skiff.png`
- `art/source/units/unit_bulwark_car.blend`
- `src/client/assets/units/unit_bulwark_car.glb`
- `art/reviews/units/unit_bulwark_car.png`
- `art/source/terrain/terrain_silt_vein.blend`
- `src/client/assets/terrain/terrain_silt_vein.glb`
- `art/reviews/terrain/terrain_silt_vein.png`
- `art/source/terrain/terrain_ridge.blend`
- `src/client/assets/terrain/terrain_ridge.glb`
- `art/reviews/terrain/terrain_ridge.png`

可复现生成命令：

```bash
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_core_hub_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_rectifier_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_power_array_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_barracks_pod_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_assembly_dock_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_relay_pylon_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_cutoff_tower_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_silt_harvester_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_anchor_squad_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_line_skiff_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_bulwark_car_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_silt_vein_asset.py
DISABLE_TELEMETRY=true /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_terrain_ridge_asset.py
```

浏览器启动时还会尝试读取可选覆盖文件：

```text
/assets/runtime-glb-manifest.json
```

如果 public manifest 缺失、加载失败，某条资产仍是 `missing-source`，或者某个 `.glb` 加载失败，战场会继续使用对应建筑、单位或资源点的程序化低模，不影响仿真、AI、回放 hash、资源、伤害、采集或选择逻辑。public manifest 以 `assetId` 合并覆盖，不会用旧的 `missing-source` 条目降级或移除已经由 Vite 发现并打包的本地 GLB。

## 2. manifest 条目格式

```json
{
  "assetId": "building_core_hub_lowpoly",
  "url": "/assets/buildings/building_core_hub_lowpoly.glb",
  "scope": "building",
  "definitionId": "core_hub",
  "blenderObjectPrefix": "DA_BLD_core_hub",
  "expectedRootName": "DA_BLD_core_hub_ROOT",
  "source": "project-original-blender",
  "availability": "bundled",
  "sourcePath": "src/client/assets/buildings/building_core_hub_lowpoly.glb",
  "scale": 1,
  "yOffset": 0,
  "castShadow": true,
  "receiveShadow": true,
  "maxFileSizeKb": 768
}
```

字段要求：

- `assetId` 必须已登记在 `src/client/assets/assetRegistry.ts`。
- `definitionId` 存在时必须匹配资产注册表中的玩法定义；纯地形/资源表现资产可以不绑定玩法定义。
- `blenderObjectPrefix` 必须匹配建筑、单位或地形资产规格中的前缀。
- `availability: "missing-source"` 表示当前继续使用程序化低模；`availability: "bundled"` 表示必须提供可加载 `url`。
- `url` 必须指向应用内 `.glb`，不允许运行时引用外部 URL。
- `source` 当前只允许 `project-original-blender`。
- `scale`、`yOffset` 和 `maxFileSizeKb` 必须在校验范围内。

## 3. 建模到浏览器的交接顺序

```mermaid
flowchart LR
  B["Blender 建模<br/>对象前缀 DA_BLD_* / DA_UNIT_*"] --> E["导出 .glb<br/>src/client/assets/buildings 或 units"]
  E --> M["登记 manifest<br/>availability / assetId / url / scale / 预算"]
  M --> V["npm run validate:content<br/>manifest 与注册表校验"]
  V --> R["Three.js Runtime<br/>优先 GLB，失败 fallback"]
  R --> G["building-gallery<br/>浏览器视觉验收"]
```

## 4. 验收清单

- `npm test` 中 `tests/runtimeGlbManifest.test.ts` 通过。
- `npm run validate:content` 通过。
- `?scenario=building-gallery` 中 7 座建筑可选中、可定位，GLB 或 fallback 状态不影响选择；常规开局、单位预览和生产预览中，4 个可玩单位、相壤矿脉和盐玻岩脊 GLB 或 fallback 状态不影响采集、选择、寻路、攻击、生产、通行或升级锁定提示。
- 任何新增 `.glb` 都必须同步许可台账；外部素材或生成式资产未登记前不能进入候选演示。
- 运行时 GLB 只属于表现层，不得改变 `WorldState`、命令执行、伤害、采集、生产、AI 或 hash。
