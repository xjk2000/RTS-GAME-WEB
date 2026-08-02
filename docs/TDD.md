# 《暮环协议》/ Duskline Accord TDD（技术设计文档）

| 元数据 | 值 |
|---|---|
| 文档版本 | v0.1 |
| 日期 | 2026-08-02 |
| 状态 | 提案 / 待技术决策门确认 |
| 工程研发 Owner | `technical-director` |
| 项目最终 Owner | `studio-director` |
| 配套产品设计 | [RPD.md](./RPD.md) |
| 目标里程碑 | 本地 1v1 遭遇战垂直切片（M3） |

> 本文承接 RPD 的玩家可见规则，定义系统边界、权威状态、接口、数据、测试和失败降级。若本文与 RPD 冲突，应由 `rts-lead-designer` 与 `technical-director` 先对齐，再由 `studio-director` 裁决；不得用实现便利静默改变玩家规则。

## 1. 文档状态与决策图例

| 标记 | 含义 |
|---|---|
| **[已决定]** | 首切片共享契约；修改时必须同步 RPD、测试和兼容版本。 |
| **[建议待验证]** | 技术首选或初始预算；必须用原型、测试或测量确认。 |
| **[未来 Alpha]** | 只冻结边界，不进入首切片实现。 |
| **[非目标]** | 当前明确不实现，也不为其预建框架。 |

本文没有声称任何尚未执行的命令、测试、性能测量、导出或玩家验证已经通过。

### 1.1 当前项目事实

- **[已决定]** 平台为 PC，键盘鼠标；首个模式为本地人类对标准 AI 的 1v1 遭遇战。
- **[建议待验证]** 引擎为 Godot 4.x .NET、语言为 C#；M0 必须固定准确补丁版本、导出模板和 .NET SDK。
- **[已决定]** 表现采用 2.5D 正交视角和 3D 场景，固定镜头方位。
- **[建议待验证]** 相机俯角 48–55°，通过遮挡、选择和资产成本测试后冻结。
- **[已决定]** 权威仿真使用固定时间步并与渲染解耦。
- **[建议待验证]** 先实现 20Hz，并与 30Hz 比较高速单位、拥堵、CPU 和手感后再冻结。
- **[已决定]** 首切片只实现织垣联社，玩家与 AI 镜像使用同一内容和规则。
- **[已决定]** 首图为原创地图《鸣隙台地》，生物群落为盐玻风原。
- **[已决定]** 唯一资源为“相壤”；低电力约束使用整数千分比。
- **[已决定]** 不复制任何参考作品的资产、地图、文本、声音、专有数据表或可识别表达。

### 1.2 首切片非目标

- 联机、匹配、观战、反作弊及网络同步模型。
- 第二阵营、第三阵营、战役、剧情任务和过场。
- 用户可见存档、正式回放浏览器与回放控制 UI；这些延后至玩法 Alpha。
- 完整科技树、通用技能系统、通用 ECS、Mod SDK、数据热重载和大型地图编辑器。
- 动态地形、桥梁破坏、水域、空军、海军、英雄、驻军和超级武器。
- 建筑修理；施工现场只有完成、主动取消或被摧毁三类结束路径。
- 把“界潮”做成影响资源、视野、路径或战斗的天气系统；首切片中它只属于表现层。

## 2. RPD 需求追踪矩阵

下表是 TDD 的强制追踪入口。测试 ID 在第 18 节定义；需求或系统变更时必须同步本表。

| RPD 需求 ID | 技术系统 / 状态 Owner | 关键实现契约 | 验证入口 |
|---|---|---|---|
| `RPD-CORE-001` | `MatchBootstrap`、`SimulationHost`、`ObjectiveSystem` | 从《鸣隙台地》初始化到胜负、投降和重新开始的完整生命周期 | `T-CORE-E2E`、M3 DoD |
| `RPD-CMD-001` | `InputCommandAdapter`、`CommandScheduler`、`MovementSystem` | 选择留在客户端；移动、攻击移动、停止、警戒等都转为可回放命令并返回结果码 | `T-CMD-ORDER`、`T-CMD-FEEDBACK` |
| `RPD-SIM-001` | `SimulationClock`、全部权威系统 | 固定 tick、整数权威状态、稳定遍历、可播种随机和周期状态哈希 | `T-SIM-DET`、`REPLAY_STRESS_01` |
| `RPD-ECO-001` | `EconomySystem`、`HarvestSystem`、`WorkOrderSystem` | 相壤从资源脉到货仓再到余额守恒；扣款/退款原子执行 | `T-ECO-CONS`、`T-WORK-REFUND` |
| `RPD-BLD-001` | `ConstructionSystem`、`BuildInfluenceGrid` | 主控枢纽是唯一施工订单入口；只有连接主控枢纽的中继网络投射建造区；非法放置不扣款 | `T-BLD-PLACE`、`T-BLD-LIFECYCLE` |
| `RPD-PWR-001` | `PowerSystem`、`WorkOrderSystem`、`CombatSystem` | 低电效率影响单位生产、一次性升级和截流塔射速，不影响采集、移动和移动单位武器 | `T-PWR-FIXED` |
| `RPD-PROD-001` | `WorkOrderSystem`、各生产源 `ProductionQueueState` | 每个生产源独立队列；装配坞内单位与升级共享队列；全额扣款、状态化退款和稳定生成格 | `T-PROD-QUEUE`、`T-WORK-REFUND` |
| `RPD-CBT-001` | `CombatSystem`、`DamageResolver` | 整数护甲倍率、无随机命中/暴击/友伤、同 tick 伤害先汇总后死亡 | `T-CBT-MATRIX`、`T-CBT-SIMULTANEOUS` |
| `RPD-MAP-001` | `MapLoader`、`TerrainRegistry`、`NavigationSystem` | 96×96 原创逻辑格、四种地形、坡道、资源和出生公平性校验 | `T-MAP-VALID`、`SIM_STRESS_01` |
| `RPD-FOG-001` | `FogOfWarSystem`、`PlayerViewProjection` | 未探索/已探索/当前可见三态、最后已知记录、台地视野与悬崖遮挡 | `T-FOG-BOUNDARY` |
| `RPD-AI-001` | `AiDirector`、`IAiWorldView` | AI 只能读取同规则视野与最后已知信息，只能通过正常命令改变世界 | `T-AI-FAIR`、`T-AI-REPEAT` |
| `RPD-VIC-001` | `ObjectiveSystem` | 唯一主控枢纽被毁即败，同 tick 双毁判平，投降走命令协议 | `T-VIC-RESULT` |
| `RPD-UI-001` | `HudAdapter`、`PlayerViewSnapshot`、`PresentationEventRouter` | 左下小地图、顶部相壤/电力、底部上下文、底部横向抽屉；HUD 只读状态并提交命令 | `T-UI-ANCHORS`、`T-UI-AUTHORITY` |
| `RPD-DATA-001` | `DefinitionRegistry`、`EntityLifecycle`、`ContentValidator` | 玩法 ID、表现 ID、实例 ID 分离；引用加载期失败；规范化内容哈希 | `T-DATA-VALID`、`T-DATA-STABLE-ID` |
| `RPD-ORG-001` | `LicenseValidator`、`OriginalityGate`、构建管线 | `OR0–OR3` 风险等级、`OG0–OG3` 阶段门禁、许可台账缺失时阻断构建 | `T-ORG-BUILD`、`T-ORG-GATES` |

## 3. 总体架构

### 3.1 系统图

```mermaid
flowchart LR
    Input["Godot 输入与分离锚点 HUD"] --> Adapter["InputCommandAdapter"]
    Adapter --> Queue["确定性 CommandScheduler"]
    AI["AiDirector<br/>受限视野"] --> Queue

    Data["不可变 DefinitionRegistry<br/>内容与地图哈希"] --> Host["SimulationHost"]
    Queue --> Host
    Host --> Pipeline["固定阶段 SystemPipeline"]
    Pipeline --> World["权威 WorldState"]
    World --> Pipeline

    World --> Projection["PlayerViewProjection"]
    Pipeline --> SimEvents["SimEvent"]
    SimEvents --> PEvents["PresentationEventRouter"]
    Projection --> Client["Godot 场景 / HUD / 小地图"]
    PEvents --> Client

    Queue --> Replay["QA CommandReplay"]
    Replay --> Host
    World -. "Alpha 边界" .-> Save["SaveSnapshot"]

    Client -. "禁止反写" .-> World
```

