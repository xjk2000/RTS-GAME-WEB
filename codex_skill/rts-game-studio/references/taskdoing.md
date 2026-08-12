# TaskDoing 看板协作

## 目录

- [能力定位](#能力定位)
- [多项目隔离与定位](#多项目隔离与定位)
- [角色与权限](#角色与权限)
- [首次接入项目](#首次接入项目)
- [主 Agent 创建并冻结任务](#主-agent-创建并冻结任务)
- [分派 Worker](#分派-worker)
- [Worker 执行协议](#worker-执行协议)
- [主 Agent 审核与完成](#主-agent-审核与完成)
- [状态与进度管理](#状态与进度管理)
- [异常与恢复](#异常与恢复)
- [CLI 事实与注意事项](#cli-事实与注意事项)

## 能力定位

使用 `/Volumes/ORICO/Projects/TaskDoing/bin/td` 作为 RTS Studio 的本地项目台账。除顶层 `--help` 外，CLI 命令返回稳定 JSON；当前接入不依赖 MCP，不要假设存在未验证的 MCP 工具或用聊天消息替代任务状态。

项目一旦启用 TaskDoing，遵守以下事实源顺序：

1. 项目级 `AGENTS.md` 与用户当前明确指令。
2. TaskDoing 任务详情中的状态、`write_scopes`、依赖、验收项和验证命令。
3. Studio Brief、设计/技术契约和委派提示。
4. 聊天中的非结构化进度描述。

只读诊断可以在没有任务号时进行。任何代码、数据、内容、测试、文档或配置写入都必须先有可领取任务；诊断准备转成修改时，先停止并建立任务。

## 多项目隔离与定位

- 每次 Studio 工作先以当前项目的规范化绝对根目录匹配 `td project list` 的 `root_path`，完全匹配才复用项目键；不得仅按名称、父目录或相近路径猜测项目。
- 未匹配时，只有用户明确要求把该项目接入 TaskDoing 后才创建项目，并先取得用户确认的项目键和名称。项目键一经创建即是该项目工单的命名空间。
- 委派必须同时写明项目键和完整任务号（例如项目 `RTS`、任务 `RTS-12`）。Worker 只能查询、领取和更新该任务，不能自行挑选其他项目中“看起来相关”的工单。
- 项目间的任务、编号、事件、写入范围冲突和依赖互相隔离。不得创建跨项目依赖、跨项目汇总任务，或把一个项目的任务号用于另一个项目的验收/进度结论。
- 不要把父目录和子目录注册为两个项目；TaskDoing 虽会隔离看板数据，但两个注册项仍可能写到同一份文件。

## 角色与权限

| Studio 角色 | TaskDoing 权限 | 边界 |
|---|---|---|
| 根主 Agent：`studio-director` + `delivery-producer` | 唯一 Coordinator；初始化、注册核对、创建/细化任务、ready、验收、return、reclaim、complete | 若亲自修改产物，也必须换用独立 Worker ID 领取任务 |
| 专业组 Owner | 提议拆单、范围、依赖、验收与验证；审查专业交付 | 默认不直接 ready 或 complete；实现/集成时按 Worker 执行 |
| `quality-director` / Reviewer | 检查 Worker 证据，给出通过、退回或风险建议 | 不把 Worker 自报验证当独立放行；不直接 complete |
| Worker | show、claim、heartbeat、verification record、submit、block、resume | 不创建或改执行契约，不 acceptance set，不 return/reclaim/complete |

只保持一个 Coordinator，避免 Studio 专业责任与看板状态权限形成两个调度中心。

## 首次接入项目

按顺序执行，不并发初始化同一个默认数据库：

1. 确认 CLI 可执行，并只使用顶层帮助：

   ```bash
   test -x /Volumes/ORICO/Projects/TaskDoing/bin/td
   /Volumes/ORICO/Projects/TaskDoing/bin/td --help
   ```

2. 由根主 Agent初始化一次数据库并查询现有项目：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td init
   /Volumes/ORICO/Projects/TaskDoing/bin/td project list
   ```

3. 比较返回项目的规范化绝对 `root_path`。完全匹配当前项目根目录时复用其项目键；不要把父目录和子目录分别注册为项目。

4. 没有匹配项时，先确认项目根目录真实存在，并取得用户确认的短大写项目键和项目名称，再创建。不要自行猜测持久化项目键：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td project create \
     --key <PROJECT> \
     --name "<项目名称>" \
     --root "<项目绝对路径>" \
     --actor <MAIN_AGENT> \
     --actor-type coordinator \
     --request-id <project>-project-create-v1
   ```

5. 在项目根 `AGENTS.md` 中查找 `## TaskDoing 协作规则`。缺失时使用 [../assets/taskdoing-agents-section.md](../assets/taskdoing-agents-section.md) 精确补入；保留所有已有内容，不重复章节，不把项目规则写进全局 `/Users/x/AGENTS.md`。

每一步都检查进程退出状态和 JSON 顶层 `ok`。只有 `"ok": true` 才继续；错误时读取 `error.code`、`error.message` 与 `meta`，不要从非结构化文本猜测结果。

## 主 Agent 创建并冻结任务

根主 Agent先把 Studio 工单转成 TaskDoing 任务。每个任务至少包含一个精确写入范围、一个可观察验收项和一个可执行验证命令；TaskDoing 当前不会在 `ready` 时强制这三类内容非空，因此由 Studio 补足门禁。

```bash
/Volumes/ORICO/Projects/TaskDoing/bin/td task create <PROJECT> \
  --title "<任务标题>" \
  --description "<目标、非目标与交付>" \
  --priority P1 \
  --actor <MAIN_AGENT> \
  --request-id <project>-create-<task-slug>-v1
```

从返回 JSON 的 `data.key` 读取真实任务号，后续不要假设编号。

在任务仍为 `backlog` 时补齐执行契约：

```bash
/Volumes/ORICO/Projects/TaskDoing/bin/td task scope add <TASK> \
  --directory <相对项目根的精确目录> \
  --actor <MAIN_AGENT> \
  --request-id <task>-scope-1

/Volumes/ORICO/Projects/TaskDoing/bin/td task depend add <TASK> \
  --on <DEPENDENCY> \
  --actor <MAIN_AGENT> \
  --request-id <task>-depend-1

/Volumes/ORICO/Projects/TaskDoing/bin/td task acceptance add <TASK> \
  --text "<可观察验收结果>" \
  --actor <MAIN_AGENT> \
  --request-id <task>-acceptance-1

/Volumes/ORICO/Projects/TaskDoing/bin/td task verification add <TASK> \
  --command "<精确验证命令>" \
  --actor <MAIN_AGENT> \
  --request-id <task>-verification-1
```

范围必须使用项目内相对路径，不能使用绝对路径、项目根目录或 `../`，并覆盖预期生成文件、测试快照、锁文件或报告。两个并行任务的范围不得重叠，共享文件改为串行或建立后置集成任务。

在派发前检查依赖、冲突并冻结任务：

```bash
/Volumes/ORICO/Projects/TaskDoing/bin/td conflict check <TASK>

/Volumes/ORICO/Projects/TaskDoing/bin/td task ready <TASK> \
  --actor <MAIN_AGENT> \
  --request-id <task>-ready-v1

/Volumes/ORICO/Projects/TaskDoing/bin/td task show <TASK>
```

只有依赖已完成、冲突结果可接受且最终 `show` 内容正确时才能分派。

## 分派 Worker

给子 Agent 的提示至少包含：

```text
你以 <专业角色> 执行 TaskDoing 工单 <TASK>，TaskDoing Agent ID 为 <WORKER>。
你在看板权限上是 Worker，不拥有 ready、acceptance set、return、reclaim 或 complete 权限。

先执行：
/Volumes/ORICO/Projects/TaskDoing/bin/td task show <TASK>
/Volumes/ORICO/Projects/TaskDoing/bin/td conflict check <TASK>
/Volumes/ORICO/Projects/TaskDoing/bin/td task claim <TASK> --agent <WORKER> --request-id <task>-claim-<worker>
/Volumes/ORICO/Projects/TaskDoing/bin/td task show <TASK>

只有 claim 返回 ok=true 后才能修改文件。第二次 show 的 write_scopes、依赖、验收项和验证命令是冻结契约。
只修改 write_scopes。完成后逐项记录验证结果并 submit，不要 complete。
若范围、需求、依赖、冲突或工具不明确，停止写入并 block，回报精确证据和所需决定。
```

任务号和 Worker ID 必须显式传递，不能让子 Agent 自行选择“看起来相关”的任务。委派提示中的可执行命令必须保留 `/Volumes/ORICO/Projects/TaskDoing/bin/td` 完整路径；即使正文把工具简称为 `td`，也不要把简称放进要求 Worker 执行的命令。

## Worker 执行协议

1. 紧邻执行第一次 `task show`，检查状态为 `ready`、依赖、范围、验收和验证命令，再执行 `conflict check` 预检。
2. 执行 `task claim`。预检和领取之间仍可能发生竞态，最终以 claim 的原子结果为准；领取失败或 JSON `ok` 非 true 时不写入，重新 show 并通知根主 Agent。
3. 领取后再次 `task show`，记录冻结契约，只修改 `write_scopes`。
4. 长任务至少每 5 分钟、且在长时间构建/测试前后发送心跳。当前默认租约为 15 分钟；始终以返回的 `claim_expires_at` 为准：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td task heartbeat <TASK> \
     --agent <WORKER> \
     --request-id <task>-heartbeat-<worker>-<sequence>
   ```

5. 运行任务中列出的每条验证命令。每个 `position` 都记录脱敏结果：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td task verification record <TASK> \
     --agent <WORKER> \
     --position 1 \
     --status passed \
     --summary "<命令、结果、未验证项与残余风险>" \
     --request-id <task>-verification-1-<worker>-attempt-1
   ```

   未运行不得记录为 passed。验证失败时记录 failed 并继续在范围内修复；无法修复或归因不清时 block，不用失败结果冒充完成。

6. 所有要求满足后提交审核：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td task submit <TASK> \
     --agent <WORKER> \
     --summary "<改动文件、验证结果、未验证项和残余风险>" \
     --request-id <task>-submit-<worker>-v1
   ```

7. Worker 永远不得执行 `task complete`，也不得直接修改验收项、依赖或写入范围。

阻塞时执行：

```bash
/Volumes/ORICO/Projects/TaskDoing/bin/td task block <TASK> \
  --actor <WORKER> \
  --reason "<阻塞类别、证据、当前工作区状态、所需决定和最小恢复方案>" \
  --request-id <task>-block-<worker>-v1
```

`task block` 默认 `actor-type=worker`，用户给出的省略写法有效。阻塞保留领取者和冻结契约；问题仅需澄清且契约不变时，由同一 Worker 在确认后执行 `task resume --actor <WORKER>`。

## 主 Agent 审核与完成

Worker submit 后，根主 Agent执行：

1. `task show <TASK>`，确认状态为 `review`，查看 write scopes、验证记录和提交摘要。
2. 检查实际改动没有越界，并由 `quality-director` 或独立 Reviewer 复跑必要验证。
3. 从 `task show` 返回的验收项读取真实 position，按位置逐项记录验收结果；下面的 `1` 仅为示例：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td task acceptance set <TASK> \
     --position 1 \
     --status passed \
     --evidence "<独立验收证据>" \
     --actor <MAIN_AGENT> \
     --request-id <task>-acceptance-1-review-1
   ```

4. 验收失败且原契约不变时退回同一 Worker：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td task return <TASK> \
     --actor <MAIN_AGENT> \
     --reason "<失败证据与需修正项>" \
     --request-id <task>-return-review-1
   ```

   `return` 直接回到 `in_progress` 并保留原领取者，不会重新 ready，也不能修改冻结契约。

5. 所有验收项 passed、当前已提交执行的所有验证命令均有 passed 记录后，才最终完成：

   ```bash
   /Volumes/ORICO/Projects/TaskDoing/bin/td task complete <TASK> \
     --actor <MAIN_AGENT> \
     --evidence "<代码审查、验收和验证证据摘要>" \
     --request-id <task>-complete-v1
   ```

`complete` 只能由 human/coordinator 执行；Studio 进一步限制为根主 Agent。
完成后再次执行 `task show <TASK>`，确认状态确实为 `done`。

## 状态与进度管理

使用 TaskDoing 原生状态，不发明平行状态：

```text
backlog → ready → in_progress → review → done
                    ↕             │
                  blocked         └─ return → in_progress
```

- `delivery-producer` 用 `task list <PROJECT>` 查看全局进度，用 `event list <PROJECT> --task <TASK>` 审计单任务历史。
- 看板进度汇报至少包含任务号、状态、当前 Worker、最近证据、阻塞原因和下一动作。
- 使用 `task depend add` 表达实现顺序；未完成依赖会阻止 ready/claim。
- 使用 `conflict check` 预检范围；claim 也会原子拒绝活动范围冲突。
- 心跳只延长领取租约，不代表进度完成或质量通过。

## 异常与恢复

- **领取冲突或失败**：失败 Agent 不写入，重新 show 后选择由根主 Agent重新分派的任务。
- **范围重叠**：冻结其中一个任务，改为串行、缩小尚未领取任务的范围或建立后置集成任务。
- **领取后需要扩范围/改变验收**：立即 block。当前 CLI 只允许在 backlog/ready 修改 scope、依赖、验收和验证；block/resume/return 都不会回到可编辑状态。不要假设能修改原契约，优先新建后续任务承接额外范围，并把关联任务号写入阻塞原因；若没有安全闭环，向用户报告工具限制。
- **需求澄清但契约不变**：Worker block，根主 Agent给出决定后由同一 Worker resume。
- **审核失败但契约不变**：根主 Agent return，原 Worker继续修正、重新记录验证并 submit。
- **租约过期**：原 Worker 立即停止。根主 Agent确认过期后使用 `task reclaim --actor <MAIN_AGENT> --reason "..."` 回到 ready，再分派新 Worker；新 Worker 必须重新 show/claim 并完整验证现有差异。
- **越界修改**：停止、block 并列出精确文件。根主 Agent区分用户、其他 Agent 和当前 Worker 的改动，不整体重置工作树。
- **TaskDoing 不可用**：在安全检查点停止写入并保留本地状态；恢复后重新 show 并确认领取，不绕过台账交付。
- **高风险任务需独立 QA**：建立单独 QA 任务；QA Agent 同样按 Worker 协议执行，其结果作为父任务或里程碑门禁。

## CLI 事实与注意事项

- 除顶层 `--help` 的纯文本外，所有普通命令 stdout 输出 `{ok,data,error,meta}` JSON；同时检查退出状态与 `ok`，不要把 stderr 合并进 JSON 解析。
- 当前二进制只保证顶层 `td --help`；不要依赖 `td task --help` 或 `td project --help`。
- 除 `init` 外，所有业务写命令都显式使用 `--request-id`。重试同一个逻辑操作时复用相同 ID；新的心跳、验证尝试或返工轮次必须使用新 ID，否则只会得到幂等回放。
- request ID 对同一 Actor 必须唯一，也应保持全局可读，例如 `<task>-<operation>-<actor>-<attempt>`；不得把同一 ID 用于不同写操作。
- 误把同一 request ID 用于不同任务、动作或参数，当前生命周期命令可能重放旧任务并看似成功；任何不确定响应后都执行 `task show` 对账，不盲目重试。
- 同一个 Worker ID 必须贯穿 claim、heartbeat、verification record、block/resume 和 submit。
- Worker 的验证摘要和提交摘要必须脱敏，不写密钥、令牌、客户隐私或完整生产载荷。
- TaskDoing 的 actor ID 是本地协作标识，不是经过认证的安全身份；权限约束仍依赖项目 `AGENTS.md` 与 Studio 调度纪律。
