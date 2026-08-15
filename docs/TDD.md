# 《暮环协议》TDD（技术设计文档）

| 元数据 | 值 |
| --- | --- |
| 版本 | v0.1 |
| 状态 | M0 提案，待控制原型验证 |
| 配套需求 | [RPD.md](./RPD.md)、[BuildingCatalog.md](./BuildingCatalog.md) |
| 目标 | 浏览器本地 1v1 遭遇战垂直切片 |

> 本文承接 RPD 的 P0 需求，冻结当前最小实现所需的边界；不为联机、第二阵营或 Mod 预建框架。若与 RPD 冲突，由 `rts-lead-designer` 和 `technical-director` 对齐后再变更。

## 1. 技术决策与非目标

| 项目 | 决策 | 状态 / 原因 |
| --- | --- | --- |
| 语言与构建 | TypeScript、Vite | 建议；浏览器开发与测试迭代快 |
| 战场表现 | Three.js WebGL 3D，正交俯视低模资产 | 建议；首切片优先可读性与兼容性 |
| 权威仿真 | 纯 TypeScript，无 DOM/Three.js 依赖 | 已决定；便于确定性测试和未来回放 |
| 仿真线程 | 首版主线程；出现渲染卡顿再移至 Web Worker | 已决定的渐进边界，不提前增加同步复杂度 |
| 时间模型 | 固定 20Hz，比较 30Hz 原型 | 建议待验证 |
| 地图/移动 | 网格 A* + 局部预约避障 | 已决定的最小方案 |
| 联机 | 不实现 | 非目标；若将来启用，需重新冻结同步模型 |

不使用浏览器墙钟、`Math.random()`、对象枚举顺序、异步完成顺序或渲染帧率决定资源、伤害、生产、AI 或胜负。运行时目标硬件未确认，因此本阶段只记录基线，不承诺 FPS、单位上限或加载时间。

## 2. 总体架构

```mermaid
flowchart LR
  I[键鼠输入与本地选择] --> A[InputCommandAdapter]
  AI[受限视野 AI] --> Q[CommandScheduler]
  A --> Q
  D[内容与地图定义] --> S[SimulationHost]
  Q --> S
  S --> W[权威 WorldState]
  W --> P[PlayerViewProjection]
  W --> E[SimEvent]
  P --> R[Three.js 渲染 / React HUD / 小地图]
  E --> R
  Q --> RR[QA CommandReplay]
  R -.只提交命令.-> A
```

建议目录：

```text
src/
  simulation/{core,commands,data,world,systems,replay,diagnostics}/
  client/{bootstrap,input,presentation,ui,assets}/
  content/{definitions,maps,licenses}/
  shared/{protocol,result-codes}/
tests/{unit,integration,content,smoke}/
docs/{RPD.md,TDD.md}
```

`simulation` 不可导入 `window`、DOM、Three.js 或 Web Audio；`client` 不可写入 `WorldState`。输入、UI 与 AI 必须经统一命令入口。表现事件可合并/丢弃装饰效果；权威状态、资源、电力、队列和胜负均以快照为准。

## 3. 状态所有权和 tick 生命周期

| 模块 | 唯一可写状态 | 输出 |
| --- | --- | --- |
| `SimulationClock` | tick、暂停/结束阶段 | 本轮 tick |
| `CommandScheduler` | 规范命令、每玩家序号 | 排序后的命令和结果 |
| `EntityLifecycle` | 实例 ID、创建/销毁队列 | 稳定实体集合 |
| `EconomySystem` | 余额与交易流水 | 原子借记/贷记结果 |
| `WorkOrderSystem` | 施工/生产/升级订单 | 进度、退款、完成请求 |
| `PowerSystem` | 供需和效率千分比 | 下一 tick 冻结效率 |
| `ConstructionSystem` | 占地、施工现场、建造影响区 | 完成建筑/失败原因 |
| `NavigationSystem` | 路径请求和稳定路径 | 路径或失败码 |
| `MovementSystem` | 格坐标、路径游标、拥堵计数 | 位置与重寻路请求 |
| `HarvestSystem` | 货仓、资源脉余量 | 卸载入账请求 |
| `CombatSystem` | HP、目标、冷却 | 伤害意图/死亡请求 |
| `FogSystem` | 可见、已探索、最后已知 | 玩家和 AI 视图 |
| `AiDirector` | AI 记忆、思考 tick、序号 | 下一 tick 命令 |
| `ObjectiveSystem` | 比赛结果、结束 tick | 胜负/平局事件 |