### 3.2 分层规则

1. `Rts.Simulation` 是纯 C# 权威层，不依赖 `Godot.Node`、`PhysicsServer3D`、`NavigationServer3D` 或渲染帧率。
2. `Rts.Client` 负责输入采样、镜头、选择、节点生命周期、插值、动画、VFX、音频、HUD 和资源导入。
3. UI 和 AI 都只能读取裁剪后的只读视图，并通过命令入口提交意图。
4. 权威系统按固定顺序显式调用；不使用无序全局事件总线驱动玩法。
5. 系统可读其他 Owner 的状态，但跨系统修改必须调用该 Owner 的原子方法。
6. `SimEvent` 是已经发生的事实，不能作为另一个权威系统的隐式命令。
7. 表现事件可以丢弃或合并，权威状态和 HUD 真值不得只依赖表现事件。

### 3.3 建议工程目录

```text
RTSGame.sln
global.json
docs/
  RPD.md
  TDD.md
  adr/
src/
  Rts.Simulation/
    Core/                 # Tick、整数数学、稳定 ID、哈希
    Commands/
    Events/
    Data/
    World/
    Systems/
      Economy/
      WorkOrders/
      Power/
      Construction/
      Navigation/
      Movement/
      Harvest/
      Combat/
      FogOfWar/
      AI/
      Objectives/
    Replay/
    SaveBoundary/
    Diagnostics/
  Rts.Client/
    project.godot
    Bootstrap/
    Input/
    Presentation/
    UI/
    Audio/
    Scenes/
    Content/
      Data/
      Maps/
      Presentation/
      Licenses/
tools/
  Rts.ContentValidator/
tests/
  Rts.Simulation.UnitTests/
  Rts.Simulation.IntegrationTests/
  Rts.Content.ValidationTests/
  Rts.Client.SmokeTests/
art/
  source/                 # .blend
  export/                 # .glb
```

`Rts.Client` 通过项目引用依赖 `Rts.Simulation`；仿真和数据测试不需要启动 Godot。

## 4. 模块边界与状态所有权

| 模块 / Owner | 唯一负责的权威状态 | 只读输入 | 主要输出 |
|---|---|---|---|
| `SimulationClock` | `tick`、比赛阶段、暂停推进状态 | 墙钟积累量 | 本轮 tick 编号 |
| `CommandScheduler` | 待执行命令、每玩家命令序号 | 规范化命令 | 本 tick 有序命令集、结果码 |
| `DefinitionRegistry` | 不可变玩法定义、版本和内容哈希 | 严格 DTO | 稳定定义查询 |
| `EntityLifecycle` | 实例 ID、创建/销毁队列、`nextEntityId` | 生成/死亡请求 | 稳定实体集合 |
| `EconomySystem` | 阵营相壤余额、交易流水 | 借记/贷记请求 | 原子交易结果 |
| `WorkOrderSystem` | 施工、单位、一次性升级订单及工作余数 | 资源、电力、生产源状态 | 状态转换、退款、完成请求 |
| `PowerSystem` | 供电、需求、效率千分比 | 已激活建筑 | 下 tick 冻结效率 |
| `ConstructionSystem` | 施工现场、进度、建筑占位、建造影响区 | 地图、施工订单 | 完成建筑、取消/摧毁结果 |
| `NavigationSystem` | 路径请求队列、路径结果 | 地形、动态阻挡、目标格 | 稳定路径或失败码 |
| `MovementSystem` | 位置、朝向、路径游标、移动余数、卡死计数 | 路径和空间邻居 | 位置变更、重寻路请求 |
| `HarvestSystem` | 采析机货仓、资源脉余量、采集状态 | 位置、路径结果 | 卸载入账请求 |
| `CombatSystem` | HP、目标、武器冷却工作量 | 视野、位置、护甲定义、电力 | 伤害意图、死亡请求 |
| `FogOfWarSystem` | 当前可见、已探索、最后已知记录 | 地形 LOS、视野发射者 | 玩家/AI 可见集合 |
| `AiDirector` | AI 记忆、下次思考 tick、AI 命令序号 | `IAiWorldView` | 下一 tick 命令 |
| `ObjectiveSystem` | `MatchResult`、结束 tick | 主控枢纽生存、投降命令 | 胜/负/平事件 |
| `PlayerViewProjection` | 无权威状态；生成裁剪快照 | 世界、玩家关系、迷雾 | `PlayerViewSnapshot` |
| `ReplayRecorder` | QA 回放头、命令、检查点哈希 | 已入队命令、状态哈希 | 可重复回放文件 |

同一字段不能有两个写 Owner。例如 `HarvestSystem` 不能直接增加余额，只能调用 `EconomySystem.TryCredit()`；`WorkOrderSystem` 不能直接删除建筑，只能向 `EntityLifecycle` 提交请求。

## 5. 固定时间步、坐标与确定性

### 5.1 时间模型

- **[建议待验证]** 首版 `TicksPerSecond = 20`，每 tick 代表 50ms；控制原型同时测量 30Hz。
- Godot `_Process(delta)` 只累计墙钟时间并请求 `SimulationHost.Step()`，不能直接推进伤害、收入、生产或 AI。
- 每渲染帧暂定最多补算 4 个 tick。持续落后时让游戏实际速度变慢并报告 `SIM_LAG`，不得丢弃权威 tick。
- 玩家输入默认进入 `currentTick + 1`；AI 在本 tick 结束前生成 `currentTick + 1` 命令。
- 暂停停止墙钟到 tick 的推进；镜头、选择和 HUD 动画仍可更新。
- 表现层保存前后两个只读快照，用 `alpha` 插值；插值位置永不回写仿真。

### 5.2 整数权威状态

```csharp
public readonly record struct EntityId(ulong Value);
public readonly record struct WorkOrderId(ulong Value);
public readonly record struct DefinitionId(string Value);
public readonly record struct PresentationAssetId(string Value);
public readonly record struct SimVec2(int Xcm, int Zcm);
public readonly record struct CellCoord(short X, short Z);
public readonly record struct EventId(long Tick, ushort Ordinal);
```

- 1 游戏米 = 100 仿真厘米 = Godot 1 米。
- 权威平面为 XZ；Y 值由地图高程供表现层定位，不参与任意浮点物理结算。
- 位置、速度余数、资源、HP、伤害、供需、效率、冷却和工作进度均为整数。
- 设计以秒表达的时间在内容构建时转换为 tick；转换规则和舍入方式参与内容哈希。
- 实例 `EntityId` 从 1 单调递增且永不复用，存档边界保留 `nextEntityId`。
- 影响结果的集合按稳定 ID 排序；禁止直接遍历 `Dictionary`、`HashSet` 或场景树决定结果。
- 字符串 ID 使用小写 ASCII 规范和 `StringComparer.Ordinal`，禁止文化区相关比较。

### 5.3 随机与状态哈希

- 首切片的命中、伤害、采集和退款没有随机数。
- AI 开局变体和其他确需的玩法随机使用项目内固定算法，输入键为：

```text
(matchSeed, tick, entityId, purposeId, localOrdinal)
```

- 禁止使用 `System.Random`、Godot 全局随机、时间戳或线程完成顺序决定玩法。
- 表现变化使用独立 `variant_seed`，只影响动画、VFX 或音频变体。
- 状态哈希显式按小端编码，并按玩家、实体、订单和命令稳定 ID 排序；不能依赖反射属性顺序或默认对象哈希。
- **[建议待验证]** 每 100 tick、对局结束及 QA 回放检查点生成全局哈希和分系统哈希。

## 6. 命令、事件与视图协议

### 6.1 命令信封

```csharp
public sealed record CommandEnvelope(
    ushort ProtocolVersion,
    long ExecuteTick,
    byte PlayerSlot,
    uint Sequence,
    CommandKind Kind,
    ICommandPayload Payload);
```

首切片命令类型：

- `Move`
- `AttackEntity`
- `AttackMove`
- `Stop`
- `HoldGround`
- `Gather`
- `PlaceBuilding`
- `CancelConstruction`
- `EnqueueProduction`
- `CancelProduction`
- `EnqueueUpgrade`
- `CancelUpgrade`
- `SetRallyPoint`
- `Surrender`

客户端本地状态而非仿真命令：单选、框选、选择增减、双击同类、控制组、镜头、HUD 折叠状态。单次选择上限暂定为 60，由客户端和命令规范化共同校验；第 17 节的 256 只是恶意输入安全上限。

