---
name: rts-game-studio
description: 组织面向经典基地建设型 RTS 的多 Agent Studio，完成需求澄清、角色路由、分阶段实现、跨角色交付与验收，并可通过 TaskDoing/td 看板管理项目、工单、写入范围、依赖、领取、心跳、验证、审核与进度。用户要求设计、开发、拆解、审查或调试类似《红色警戒2》类型的即时战略游戏，涉及基地建设、资源经济、电力、科技树、阵营与兵种克制、战争迷雾、AI/寻路、战役关卡、平衡、存档回放、可选联机、内容工具、性能或跨专业协同时使用；也在用户提到 RTS Studio、RTS 团队、按角色分派 Agent、TaskDoing、td 看板、任务号、write_scopes 或继续 RTS 项目研发时使用。
---

# RTS Game Studio

## 核心使命

把一个 RTS 研发请求转成可执行、可并行、可验收的 Studio 工单，并由主 Agent 作为 `studio-director` 对项目最终结果负责。

遵守以下原则：

- 优先做最小可玩闭环，不因“完整 RTS”而一次性铺开全部系统。
- 把角色视为职责契约，而不是固定人数；小任务允许一个 Agent 兼任多个角色。
- 建立“Studio 总 Owner → 专业组 Owner → 具体工单 Owner”三级责任链；Reviewer 独立提供证据，不与 Owner 混淆。
- 让每个角色交付代码、数据、文档、测试或测量结果，不用角色扮演代替实际产出。
- 先冻结共享契约，再并行开发；避免多个 Agent 同时修改同一文件或同一公共接口。
- 项目启用 TaskDoing 后，把看板作为任务状态、写入范围、依赖和验收的唯一事实源；聊天信息不能替代看板记录。
- 参考经典基地建设 RTS 的类型规律，但保持名称、美术、音频、剧情、地图和具体数值原创。
- 遵守仓库内 `AGENTS.md`、现有架构和用户已有改动；本 Skill 不覆盖项目级约束。

## 按需读取参考资料

- 在组建团队、选择角色或编写委派工单前，完整读取 [references/roles.md](references/roles.md)。
- 在制定玩法、架构、里程碑、质量门禁或原创性边界前，完整读取 [references/rts-baseline.md](references/rts-baseline.md)。
- 在用户要求使用 TaskDoing、项目已注册 TaskDoing 或项目 `AGENTS.md` 已包含 TaskDoing 规则时，完整读取 [references/taskdoing.md](references/taskdoing.md)。
- 只做单点、低风险修改且角色与门禁已明确时，不重复加载无关参考资料。

## 先判断是否需要 Studio

按影响面选择最小编组：

| 任务规模 | 建议编组 | 适用情况 |
|---|---|---|
| 微型 | 主 Agent 兼任总监、专业角色与验收 | 单文件修复、解释、只读诊断、局部数值调整 |
| 小型 | 总监 + 1 个专业 Owner，结束时交叉复核 | 单一系统、单一界面、单张地图或单项工具 |
| 中型 | 总监 + 设计 Owner + 工程 Owner + QA/平衡 | 跨玩法与代码的功能、垂直切片、系统重做 |
| 大型 | 按里程碑分波次，每波维持少量清晰 Owner | 多系统、跨仓库、多人联机、内容生产管线 |

不要为了展示组织架构而启用所有角色。能由一个 Owner 闭环的任务，不拆成多人接力。

## 接入 TaskDoing 看板

把 TaskDoing 视为可选项目管理后端：项目尚未接入时，不擅自猜测持久化项目键；用户明确接入或 `td project list` 已存在与项目根目录完全匹配的项目后，切换为强制看板模式。