每个固定 tick 按如下顺序运行：`Begin → CommandExecution → WorkOrderProgress → NavigationAndMovement → HarvestAndUnload → CombatIntent → CombatResolution → LifecycleCommit → PowerAndFogRefresh → AIPlanning → ObjectiveCheck → HashAndProject`。同 tick 内伤害先汇总、后结算死亡，确保双毁可判平。跨模块不能直接写字段，例如采集系统只能调用 `EconomySystem.credit()`。

## 4. 确定性契约

- `TicksPerSecond = 20`，一 tick = 50ms。`requestAnimationFrame` 只累计时间并驱动 `step()`；每渲染帧最多补算 4 tick，持续落后时减慢实际时间并记录 `SIM_LAG`，不丢 tick。
- 输入默认排入 `currentTick + 1`；AI 在 tick 结束时生成下一 tick 命令。
- 权威坐标为整数厘米的 X/Z 平面；1 逻辑格 = 200cm。HP、资源、伤害、速度余数、冷却、生产进度和电力均为整数。
- `EntityId` 自 1 单调递增且不复用；类型/武器/升级等使用小写 ASCII `DefinitionId`；所有影响结果的集合按稳定 ID 升序。
- 玩法随机若需要，以 `(matchSeed,tick,entityId,purposeId,ordinal)` 驱动项目内固定 PRNG；首切片命中与伤害无随机。表现随机独立，不可回写仿真。
- 每 100 tick、比赛结束和回放检查点计算规范化状态哈希；重复测试报告首个不同 tick、命令和分系统哈希。

## 5. 命令、事件和玩家视图

```ts
type CommandEnvelope = {
  protocolVersion: number; executeTick: number; playerSlot: number;
  sequence: number; kind: CommandKind; payload: unknown;
};
type SimEvent = {
  tick: number; ordinal: number; kind: SimEventKind;
  sourceId?: bigint; targetId?: bigint; resultCode: ResultCode; value?: number;
};
```

命令：`move`、`attackEntity`、`attackMove`、`stop`、`holdGround`、`gather`、`placeBuilding`、`cancelConstruction`、`enqueueProduction`、`cancelProduction`、`enqueueUpgrade`、`cancelUpgrade`、`setRallyPoint`、`surrender`。同 tick 按 `(executeTick, playerSlot, sequence)` 排序；实体批次先去重再升序。入队验证版本、负载大小、字段与序号；执行时验证所有权、可见性、余额、前置、位置和状态。格式正确但执行失败的命令仍写入回放，作为可观察 no-op，不能部分扣款。

客户端本地选择、控制组、镜头、反馈设置和抽屉展开状态不进仿真。`PlayerViewSnapshot` 仅包含自己的实体、当前可见敌人、最后已知标记、资源/电力、生产源、可用蓝图、迷雾和最近命令结果；HUD 不可持有 `WorldState` 引用。战斗表现通过 `weaponFire` 和 `damage` 事件驱动，事件需带可定位的 `sourceId`/`targetId`；表现层可丢弃、合并或淡出这些事件，但不得回写命中、伤害、射程、冷却或目标选择。