命令契约：

1. 入队时检查协议版本、负载大小、字段格式和序号；执行时检查所有权、可见性、余额、前置、位置与当前实体状态。
2. 同 tick 按 `(ExecuteTick, PlayerSlot, Sequence)` 排序；批量实体 ID 先去重并升序规范化。
3. 格式合法、已入队的命令即使执行时失败也写入 QA 回放，以重现失败结果。
4. 非法命令是可观测 no-op，返回稳定 `ResultCode`，不能部分扣款或部分改变队列。
5. 合法输入可在同一渲染帧显示“待确认”世界标记；只有 `CommandResolved` 后才能显示为已接受。
6. 攻击不可见实体时拒绝实体目标；单位只可前往最后已知位置并转入短程攻击移动。
7. `AttackMove` 的暂定追击系绳为接敌点外 8 格；该参数由内容定义并参与回放兼容哈希。

`PlayerSlot` 是命令排序所用的单局紧凑编号；`MatchConfig` 保存其到稳定 `player_id` 的一一映射，日志、回放头和玩家视图使用同一映射。

### 6.2 仿真事件

```csharp
public sealed record SimEvent(
    EventId EventId,
    SimEventKind Kind,
    EntityId? SourceEntityId,
    EntityId? TargetEntityId,
    SimVec2 Position,
    ResultCode ResultCode,
    int Value);
```

至少包含：

- `CommandResolved`
- `ResourceChanged`
- `PowerChanged`
- `WorkOrderChanged`
- `DamageApplied`
- `EntityDestroyed`
- `VisibilityChanged`
- `PathFailed`
- `MatchEnded`

`SimEvent` 是已经提交的事实，不参与当前 tick 的隐式规则执行。

### 6.3 表现事件

```csharp
public sealed record PresentationEvent(
    EventId EventId,
    PresentationEventKind Kind,
    EntityId? SourceEntityId,
    EntityId? TargetEntityId,
    Relation Relation,
    Vector3 Position,
    EventImportance Importance,
    uint VariantSeed,
    PresentationCooldownGroup CooldownGroup);
```

- `Relation` 由玩家视图投影器计算，避免仿真事件绑定某个本地玩家。
- 动画、VFX、音频和镜头反馈只能订阅 `PresentationEvent`，不能修改权威状态。
- 事件积压时按 `Importance` 丢弃或合并装饰事件；命令结果、资源、电力、队列和胜负必须从只读快照恢复。
- `CooldownGroup` 只限制重复表现，不改变攻击冷却或命令结果。

## 7. 固定 tick 生命周期

```text
0. BeginTick
1. CommandExecution
2. WorkOrderProgress
3. NavigationAndMovement
4. HarvestAndUnload
5. CombatIntent
6. CombatResolution
7. LifecycleCommit
8. PowerAndFogRefresh
9. ObjectiveResolution
10. AiDecision
11. OutputAndHash
```

详细规则：

1. `BeginTick` 冻结本 tick 命令集合及上一阶段计算出的电力效率。
2. `CommandExecution` 按规范顺序执行命令；建造放置在此阶段建立施工现场和占位。
3. `WorkOrderProgress` 推进施工、单位生产和一次性“重构许可”升级。
4. `NavigationAndMovement` 处理稳定排序的路径请求、移动提案和空间冲突。
5. `HarvestAndUnload` 处理采集、装载、卸载及相壤交易。
6. `CombatIntent` 检查可见性、射程、悬崖 LOS 与冷却，生成伤害意图。
7. `CombatResolution` 汇总同 tick 全部伤害后统一应用，避免遍历顺序阻止另一方开火。
8. `LifecycleCommit` 按实体 ID 提交死亡、生产完成、建筑完成及单位生成。
9. `PowerAndFogRefresh` 重算下一 tick 电力快照和当前玩家视野。
10. `ObjectiveResolution` 在全部死亡提交后检查主控枢纽；双方同 tick 毁灭时判平。
11. `AiDecision` 只使用刷新后的受限视图，生成下一 tick 命令。
12. `OutputAndHash` 冻结事件、玩家视图、指标和状态哈希。

单位订单如果在 `WorkOrderProgress` 达到完成但出口被占用，则进入 `ReadyBlocked`；同 tick 生产者随后被毁时不退款。仍为 `Queued` 的订单在生产者被毁时全退，仍为 `Active` 的订单按第 9 节公式退款。

## 8. 稳定 ID、数据模式与验证

### 8.1 ID 分层

| ID | 示例 | 用途 | 序列化 |
|---|---|---|---|
| `DefinitionId` | `weavebound.unit.line_skiff` | 单位、建筑、武器、升级、地形、地图目标及未来任务目标定义 | 存档边界、回放头、内容哈希 |
| `PresentationAssetId` | `weavebound.visual.line_skiff.l1` | PackedScene、材质、图标、VFX、音频 | 表现清单，不进入权威哈希 |
| `EntityId` | `ulong` | 单局实体实例 | 权威快照、命令、事件、状态哈希 |
| `WorkOrderId` | `ulong` | 施工、生产、一次性升级订单 | 权威快照、取消命令、状态哈希 |
| `MapObjectId` | `map.mingxi.resource.nw.safe.01` | 地图资源、出生槽和目标 | 地图哈希、诊断 |

玩法定义不能引用 `.tscn`、节点路径或磁盘路径；它只保存不透明的 `PresentationAssetId`。表现清单负责把该 ID 映射为 Godot 资源。

### 8.2 内容定义

首切片只为高频调参内容数据驱动：

- `FactionDefinition`
- `UnitDefinition`
- `BuildingDefinition`
- `WeaponDefinition`
- `ArmorDefinition`
- `ProductionRecipe`
- `UpgradeRecipe`
- `TerrainSurface`
- `MapDefinition`
- `MatchStartTemplate`
- `AiTuningDefinition`

不把攻击行为、AI 行为树或任意 C# 类型名配置化。

示意字段：

```text
UnitDefinition:
  definition_id
  presentation_asset_id
  mobility_class
  footprint_cells
  collision_radius_cm
  max_hp
  speed_cm_per_second
  sight_radius_cells
  armor_id
  weapon_id?
  production_recipe_id

BuildingDefinition:
  definition_id
  presentation_asset_id
  footprint_cells
  max_hp
  power_supply
  power_demand
  build_radius_cells
  production_recipes[]
  upgrade_recipes[]
  defeat_anchor

WeaponDefinition:
  definition_id
  base_damage
  cooldown_ticks
  range_cm
  acquisition_range_cm
  valid_target_tags[]
  armor_multiplier_permille{}
  uses_power_efficiency
```

### 8.3 严格加载流程

1. 读取文件大小并应用安全上限。
2. 使用最大嵌套深度的严格 DTO 解析，拒绝未知字段。
3. 校验 ID 规范、必填字段、整数范围、数组长度和乘法溢出。
4. 建立不可变 `DefinitionRegistry`。
5. 校验全部引用、唯一主控枢纽、科技前置、生产来源、表现 ID 和地图对象。
6. 校验地图出生、资源、路径、建造面积和对称指标。
7. 以规范化顺序生成内容及地图 SHA-256。
8. 核心内容错误时阻止进入对局，并报告 `definition_id + field_path + error_code`。

首版只提供命令行 `Rts.ContentValidator`。地图逻辑文件是地形、通行和占位的权威来源，Godot 从它生成或装配表现，避免逻辑场景与视觉场景双份维护。

## 9. 相壤、施工、生产、升级与电力

### 9.1 相壤守恒

- 每方初始状态为主控枢纽、1 座整流站、1 台采析机和 **[暂定]** 3600 相壤。
- 采析机货仓容量由内容定义，首切片暂定为 300；卸载完成前不计入玩家余额。
- 相壤资源脉、采析机货仓和阵营余额均为非负整数。
- `HarvestSystem` 从资源脉扣减并增加货仓；只有在整流站完成卸载时才调用 `EconomySystem.TryCredit()`。
- 采析机被毁时未卸载货物丢失，并记录损失原因；不能增加任何阵营余额。
- 同 tick 多台采析机竞争剩余资源时按稳定实体 ID 分配。
- 整流站使用稳定到达序号的卸载等待队列和有限停靠位；任意数量采析机都可排队，不设置隐藏收入上限，第三台及以后只通过路径与停靠拥堵形成软饱和。
- 经济基线按第二台采析机约 2:05、第三台约 7:30、第四台约 11:30 投产评估；这些是待对局验证的节奏目标，不是由仿真特殊处理的硬时点。
- 所有余额变化经过 `EconomySystem` 的原子交易，记录原因、前后值和关联实体/订单。

