# DeepSeek-Bot 对 PI Coffee / MISHU 的借鉴价值

日期：2026-10-11。问题：哪些设计值得学习，哪些已具备，哪些不应直接移植？

## 范围

- 上游源码固定为 [f87575d76e0d9d807cec17fd6964c9be6d9dca17](https://github.com/FeiZhuLulu/DeepSeek-Bot/tree/f87575d76e0d9d807cec17fd6964c9be6d9dca17)。这是社区的 DSH 插件，README 标记 v0.1 preview，不是官方 DeepSeek 产品，也不是 Pi/Codex/Grok 跨 CLI 平台。
- 比较基线为 Server `e4f305f3975a0a9a0b927aeae29db929f9cb4e1e`；本次 fetch 核验 GitHub/Gitea main 一致。独立 MISHU main 为 `8bf0bff`，Server 固定消费 `0.3.0-manager.3`。该插件相对 manager.2 主要是 Pi 1.1.0 兼容升级。
- 只读源码研究；没有安装或运行 DS Bot，没有测试生产、读取真实用户会话或确认当前部署版本。本文记录建议，不修改 SPEC、不启动实现或发布。

## 判断

最有价值的是透明长期记忆、可追溯的上下文恢复、按需参与的协作交互和辅助模型调用统计。它并不构成替换 Coffee Host 调度/授权/恢复层的理由。MISHU 的“更像长期秘书”值得补强，但不能用增加称呼或放宽所有权限代替这些产品能力。

### 1. 优先实现透明记忆，让秘书逐步了解用户

DS Bot 区分个人与团队记忆，提供 remember/forget/recall、主题文件、大小上限、变更日志和可编辑界面；不是只有一段性格提示词。它还在轮次后增量检查用户偏好、纠正和长期事实。[功能合同](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/README.md#memory)、[review 提示约束](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/memory.js#L337-L355)。

值得学习“用户可见、可纠正、可删除、有来源、有预算”的组合。比如用户说“以后简短一点，出了结果再告诉我”，后续重新打开秘书仍采用这个偏好，并能查看和删除记录。

我们的独立插件 SPEC 已明确 M08/M09，而非需要重新发明：长期记忆仍待实现；基础角色/权限的临时注入已实现。参见 [当前 Server 映射](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu.md#requirement-coverage-and-delivery-order) 和 [插件 M08/M09](https://example.invalid/mishu/src/commit/8bf0bff/docs/coffee-secretary-spec.md)。现有 Task Brief、回执和历史 note 不等于完整偏好记忆。

移植时保留我们的边界：显式开启记忆范围；明确“记住”的指令不重复确认；权限仍由 Host 当前授权决定，不能从旧记忆恢复。DS Bot 自动 review 的来源由代码生成，但同一批变更使用该批最后一条用户消息作为锚点，不能认为每条都有精确证据；过滤“用户粘贴文本中的指令”等语义主要靠提示词，不能视为强校验。[锚点生成](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/memory.js#L1075-L1086)、[应用 review](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/memory.js#L1127-L1148)。

### 2. 学习按需协作和可理解的进度，不必先做群聊

DS Bot 群聊按序发言，管理员默认接待，再通过 @ 点名；没有新信息可 `[PASS]`。代码限制总轮数及每个成员的追加轮数，把失败和无发言区分开。[轮次实现](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/groups.js#L181-L240)。

适合 MISHU 的应用是：用户只向秘书描述任务，秘书按当前任务授权联系需要的 Agent，清楚显示谁已收到、谁在执行、谁等待用户、谁已返回，再汇总结果；不让每个 Agent 重复发言。现有 Host overview、events、待办、Task Brief 和回执可作为事实来源。优先改善统一协调视图与总结质量，群聊本身是可选的新产品范围。

不能声称 DS Bot 群聊与私聊完全隔离：它确实创建独立群成员 session，但初始化会加入 `ownChatBrief(member)`。Coffee 若将私聊资料带入协作空间，仍需明确的数据范围，不能直接照搬。[创建群成员 session](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/groups.js#L104-L121)、[注入摘要](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/groups.js#L208-L210)。

### 3. 保留用户原话，并能回到原始证据

其 checkpoint 区分已完成、未完成、约束、纠正、决策及理由；摘要旁保留预算内的用户/其他 Bot 输入原文，旧记录可通过带锚点的 `read_own_chat` 搜索和邻近读取。[摘要合同与原文拼接](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/steward.js#L110-L163)、[FTS 与锚点](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/chat-index.js#L180-L189)。

我们已有实际投递用户原话的授权来源记录、Task Brief 和 Pi handoff；不能把“已有摘要”当作完整的历史检索体验。值得补强的是跨轮次证据导航和“最新纠正优先”的验收，避免秘书又问已经回答的问题。信息来源不是执行许可。

不移植其上下文接管方式：DS Bot 包装并阻止自身 Bot 的 DSH 原生压缩，由插件决定原地压缩或切换 session。Coffee 应保留各原生引擎的上下文与会话语义，只通过已支持的 Adapter 能力接入。[原生压缩包装](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/parts.js#L157-L201)。

### 4. 普通询问不阻塞整个秘书

`ask_user` 先保存问题卡片，再 `concludeTurn`；答案以后作为带问题身份的用户消息到达。提示词明确避免等待用户时把其他 Bot 回信堵在后面。[问题持久化和结束轮次](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/tools.js#L320-L369)、[交互意图](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/prompt.js#L8-L15)。

可以学习“一件事等用户回答，其他任务仍能收信和更新”的体验。不能直接把它改成原生审批旁路；问题与 task/run/授权代际的关联、过期回答拒绝仍由 Host 强制。此研究没有复现 MISHU 当前因问题等待而卡死，也不将其记为已证实故障。

### 5. 将后台辅助调用算进消耗

DS Bot 从 Session 日志重建常规使用量，并在 `llm/stream` 记录未落入常规日志的辅助调用，按 bot/model/time/kind 汇总；同一 usage chunk 去重。其产品明确显示 token 而非虚构金额。[计量入口](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/usage.js#L556-L589)、[SQLite 账本](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/usage.js#L146-L163)。

MISHU 已有不调用模型的 Tier 1 Watch、提醒限流、Pi 自动报告次数预算；这不等于完整成本核算。若增加自动记忆提炼，应分别呈现用户对话、报告、记忆整理的已知消耗；原生接口不提供的部分标记 unknown，不估造账单。参见 [manager](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/development/mishu-manager.md) 与 [自动报告预算](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu.md#bounded-multi-task-reporting-candidate--server-74-2026-10-06)。

## 不应据此误判的现状

- 我们已具备 Host 事件监听、规则、安静时段、批量提醒、持久日志/待办及回执去重，不需要因为 DS Bot 有 Bot 通信就重建一套。
- Pi 有显式开启的持久自动报告路径；Codex 可做人工协调秘书，但全工具禁止的报告、原输出恢复、自动 Outbox 唤醒仍不可用。DS Bot 的 DSH 调用方式不能证明这些 Codex 能力已经解决。[Codex 当前限制](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu-codex-secretary.md#9-2026-10-09-人工协调源码候选边界)。
- 不把 Main Bot 的高管理权限直接映射成 MISHU 可以无限创建/删除任务或替目标批准原生权限。自然自主性应由已有任务范围和授权连续性提供。
- 上游异步通信不是比我们更强的持久跟踪证据：`deliver` 在非等待的 `save` 后调用 followup，运行中触发关联及等待者使用进程内 Map，回传失败主要记录 warning。没有在这段代码中证明与 Coffee Outbox 等价的崩溃恢复及投递幂等；本研究也没有审计它依赖的整个 DSH。[投递](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/delivery.js#L25-L55)、[运行关联](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/turns.js#L27-L35)、[回传](https://github.com/FeiZhuLulu/DeepSeek-Bot/blob/f87575d76e0d9d807cec17fd6964c9be6d9dca17/ds-bot/src/host/turns.js#L204-L242)。

## 建议顺序

1. 优先落地已有 M08/M09：可管理长期记忆与有预算的恢复。它最直接对应用户反复提到的秘书连续性和人性化。
2. 改善跨 Agent 进度展示、汇报与证据回查；沿用现有 Host 事实和权限，并独立补齐 Codex 自动报告所缺的原生能力。
3. 增加辅助调用的使用量可见性，再考虑显式开启的自动记忆整理。
4. 群聊、自动创建 Bot、插件接管原生压缩不作为当前优先移植范围。

以上是基于固定源码的设计判断，不是对上游运行可靠性或当前 Coffee 生产状态的实测证明。