音频表现位于 `client/audioFeedback`，只消费 `PlayerViewSnapshot.recentEvents` 与快照派生状态。首版使用 Web Audio 振荡器、包络和运行时噪声生成原创占位音效，不加载外部声音文件。事件优先级为：胜负、受击、低电、科技完成 > 建筑完成、单位就绪 > 指令确认、己方开火。高频事件必须有客户端冷却窗口，`weaponFire` 不能逐事件无限叠加播放；浏览器未被用户交互解锁 AudioContext 时静默降级。反馈设置项包含启用/静音、主音量、警报音量、战斗音量、指令音量、降低高频闪光和受击镜头震动，保存在本地 `localStorage`，不得进入回放、hash 或权威状态。

战术警报位于 `client/tacticalAlerts`，同样只消费 `PlayerViewSnapshot.recentEvents`、AI 决策诊断与快照派生状态。首版将己方受击、敌方攻击波出动、低电和胜负投影为小地图脉冲、文字条和屏幕边缘方向提示；同一目标的受击事件在短窗口内折叠，敌方攻击波只在短窗口内显示，避免警报刷屏。受击和敌袭预警可携带目标实体 ID、目标类型和处理建议，UI 可据此提供“定位”按钮；该按钮只允许改变客户端选择、关闭蓝图预览和回到普通命令模式，不得自动提交移动、攻击、修理、生产或建造命令。警报位置和建议只用于表现和定位，不改变可见性、命中、攻击目标或 AI 信息边界。

单位战术可读性位于 `client/unitReadability`，只从 `PlayerViewSnapshot.entities`、单位定义、生命值比例和 `Entity.order` 派生。它负责把稳定 ID 转成玩家可读的角色、任务、护甲、射程、机动、低血量风险和命令目标点；Three.js 可据此绘制选中单位的命令目标线与低血量形状标记。该模块不得写入 `WorldState`，也不得改变寻路、采集、目标选择、伤害或回放 hash。

建筑战场表现位于 `client/buildingPresentation`，只从 `PlayerViewSnapshot`、建筑定义和建筑目录派生选中叠加层 profile 与建筑状态 profile。首切片 7 座建筑至少覆盖：主控/中继建造网络、整流站卸载坡道、发电阵列供电场、营备舱/装配坞产线出口与集结点、中继柱网络连线、截流塔武器射程，以及低电时耗电/防御设施降效警示。建筑状态 profile 覆盖施工进度、结构生命比例、受损/危急、低电降效、近期完工和近期受击；Three.js 与 HUD 只消费这些 profile 绘制辅助几何和状态标签。叠加层不得改变扣费、卸载、供电、生产、武器射程、冷却或回放 hash。

运行时 GLB 资产管线位于 `client/assets/runtimeGlbManifest` 与 `client/assets/runtimeGlbLibrary`。浏览器默认读取 `public/assets/runtime-glb-manifest.json`，按资产注册表中的 `assetId` 选择性替换 Three.js 程序化低模；manifest 为空、读取失败、条目不合法或 `.glb` 加载失败时必须回退到程序化低模。GLB 对象只影响表现层 mesh、阴影和点击命中子对象的实体 ID 反查，不得改变 `WorldState`、命令队列、可见性、碰撞、伤害、采集、生产、AI 或回放 hash。

作战目标引导位于 `client/matchGuidance`，只从 `PlayerViewSnapshot` 派生当前推荐目标、checklist 和表现层 `focus`。它覆盖开局学习路径：确认主控枢纽、指派采析机、补发电阵列、建营备舱、扩充锚枪班、建装配坞、组织打击群、进攻敌方主控。`focus` 只允许包含战场实体 ID、建筑蓝图 ID、生产卡 ID 和操作提示文案，供 React/Three.js 高亮卡片、资源脉、采析机、产线、部队或敌方核心；目标面板的“定位/打开目标”只能修改客户端选择、蓝图预览或攻击移动准备态，不得入队采集、建造、生产或攻击命令。该模块不得持有 `SimulationHost`、不得写 `WorldState`，也不得把目标完成状态序列化进回放。目标状态随快照实时重算。验收以单元测试和浏览器 DOM smoke 证明：不同建筑/生产/胜负状态会推进到正确提示与高亮目标，点击定位不会改变权威 hash。