### 9.2 统一工作订单

施工、单位生产和一次性“重构许可”升级共享最小状态结构，但不扩展为通用研究树或技能框架：

```csharp
public enum WorkOrderState
{
    Queued,
    Active,
    ReadyBlocked,
    Completed,
    Cancelled,
    Destroyed
}

public sealed record WorkOrderStateData(
    WorkOrderId OrderId,
    WorkOrderKind Kind,
    DefinitionId ProductId,
    EntityId ProducerId,
    EntityId? ConstructionSiteId,
    int PaidCost,
    int RequiredWorkMilli,
    int DoneWorkMilli,
    WorkOrderState State,
    long CreatedTick);
```

合法订单按以下原子顺序接收：

1. 校验生产源、所有权、余额、前置、队列、位置和内容引用。
2. 全额扣除成本。
3. 分配稳定 `WorkOrderId` 并建立订单。
4. 施工订单同时生成施工现场和阻挡；单位/升级订单进入对应生产源队列。
5. 发出 `CommandResolved` 与 `WorkOrderChanged`。

任一步失败都不得扣款、建立现场或改变队列。

“重构许可”使用稳定 `upgrade_id`、暂定成本 900 和时长 45 秒。它与单位生产共用同一装配坞 FIFO 队列，不建立独立研究队列：

- `EnqueueUpgrade` 在接单前检查该 `upgrade_id` 既未完成、也未在任何装配坞队列中。
- 合法命令全额扣款并建立 `UpgradeOrder`；低电按相同整数工作量推进。
- 完成后向玩家权威 `CompletedUpgradeIds` 写入稳定 `upgrade_id`，并由内容哈希锁定解锁关系。
- 重复购买返回 `UpgradeAlreadyCompleted` 或 `UpgradeAlreadyQueued`，安全失败且不扣款。
- 装配坞被毁时，`UpgradeOrder` 使用与单位订单完全相同的 `Queued` / `Active` 退款规则。

### 9.3 取消与摧毁状态机

进度使用整数工作量：

```text
Progress = DoneWorkMilli / RequiredWorkMilli
```

进入 `Active` 即视为已开始。即使尚未累加第一个工作单位，主动取消也至少损失 25%。退款统一为：

```text
Queued:
  Refund = Cost

Active:
  Refund = floor(
      Cost
      × (RequiredWorkMilli - DoneWorkMilli)
      × 750
      ÷ (RequiredWorkMilli × 1000)
  )

ReadyBlocked / Completed:
  Refund = 0
```

计算使用检查过溢出的 64 位整数，退款结果再验证并缩窄为余额类型。

边界规则：

| 场景 | 结果 |
|---|---|
| 玩家取消未开始的施工/生产/升级 | `Queued`，全额退款 |
| 玩家取消已开始施工现场 | `Active` 公式退款，现场于生命周期阶段移除 |
| 施工现场被敌方摧毁 | `Destroyed`，不退款 |
| 生产者被毁，订单仍 `Queued` | 全额退款 |
| 生产者被毁，订单为 `Active` | 按 `Active` 公式退款 |
| 生产者被毁，订单为 `ReadyBlocked` 或 `Completed` | 不退款 |
| 单位完成但出口堵塞 | 进入 `ReadyBlocked`，按固定顺序重试生成，不重复扣款或生成 |
| 建筑修理 | 首切片非目标 |

### 9.4 建筑施工入口与建造区

- **[已决定]** 主控枢纽是首切片唯一建筑施工订单入口，每名玩家同时最多 1 个建筑施工项目。
- 主控枢纽投射 14 格建造区；中继柱只投射 10 格建造区，不持有独立施工队列。
- `BuildInfluenceGrid` 从主控枢纽开始，对当前完成且相互覆盖的中继柱执行稳定连通遍历；只有能追溯到主控枢纽的中继柱才投射建造区。
- 上游中继柱被毁后，下游孤立中继和已完成建筑继续工作，但孤立中继立即停止投射新建造区；若通过另一条中继链恢复连通，则下一 tick 恢复投射。
- 合法位置必须位于当前建造影响区、完整落在地图内、全部占位格可建造且未被建筑、施工现场、资源脉或保留出生区占用。
- 开阔地和台地平顶可建；台地坡道不可建；碎岩带和悬崖不可建。
- 建造预览调用与权威校验共享的只读 `PlacementRules.Evaluate()`；最终命令仍在执行 tick 再次验证。

### 9.5 电力

```text
if demand == 0:
  E = 1000
else:
  E = clamp(floor(supply × 1000 / demand), 350, 1000)
```

- `E` 是整数千分比，不存在权威浮点效率。
- 主控枢纽、发电阵列等已完成建筑提供电力；未完成或已摧毁建筑不计入供需。
- 单位生产和一次性“重构许可”升级每 tick 增加 `E` 工作量，需求为 `durationTicks × 1000`。
- 建筑施工不受低电影响，每 tick 增加 1000 工作量。
- 截流塔冷却恢复每 tick 增加 `E`；移动单位已有武器每 tick 增加 1000。
- 采集、卸载、移动、视野和移动单位武器不受低电影响，防止经济死锁。
- 供需在生命周期提交后重算并供下一 tick 使用；HUD 快照立即显示新供需和下一 tick 效率。
- 350‰下限、750‰退款系数、3600 初始余额均是首切片暂定平衡数据，而非永久技术常量。

## 10. 《鸣隙台地》、地形与建造格

### 10.1 地图运行时模式

```text
MapDefinition:
  schema_version
  map_id
  width_cells = 96
  height_cells = 96
  cell_size_cm = 200       # 建议待验证
  terrain_surface_id[width × height]
  elevation_level[width × height]
  ramp_edge_mask[width × height]
  spawn_slots[]
  resource_nodes[]
  reserved_areas[]
  presentation_theme_id
```

- **[建议待验证]** 每格 200cm；若高速移动、坡道或建筑占位测试不合格，M1 可在保持 96×96 设计语义时调整。
- 逻辑坐标原点和 Godot 世界原点固定，`worldX = cellX × cellSize`、`worldZ = cellZ × cellSize`。
- 地图不携带脚本、CLR 类型名或任意资源路径；只引用白名单稳定 ID。
- 《鸣隙台地》的导航、有效高地、资源和出生采用 180°旋转对称，装饰可不对称。
- 盐玻风原的风蚀、盐玻和织状生物属于表现内容，不得暗中增加阻挡或改变路径代价。

### 10.2 `TerrainSurface`

```text
TerrainSurface:
  surface_id
  walkable
  buildable
  move_cost                 # 本项目约定为各 mobility_class 的有效移动率千分比
  blocks_los
  vision_bonus_cells
  minimap_style
  footstep_set
```

| 地形 | 人员 | 轮式/履带/悬浮 | 可通行 | 可建造 | 地面 LOS |
|---|---:|---:|---|---|---|
| 开阔地 | 1000‰ | 1000‰ | 是 | 是 | 不阻挡 |
| 碎岩带 | 1000‰ | 800‰ | 是 | 否 | 不阻挡 |
| 台地平顶 | 1000‰ | 1000‰ | 是 | 是 | 视野半径 +2 格 |
| 台地坡道 | 1000‰ | 1000‰ | 是 | 否 | 不阻挡 |
| 悬崖 | 0 | 0 | 否 | 否 | 阻挡 |

- 800‰和 +2 格是首切片冻结实现值，但仍须通过对局进行平衡验证。
- 台地的 +2 在视野半径阶段加入，射线仍受悬崖阻挡。
- 地形不提供伤害、命中或护甲修正。
- `minimap_style` 和 `footstep_set` 是表现 ID；仿真只消费通行、建造、移动率、LOS 和视野加成。

### 10.3 地图校验

内容验证器至少检查：

- 数组长度严格等于 `width × height`，坡道边和高程变化相互一致。
- 每方恰好一个初始主控枢纽，初始整流站和采析机合法落位。
- 从出生点到安全资源、自然扩张、中央资源和敌方基地可达。
- 基地至少两个有效出口；主路、侧路和最窄战术口符合 RPD 规格。
- 安全资源储量、路径长度、往返时间和初始可建面积差异输出报告。
- 资源脉不占据唯一出口，防御塔理论覆盖不能封死全部基地出口。
- 所有地图对象 ID 唯一，所有地形和表现引用可解析。

