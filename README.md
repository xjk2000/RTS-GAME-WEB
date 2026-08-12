# 暮环协议 RTS 垂直切片

一个浏览器本地运行的原创基地建设 RTS 原型。当前版本使用 React + TypeScript + Three.js，仿真层保持纯 TypeScript，不依赖 DOM 或 Three.js。

## 运行

```bash
npm install
npm run dev
```

默认地址：

```text
http://127.0.0.1:5173/
```

## 当前可玩内容

- 本地 1v1 人机遭遇战，双方镜像使用原创阵营“织垣联社”。
- 96x96 原创灰盒地图《鸣隙台地》。
- 资源采集、建造、生产、电力、战斗、战争迷雾、基础 AI、胜负与重开。
- 战斗单位开火时会显示短暂光束和命中脉冲，用于定位交火来源与受击目标。
- 己方单位/建筑受击时，小地图会出现脉冲点和文字警报，屏幕边缘会显示方向提示；低电和胜负也会进入同一警报通道。
- 受击警报会给出简短处理建议；若警报绑定到己方单位/建筑，边缘提示上的“定位”按钮只会选中该目标并打开状态信息，不会自动下达移动、攻击或修理命令。
- 选中单位时，底部面板会显示单位角色、当前任务、护甲、射程、机动和低血量风险；战场会用命令目标线标出移动、攻击移动、攻击或采集目标。
- 左上角作战目标面板会根据当前快照给出开局 checklist：确认主控、采集相壤、补电、建营备舱、扩充部队、建装配坞、组织打击群并进攻敌方核心；当前目标会高亮相关战场实体、建筑蓝图卡或生产卡。
- 诊断 HUD 显示 tick 耗时、路径请求/失败、单位规模、命令数和 AI 决策日志。
- 三种战斗单位：锚枪班、巡线艇、垒破车；一个采集单位：采析机。
- Three.js 程序化低模资产与可替换 GLB 资产注册表；主控、整流、发电、营备、装配、中继、防御塔已有不同建筑剪影、战场身份、摆放规则、一眼读法和风险信号。
- 原创 Web Audio 程序化音效：指令确认/拒绝、建筑完成、单位就绪、科技完成、交火、受击、低电和胜负提示；声音只消费快照和事件，不影响仿真。
- 顶部反馈设置可调主音量、警报、战斗和指令音量，并提供降低高频闪光、受击镜头震动和完全静音开关。
- 右下角建造栏以 7 张建筑索引卡展示主控、整流、发电、营备、装配、中继和防御塔，卡片包含原创图形符号、成本、占地、施工时间、电力/系统标签和可建/锁定/资源不足状态。
- 建筑索引卡和选中面板已接入建筑产品目录：显示每座建筑的阶段、定位、玩家决策、战场身份、摆放规则、剪影识别、反制点和验收提示，避免建筑只表现为“按钮”。
- 生产区已升级为 4 张单位卡与 1 张科技卡，展示单位角色、来源建筑、生产时间、射程/装甲或采集标签，以及无产线、缺许可、资源不足、可生产/排队中等状态。

## 操作