浏览器可提供 QA-only 场景参数 `?scenario=combat-preview`，用于在默认镜头内构造立即交火状态，稳定验证战斗表现。该入口不得出现在正式菜单，不得作为玩家可用作弊或测试命令。

## 6. 数据、地图和内容校验

内容定义为严格 JSON，构建前使用 Zod（或等价 schema）校验：重复 ID、缺失引用、非法范围、循环前置、地图越界、重叠占地、不可达资源、资源/出生不对称和许可台账缺项均阻断入局。显示名和本地化文本绝不可作为权威引用。

定义至少包括 `unit`、`building`、`weapon`、`armor`、`upgrade`、`terrain`、`map`，并参与内容哈希。玩法定义与表现资产 ID 分离；缺表现资产时开发构建可显示原创中性占位并报警，候选/发布构建必须失败。

首切片建筑定义以 RPD 和 [BuildingCatalog.md](./BuildingCatalog.md) 的 7 座建筑为冻结范围，技术层不得用显示名作为引用。每个 `building` 定义至少包含 `id`、`kind`、`cost`、`buildTicks`、`hp`、`armor`、`footprint`、`vision`，并按需要包含 `powerSupply`、`powerDemand`、`canProduce`、`prerequisites`、`weaponId` 和 `presentationAssetId`。候选构建前，以下建筑均必须有可校验数据、原创表现资产或明确占位状态：

| ID | 建筑 | 权威字段重点 | 系统依赖 | 表现资产验收 |
| --- | --- | --- | --- | --- |
| `core_hub` | 主控枢纽 | `powerSupply`、`canProduce`、5 格占地、胜负目标标记 | Construction、Power、Objective、Fog | 高核心与四向支架；选中显示建造网络范围 |
| `rectifier` | 整流站 | `powerDemand`、4 格占地、卸载点角色 | Harvest、Economy、Navigation、Fog | 双罐与管线；选中显示卸载坡道和矿线提示 |
| `power_array` | 发电阵列 | `powerSupply`、3 格占地 | Power、Construction、UI | 展开板面；低电/供电读数能在 HUD 对应 |
| `barracks_pod` | 营备舱 | `canProduce: anchor_squad`、3 格占地 | Production、Power、Rally、UI | 分段长舱；产线出口和集结点叠加层可见 |
| `assembly_dock` | 装配坞 | `prerequisites: barracks_pod`、`canProduce` 车辆/采析机、4 格占地 | Production、TechPrerequisite、Rally、Economy | U 型船坞；车辆出口方向、产线出口和集结线一致 |
| `relay_pylon` | 中继柱 | `powerDemand`、2 格占地、建造网络投射源 | ConstructionNetwork、Power、Fog | 细高信标；选中显示网络范围和中继连线，断网只影响新施工 |
| `cutoff_tower` | 截流塔 | `weaponId`、`powerDemand`、2 格占地 | Combat、Power、Fog、VFX | 武器塔剪影；选中显示射程，开火事件驱动光束/命中反馈 |

建筑实现采用“定义 → 仿真 → 表现 → 验证”四段追踪，避免出现 UI 有按钮但仿真无规则、或数据存在但玩家看不懂的半成品。

