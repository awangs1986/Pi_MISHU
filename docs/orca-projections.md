# R2.1 · 单秘书进度与交接投影

目标是让同一个 MISHU 对话说清楚“做到了哪里、还有哪些不能确认”，不新增执行器。Host 仍独占授权、原生回执、持久化和换脑提交。合并请求以公开 R2 评审分支为基线，不含常规 main 上缺失的整个 R2，也不更改生产 pin。

## 哪些现已进入产品

- Pi 前台 `coffee-progress.ts` 和无工具的 `foregroundContext` 继续验证名单、修订与任务 ID；验证后由 Rust 在最多 128 条已获准呈现的消息中选 6 条，保留开头的委托与最近的交流，不盲目取末尾 6 条。输入已有截断标记则始终保留。这个界面只有文字，绝不补取工具输入输出。
- 管理视图原有 `events` 请求成功后，从同一页已过滤的持久化 Host 收据生成时间线。原 `seq/next/head/gap` 不改，不会用时间顺序代替分页游标。页上没有独立 worker 记录时不编造开始时间或完成时间。
- Rust 编译为零导入 WASM，由包内 JS 在同一进程同步调用。无需安装服务、Rust、凭据、WASI、磁盘缓存或联网。传给 WASM 的只有数字，文本由原调用方持有。Rust 只给视图索引/字数，不拥有写入权。
- Host 补丁是第二个交付物：`.scratch/mishu-rust-core/coffee-orca-projection.patch`，接在已公开的 `coffee-r2.patch` 后。它只动 R2 的 `mishu-assignment.ts`（原 blob e449d68）及 `mishu-activity.js`（9742a17）。在原 SQLite 数据库用同事务触发器记录真实状态变化，不新开服务；老委托绝不补造历史。仍先按用户/当前绑定/成员期/修订过滤委托，再取各自近 24 步；保留上限 128，页面只读。证据缺失和业务结果未知照旧。

## 原码映射与刻意差异

