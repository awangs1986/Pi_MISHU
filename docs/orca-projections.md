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