公平性阈值均来自 RPD 的暂定设计假设；验证器只能报告是否符合当前版本，不能声称地图已经平衡。

## 11. 导航、移动与编队

### 11.1 确定性导航

- 权威寻路使用 2D 逻辑格 A*，不使用 Godot `NavigationServer3D` 的异步完成顺序。
- 固定邻居枚举顺序，禁止对角穿角；开放集使用 `(f, h, cellIndex)` 作为稳定 tie-break。
- 坡道通过 `ramp_edge_mask` 指定合法高程转换；悬崖和建筑占位不可通行。
- 路径代价根据 `mobility_class` 与地形移动率计算，使用整数并固定舍入。
- 请求按 `(requestTick, entityId, requestSequence)` 排序。
- 首版同步求解并限制每 tick 请求数；超额请求保留在确定性队列，不能按线程完成先后提交。
- 建筑和施工现场在生命周期边界更新动态占位格。

### 11.2 移动与局部冲突

- 单位以整数厘米沿路径移动，并保存移动余数。
- 碎岩带根据当前逻辑格应用人员 1000‰、轮式/履带/悬浮 800‰。
- 动态单位碰撞使用逻辑空间哈希、移动提案和稳定优先级，不以 `CharacterBody3D` 或刚体结果作为权威位置。
- 批量移动时，按实体 ID 和稳定队形槽分配目的地；首版不实现持久化编队实体。
- 单位阻塞达到暂定阈值后请求重寻路；重复失败后停止、报告 `PathFailed` 并保留可重新下令状态。
- 路径失败、目标消失和拥堵恢复必须记录请求 tick、单位 ID、目标格、失败原因、扩展节点和重算次数。

每 tick 请求预算、节点上限、卡死阈值及 10 秒 AI 恢复目标均待 `SIM_STRESS_01` 验证。

## 12. 战斗、迷雾、AI 与胜负

### 12.1 战斗

- 射程用整数距离平方判断，冷却用整数工作量推进。
- 首切片无随机命中、暴击和友军伤害。
- 护甲倍率使用整数千分比；RPD 的 0.75、1.45 等在内容中分别保存为 750、1450。
- 权威攻击为命中 tick 生成伤害意图；弹道飞行、炮口火光和爆炸是表现事件。
- 自动索敌候选先按规则评分，再按距离和 `EntityId` 稳定排序。
- 地面攻击必须通过悬崖 LOS；台地不增加射程、伤害或命中。
- 攻击在开火 tick 再次验证目标存活、当前可见和 LOS；盐玻风原的小型装饰物只属于表现层，不阻挡权威弹道或视线。
- `DamageResolver` 汇总本 tick 全部合法意图后统一应用，死亡在生命周期阶段提交。
- 截流塔通过建筑武器标记使用电力效率推进冷却；锚枪班、巡线艇和垒破车武器不受低电影响。

### 12.2 战争迷雾

每名玩家维护：

```text
visible_count[cell]
explored_bits[cell]
last_known_mobile_markers[entity_id]
last_known_building_silhouettes[entity_id]
```

- 地面视野使用整数格和稳定 Bresenham 或等价离散射线。
- 未探索区域隐藏；已探索不可见区域只显示去饱和地形记忆。
- 敌方移动单位失去视野后从实体视图移除，只留下带 tick 的最后已知标记。
- 敌方建筑保留最后已知轮廓和时间戳，重获视野后更新。
- 台地平顶使地面视野半径 +2 格；悬崖阻挡地面 LOS。
- `PlayerViewProjection` 是 UI、表现和 AI 获取敌方信息的唯一入口。

### 12.3 AI

- `AiDirector` 不能持有或反射访问 `WorldState`，只接受 `IAiWorldView`。
- AI 使用同一相壤、电力、施工、生产、升级、退款、移动、战斗和迷雾规则。
- AI 只能通过 `CommandScheduler` 改变世界，不允许直接生成实体、增加资源或忽略建造区。
- 首切片使用有限状态/小型效用决策：维持采集、评估第二采析机、建设供电与生产、侦察、形成克制编队、扩张、防守和进攻。
- 至少两套开局由 `matchSeed` 稳定选择；不得调用墙钟随机。
- `AiTuningDefinition` 保存开局 ID、暂定进攻价值区间 2800–3400、8 分钟未交战触发和恢复时限；这些是版本化平衡参数，不是隐藏作弊分支。
- AI 的已知情报、决策原因、军队价值、目标 ID、下次思考 tick 和命令序号进入诊断与回放确定性检查。
- 路径失败、目标消失或单位拥堵后，AI 必须在 **[建议待验证]** 10 秒内重新规划或回退；tick 率冻结后再把该玩家规则转换为固定 tick 数。
- AI 决策异常时禁用该 AI、暂停胜负推进或提示测试失败；不得暗中切换作弊逻辑。

### 12.4 胜负

- 每方 `FactionState` 保存唯一 `CommandHubEntityId`，地图加载时验证。
- `ObjectiveSystem` 在本 tick 全部死亡提交后检查：

```text
双方枢纽均死亡 -> Draw
仅一方枢纽死亡 -> 另一方 Win
收到合法投降命令 -> 对方 Win
否则 -> InProgress
```

- 对局结束后拒绝新玩法命令，只允许赛后 UI 请求重开或返回菜单。

## 13. 分离锚点 HUD 与客户端适配边界

### 13.1 HUD 布局契约

`RPD-UI-001` 由四个互相分离的锚点实现：

| 锚点 | 内容 | 禁止事项 |
|---|---|---|
| 左下 | 方形小地图、视野遮罩、警报叠层 | 不与生产入口混合 |
| 顶部 | 相壤余额、电力供需、低电效率、对局状态 | 不仅靠颜色表达低电 |
| 底部中央 | 当前选择、生命、角色标签、上下文命令 | 不读取隐藏敌方状态 |
| 底部横向抽屉 | 建筑蓝图、单位生产、“重构许可”和队列 | 不实现贯穿右侧的永久竖向生产栏 |

世界内命令标记、建造轮廓和路径预览承担即时反馈。资源、电力、不可用原因和警报至少使用图形、文字或形状中的两种编码。

### 13.2 只读快照

```text
PlayerViewSnapshot:
  tick
  match_state
  local_player
  primary_resource_balance
  power_supply
  power_demand
  power_efficiency_permille
  own_entities[]
  visible_enemy_entities[]
  last_known_mobile_markers[]
  last_known_building_silhouettes[]
  production_sources[]
  construction_source
  available_blueprints[]
  available_upgrades[]
  minimap_visibility
  recent_command_results[]
```

- `HudAdapter` 只能读取 `PlayerViewSnapshot`，不能持有 `WorldState` 或可写组件引用。
- 选择集合、控制组、镜头和横向抽屉展开状态属于客户端本地状态。
- 横向抽屉按当前生产源显示 `WorkOrderId`、状态、进度和取消能力；取消操作提交命令，不直接修改列表。
- 建造预览使用只读 `PlacementRules` 查询；最终放置仍由命令执行阶段验证。
- 小地图只消费 `minimap_visibility` 和投影后的实体，不得绕过战争迷雾。

### 13.3 UI 测试边界

- `T-UI-ANCHORS`：在代表性 1080p、最大/最小 UI 缩放下检查四锚点不重叠、横向抽屉可折叠且不退化为右侧永久栏。
- `T-UI-AUTHORITY`：静态分析与集成测试确认 UI 程序集不能引用内部可写 `WorldState`；点击只产生命令。
- `T-CMD-FEEDBACK`：接受、待执行、失败和不可用状态使用稳定结果码映射，不以表现动画成功代替权威结果。
- 目标硬件和目标分辨率未冻结前，1080p 只是代表性检查场景，不是已通过的发布门槛。

## 14. QA 命令回放与 Alpha 存档边界

### 14.1 首切片 QA 回放

QA 命令记录和无界面重放属于首切片 P0；它不是玩家可见的正式回放功能。

```text
ReplayHeader:
  replay_schema_version
  simulation_compat_version
  build_id
  content_hash
  map_hash
  tick_rate
  match_seed
  player_configuration

ReplayBody:
  canonical_commands[]
  checkpoint_hashes[]
  final_result
```