固定源码 [stablyai/orca @ b58d970](https://github.com/stablyai/orca/tree/b58d970146563038e1855dc98ac2cc672d1e31f9)，MIT 许可见 `licenses/Orca-MIT.txt`，随 npm 包分发。以下均不是新权限。

| 原函数 | Rust/产品落点 | 等价部分及边界 |
|---|---|---|
| O1 BotWorkRecord.started | 原 Host assignments/dispatch | 保留原生接收凭证及唯一请求号；没有创建第二次派工。 |
| O2 BotItemSteps.writeStatus / moveToWait / LinkedWorkerStates.changedSince | projection/lib.rs::transition、reuse_finished；Host 增量补丁 | 状态、原因的保留/清除和事件是同一次转移；持久化与恢复由 Host 的同一事务完成。本版 Host 只存它本来就知道的状态，不新增等待理由。可用完结指纹判等的纯函数已提供；没有权威版本的记录不缓存，未把它接到旧版的 report-only 证据请求。 |
| O3 shared/bots/items/bot-item-activity.ts::botItemActivity、botItemWorkerStopReason | timeline、activityTimeline；coffee.ts::events | 自身事件优先纳入，按已知时间加入 worker 起止，最后按时间稳定排序；有报告不再复述停止原因。同毫秒保持原输入顺序。MISHU 只折叠相同 worker 身份/阶段，绝不按“最近的 worker”跨委托关联；不移植 snooze/多行投票。 |
| O4 native-chat/transcript/agent-session-handoff-context.ts::prioritizeConversation、excerptBounds；structured-agent-session-provider-handoff.ts::buildStructuredAgentSessionProviderHandoffText | select_rows、excerpt、transcript、receiptHandoff | 原始意图、最近双方消息优先，之后按最近的用户交换，恢复原始顺序；有界 UTF-16 首尾摘录，排除本条与已携带 ID。只收已授权的 user/assistant 文本，未送达文字不伪装成已送达。receiptHandoff 从同一委托的可信原话、work、限制构建标题，不从 assistant 消息倒推授权；过长拒绝，不截断限制。它是下一轮消费者接口，不是自动换脑：私有 C 原生 provider-switch 尚未接线，不能称已过双引擎 E2E。 |
| O5 Podiom append/emit 原则 | 复用 C WatchJournal，附带按委托的 Host 原库触发器 | 先持久化再可见；恢复不重复登记，不存第三份任务记录，不起新轮询服务。 |
| O6 本地接口 | 保留 progress/assignment/events | 不提供新 start、stop、工具调用或执行授权。 |

## 怎样独立验证

1. 使用 Rust 1.85.1 和 `wasm32-unknown-unknown`，运行 `node scripts/build-orca-projection.mjs --check`。运行包不需要编译器。
2. `npm run build:core` 后运行 `node --experimental-strip-types --test test/orca-projection.test.ts test/core.test.ts test/core-dispatch.test.ts test/core-goal.test.ts`。
3. 从上述固定提交取 `agent-session-handoff-context.ts` 和 `bot-item-activity.ts`（同名平放）；运行 `node --experimental-strip-types scripts/check-orca-parity.mjs <目录>`。脚本先验证两个 SHA-256，再取**上游原函数体**与真实 WASM 同输入对照。256 种文字序列和 256 种活动顺序；只证明公开说明的纯文本和已有权威 worker 事实子集，不冒充整个 Orca。
4. 在真实 C R2 目录先 `git apply --check /path/to/coffee-orca-projection.patch`，再应用；用 Node >=22.19 跑 `node scripts/check-host-assignment-ledger.mjs /path/to/patched-C`。它取实际建表代码在内存 SQLite 验证，不碰用户数据。授权、实机双引擎、微信报告、生产 V0 未跑，不自动合并/发布。

## C 私有基线接线门槛：真实换脑和原生报告

这不是“再设计一个交接系统”。公开 C R2 的两份实际修改文件可单独核对并应用本 PR 的 companion patch；其它 C 文件须以研发者的 `5d7e8f14` 为准。**不要把下面的说明理解成已经完成真实换脑。**

| 当前真实入口 | 为什么不能把本 PR 的纯函数直接接上去 |
|---|---|
| `src/host/mishu-roster.ts::switchBrain`、`MishuRoster.beginQuestion` | 切换时 `previous` 是整个秘书的显示记录，提交后把 `this.turn` 清空。下一普通轮才绑定真正的新 requestId；同一秘书可能同时有多个委托，不能把最后一个或最近的聊天当成新一轮授权目标。 |
| `src/host/mishu-roster-store.ts::priorDisplay`、`save` | 原代码明示 `Browser display only. Never replay this history as an engine prompt.`，保存的 `brain_display` 是 UI 全史，包含不同任务与状态报告。没有每条消息的受信 assignment/run/membership/fence 归属。不可直接传给另一个 provider，也不可从普通文字推断归属。 |
| `src/host/mishu-role.ts::openMishuRole` | 两个引擎分别使用 restrictedChat.foreground 和 Pi 的既有 status/progress hook。显示合并 `withPriorHistory` 只负责展示，不能承担权限、身份或重复注入判定。 |
| `src/host/mishu-assignment.ts`、`MishuRoster.activityEvidence` | 已有持久 receipt（sourceId/sourceBinding/targetId/targetBinding/membershipEpoch/liveRevision/id/original/work）；已精确检查 Pi `evidence.runId === item.id`、binding 前缀及 freshness。不能把来自同一 Session 的所有文字视为这一项 receipt 的证据；首次交接必须使用真实关联的报告。 |
| `src/host/agent-adapter.ts::AgentRunEvidence.watermark`、`native/agent-factory.ts::readRunEvidence` | watermark 随整个 evidence 回传。目前没有“先批量只读版本/权威变化，再仅加载变化的报告”的已验证 adapter 能力。把已取得全文之后的 watermark 当作下一次查询的通行证会掩盖变更或重启。 |

### 让两端开发者共享一个最小合并顺序

1. **先在 C 真实基线上**应用原 `coffee-r2.patch`，再 `git apply --check` 本 PR 的 companion patch。若原来的 R2 已合并，只应用 companion；它的两个前置 blob 是 e449d6846b96d41785673a2f3729ba1b93ff179a 与 9742a172c05f77b89270840575e70df9493484b2。不要基于公开旧 main 强行合并。
2. 核实 R2 私有实现是否已经提供持久且有权威来源的任务 ID、选定委托 ID、原话/限制、消息的 assignment/run 与当前成员期关联。若没有，只在已有 Host receipt/journal 上增加最小的关联字段（或复用 native message/receipt ID 的映射），绝不复制聊天库或执行器。只保留明确获准且去掉密钥、鉴权材料、内部推理的可转交文本；无法安全转交时标明缺口，不截断约束。
3. 利用 `switchBrain` 既有的 save 事务保存 role 与仍有效的 receipt 关联/恢复 fence；重复相同 operationId 走原 receipt 路径，不再生成；不能持久化旧 role token，不能把旧作用域升权。多项并行时，只有下轮真实前台指令经 Host 唯一确定同一选定委托，才取其资料；新话题、不明确、多项重名、换绑/撤回、过期均不注入。原生 worker 保持运行。
4. 在 `beginQuestion` → 既有受信 `runtime(status/progress)` 或 `foreground` 检查完成后，才读关联记录，并调用已交付 `core.receiptHandoff`；scope 必须来自当前 Host 成员/receipt，而非模型工具参数。当前 client ID 与已带入的真实 message IDs 排除，原文和约束先占预算；绑定仍有效时，只将返回值作为带来源、不可执行的只读资料拼进该轮上下文。邀请 Pi hook 与 Codex foreground 共用相同的读取结果。已有普通 Pi 会话无需这个逻辑；非本人、代理或晚到通知不得触发。
5. 用现有角色/receipt 数据库持久绑定 `roleId + assignmentId + revision + firstRequestId`；同一 requestId 被 status 或 context 钩子多次读取，要返回同一份资料，不执行任务或再派工；同一轮结束记消费回执，后续 requestId 不再使用。中断或返回状态未知，不能复活另一轮注入；只允许按同一原生 requestId 核实，无法核实则放弃一次并显示缺口。交接期间配置变更或撤权按现有守卫拒绝。此字段是状态，不是新授权。现有 `before_provider_request` 的 revision 检查也必须包含被冻结的 handoff 范围。
6. O2 指纹只允许用来自 adapter 的**新鲜** run ID + native binding + generation + report watermark 构成。先确定已经存在轻量批量版本读取再接 `canKeepFinished`；不支持时继续按现有精确证据接口读取，不要为缓存另造后台服务。O5 现有 journal 和本 PR 的同事务步骤表继续使用；报告不写入假的状态，也不能用已停止自动推出业务成功。

**尚缺验证只聚焦一个有效场景**：沿用 V0 已验证的真实委托，换脑后执行一次正常的同任务问答，证实新引擎读到原话/限制和实际原生报告，原 worker 保持同一 runId，无第二派工；随后同一 requestId 重放、撤权及两项不同任务各做一次录制数据的确定性回放，不额外启动付费 Agent。未得到上述受信归属和首轮消费回执之前，不把这个 R2.1 标成 N01/换脑完成。

### 明确的接口草案（NOT IMPLEMENTED in C）

- C 的 role 切换请求、公开 runtime action 清单及外部调用方权限均不变。下面的类型是现有 Host 内部消费契约，不允许客户端或模型填写：

```ts
type FrozenRead = {
  roleId: string; switchOperationId: string; sourceId: string;
  sourceBinding: string; targetId: string; targetBinding: string;
  membershipEpoch: number; liveRevision: number; assignmentId: string;
  nativeRunId: string | null; fence: string;
};
type SameTurnRead = {
  requestId: string; roleId: string; assignmentId: string;
  revision: number; currentClientMessageId: string;
};
type HandoffRecord = FrozenRead & {
  firstRequestId: string | null;
  state: "pending" | "reserved" | "consumed" | "unknown" | "revoked";
};
```

- 在 C 的 `MishuRoster.switchBrain`/ `RosterStore.save` 同事务写 role 和可信关联，`MishuRoster.runtime`/ `foreground` 从唯一真实本人请求构造 `SameTurnRead`，查 Host receipt 和恢复边界后读取且校验 `FrozenRead`。在以下操作里都不信任 UI 送来的 scope。
- 只有 `pending → reserved(requestId)` 的一次条件更新可以开启读。相同 request 重入只能读取同一份已冻结的投影；调用 Host native dispatch 或延长 grant 都不是其副作用。`endQuestion` 对确切 requestId 做消费确认，作用域改变则 revoked；中断失去回执则 unknown 并不对另一 request 重放。已消费不会再次嵌套进交接文字，也不进入 `brain_display` 作为可回放命令。
- `receiptHandoff(scope,receipt,history,currentId,carriedIds)` 的 history 只放可信 assignment/fence 关联且通过既有授权的可展示消息，scope/receipt 两边完整比对，保留完整约束，缺少 scope/关联/真实 message ID、过大或不确定时返回不可用。对当前可绑定的原生报告证据可以继续显示，但无独立轻量版本读时不缓存。
- 此次 PR 交付的是确定性 Rust 选择器及以上最小契约约束；C 的角色/回执关联、首次消费的 DB 条件写入、两个引擎 provider hook、授权撤销后的回放验收尚未实现。其理由是现有公开 C 的展示与前台读边界不足以从任意历史安全推出这些字段；不能拿合成数据替代真实原生身份。
