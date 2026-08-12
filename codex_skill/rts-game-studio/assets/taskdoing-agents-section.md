## TaskDoing 协作规则

TaskDoing 命令：

`/Volumes/ORICO/Projects/TaskDoing/bin/td`

### 事实源与权限

- TaskDoing 是开发任务状态、依赖、`write_scopes`、验收项和验证命令的唯一事实源；聊天信息不能替代工单更新。
- 每次工作先按当前项目的规范化绝对根目录匹配 TaskDoing 项目；委派必须写明项目键与完整任务号。项目之间不创建依赖、不共用任务号，也不互相阻塞写入范围。
- 只读诊断可以没有任务号；任何代码、数据、内容、测试、文档或配置写入都必须先有 TaskDoing 任务。
- 只有根主 Agent/Coordinator 可以创建和细化任务、置为 `ready`、记录验收、退回、回收和最终 `complete`。
- 专业组 Owner 或 Quality Owner 若亲自修改产物，也必须以 Worker 身份领取独立任务。
- Worker 永远不得执行 `td task complete`，也不得自行修改任务范围、依赖、验收或验证命令。

### 主 Agent 分派规则

- 任务进入 `ready` 前，至少定义一个精确 `write_scope`、一个可观察验收项和一个可执行验证命令，并补齐依赖。
- 并行任务的 `write_scopes` 不得重叠；共享文件改为串行或独立集成任务。
- ready 前执行 `td conflict check <任务号>`；分派提示必须包含明确任务号和唯一 Worker Agent ID。
- 所有状态写命令使用可读、唯一的 `--request-id`。重试同一逻辑操作时复用原 ID；新的心跳或返工轮次使用新 ID。

### Worker 强制流程

开始写入前必须连续执行：

```bash
/Volumes/ORICO/Projects/TaskDoing/bin/td task show <任务号>
/Volumes/ORICO/Projects/TaskDoing/bin/td conflict check <任务号>
/Volumes/ORICO/Projects/TaskDoing/bin/td task claim <任务号> --agent <agent名称> --request-id <唯一领取ID>
/Volumes/ORICO/Projects/TaskDoing/bin/td task show <任务号>
```

- `conflict check` 只是预检；最终以 claim 的原子结果为准。只有 claim 的退出状态成功且 JSON `ok` 为 true 后才能修改文件。
- 第二次 show 返回的 `write_scopes`、依赖、验收项和验证命令是冻结契约；只能修改 `write_scopes` 内的文件。
- 长任务至少每 5 分钟，并在长时间构建或测试前后发送 heartbeat；每次新心跳使用新的 request ID。
- 需要扩范围、契约不清、依赖缺失、范围冲突或 TaskDoing 不可用时，立即停止写入并执行：

  ```bash
  /Volumes/ORICO/Projects/TaskDoing/bin/td task block <任务号> \
    --actor <agent名称> \
    --reason "<阻塞类别、证据、工作区状态、所需决定和最小恢复方案>" \
    --request-id <唯一阻塞ID>
  ```

- 领取后不能修改执行契约。`block`、`resume` 和审核 `return` 都不会把任务恢复到可编辑契约状态；需要新增写范围时由根主 Agent建立后续任务。
- 完成实现后逐项运行任务中的 verification commands，并记录真实结果；未运行不得记录为 passed。
- 所有要求满足后执行：

  ```bash
  /Volumes/ORICO/Projects/TaskDoing/bin/td task verification record <任务号> \
    --agent <agent名称> \
    --position 1 \
    --status passed \
    --summary "<实际命令、结果、未验证项和残余风险>" \
    --request-id <唯一验证ID>

  /Volumes/ORICO/Projects/TaskDoing/bin/td task submit <任务号> \
    --agent <agent名称> \
    --summary "<改动文件、验证结果、未验证项和残余风险>" \
    --request-id <唯一提交ID>
  ```

### 主 Agent 验收

- Worker submit 后，主 Agent检查状态、实际改动范围和 verification 证据，并由 Quality Owner 或独立 Reviewer 复核高风险内容。
- 逐项执行 `td task acceptance set` 并附独立证据；失败且原契约不变时使用 `td task return` 退回原 Worker。
- 只有所有验收项和验证命令通过后，根主 Agent才能执行 `td task complete`。
- 发现越界修改时不得整体重置工作树；先区分用户、其他 Agent 与当前 Worker 的改动，再建立明确恢复方案。