- 只记录通过格式校验并进入 `CommandScheduler` 的规范命令。
- 同构建、同内容、同地图、同种子、同命令必须得到相同检查点哈希。
- 分歧时停止验证并报告首个 tick、玩家、命令序号、实体及分系统哈希。
- QA 回放可由测试夹具、AI 对局或开发构建生成；首切片不制作时间轴、拖动、视角切换和回放浏览器。

### 14.2 **[未来 Alpha]** 用户存档和正式回放 UI

Alpha 前冻结但不在首切片实现的存档快照包含：

- tick、比赛状态、种子、下一实体与订单 ID；
- 阵营相壤、电力和已完成升级状态；
- 全部权威实体组件；
- 工作订单及整数余数；
- 导航路径、待处理请求和移动状态；
- 采集货仓、资源脉余量；
- 已探索迷雾和最后已知记录；
- AI 记忆、下次思考 tick 和命令序号；
- 尚未执行的命令。

不保存 Godot 节点、动画/VFX/音频、镜头、选择、控制组或插值位置。

首版兼容建议严格匹配：

```text
save_schema_version
simulation_compat_version
content_hash
map_hash
```

存档只在完整 tick 边界生成，使用校验和、临时文件和原子替换；损坏或不兼容时明确拒绝，不做部分加载。迁移策略、存档 UI 和正式回放 UI 在玩法 Alpha 决策，不为首切片预建大型框架。

## 15. 内容、美术与许可管线

### 15.1 资产导入契约

- 源文件：`.blend`。
- 交换格式：glTF 2.0 / `.glb`。
- 坐标：1 单位 = 1 米、Y 向上、模型正面为 -Z。
- 枢轴和插槽使用稳定命名，例如 `skt_muzzle_01`、`skt_muzzle_02`；代码不能依赖任意子节点路径。
- 玩法 `DefinitionId` 与 `PresentationAssetId` 分离。
- 阵营色使用独立灰度 team-color mask，并同时保留轮廓/顶部图形识别，不只依赖颜色。
- ORM 固定为 R=Occlusion、G=Roughness、B=Metallic。
- 几何 LOD 使用 `LOD0`、`LOD1`、`LOD2` 稳定命名；切换距离属于表现清单和待测参数。
- 缺少表现资产时，开发构建可用中性原创占位物并报警；内容候选或发布构建必须失败。

### 15.2 Art-L0 / Art-L1 / Art-L2

| 层级 | 目标 | 必须交付 | 技术验收 |
|---|---|---|---|
| Art-L0 | 灰盒可玩与战场可读性 | 原创中性轮廓、占位材质、占位事件、碰撞/插槽 | 三个缩放档能区分人员/轻型/重型、四地形和建造状态 |
| Art-L1 | 垂直切片风格化 | 织垣联社轮廓、盐玻风原材质、team-color、关键动画/VFX/音频 | 资产 ID、插槽、ORM、LOD、许可和 `ART_STRESS_01` 可检查 |
| Art-L2 | 发布候选优化 | 完整替换、LOD/图集/混音/可访问性打磨 | OG3 证据完整且目标硬件预算通过 |

首切片至少达到 Art-L1 的关键单位、建筑、相壤资源和地形可读性；非关键装饰允许保留已登记许可的 Art-L0。

### 15.3 暂定资产校准预算

以下只是在目标硬件未知时用于制作首批资产的校准起点，不是已同意的性能门槛；ART_STRESS_01 建立基线后才能调整或冻结。

| 资产类型 | LOD0 | LOD1 | LOD2 | 材质 / 纹理起点 |
|---|---:|---:|---:|---|
| 常规单位 | 8k–16k 三角面 | 4k–8k | 1k–2.5k | 1 个材质，1×1024 集合 |
| 大型单位 | 20k–32k | 10k–16k | 3k–6k | 最多 2 个材质 |
| 常规建筑 | 20k–45k | 10k–22k | 3k–7k | 1–2 个材质，1×2048 |
| 地标建筑 | ≤60k | ≤30k | ≤10k | 最多 3 个材质；首切片原则上不制作 |
| 环境道具 | 1k–6k | 0.5k–3k | 简化或剔除 | 1 个材质，512–1024 |
| 骨骼单位 | ≤48 根骨骼、单顶点 ≤4 权重 | 远景停更次级骨骼 | 按投影尺寸简化 | 不以骨骼动画决定玩法时点 |

- LOD 先按屏幕投影尺寸 >100px / 48–100px / 18–48px 三档校准，并加入滞回；选中单位、威胁和目标低于 18px 时仍保留识别标记。
- 常规命中特效先控制在 16–24 个可见粒子，大型爆炸 48–64 个；主要透明阶段暂不超过 1.2 秒。
- 地面贴花和短时 VFX 使用对象池及显式上限；同屏半透明覆盖率先以 15% 为观察线，再依据 GPU 基线调整。
- 这些数值只约束首批制作不要失控，不能替代最大缩远、战争迷雾和大规模交战下的实测。

### 15.4 许可台账与构建校验

`Content/Licenses/licenses.json` 至少记录：

```text
asset_id
asset_type
source_url_or_auditable_path
author_or_rightsholder
license_name_and_version
acquired_date
allowed_scope
modification_notes
required_attribution
evidence_path
file_hash
review_status
reviewer
```

生成式内容还要记录工具、生成日期、输入来源声明和人工审查状态。构建检查必须：

- 验证每个打包资产均有台账记录和匹配哈希。
- 拒绝来源不明、许可不兼容、证据缺失或 `OR3` 的资产。
- 校验 `.glb` 单位、朝向、必需插槽、team-color mask、ORM 和 LOD 清单。
- 禁止解包、逆向、转录或导入参考作品的资产、地图、声音和具体数据表。

## 16. 原创性风险与阶段门禁

为避免同一代号表达两种含义，原创性风险统一使用 `OR` 前缀，阶段门禁统一使用 `OG` 前缀。

### 16.1 原创性风险 `OR0–OR3`

| 等级 | 含义 | 处理 |
|---|---|---|
| `OR0` | 低风险：框选、战争迷雾、生产队列等通用类型机制 | 可保留，但规则实现和表现仍须独立制作 |
| `OR1` | 中风险：多项类型惯例叠加后形成较强整体相似感 | 由独立 Reviewer 复核并记录实质差异 |
| `OR2` | 高风险：阵营、单位或科技逐项换名，或使用标志性轮廓、UI、来源不清素材 | 必须重做或取得明确授权并关闭风险，关闭前不得通过门禁 |
| `OR3` | 阻断：解包、描摹或复制资产、地图、文本、旋律、代码或具体数据表 | 立即移出任何可分享构建并阻断阶段放行 |

风险等级是审查结果，不是阶段进度。

### 16.2 原创性阶段门禁 `OG0–OG3`

| 门禁 | 阶段 | 证据 | 阻断示例 |
|---|---|---|---|
| `OG0` | 概念 | 原创 Brief、参考边界、世界/阵营差异说明 | 逐项映射参考作品后只改名 |
| `OG1` | 灰盒 | 地图指标、UI 信息架构、数值推导、Reviewer 记录 | 可识别地图拓扑、侧栏布局或转录数值 |
| `OG2` | 内容 | 风格板、资产许可台账、相似性清单、构建校验 | 标志性轮廓/音效近似、来源不明或许可不兼容 |
| `OG3` | 发布 | 完整包体/宣传物审查、名称和发行地区清权、签字 | 未清权《暮环协议》名称、台账缺项或残留 `OR3` |

风险记录必须分别使用 `originality_risk` 和 `originality_gate` 字段。任何 `OR3` 均阻断当前 `OG` 放行；`OR2` 未关闭也不得进入下一阶段。该流程是研发门禁，不替代正式法律意见。

## 17. 日志、安全与失败降级

### 17.1 结构化诊断

建议字段：

```text
event_code
severity
build_id
match_id
match_seed
tick
player_id
entity_id
work_order_id
definition_id
command_type
result_code
resource_before
resource_after
power_supply
power_demand
path_failure_reason
system
duration_us
queue_depth
```

- 仿真层通过 `IDiagnosticsSink` 输出，Godot 适配到开发控制台和本地 JSONL。
- 不记录密钥、令牌、个人隐私、完整地图/存档载荷、任意系统绝对路径或完整生产负载。
- 路径失败、低电和重复命令按错误码聚合限流。
- 计时和性能指标只用于诊断，不能参与玩法分支。