| 建筑 | 定义文件要求 | 仿真验收点 | 客户端验收点 | 自动化/人工证据 |
| --- | --- | --- | --- | --- |
| `core_hub` | 初始实体、`cost:0`、供电、施工列表、胜负标记 | 开局生成；摧毁触发失败；同 tick 双毁判平 | 默认镜头内最高剪影；选择后显示网络圈 | 胜负测试、视觉 smoke |
| `rectifier` | 卸载角色、耗电、占地和视野 | 采析机只在有效整流站卸载；死亡后不再入账 | 卸载点/管线形态清楚 | 资源守恒、采集往返测试 |
| `power_array` | 供电字段、成本、施工时间 | 供需变化在下一 tick 冻结；低电效率稳定 | HUD 供需/效率联动 | `T-PWR-FIXED` |
| `barracks_pod` | `canProduce` 只包含早期人员单位 | 独立队列、取消退款、集结点 | 生产队列和集结线可读 | 生产/退款/集结点测试 |
| `assembly_dock` | 前置为营备舱；产出车辆/采析机/重装 | 前置缺失安全失败；升级许可控制重装 | U 型出口方向与出厂点一致 | 前置、生产、升级测试 |
| `relay_pylon` | 网络源、耗电、低耐久 | 新施工需在连通网络内；断网不关闭已完工建筑 | 网络范围圈和节点剪影明显 | 占地/网络/断网测试 |
| `cutoff_tower` | 绑定 `tower_cutoff` 武器和耗电 | 射程/冷却/低电缩放不受表现层影响 | 射程圈、炮头、开火光束 | 战斗边界、VFX smoke |

地图为 `96×96` 逻辑格，包含高程、通行、可建造、地形标签、资源、出生点、坡道和装饰锚点。A* 的邻居遍历采用固定顺序；路径失败、动态阻挡、目标失效和卡死均返回稳定原因码。单位先按实体 ID 提案移动，再按固定优先级解决格预约；连续 40 tick 无进展时重寻路，200 tick 无进展时撤回最近可达格并记 `PATH_STUCK_RECOVERED`。

`licenses.json` 为每个打包资产记录 `asset_id`、来源、作者/权利人、许可证与版本、取得日期、允许范围、修改、署名、证据路径、文件哈希、审查人和状态。许可证缺失、不兼容或标为阻断风险即停止构建。

## 7. 系统规则落地

- `EconomySystem` 是余额唯一 Owner；订单接受时全额借记，未开始取消 100% 退款，开始后按 RPD 公式向下取整，采析机死亡时货仓不入账。
- `PowerSystem` 以整数千分比实现 `clamp(supply*1000/demand,350,1000)`；仅缩放工作订单和截流塔冷却恢复。
- `ConstructionSystem` 只允许主控枢纽创建结构订单；影响格通过已连通的主控/中继网络计算；断网只禁止新施工。
- `CombatSystem` 使用定义中的护甲倍率；射击时再核验目标有效/可见性；伤害在同 tick 聚合后由 `EntityLifecycle` 提交。
- `FogSystem` 每 tick 以固定 ID 发射者顺序更新；台地 +2 格视野、悬崖遮挡由地图 LOS 查询决定；AI 的 `IAiWorldView` 不暴露隐藏实体。
- `AiDirector` 每 20 tick 思考一次，所有决策只转换为普通命令；日志最少包含 `tick,player_id,reason,action,resource_balance,known_army_value`，并避免完整不可信载荷与任何敏感值。

## 8. QA 回放、测试与质量门禁

QA 回放格式：头部包含 schema、模拟兼容版本、build/content/map hash、tick rate、seed 和玩家配置；正文包含规范命令、检查点哈希和最终结果。首切片不提供玩家回放 UI。未来存档只在完整 tick 边界序列化权威状态，并使用版本、校验和、临时文件和原子替换；这不进入 M3 实现。