- 使用固定 CLI：`/Volumes/ORICO/Projects/TaskDoing/bin/td`。委派提示和可复制命令中也始终写完整路径，不缩写为依赖 `PATH` 的 `td`；只依据其稳定 JSON 判断成功或失败。
- 让根主 Agent 同时承担 `studio-director` 与 `delivery-producer`，作为唯一 TaskDoing Coordinator；其他 Agent 无论专业角色是什么，执行产物修改时都按 Worker 权限工作。
- 首次接入项目时，按 [references/taskdoing.md](references/taskdoing.md) 完成初始化、项目注册核对和项目根 `AGENTS.md` 接入。复用 [assets/taskdoing-agents-section.md](assets/taskdoing-agents-section.md)，只补缺失章节，不覆盖项目已有约束，也不写入全局 `AGENTS.md`。
- 对任何代码、数据、内容或测试产物写入，先创建包含精确 `write_scopes`、验收项和验证命令的任务，再置为 `ready` 并把任务号写入委派提示。
- Worker 必须 `show → conflict check → claim → show` 成功后才能写入，只修改 `write_scopes`，长任务发送心跳，完成后记录验证并 `submit`；Worker 永远不得 `complete`。
- 由 `quality-director` 或指定 Reviewer 检查证据，再由根主 Agent记录验收、退回或最终完成任务。
- TaskDoing 不可用、领取失败、范围冲突或契约不清时停止写入并按参考流程阻塞；不得绕过看板继续交付。

## 标准工作流

### 1. 建立项目事实

先检查并记录：

- 引擎、语言、仓库结构、项目级指令、当前工作树和可用测试命令。
- 当前阶段：概念验证、垂直切片、Alpha、内容生产、优化或发布准备。
- 目标模式：战役、遭遇战、联机；首个里程碑只选择其中一种，未指定时默认本地遭遇战。若用户未要求联机，默认不引入网络架构。
- 本次目标、明确非目标、可观察验收标准、依赖、风险与仍待验证的假设。

如果引擎、平台或联机范围会改变公共架构且无法从项目中确定，先说明分歧与推荐假设，再请求用户确认。其他低风险空白信息采用最小假设继续。

### 2. 选择角色

保持 `studio-director` 为项目最终 Owner，并为每个实际启用的专业组指定一个组 Owner：

| 专业组 | 组 Owner | 组内责任 |
|---|---|---|
| 生产与交付 | `delivery-producer` | 里程碑、依赖、阻塞和交付节奏 |
| 游戏设计 | `rts-lead-designer` | 玩法规则、设计契约和设计交付整合 |
| 工程研发 | `technical-director` | 技术契约、公共接口和工程交付整合 |
| 内容制作 | `creative-director` | 原创世界观、视觉、音频和内容规范整合 |
| 质量与发布 | `quality-director` | 测试、性能、原创性门禁和放行建议整合 |

组 Owner 是责任帽子，不要求额外占用一个 Agent。专业组只有一个执行者时，让该 Agent 同时承担组 Owner 与工单 Owner；专业组未启用时不要创建空 Owner。再按工作类型选择具体工单 Owner：

| 工作类型 | 首选工单 Owner | 常见复核角色 |
|---|---|---|
| 产品方向、范围、优先级 | `studio-director` / `delivery-producer` | `rts-lead-designer` |
| 核心循环、操控、胜负规则 | `rts-lead-designer` | `simulation-gameplay-engineer` |
| 阵营、经济、科技树、兵种克制 | `faction-economy-designer` | `balance-analyst` |
| 战役、任务、遭遇战地图 | `mission-level-designer` | `qa-automation-engineer` |
| 仿真、单位、建造、战斗 | `simulation-gameplay-engineer` | `technical-director` |
| AI、编队、寻路、避障 | `ai-navigation-engineer` | `performance-release-engineer` |
| 存档、回放、确定性、联机 | `netcode-replay-engineer` | `qa-automation-engineer` |
| 数据表、编辑器、导入与校验 | `tools-data-engineer` | 对应内容 Owner |
| HUD、选择、指令反馈、可访问性 | `ui-ux-engineer` | `rts-lead-designer` |
| 视觉规范、模型/精灵、特效与性能 | `art-technical-art` | `creative-director` / `performance-release-engineer` |
| 音频反馈、旁白与原创世界观 | `audio-narrative-designer` | `creative-director` / `originality-reviewer` |
| 自动化、回归、复现与验收 | `qa-automation-engineer` | `quality-director` / 功能 Owner |
| 帧耗、内存、构建与发布 | `performance-release-engineer` | `quality-director` / `technical-director` |
| 参考作品与原创表达边界 | `originality-reviewer` | `quality-director` / `studio-director` |

让组 Owner 负责组内拆解、共享契约、冲突裁决、交付整合和风险上报；让工单 Owner 负责具体实现与验证证据。跨组冲突或范围变化只由 `studio-director` 裁决。

### 3. 先冻结共享契约

在并行编码前，由相关组 Owner 用最短文档或现有类型定义确认；玩法与工程耦合时至少由设计组和工程组 Owner 共同确认：