### 17.2 不可信输入

地图、未来存档和 QA 回放都视为不可信输入。首轮建议安全上限：

- JSON 最大深度 32。
- 地图最大 256×256 格，地图文件最大 8MiB。
- QA 回放/未来存档最大 64MiB。
- 单命令批量实体最大 256。
- 不支持压缩地图、自定义脚本或载荷提供的文件路径。
- 磁盘写入仅允许应用生成的 `user://` 安全文件名。
- 所有维度乘法、数组长度、整数计算和展开长度先检查再分配。

这些是待滥用测试的安全上限，不是性能承诺。

### 17.3 失败降级

| 失败 | 处理 |
|---|---|
| 核心定义无效 | 阻止启动对局，显示定义 ID、字段和错误码 |
| 《鸣隙台地》数据无效 | 拒绝地图并返回菜单，不部分加载 |
| 表现资产缺失 | 开发构建使用原创中性占位并报警；内容/发布构建阻断 |
| 许可台账缺失或 `OR3` | 阻断对应构建和阶段放行 |
| 非法命令 | no-op，返回稳定结果码，不扣款 |
| 路径不可达 | 有限重试后停止并提示，可接受新命令 |
| 单位出口堵塞 | `ReadyBlocked` 稳定重试，不重复收费或生成 |
| 表现事件积压 | 丢弃低重要度事件，权威状态不受影响 |
| 仿真持续落后 | 实际游戏速度降低并记录 `SIM_LAG`，不跳 tick |
| AI 决策异常 | 禁用 AI、报告测试失败，不启用作弊降级 |
| 核心系统异常 | 暂停/终止本局并保留诊断，不继续污染状态 |
| QA 回放分歧 | 停在首个分歧 tick，输出命令和分系统哈希 |
| 未来存档写入失败 | 保留旧文件，清理临时文件并提示 |
| 未来存档损坏/不兼容 | 明确拒绝，不做部分恢复 |

## 18. 测试策略与矩阵

### 18.1 自动化测试

| 测试 ID | 层级 | 场景 | 通过条件 |
|---|---|---|---|
| `T-CORE-E2E` | 无界面集成 | 初始化、经济、生产、战斗、胜负、重开 | 可完成完整一局且状态机无悬挂 |
| `T-CMD-ORDER` | 单元/集成 | 同 tick 多命令、重复序号、批量实体乱序 | 规范顺序一致，重复命令安全拒绝 |
| `T-CMD-FEEDBACK` | 客户端集成 | 待确认、接受、失败和不可用 | 每种结果映射稳定，无伪成功 |
| `T-SIM-DET` | 无界面集成 | 同种子同命令重复 10 次，改变渲染推进节奏 | 每个检查点关键摘要一致 |
| `T-ECO-CONS` | 单元/性质测试 | 采集、卸载、扣款、退款、货物损失 | 资源来源/汇可解释，余额不负不溢出 |
| `T-WORK-REFUND` | 单元 | Queued、刚 Active、半程、ReadyBlocked、Completed、摧毁 | 精确符合整数退款表，无重复退款 |
| `T-BLD-PLACE` | 单元/集成 | 建造区、开阔、平顶、坡道、碎岩、悬崖、占位 | 合法结果一致，失败不扣款 |
| `T-BLD-LIFECYCLE` | 集成 | 主动取消、敌方摧毁、中继断链/重连、施工完成 | 退款和连通建造影响区符合契约 |
| `T-PWR-FIXED` | 单元 | 0 需求、0 供电、不足、充足、过量、建筑完成/死亡 | E 和所有工作余数逐 tick 精确一致 |
| `T-PROD-QUEUE` | 集成 | 独立队列、装配坞单位/升级共享队列、重复升级、生产源被毁、出口堵塞 | 状态、退款、升级唯一性和生成次数正确 |
| `T-CBT-MATRIX` | 无界面战斗 | 三单位克制、截流塔、建筑倍率 | 整数倍率符合版本化表，无随机结果 |
| `T-CBT-SIMULTANEOUS` | 单元/集成 | 同 tick 双杀、双方枢纽双毁 | 结果与实体遍历顺序无关 |
| `T-MAP-VALID` | 数据/工具 | 尺寸、坡道、出口、资源、路径、引用 | 坏地图加载期失败，报告精确字段 |
| `T-FOG-BOUNDARY` | 单元/集成 | 未探索/已探索/可见、台地 +2、悬崖、最后已知 | UI 与 AI 不获得隐藏实体真值 |
| `T-AI-FAIR` | 集成 | AI 资源、建造、视野、目标选择 | AI 无额外资源且不读取迷雾内实体 |
| `T-AI-REPEAT` | 无界面集成 | 相同种子重复 AI 对局 | AI 命令序列和检查点哈希一致 |
| `T-VIC-RESULT` | 单元/集成 | 单枢纽摧毁、双毁、投降、结束后命令 | 胜/负/平唯一且稳定 |
| `T-UI-ANCHORS` | Godot UI | 四锚点、横向抽屉、警报和缩放 | 不重叠、不退化为永久右侧栏、信息可读 |
| `T-UI-AUTHORITY` | 架构/集成 | HUD 查询与按钮交互 | UI 只读快照，所有玩法操作生成命令 |
| `T-DATA-VALID` | 数据/工具 | 未知字段、缺引用、溢出、循环前置 | 加载期稳定失败并定位字段 |
| `T-DATA-STABLE-ID` | 单元 | 文化区、字典插入顺序、序列化往返 | ID、内容哈希和实体顺序一致 |
| `T-ORG-BUILD` | 构建 | 台账缺失、哈希变化、GLB 插槽/LOD 缺失 | 构建按规则阻断并定位资产 ID |
| `T-ORG-GATES` | 审查 | `OR` 风险和 `OG` 阶段证据 | 无 `OR3`，`OR2` 已关闭，证据可审计 |

### 18.2 四个代表性压测场景

#### `SIM_STRESS_01`

- 《鸣隙台地》96×96 逻辑格。
- 128 个移动单位同时通过两处窄口，32 个建筑及动态施工占位。
- 连续编队、路径请求、重寻路和目标失效。
- 记录 tick p50/p95/p99、路径请求队列、扩展节点、重算、失败和卡死。

#### `COMBAT_STRESS_01`

- 64 对 64 单位同屏接敌，包含三类战斗单位和截流塔。
- 大量同 tick 索敌、悬崖 LOS、伤害、死亡和表现事件。
- 记录 Combat/Fog/Lifecycle 耗时、伤害意图数、事件数量和状态哈希。

#### `REPLAY_STRESS_01`

- 固定种子自动运行至少 15 分钟。
- 连续重放 3 次并比较全部检查点哈希。
- 在 20Hz 与候选 30Hz 各自产生独立兼容版本，不要求跨 tick 率回放一致。
- 记录首个分歧 tick、命令、实体和分系统哈希。

#### `ART_STRESS_01`

- 1080p、最大缩远、战争迷雾开启。
- 128 单位、32 建筑、800 道具、40 并发 VFX。
- 持续 180 秒。
- 记录 CPU/GPU 帧时间、draw calls、显存/内存、LOD 切换、迷雾纹理和 VFX 开销。

### 18.3 性能证据规则

- 目标最低硬件、目标分辨率和单位上限尚未确定，因此当前只记录带机器、系统、构建、地图和场景版本的基线。
- 60FPS、20Hz 实时跟进、仿真 p95、内存、draw calls 和相对基线退化比例都只能写成 **[建议待验证]**，不得声称已经达标。
- 性能优化必须附相同场景下的前后对比；不得为跑分改变玩法正确性。
- 自定义指标使用 `Stopwatch.GetTimestamp()` 等单调时钟，但诊断时间绝不能进入仿真决策。

### 18.4 计划使用但尚未运行的命令

项目建立后建议执行：

```bash
dotnet test RTSGame.sln
dotnet run --project tools/Rts.ContentValidator -- validate src/Rts.Client/Content
godot --headless --path src/Rts.Client --editor --quit
godot --headless --path src/Rts.Client --quit-after 600
```

这些是验证计划，不是当前通过证据。准确命令须在 M0 创建项目并固定 Godot 版本后确认。

## 19. 技术 ADR 与 Godot/C# 风险

### 19.1 ADR