| 测试 ID | 证据 |
| --- | --- |
| `T-SIM-DET` | 相同 seed/命令重复 10 次，全部检查点哈希一致；不同渲染节奏不改变结果 |
| `T-CMD-ORDER` | 同 tick 命令排序、拒绝、可见性与 no-op 无部分提交 |
| `T-ECO-CONS` | 采集、消费、取消、货物损失后的资源守恒 |
| `T-BLD-PLACE` | 占地/网络/前置失败不扣款；断网后不可扩建、既有建筑仍工作 |
| `T-BLD-CATALOG` | 7 座冻结建筑均存在稳定 ID、权威定义、占地、电力/生产/武器字段、HUD 蓝图状态、选中叠加层 profile、建筑状态 profile 和资产台账记录 |
| `T-ASSET-GLB` | 运行时 GLB manifest 必须引用已登记、Blender-ready 的 assetId；URL 只能指向应用内 `.glb`；缺失或加载失败时浏览器继续使用程序化低模 fallback 且不改变权威状态 |
| `T-PWR-FIXED` | 低电只影响指定系统，计算结果稳定 |
| `T-CBT-MATRIX` | 克制矩阵与同 tick 双毁结果可重复 |
| `T-MAP-VALID` | 可达性、资源、出口、路径/面积对称性校验 |
| `T-FOG-BOUNDARY` | 三态迷雾、最后已知与 AI 信息隔离 |
| `T-AI-FAIR` | AI 无作弊资源/视野，能完成基本循环，并记录可定位的决策日志 |
| `T-DATA-VALID` | 坏 ID、缺引用、非法值、循环和许可缺项在加载前失败；当前首版由 `npm run validate:content` 覆盖定义、地图、资产注册表和许可台账一致性 |
| `T-UI-AUTHORITY` | HUD 仅消费快照并产生命令；四锚点在代表性 1080p 下不重叠；浏览器 smoke 覆盖桌面默认局、目标引导、重开、胜利复盘、6 个 QA 场景，以及移动端默认局、建筑手册和战术警报；诊断 HUD、单位战术可读性、建筑表现和战术警报只展示非权威路径、命令、实体、事件、AI 决策诊断和 tick 指标；警报定位不得自动下达权威命令 |
| `T-ORG-GATE` | 许可台账、相似性审查和原创命名检查有记录 |

代表性压力场景为 96×96 地图、两方各一座基地、四台采析机、40 个作战单位、迷雾和 AI 同时运行。当前实现由 `npm run scenario:stress` 输出结构化报告：`seed`、最终 tick、胜负、权威 hash、经济采样、幸存统计、路径请求、真实 A* 搜索、缓存命中、失败/最长路径、AI 决策日志和 tick 耗时基线。压力态中的额外单位通过 `qaSpawnCompletedUnit()` 构造，该接口只允许自动化场景和测试使用，不接入玩家命令、UI 或经济流程。

当前基线样例（2026-08-10，本地 Node/Vitest 环境，seed `20260810`）：最终 tick `1360`、结果 `running`、final hash `02fd8698`、注入 40 个作战单位 + 2 台额外采析机、路径请求 `26233`、真实 A* 搜索 `168`、缓存命中 `26065`、路径失败 `0`、最长路径 `125`、最长权威 tick 约 `31ms`。该数值是优化入口，不是已承诺性能预算。

构建体积基线：Three.js 战场表现通过 `React.lazy` 从主入口拆出，当前生产构建主入口约 `345 kB`，独立 `ThreeBattlefield` chunk 约 `577 kB`，`GLTFLoader` 约 `45 kB`。首屏入口已经不再同步加载 WebGL 战场，但渲染 chunk 仍是后续性能优化对象；不得通过提高警告阈值伪装为优化完成。

## 9. 实施顺序与风险

1. M0：冻结本文件、RPD、内容 schema、稳定 ID、命令与结果码。
2. M1：纯仿真 + 浏览器选择/镜头/移动/攻击；先通过 `T-SIM-DET`。
3. M2：接入资源、订单、施工、电力、胜负及相关守恒测试。
4. M3：接入地图/迷雾/AI/HUD/原创占位内容，运行回放与压力基线。

主要风险是浏览器大规模单位下的主线程卡顿、20Hz 对拥堵的精度、经济正反馈与 AI 不作弊时的进攻强度。对应措施分别是先测量再决定 Worker 边界、比较 20/30Hz 原型、以版本化模拟调整一个变量、记录 AI 决策与路径失败。联机、第二阵营、玩家存档和最终美术均须在 M3 验收后另开设计/技术决策门。