- 左键选择单位，拖框多选，Shift 追加选择。
- 右键对地移动、对资源采集、对敌攻击。
- 建造栏选择建筑卡后，战场会显示半透明建筑蓝图、占地格和合法/非法原因；左键放置。
- 主控枢纽蓝图作为建筑索引显示但不可重建；装配坞等前置未满足时会在卡片上显示锁定原因。
- 单位生产卡会自动选择当前选中的生产建筑；未选生产建筑时会使用第一条可用产线。垒破车需要先在装配坞研究“重构许可”。
- 选中施工现场可取消施工；选中生产建筑可取消当前生产/升级队列。
- 选中生产建筑后右键地面可设置集结点。
- 选中建筑会显示对应功能叠加层：主控/中继显示建造网络，中继额外显示网络连线，整流站显示采析卸载坡道和矿线提示，发电阵列显示供电场，生产建筑显示产线出口与集结点，截流塔显示射程；低电时耗电/防御设施会出现降效警示。
- 建筑状态现在也有独立反馈：施工现场显示进度环，建筑完工会触发短暂战场脉冲，受损/危急建筑会出现形状警戒标记；HUD 建筑资料卡同步显示施工百分比、结构比例、低电降效、刚完工和刚受击标签。
- 选中单位会显示当前命令目标线；受损单位会出现非纯颜色的警戒环/三角标记，方便在俯视战场里快速找回濒危目标。
- 观察左下小地图和屏幕边缘警报，可以快速定位己方受击位置、低电状态和胜负结果。
- 观察左上作战目标，按提示依次完成采集、发电、生产和进攻；高亮卡片/战场箭头会指出当前该点哪里。“定位/打开目标”只会选中相关己方单位/建筑、打开可用蓝图或切到攻击移动准备态，不会自动下达采集、建造、生产或攻击命令。
- A 进入攻击移动模式，下一次左键下达攻击移动。
- S 停止当前选中单位。
- Ctrl + 数字 保存控制组，数字键召回控制组。
- 方向键平移镜头，鼠标滚轮缩放镜头。
- 顶部喇叭按钮打开反馈设置；浏览器需要一次玩家点击来解锁 Web Audio。

## 验证

```bash
npm run typecheck
npm test
npm run validate:content
npm run scenario:stress
npm run build
npm audit --audit-level=moderate
```

当前测试覆盖确定性哈希、QA 命令回放、诊断信息非权威、AI 决策日志、建造扣费与完工、取消退款、低电生产效率、集结点、采集入账、迷雾记忆、投降胜负、音频 cue 路由、战术警报投影与响应建议、单位战术可读性派生、建筑功能/状态表现派生、作战目标引导派生、反馈设置归一化、40 作战单位压力场景，以及内容/许可台账。

`npm run scenario:stress` 会运行可复现的 96x96 地图压力场景：先用标准命令推进开局，再通过 QA-only 注入构造双方合计 40 个作战单位和额外采析机，最后输出 seed、最终 tick、胜负、权威 hash、经济采样、幸存统计、路径请求/真实 A* 搜索/缓存命中、AI 诊断与 tick 耗时基线。

浏览器视觉 QA 可打开 `http://127.0.0.1:5173/?scenario=combat-preview`（若 Vite 改用其他端口则替换端口）。该入口只用于验证战斗光束、命中脉冲和 HUD 表现，不属于正式遭遇战模式。

生产区视觉 QA 可打开 `http://127.0.0.1:5173/?scenario=production-preview`。该入口会生成已完成营备舱与装配坞，并保留垒破车的“缺重构许可”状态，用于检查单位卡的可生产、缺科技、可研究和来源产线提示。

建筑资产视觉 QA 可打开 `http://127.0.0.1:5173/?scenario=building-gallery`。该入口会在画廊区域摆出 7 座冻结建筑，默认打开建筑手册并选中主控枢纽，用于检查 assetId、Blender 对象前缀、俯视剪影、资料卡和功能叠加层，不会自动提交建造、生产或攻击命令。

战术警报视觉 QA 可打开 `http://127.0.0.1:5173/?scenario=alert-preview`。该入口会生成一个己方建筑被攻击的局面，用于检查小地图受击脉冲、文字警报、屏幕边缘方向提示和“定位”按钮。

单位可读性视觉 QA 可打开 `http://127.0.0.1:5173/?scenario=unit-readability-preview`。该入口会自动选中一台受损巡线艇并下达攻击移动，同时在附近摆出完整单位阵容，用于检查单位角色/任务/危险态面板、命令目标线、低生命形状标记和 4 个单位 GLB 的运行时加载。

## 资产与原创性