| ADR | 决策 | 状态 | 理由与后果 |
|---|---|---|---|
| ADR-001 | 纯 C# 单线程固定 tick 仿真 | [已决定] | 便于测试和回放；不得依赖 Godot 帧率或线程完成顺序 |
| ADR-002 | 整数 XZ 逻辑世界，Godot 3D 只表现 | [已决定] | 消除权威物理漂移；需要自有移动和 LOS |
| ADR-003 | 命令输入、事件与只读快照输出 | [已决定] | UI/AI 无直接写权限，回放边界清晰 |
| ADR-004 | 确定性逻辑格 A* | [已决定] | 避免异步导航不稳定；需自行测量窄口性能 |
| ADR-005 | 严格 DTO 和不可变定义注册表 | [已决定] | 非法数据加载期失败；不支持首切片热重载 |
| ADR-006 | 显式稳定 ID、规范化哈希 | [已决定] | 不依赖节点路径、文化区或运行时对象哈希 |
| ADR-007 | QA 命令回放进入首切片 | [已决定] | 为确定性与复现提供证据；不包含玩家回放 UI |
| ADR-008 | 用户存档和正式回放 UI 延后 Alpha | [已决定] | 当前只冻结序列化边界，不扩大切片 |
| ADR-009 | 不预建网络、Mod、通用 ECS/技能框架 | [已决定] | 保持最小闭环；未来需重新开启架构决策门 |
| ADR-010 | 先试 20Hz、200cm 格、48–55°镜头 | [建议待验证] | 必须由控制、遮挡和性能原型决定，不是冻结结论 |

### 19.2 主要风险与替代路径

| 风险 | 影响 | 最小缓解 / 替代 |
|---|---|---|
| Godot .NET 补丁、SDK、导出模板不一致 | 本地可编译但 CI/导出失败 | M0 用 `global.json` 和构建说明固定版本，尽早做无界面导出冒烟 |
| Godot 物理/导航异步结果不确定 | 回放分歧、路径不可复现 | 保持逻辑格权威；Godot 物理只做选择代理和表现碰撞 |
| `System.Text.Json` 裁剪/AOT 反射问题 | 发布构建加载失败 | 使用源生成序列化上下文并在 M0 导出测试 |
| 每 tick LINQ、装箱和临时数组 | GC 抖动 | 先测量；热点再改复用缓冲区，不提前对象池化全部状态 |
| 自有 A* 在窄口或批量命令下超预算 | 仿真落后 | 保持接口不变，优先分区/分层 A*；不要无证据切换异步 Godot 导航 |
| 地图逻辑格与 `.glb` 地形错位 | 选择、坡道和 LOS 视觉不一致 | 统一米制、原点和格宽，提供开发调试格与 LOS 叠加 |
| 内容平衡变更破坏 QA 回放 | 旧回放无法验证 | 内容哈希和仿真兼容版本显式拒绝，不伪造向后兼容 |
| HUD 错误引用完整世界 | 迷雾泄漏或 UI 改写状态 | 程序集边界、只读 DTO 和 `T-UI-AUTHORITY` 双重检查 |
| 《暮环协议》等名称未清权 | 不可对外发布 | 始终标内部工作名，OG3 前完成正式清权 |

如果未来明确要求联机，必须重新决策锁步或服务器权威、输入延迟、路径同步、掉线、兼容和反作弊；当前命令协议不等于已经具备网络能力。

## 20. 分阶段实现与完成定义

### M0：契约与工程骨架

交付：

- 固定 Godot/.NET 版本与多项目解决方案。
- 稳定 ID、整数数学、固定 tick、命令/事件/只读快照接口。
- 严格数据加载、地图模式、内容/许可校验器。
- 空世界与最小实体的状态哈希测试。
- `OG0` 概念证据和风险登记。

完成定义：全部 P0 RPD ID 在第 2 节可追踪；坏数据加载期失败；同输入最小夹具哈希一致。

### M1：控制原型

交付：

- 《鸣隙台地》逻辑格灰盒、四类地形和坡道。
- 选择、编组、移动、停止、警戒、攻击和攻击移动。
- 确定性寻路、移动、LOS 和同时伤害。
- Godot 快照插值、命令反馈和最小 PresentationEvent。
- QA 命令记录/重放骨架。
- Art-L0 与 `OG1` 灰盒证据。

完成定义：不同渲染节奏下同命令检查点一致；路径、地形和战斗边界有自动化测试。

### M2：经济闭环

交付：

- 初始主控枢纽、整流站、采析机和 3600 相壤。
- 采集、货仓、卸载、有限资源脉。
- 主控枢纽施工入口、中继建造区、施工现场。
- 独立生产源队列、装配坞共享的“重构许可”升级和统一订单状态机。
- 电力供需、低电效率、退款和 HUD 状态。

完成定义：资源守恒；非法操作不扣款；施工、生产、一次性升级及生产源摧毁边界可重复验证。

### M3：本地遭遇战垂直切片

交付：

- 织垣联社、三类战斗单位、采析机和 RPD 建筑集。
- 战争迷雾、最后已知信息、台地/悬崖规则。
- 同经济、同视野标准 AI。
- 主控枢纽胜负、双毁平局、投降与重开。
- 分离锚点 HUD、小地图、警报和横向抽屉。
- Art-L1、许可构建校验和 `OG2` 内容证据。
- 四个压测场景的首轮基线及 QA 回放 10 次一致性证据。

完成定义：满足 RPD 第 17 节全部 DoD；任何未通过项必须明确列为阻断或由 `studio-director` 记录接受风险，不能静默放行。

### M4：玩法 Alpha

- 第二原创阵营、更多地图和完整升级/研究分支按新 RPD 决策门进入。
- 实现用户可见存档、正式回放 UI 和明确兼容策略。
- 依据已选目标硬件冻结性能预算。
- 继续关闭 `OR1/OR2` 风险并准备 Art-L2。

### M5：内容与发布准备

- Art-L2、内容替换、性能与可访问性打磨。
- 完成 `OG3` 发布门禁、完整许可台账和名称/发行地区清权。
- 从干净环境生成可复现候选构建。

## 21. 当前未决项、冲突处理与证据状态

### 21.1 必须在实现前或对应里程碑确认

1. Godot 4.x .NET 的准确补丁版本、.NET SDK 和导出模板。
2. 20Hz 与 30Hz 对高速移动、拥堵、AI 和 CPU 的实测取舍。
3. 200cm 逻辑格对建筑占位、坡道和单位精度是否足够。
4. 48–55°中的实际镜头俯角、三档缩放和 UI 缩放范围。
5. 目标最低硬件、分辨率、帧率和代表性单位规模。
6. 工作订单在极端同 tick 场景中的事件展示顺序，例如生产完成、生产者被毁和退款事件同 tick 出现。
7. 未来存档兼容范围、正式回放 UI 和数据热重载范围；均不阻塞首切片 QA 回放。

### 21.2 已处理的跨文档歧义

- “主控枢纽唯一施工入口”指唯一施工订单/队列 Owner；中继柱仍可投射建造区，但不能独立施工。
- 建筑施工、单位生产和一次性升级共享扣款、进度与主动取消公式；施工现场被敌方摧毁不退款。
- “重构许可”作为 `UpgradeOrder` 与装配坞单位订单共享队列，完成后写稳定 `upgrade_id`；完整研究系统仍为非目标。
- 生产源摧毁时按订单当前状态退款：`Queued` 全退、`Active` 按公式、`ReadyBlocked/Completed` 不退。
- QA 命令回放是首切片测试设施；玩家存档和正式回放 UI 是玩法 Alpha 范围。
- 原创性风险和阶段门禁使用两套不冲突的代号：`OR0–OR3` 与 `OG0–OG3`。
- 20Hz、200cm 格宽、48–55°镜头和所有性能阈值保持建议待验证，不写成已通过或永久冻结结论。

### 21.3 当前证据状态

- 本文是 v0.1 技术提案，尚未创建 Godot/C# 工程或运行测试。
- 经济、电力、退款和战斗公式来自 RPD 契约，尚无运行时测量或对局证据。
- 《鸣隙台地》仍是设计规格，尚未建立逻辑地图、灰盒或公平性报告。
- QA 回放、状态哈希、AI、迷雾、UI 和内容校验均尚未实现。
- 目标硬件未定，四个压测场景只能在首个代表性构建中记录基线。
- 《暮环协议》、织垣联社、相壤、《鸣隙台地》和盐玻风原均为原创内部工作内容，但发布前仍需完成 `OG3` 名称与内容清权。