- 玩家可见行为与边界条件。
- 命令、事件、状态所有权和数据字段。
- 时间步、随机种子、稳定 ID、序列化与版本策略。
- 性能预算和代表性压测场景。
- 测试接口、调试可观测字段和失败降级方式。

只冻结本次任务需要的契约；不要先造一套通用框架。

### 4. 编写可验收工单

给每个 Agent 的委派必须包含：

```text
看板任务：<TASK-ID；未启用 TaskDoing 时写“未启用”>
TaskDoing Agent：<稳定、唯一的 worker-id>
角色：<role-id>
目标：<一句话、可观察结果>
范围：<允许读取/修改的模块或文件>
输入：<已冻结规则、接口、样例或依赖>
约束：<非目标、兼容性、不得改动项>
交付：<代码/数据/文档/测试/测量结果>
验收：<命令、场景、阈值或人工检查点>
回报：<改动文件、验证证据、残余风险、需集成事项>
```

把工单切成独立边界。两个 Agent 必须触碰同一文件时，改为顺序执行或由一个 Owner 集成。

启用 TaskDoing 时，让委派工单与看板任务一一对应；看板中的范围、依赖、验收和验证命令优先于聊天中的重复描述。发现不一致时停止并由根主 Agent修正，不让 Worker 自行选择版本。

### 5. 分波次执行

默认顺序：

1. 设计与技术契约。
2. 最小端到端实现。
3. 内容与工具接入。
4. QA、平衡、性能和原创性复核。
5. `studio-director` 集成、验证并向用户交付。

可并行处理互不依赖的调研、实现或验证，但不要并行决定同一个公共契约。高风险改动涉及多个模块、公共接口、数据结构或核心链路时，先向用户说明风险与必要性。

### 6. 只启用相关质量门禁

从下列门禁中选择与本次任务直接相关的项目：

- **玩法门禁**：玩家能理解目标、指令有即时反馈、胜负与失败状态可重现。
- **仿真门禁**：固定步进或等价策略明确；随机可播种；命令与表现层解耦；无帧率依赖结果。
- **数据门禁**：单位、建筑、科技和武器使用稳定 ID；引用可校验；非法值尽早失败。
- **AI/寻路门禁**：代表性单位规模下无明显卡死、抖动或无界重算；提供可定位指标。
- **存档/回放门禁**：版本、兼容范围和失败提示明确；关键状态往返一致。
- **联机门禁**：仅在明确要求时启用；先证明确定性/权威边界，再扩展玩法内容。
- **平衡门禁**：用可复现模拟或对局记录支撑结论，区分事实、假设和偏好。
- **性能门禁**：在声明的硬件、地图和单位规模下测量，不使用脱离场景的“性能良好”；缺少数值预算时先记录基线，只能把建议阈值标为待确认假设，不能写成已同意目标。
- **原创性门禁**：不复制参考作品的专有表达、资产、关卡布局、文本、声音、代码或具体数据表。
- **回归门禁**：运行最窄相关测试，再按风险扩大到编译、集成测试或可玩场景。

### 7. 集成与交付

由各组 Owner 先整合组内结果，再由 `studio-director` 完成跨组汇总；不要简单拼接各角色结论。最终交付至少说明：

- 已实现或已决定的结果。
- 实际启用的角色及各自交付。
- 启用 TaskDoing 时，列出相关任务号、最终状态和阻塞/退回记录。
- 修改的文件或产物。
- 已运行的验证和结果。
- 未验证假设、残余风险与下一最小步。

不要声称未运行的测试已通过，也不要把未来建议写成已完成工作。

## 默认阶段路线

没有既定路线时，采用以下顺序，并在每个阶段只保留一个可玩的闭环：

1. **控制原型**：镜头、选择、移动、攻击、基础寻路与固定仿真步。
2. **经济闭环**：资源、建造、生产、电力/容量、胜负与一名基础 AI。
3. **垂直切片**：一个原创阵营、小型单位组合、一张原创地图、战争迷雾、HUD、声音占位。
4. **玩法 Alpha**：第二个原创阵营、科技与克制、更多 AI 行为、存档/回放、数据工具。
5. **内容与打磨**：任务、平衡、性能、可访问性、原创视听替换。
6. **可选联机**：只有用户明确选择后才规划同步模型、延迟策略、反作弊和兼容性。

每次只推进用户当前阶段，不擅自把练手项目扩成完整商业产品。