当前可见资产主要由项目内 Three.js 基础几何程序化生成；7 座冻结建筑、4 个可玩单位、相壤矿脉资源点和盐玻岩脊地形装饰均已额外提供 Blender CLI 生成的原创 `.blend/.glb` 资产，运行时会优先加载这些 GLB。当前音效由 Web Audio 振荡器与运行时噪声程序化生成，没有使用或解包任何现有 RTS 的专有资产。建筑产品包见 `docs/BuildingCatalog.md`，资产台账见 `src/content/licenses/licenses.json`。

建筑资产已经按 7 座冻结建筑拆成独立规格：`src/client/assets/buildingVisualSpecs.ts` 定义 assetId、Blender 对象前缀、俯视剪影、关键识别符号和基础几何签名，`src/client/assets/assetRegistry.ts` 将它们登记为 Blender-ready 的 `project-original` 资产。单位资产接入同一条管线：`src/client/assets/unitVisualSpecs.ts` 为采析机、锚枪班、巡线艇和垒破车预留 GLB 槽位；当前 4 个单位均为 `bundled`。相壤矿脉 `terrain_silt_vein` 和盐玻岩脊 `terrain_ridge` 作为地形/资源可读性资产进入 `terrain` scope，只替换表现，不改变资源数量、采集、通行、路径或回放 hash。`src/client/assets/runtimeGlbManifest.ts` 会为建筑、单位和地形资源资产预留运行时槽位；GLB 缺失时 Three.js 会继续使用程序化低模 fallback，不影响对局。

Blender 社区 MCP 或 Blender CLI 导出的 GLB 应放入对应目录：建筑使用 `src/client/assets/buildings/`，单位使用 `src/client/assets/units/`，地形/资源使用 `src/client/assets/terrain/`；文件名沿用 assetId，例如 `building_core_hub_lowpoly.glb`、`unit_silt_harvester.glb`、`unit_anchor_squad.glb`、`unit_line_skiff.glb`、`unit_bulwark_car.glb`、`terrain_silt_vein.glb` 或 `terrain_ridge.glb`；根对象建议命名为 `DA_BLD_core_hub_ROOT`、`DA_UNIT_silt_harvester_ROOT`、`DA_UNIT_anchor_squad_ROOT`、`DA_UNIT_line_skiff_ROOT`、`DA_UNIT_bulwark_car_ROOT`、`DA_TERRAIN_silt_vein_ROOT` 或 `DA_TERRAIN_ridge_ROOT`。只要 assetId、Blender 对象前缀和许可台账保持一致，运行时会优先加载 GLB，失败时回退到程序化模型。

`docs/BlenderAssetBrief.md` 是当前建筑建模交接包，汇总每座建筑的玩法身份、摆放规则、一眼读法、风险信号、Mesh 预算、原创禁区和验收点。可用 `npm run asset:brief` 从代码数据重新导出同格式 Markdown，用于检查文档和运行时目录是否仍然一致。

浏览器运行时 GLB 接入管线见 `docs/RuntimeAssetPipeline.md`：代码内 manifest 会先发现 `src/client/assets/buildings/`、`src/client/assets/units/` 和 `src/client/assets/terrain/` 下的 GLB，随后可选读取 `public/assets/runtime-glb-manifest.json` 作为按 assetId 合并的覆盖；当前 7 座冻结建筑、4 个可玩单位、相壤矿脉资源点和盐玻岩脊地形装饰均为 `bundled`。manifest 缺失、槽位未绑定或 `.glb` 加载失败时会继续使用程序化低模 fallback，不影响仿真、AI、回放 hash、采集或选择逻辑。

## 已知限制

- 还不是完整商业 RTS：缺少最终美术、最终混音/音乐、战役、第二阵营、正式回放 UI、联机和完整平衡。
- 当前 AI 是基础规则 AI，只证明公平信息边界和基本进攻循环。
- Vite 构建会提示 Three.js 首包超过 500 kB，后续优化期应做代码拆分或资源懒加载。
- 本轮 Browser 插件后续访问 localhost 被 URL policy 拦截，桌面截图已验证过一次，移动端浏览器验证未完成。
