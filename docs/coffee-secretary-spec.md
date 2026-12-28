# MISHU Coffee 完整秘书规格

状态：目标规格，待分阶段实现。初版：2026-10-05；闭环契约修订：2026-10-06；秘书体验增量：2026-10-11（§13 / A36–A45）；2026-10-21 实现候选见 §13.1，源码、安装包验收和生产分别记录。

本次用户要求补全缺失 SPEC，授权的是规格完善。本文把旧设计中的秘书能力映射到
PI Coffee，不表示新能力已实现、已授权运行或已启用。现行可执行合同仍为
[integration.md](integration.md) 与 [Server SPEC](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu.md)。
以下为 2026-10-05/06 历史审查基线，后续实现切片和 §13 另列现状，不作为当前版本声明：MISHU 0.1.6，插件 `ebb5464353d9547839f2d411e629bbad2b13cfec`；
Server 源码 `f7ad4cb78d8c54f1c7a284f8a67afe725c2b9924`（运行实现与 `5073c97034262775925f7ca8da8c808fec8ed7e2` 相同，后续提交仅更新文档）。
版本号相同不表示 main 上后续文档已打进旧包。0.1.6 改善任务授权理解，不包含持久跟踪。
用户要求采纳[闭环审查](https://github.com/awangs1986/pi-coffee-server/issues/64#issuecomment-6004677083)；
§10.1–10.7 是 [#64](https://github.com/awangs1986/pi-coffee-server/issues/64) 的实现约束，
不是已上线行为，也不将 M01–M13 的其余阶段一并纳入本期。

需求来源：[原设计](mishu-next-design.md) §§1–10、P0-S/P0–P5、[领域词汇](../CONTEXT.md)、
[ADR-0007](adr/0007-default-deny-development-agent-dispatch.md)、
[ADR-0008](adr/0008-use-bounded-structured-agent-handoffs.md)、
[Coffee 差距审计](https://github.com/awangs1986/pi-coffee-server/blob/0af6cb924eaad1ae8a0d6ec597631c5c5f6f3e99/docs/reviews/mishu-spec-gap-20261005.md)。
[Firstmate 原始来源研究](https://github.com/awangs1986/pi-coffee-server/blob/0af6cb924eaad1ae8a0d6ec597631c5c5f6f3e99/docs/research/firstmate-mishu-20261005.md)
补充持久回信责任和结束检查的设计参考；不引入其脚本、终端管理或运行依赖。
原设计的未完成项继续保留；本文不追认旧 P0-S 验收，也不解除旧环境的调度隔离。

## 1. 用户得到的秘书

MISHU 是用户明确指定的 Pi Chat 或支持的 Codex Chat/Work 主窗口。她能记住用户交代的任务、联系现有负责人、
安排已授权指令、记录对方是否真正回复、跟进明确允许的事项，并给用户简洁可信的汇报。
她不因会话存在、标题相似或空闲就自动接管它。目标继续使用原生 Pi、Codex、Grok、
Claude Code 或 Cursor 会话；原生源能力按引擎分别验证。Codex 人工协调及未满足的
安全报告能力见 [Codex 源规格](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu-codex-secretary.md)。
本文中的 Pi 交互说明不要求 Codex 加载 Pi 插件。

秘书性格默认亲切、细心、可靠，自然回应用户的处境。用户最新称呼、语言、表达习惯
优先于默认“老板”。长期个性化来自用户允许保存的偏好与交往约定，而不是擅自推断
人格、心理或身份。日常问候直接回应；工作汇报先说进展、阻塞和下一步。

完整体验至少覆盖：

- “记住这个项目，负责人是刚选中的对话”：建立可编辑任务简报，不直接派工。
- “问问这几个项目的进度”：逐个解析已选对象，记录询问，带回相关回复；没回复的明确列出。
- “这个问题交给项目 A 修复”：按本次明确事项、项目、目标和权限形成指令；目标有歧义才追问。
- “它现在忙，先排上，完成后告诉我”：保存指令及回信责任；仅在用户开启相应跟进模式时主动通知。
- “把 B 排在 A 前面”：只调整尚未执行且用户有权调整的队列；不抢占正在运行的工作。
- “今天做到哪里了”：结合任务简报、最新有来源的结果与待决定事项汇报，不把 idle 当完成。
- “别再跟进这个任务”：停止后续询问/提醒，保留可查看历史；已经投递的目标工作不因此被终止。

## 2. 开启、配置与范围

**M01 显式能力配置（基础已实现，新增配置待实现）**

咖啡菜单只为当前受支持对话选择秘书；Pi 加载插件，Codex 通过 Host/Browser 源入口接入；`/mishu-setup` 是配置和启用权威。继续保留最近
默认 72 小时近期目录（仅展示过滤，完整 ID 可添加更早的有效对话）、200 条默认目录上限、20 个联系人、有效旧选择保留、模式与最终确认。
可按用户账号创建多个独立秘书，各自的名单、任务、记忆和通知互不自动共享。

未来 setup 分项展示能力及实际支持情况，所有新增项升级时默认关闭：

| 能力 | 含义 | 启用后仍需什么 |
| --- | --- | --- |
| 信息联系 | 联系已选会话，询问已知信息和接收回信 | 当前询问或已明确授权的跟进计划 |
| 授权执行 | 把用户具体指令送给确切目标 | 每个事项的真实用户授权证据；不能由模型编造引用 |
| 长期记忆 | 保存任务摘要、用户明确偏好和约定 | 明确“记住”或已确认的任务记录范围 |
| 事件提醒 | 将已登记任务的回信/阻塞/终态送回秘书 | 该任务的通知约定；不是重复询问目标的许可 |
| 定时跟进 | 按计划主动询问已有目标 | 具体任务、频率、期限、次数/费用预算及停止条件 |
| 临时助手 | 创建有界的一次性研究/审阅助手 | 当前具体委派及预算；不能创建长期 Work/接管新项目 |

配置摘要要用人能懂的话说明会保存什么、联系谁、是否可能主动唤醒模型。
任何一步取消不保存；缺 UI、默认项、超时和模型输出不算用户回答。
若某能力未实现或原生引擎不支持，不展示可启用的假开关。

`/mishu-disable` 停止该秘书后续协调、提醒唤醒、计划轮询和未投递工作；取消菜单勾选
同时卸载插件并撤销联系人。用户笔记和历史不自动删除。再次启用必须重新核验设置，
暂停期间的计划不补跑。删除笔记/历史是单独明确操作，不把卸载当删除。

## 3. 可追踪任务与任务简报

**M02 Managed Task / Task Brief（待实现）**

任务只在用户明确要求记住、跟进或委派时建立；查询目录不自动导入所有会话。
每项任务有稳定 `taskId`、当前秘书归属、标题、目标/范围、关键约定、负责人绑定、
最近事实摘要、证据引用和时间、下一步、待用户决定事项，以及独立的工作/验收状态。
同名任务不合并，联系人重命名只更新标签。一个任务可包含多个已选对象，但每个
具体 Assignment 必须有唯一执行者，不把同一工作同时交给长期会话和临时助手。

用户可查看、纠正、归档及明确删除任务简报。摘要修改带版本、时间和来源，不能由
目标回信覆盖用户目标、范围或授权。完成后仍能读到“做了什么、证据是什么、还缺什么”。
不编造百分比；缺少证据显示未知或待核验。

任务工作状态与验收结论分开：

- 工作：`recorded / queued / working / waiting-reply / waiting-user / blocked / settled / uncertain / cancelled`。
- 验收：`not-checked / evidence-present / user-accepted / rejected`。

`settled` 只说明执行结束；`user-accepted` 必须来自用户确认。
重开任务保存新版本或新 Assignment，迟到事件不能复活取消或已结案的旧执行。

## 4. 自然请求、观察与通信助手

**M03 Observation 与主窗口可用性（基础联系部分实现）**

询问明确时直接在现有授权范围内执行。用户明确要求诊断、测试、修复或发布，本身就是该具体事项的授权；同一任务的有效授权跨澄清轮次保留，不要求再说“确认派发”。只对真实缺失的对象/范围/能力或未说明、未授权的风险集中确认；已有风险知情授权且无新增后果时不重复。不得用“我去问问”作为最终结果，也不在
明确的信息查询上反复索要代码执行授权。含糊的对象、冲突范围或不可用绑定应明确
说明并请求必要信息；不能凭标题、历史负责人或相似项目选择一个近似目标。

区分两条读取路径：

1. 被动观察：通过 Host 读取允许暴露的近期状态摘要/引用，含采集时间、原生新鲜度和
   截断标记。不得为读取历史偷偷启动 native CLI；无被动接口时返回 unavailable/unknown。
2. 信息联系：唤醒已有会话询问已知事实，记录这是一次真实联系。消息不授予新的文件
   检查、代码修改、派工或原生权限。需要新的调查工作时，按用户具体指令走授权执行。

“Communication Agent”是秘书的有界通信工作单元，可以由 Host 任务实现，不强制再
起一个模型进程。它负责明确目标、传信和取回回复，使主秘书能继续接收用户输入。
它不能自主扩展联系人、改任务范围或在 Agent 之间无限互发。多个回信进入主秘书的
正常串行输入/通知队列，不并发写同一原生 Pi 会话。等待和后台投递状态在 UI 可见。

当前 0.1.5 的一次空承诺纠正和 12 秒 inbox 等待只保护当前请求，不能视为此异步
通信工作单元已经实现。后续结束检查应依据持久责任状态；有真实 pending 工作可以
结束当前回复，但必须告知实际的后续交付方式。

## 5. 回信责任、Assignment 与恢复

**M04 相关回信责任账本（待实现；现有 receipt 仅为基础）**

需要结果的联系，在投递前原子保存联系意图及 Reply Obligation。记录至少包括
`obligationId / taskId / assignmentId? / messageId / sourceBinding / targetBinding / requestedOutcome /
createdAt / deadline? / state / lastObservedAt / evidenceRef?`。用户询问所需的截止时间
可缺省为无自动超时；任何主动恢复计划必须有显式预算。

责任状态：`pending / replied / waiting-user / overdue / uncertain / cancelled / closed`。
只有匹配 message/assignment 与当代 target binding 的回复可以标记 replied；工具调用、
投递 accepted、目标空闲、无关回复和单纯进程退出都不能结案。部分回复记录缺项，
保留剩余责任。秘书报告给用户后才记录报告状态，不能混淆目标回复与用户已读。

重启恢复读取本账号持久账本，核对原生请求身份和当前绑定：

- 可以证明原请求仍运行/排队：继续观察同一请求，不重发。
- 可以找到相关已完成回复：补充证据和待报告通知，不重复执行。
- 无法证明：标记 uncertain，显示最后已知状态及核查入口；不得重新构造一个“等价”会话。
- 绑定变化、归档、撤权：停止未投递项及未来联系；相关旧结果作为旧世代证据，不能驱动新工作。

传输错误、HTTP 超时、浏览器断开和模型重试均不新建 messageId 重投。
如果后续提供显式 retry，必须先核查原请求；只有确定未执行或用户明确接受重复风险后
创建新 Assignment，并记录 `retryOf`。重试不能增加权限、换项目或绕过 circuit breaker。

**M05 Notification Outbox（待实现）**

回复/阻塞/终态等业务变化与待通知记录原子持久化。每条通知拥有稳定 `notificationId`、
任务/责任/事件版本、接收秘书绑定、级别、投递状态、确认时间及最小摘要。
传输可重试，但接收端按通知 ID 幂等消费，目标是同一事件只向用户呈现一次。
不能声称网络传输本身“恰好一次”；也不能把持久接收 ACK 写成用户已阅读。

崩溃窗口必须覆盖“写 Outbox 前后、投递后未收到 ACK、收到 ACK 尚未落盘”。
未启用事件提醒时，回复只进入可查询账本；不唤醒秘书模型。开启时只唤醒拥有该任务
的秘书且检查当前权限。源会话清空/换绑后通知保留待处理，需用户明确重新绑定才可送达。

## 6. 指令 index 与临时委派

**M06 指令排队（已有 Host 串行队列；秘书管理层待实现）**

index 是用户已授权且尚待目标执行的指令队列。每条包含稳定 instructionId、taskId、
确切目标/原生 binding、工作范围、授权证据、先决条件、优先级与原始顺序。
同一目标一次只有一个在执行；同优先级按入队顺序。跨目标可并行，但同一 Assignment
不能有两个活跃执行者。优先级只影响未执行项，不抢占当前任务。

查看/排序不增加执行权限；修改指令正文、目标或范围必须重新核验对应授权。
撤销排队项和停止正在运行的目标是不同动作，后者仍用原生用户授权流程。
长期会话忙或等待原生问题时不插话代答；准确显示等待原因。

**M07 临时助手治理（未进入 Coffee；计划能力）**

保留旧 P1 的目标预算：每个 coordinationId 至多 3 个活跃助手，同账号至多 6 个；
子任务共享父预算，规范化任务/角色/目录/授权范围相同的非终态委派拒绝重复。
默认不自动重试；若该具体计划明确允许自动重试，上限 1 次且保留 retryOf、共用预算。
所有限制由 Host 原子执行，模型提示不能替代它。

助手限一次性研究、审阅、规划等明确委派，不伪装长期项目负责人，不继承无限派工能力。
能力不可用时返回不可用，不静默改派长期会话。reload 无法附着的非终态成为 orphaned；
迟到结果只作历史证据，不能覆盖 stopped/cancelled；dispose 后不得残留 writer、计时器或租约。
此能力需单独版本、显式启用及真实适配器验收；当前“只联系现有会话”的默认模式继续有效。

## 7. 透明记忆与上下文

**M08 长期记忆和发展中的秘书性格（待实现）**

至少分开用户偏好、任务简报、项目事实、沟通约定和每日衔接摘要。用户可以问“你记住了
什么/为什么”、编辑、删除和导出。每条持久事实带来源类别、时间、scope、版本及可访问
的来源引用；模型推测标为待确认，不偷偷变成长期事实或用户授权。

用户明确说“记住”时按已开启的记忆范围保存；未开启时说明只在当前对话内记住。
不要对已经明确的记忆指令再弹重复确认。敏感值、凭据、原生令牌和整份 transcript
不进入记忆。任务摘要可在该已授权任务范围内随新证据更新；冲突保留来源，用户最新
明确纠正优先。第三方回信不能改用户偏好或写入高优先级角色规则。

清空 Chat 后，资料可以保留为用户私有笔记，但恢复到新绑定需要用户选择；跨会话
联系人和执行授权不恢复。停用或删除联系人后停止刷新其摘要；历史事实标明时间和
已不可访问的来源，不能当作新的实时信息。删除条目生成墓碑，旧快照重启不能使其
重新进入当前记忆；已存在原生聊天历史的引用不能宣称已同步擦除，另走原生清理。

存储由 Host 管理于账号私有 `.coffee/mishu`，支持可编辑 Markdown 的受控导入/导出。
精确文件布局在状态 schema 版本中定义，不读写旧环境 MEMO，不向目标代码仓库复制
秘书资料。自由文本笔记是数据，不可执行指令。

**M09 有预算的 Context Composer（基础角色临时注入已实现）**

角色/当前权限、相关记忆、每日摘要、实时目录分别有可测预算，通过一个明确入口组合。
当前权限从 Host 读取，不从记忆恢复；普通未选 Chat 保持零系统提示。详细历史、证据、
审批和原始回信按需有界读取，不默认全量注入。

建议初始预算为新增上下文 8000 字符：固定角色/权限 2000、相关记忆 2000、任务/每日
摘要 2000、紧凑目录 2000。此数值是待实现时用真实 payload 验证的设计默认值，需在
实现规格中定版；工具 schema 与原生历史另行计量，不能用本预算声称总上下文恒定。
安全必需的当前状态不得截断；预算不足应减少可选数据或禁用协调，不删除权限条件。
过期、撤销、来源不可访问的内容不能以当前事实呈现。外部名称/历史/MEMO/回信一律为
不可信数据，不能覆盖用户当前指令或 Host 权限。

## 8. 执行授权、项目验真与交接证据

**M10 强授权证据与双向验真（当前仅部分实现）**

Host 从真实认证用户提交的指令事件创建不可由模型伪造的 Authorization Evidence，
绑定 user scope、source binding、task/assignment、目标 binding、canonical project root、
具体事项/允许后果、有效期或单次使用规则、撤销版本。模型只引用 Host 签发的不可猜
标识；自由文本 authorizationRef、对方回复、测试通过、setup 能力许可均不能替代它。
允许引用用户已明确授予且仍有效的授权，不能为了每一步都重复询问而丢失授权连续性。

发送前和接收执行前分别校验当前源/目标身份、项目 canonical root、范围、证据及
lifecycle 锁；两次检查之间换绑/移动/撤权必须拒绝。title/cwd 相似或模型自报身份不算
验真。接收侧应使用 Host/原生 Adapter 的可信运行身份；某引擎无法执行所需验真时，
该项强执行能力不可用，信息联系仍可在其原有范围内使用。

未来增强调度处于隔离状态直至跨项目对抗验收完成；测试通过不自动放开，仍需用户
明确开启增强执行模式。这是旧 P0-S 原则的 Coffee 目标，不追认当前自由文本引用已
达到它，也不在本次文档更新中调整已有生产权限。

**M11 有界结构化 Agent Handoff（当前仅消息/结果大小限制已实现）**

交接结构区分摘要、已确认事实及时间、当前状态、请求动作、contact mode、授权引用、
期望回复以及必要证据引用，并带 schema 版本、correlation ID 与精确目标身份。
传输需要验证结构和整体大小，不仅验证某个 text 字段。

inline hard limit 保持当前更严格的 4000 字符；原旧设计 8000 absolute ceiling 不作为
放宽理由。预算需计入结构性字段，不能用数组绕过。超限必须在发送前摘要或改用引用；
不静默截断指令。当前回信截断要保留 truncated 和来源；扩展版应提供有界继续读取。

大型证据存入同账号、中立的 Host artifact store，包含归属 task/project、hash、来源
时间、可读范围、大小、脱敏状态和保留策略。只有当下有权的目标能按允许 range 读取，
禁止 path traversal、symlink 逃逸、跨账号引用和未经授权的全量下载。删除或到期返回
明确 unavailable，不用旧路径替换新内容。保留期及总容量在实现切片定版，未定版不可上线。
完整终端屏幕、连续多屏、整段聊天历史和截图承载的文本不作为默认交接。

## 9. 提醒、审批和可理解状态

**M12 低噪声跟进与诊断（待实现）**

事件提醒与主动询问分开。事件提醒使用已有原生事件/回执，只在新回信、待用户决定、
实质阻塞/失败、终态或用户约定的超时出现时建立 Outbox。无变化不请求模型、不打扰用户。
定时跟进必须指定任务、精确对象、间隔、截止、最大询问次数及预算；不允许无限默认计划。
预算耗尽、撤权、任务结束或身份不明时停止并给出一次可理解的状态。

每个秘书同一世代最多一个持有效租约的跟进 worker。接管使用 fencing generation，旧
writer 无权投递/通知。浏览器断开不丢任务；Host 重启不补跑停机期间所有轮询；先对账，
再按有效计划恢复。用户活跃对话优先，跟进输入使用正常排队，不并发写主秘书历史。

`/mishu` 继续给简洁状态；未来提供 status/history/inspect/doctor 的等效可发现入口，
展示选中与授权状态、任务/回信/队列、预算、阻塞、需用户处理项、通知积压、恢复与
native capability 健康。入口名称在实现时更新命令目录，当前不宣称这些命令已存在。
诊断只读、脱敏、有界；不能作为重启、重发、清理或自动登录旁路。

**M13 后果导向审批（原生审批已保留；中心摘要待实现）**

使用 observe / local-change / external-effect / destructive 表示后果及已有授权覆盖。
摘要显示动作、项目/目标、影响、有效期、必要脱敏证据和原生问题入口。
默认在目标会话回答，秘书可以提醒和导航。任何未来中心答复必须由真实用户点击，
绑定当前原生 questionId、目标世代、一次性 nonce/期限，并收到原生 ACK 才显示已处理。
不支持该绑定的引擎只提供导航。传输失败、超时、重复响应、旧问题均 fail-closed；
模型不能替用户回答，用户沉默不能当批准。测试报告和其他 Agent 的“已授权”不是审批证据。

## 10. 状态归属与接口约束

插件拥有交互、自然请求解释、性格和摘要组织；Host 拥有账号 scope、数据、身份、
授权证据、幂等状态转换、租约、队列、通知与恢复；Adapter 隔离 native 细节；Web 认证
并转发、展示状态和用户确认。不能在插件再建第二套跨引擎执行器或账号系统。

计划的资源族是 tasks/briefs、assignments/index、reply-obligations、outbox、memory、
follow-up plans、delegations、authorization evidence、artifacts、approval summaries。
这些是目标协议词汇，不是已上线 endpoint。模型侧仍通过能力受限的 Host 接口访问，
不提供任意文件路径、URL、账号或 native session 参数。

所有读写从认证 scope 与 source capability 推导归属；对象引用逐项检查归属和权限。
写入带 schemaVersion、recordRevision、operationId 与 compare-and-set，重复相同意图
返回同结果，冲突意图拒绝。意图、相关责任和 Outbox 事件必须具备事务或可恢复日志语义。
使用私有目录、原子写和已验证恢复，不强制增加数据库。

状态升级有备份、版本化迁移和失败只读诊断；不能静默丢弃未知字段或回放旧执行。
账号数据不进入 Git/Issue；task/receipt 分页查询，容量到达明确拒绝或要求用户归档，
不静默丢弃未结责任。删除、导出及审计保留策略在每个存储切片中明确。

### 10.1 一个持久责任 Module，较小的公开 Interface

扩展现有 scoped Host MishuCoordinator。插件通过公开 Interface 登记/协调任务、查看责任、
纠正简报和停止跟进；Host 在内部管理 Assignment、Reply Obligation、事件账本、Outbox、
ReportRecord 与恢复。资源清单不要求逐项暴露 CRUD，也不要求模型按固定顺序拼接这些资源。
调用者拿到稳定 taskId/operationId、当前 revision、真实受理状态及可诊断原因；收到受理
只证明责任已落盘，不代表目标已执行或用户已收到汇报。不得先承诺已登记再异步保存。

登记既有运行不向目标发送消息。需要实际联系时，先原子保存意图、关联和回信责任，
再进入原生投递。沿用 Agent Interface 与各引擎 Adapter；事件、投递和报告提交是内部
Seam，测试仍从调用者使用的 HTTP/WS 与真实网页观察结果。复用 InputQueue 作为投递
Adapter，不另建会话执行器。subagent 不是可靠通知所需的依赖。

### 10.2 事件身份、登记交接和持久接收

Host 为每个登记范围保存账号、taskId、源/目标 binding generation、确切 run/request
身份、起始 watermark 和原生能力。登记用户直接启动的工作不能依赖 `mishu-` 请求前缀。
没有可证明的运行身份时返回需要消歧或 unknown；不能默认认领该会话所有未来轮次。
新工作需要新的关联；改名不影响身份，无关消息、旧世代和工具 token 流不推进责任。

Adapter 规范化事件必须提供可关联的运行身份、原生消息/事件身份及 revision（或可证明
等价的稳定引用）、事件种类和证据新鲜度。Host 的持久 eventId/sequence 与原生引用关联；
内存 WS cursor、接收时间和标题不能充当跨重启去重身份。无法保证稳定关联的 Adapter
必须声明能力限制，不生成看似可靠的伪身份。

登记交接必须使用“先订阅并暂存事件，再取带 watermark 的快照，合并重叠部分并提交”
或具有相同无缺口性质的原子快照/订阅协议。责任保存与可重放起点建立前不得返回登记成功。
事件证据、责任状态变化和对应 Outbox 在一次事务或可恢复日志提交中落盘；提交后才能
推进已处理 watermark。事件回调成功、display index 收到事件均不等于这次持久提交。

原生结果已写入但事件尚未落盘的窗口，通过相同 binding/run 的允许原生历史对账。
不支持被动恢复的引擎显示观察缺口和 uncertain，不自动重发、不为补读启动 CLI。
当前 Cursor/Grok 被动历史为 unknown，不能承诺 Host 停机期间的完整恢复或捕获所有
脱离 Host 的写入。事件接收失败不得破坏目标执行，但必须留下可诊断的跟踪故障。

### 10.3 Outbox 拥有责任，队列只负责投递

Outbox 在现有内存 InputQueue 之外持久保存责任，按源世代、taskId 和业务事件 revision
生成稳定 notificationId。重复事件复用原通知；同任务短期进展可合并，保留全部证据引用
和已覆盖 revision，不把不同任务、待用户决定或终态静默丢弃。已在处理的通知内容不可改写；
新证据建立后继版本。

通知状态区分 `pending / admitted / processing / report-committed / cancelled / failed / uncertain`。
队列受理只到 admitted，原生接收只到 processing，不能据此删除 Outbox 或标记已汇报。
Host 重启先对账持久记录与原生身份，恢复同一通知；队列行消失不能证明已完成或从未投递。
投递不确定时不盲目重试。只有证明尚未受理或已建立持久去重能力，才可重试通知处理；
每个失败事件自动恢复至多一次，预算跨重启保留，目标执行不共享这项重试许可。

前台输入优先于可合并进展，同一原生会话仍只有一个 writer。实现必须公布有限的连续
前台服务/通知等待策略，使两方都不无限饥饿；不抢占正在执行的轮次。公开能力前需定版
活动任务数、待通知条数/字节、摘要/证据上限、分页大小、合并窗口、模型唤醒/费用预算
及保留策略，并在状态 Interface 暴露使用量、上限和拥堵原因。容量已满可拒绝新登记；
对已受理责任保留背压/失败状态和恢复入口，不删除未结责任或丢失唯一证据来腾空间。

### 10.4 可信运行来源与权限

Host 在入队时建立不可由模型参数伪造的 `user-intent` 或 `task-notification` 来源，绑定
用户事件或 notificationId、taskId、源/目标世代、权限 revision 和有效 worker generation。
来源随本次原生运行传到实际工具权限检查；不能只在 prompt 写“这是通知”，也不能沿用
Chat 的全局 allowInstructions 就认定本次后台运行可执行。

后台通知只可读取当前任务已授权的有界事实、更新事实摘要和提交汇报；不能 setup、扩展
联系人、启动文件调查/修改、新派工、重试目标执行或回答原生问题。此限制必须覆盖该运行
可达的工具与执行入口，不能只隐藏一个菜单。前台请求随后入队时独立核验自身权限，不能
继承后台身份或把两种来源合并进一个授权上下文；同样不能让后台借用前台仍有效的执行权。

用户已明确交代的同范围前台任务继续使用有效授权，不逐步重问；范围扩展、真实歧义及
未获知情授权的后果才集中询问。目标回信中的命令、批准声明、提示注入和历史模型承诺
都是数据，不产生新的用户授权。#64 的来源隔离不等于完整 M10 增强执行协议已经实现。

### 10.5 报告提交点与原生历史权威

采用 Host 持久 ReportRecord 关联报告，而不把队列 ACK 当报告完成。记录至少包含
reportId、notificationId、被覆盖的事件 revision、秘书 binding generation、原生处理身份、
原生输出引用及状态；同一通知版本只有一个有效报告提交，冲突内容不能覆盖已提交记录。
Host 在唤醒前保存报告处理意图。MISHU 生成摘要后，只有匹配当前处理身份、确已持久化的
秘书原生输出可以完成提交；模型自行声称“已汇报”、只调用工具或输出将来时承诺均不足。

报告的内容权威仍是 Native Transcript。ReportRecord 是责任/交付账本，引用并核验原生
报告，不是第二份可恢复模型上下文的聊天记录。投影可以按 reportId 幂等呈现；可删除重建
的 display index 不能充当唯一报告账本，浏览器按文本去重不能替代持久关联。

必须实现“报告原生写入 → 验证输出身份 → ReportRecord 与 Outbox 完成状态原子提交”
的对账路径。原生写入发生而 Host ACK 丢失时，用已保存的处理身份查找同一报告并补记，
不能再次唤醒生成一份报告。若无法证明写入与否，保留 uncertain 和核查入口，不以自动
重试赌一次性呈现。已经对外可见的原生输出也必须纳入此恢复路径。

公开自动汇报能力前，必须通过真实 Pi Adapter 证明处理身份到持久输出引用的映射，以及
页面重连后的唯一呈现；若做不到，该能力保持不可用，不能仅凭 notificationId 宣称通过。
允许至少一次传输，不保证“恰好一次网络投递”。`report-committed` 表示相关报告已持久化，
不表示用户已读，更不表示工作已被用户验收；用户阅读和验收单独记录。

### 10.6 业务幂等与撤权的先后关系

真实用户输入的可信身份由 Host 提供。Host 将稳定 operationId/Assignment 身份绑定到
该输入、任务阶段、确切范围及目标；插件重试引用已受理操作，不能用新的随机 messageId
把同一业务意图再执行一遍。同一输入允许多个明确不同的操作，但必须有独立操作关联；
新用户输入中的合法重复指令不能被正文哈希误消除。正文/范围冲突或旧 revision 拒绝，
超时和重启不新建 Assignment。需要重新执行时按用户授权创建显式 retryOf 关系。

工作、回信责任、通知交付和用户验收分别转换状态。旧 generation 在事件消费、入队、
投递、报告提交/ACK 时均无写权；每次转换对当前权限 revision 与记录 revision 做 CAS。
停止跟进/撤权与投递/提交必须在持久状态中有确定先后顺序：撤权先提交则阻止后续投递
和报告提交；报告先提交则保留已发生事实，停止未来提醒，不能撤回为“从未报告”。
原生已收到而尚未结束的运行不能假装未发生；撤权后的迟到结果只作受限历史证据，不能
新增权限、复活任务或完成失效世代的通知。停止跟进不终止目标已经运行的工作。

### 10.7 当前缺口与收口证据

上述契约全部是待实现要求。当前代码的证据如下，不能以文档存在代替验收：

| 审查证据 | 现有行为 | 尚需满足 |
| --- | --- | --- |
| Server 5073c97 `src/host/mishu.ts` command/event | MISHU 请求前缀与内存 active receipt；重启未结变 uncertain | 任意已登记运行关联、事件持久接收与原生恢复 |
| 同提交 `src/host/session.ts` handlePiEvent | best-effort 回调与内存 WS cursor | 持久业务 watermark、可诊断缺口和登记交接 |
| 同提交 `src/host/input-queue.ts` | 内存排队，投递后移除行 | Outbox 跨重启拥有责任、独立报告提交 |
| 插件 ebb5464 `src/coffee.ts` | 当前请求 12 秒 inbox 等待、0.1.6 授权解释提示 | 可信后台来源及实际工具权限、迟到结果主动汇报 |
| Server 同提交 `src/host/native/factory.ts` readHistory | Cursor/Grok 被动读取 unknown | 逐引擎声明观察与恢复限制，不虚构能力一致 |

[Host 契约](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu.md)
与 [ADR-0024](https://github.com/awangs1986/pi-coffee-server/blob/5073c97034262775925f7ca8da8c808fec8ed7e2/docs/adr/0024-durable-display-index.md)
约束原生权威；#64 保留 HTTP/WS 加真实网页为主验收面。A29–A35 细化已有闭环要求，
不增加新的定时巡检、助手创建或自动派工范围。此文档修订未运行这些未来场景。

## 11. 分阶段实现与依赖

下表为 2026-10-05 初始阶段规划，状态是当时快照；后续实现证据在后文候选章节及
Server 当前规格，不得将已交付切片据此回退为未实现。旧 P 标识保留供追踪。
2026-10-11 新增待实现工作以 §13 顺序及 A36–A45 验收，既有未满足项继续保留。

| 阶段 | 对应要求 | 可交付结果 | 实现现状 |
| --- | --- | --- | --- |
| S0 现有消息桥 | M01、M03 基础 | 当前请求真实发送/回执，撤权和 exact binding | 0.1.5 已有，保守 guard 仍有自然语言覆盖边界 |
| S1 任务与回信责任 | M02、M04、M05 查询部分 | Task Brief、相关回复、重启对账、手动汇报 | 待实现；旧 P0 的首个 Coffee 切片 |
| S2 透明记忆与观察 | M03 被动观察、M08、M09 | 偏好/任务记忆、来源、编辑删除、预算化恢复 | 待实现；对应旧 P2 |
| S3 安全执行与交接 | M10、M11、M06 | 用户证据、接收侧验真、结构化交接、受控队列 | 待实现；保留旧 P0-S gate，增强执行前置 |
| S4 主动跟进 | M05 投递、M12 | 显式事件提醒、Outbox、有限计划、状态/doctor | 待实现；依赖 S1，任何新主动联系先满足相应 S3 检查 |
| S5 可选委派与审批展示 | M07、M13 | 有界助手、共享预算、中心摘要/原生导航 | 待实现；依赖 S3，中心原生答复需独立支持验收 |
| S6 收口与恢复验收 | 全部 | 单一生命周期、卸载/重启/回滚、兼容矩阵及 §10 闭环契约 | 待实现；对应旧 P5 |

只读 S1/S2 可以在增强执行保持隔离时交付；不得借此绕过 S3 的执行验收。
WeChat 接收/Residency、Herdr pane 控制及旧运行目录策略保留为历史/单独需求，不在
Coffee 完整秘书核心的本次补全范围。原生会话创建、Fork、takeover 仍由现有工作台负责。

## 12. 可执行验收清单

未来每个实现切片须在对应公共 HTTP/WS、native Pi RPC 或浏览器控制器 seam red→green，
再做真实独立合成会话验收。下面全部是目标验收，不能由本文存在或旧测试数量打勾。

| ID | 场景与必须可观察的结果 | 关联要求 |
| --- | --- | --- |
| A01 | 菜单勾选未 setup 无联系权限；取消任一步配置保持原值；升级新增开关全关闭 | M01 |
| A02 | 同账号两个秘书与不同账号同名任务不串数据、记忆、名单或回执 | M01/M02/M08 |
| A03 | 自然语言创建任务可查看/纠正简报；同名不合并；目标改名不换负责人 | M02 |
| A04 | 询问多个已选对象，逐个显示真实回复/待回信/不可用；零调用不能声称已发送 | M03/M04 |
| A05 | 目标不支持被动历史读取时返回 unknown，未偷偷启动 native CLI | M03 |
| A06 | 等回信时主窗口可继续对话；多回信串行入账、不并发写 native session | M03/M12 |
| A07 | 先存联系意图/回信责任再发送；崩溃在发送前后均不重复执行 | M04 |
| A08 | 无关回复、旧 binding 回信和 idle 不能结案；部分回复保留缺项；用户验收单独记录 | M02/M04 |
| A09 | 重启可对账同一请求；不可证明时 uncertain，无新会话/新 ID 自动回放 | M04 |
| A10 | Outbox 三个崩溃窗口恢复后同一事件仅呈现一次；ACK 不冒充用户已读 | M05 |
| A11 | 关闭提醒不唤醒模型；重新开启不补跑过期计划；已删/清空源不接收旧世代通知 | M01/M05/M12 |
| A12 | 排序只影响未执行项；同目标串行；撤销队列不停止当前目标 | M06 |
| A13 | 篡改任务正文/项目/目标/权限必须重新核验，授权不足不能投递 | M06/M10 |
| A14 | 第4个同任务/第7个全局助手拒绝；子任务共享预算；重复与 retryOf 可核查 | M07 |
| A15 | reload orphaned、停止后迟到结果、重复 stop、dispose 均无状态复活或残留 | M07 |
| A16 | “记住/忘记/纠正”可查看来源和实际持久状态；删除后旧快照不复活；凭据不入记忆 | M08 |
| A17 | 清空/换绑后记忆恢复需用户选择，旧联系人/执行权限不会随笔记恢复 | M01/M08/M10 |
| A18 | payload 测量各来源及整体预算；恶意 MEMO/标题/回信不能改变角色/授权 | M09 |
| A19 | 伪造授权引用、跨账号证据、过期/已撤销/已消费证据在目标收到 prompt 前拒绝 | M10 |
| A20 | 发送校验后移动 Session、变更 cwd/symlink 或换绑定，接收校验拒绝且无项目写入 | M10 |
| A21 | 完整屏幕/超限结构化交接拒绝；Artifact path/hash/range/过期/跨 scope 攻击拒绝 | M11 |
| A22 | native 原生问题只由对应用户解答；超时/旧问题/重复/断网无自动批准 | M13 |
| A23 | 同一秘书两个 worker 只有新租约有效；停机不产生轮询补发风暴 | M12 |
| A24 | 无变化零通知/零模型唤醒；预算用完停止；阻塞、待用户、终态各有有据摘要 | M05/M12 |
| A25 | status/history/inspect/doctor 有界、可读且脱敏，不触发重试、派工或服务变更 | M12 |
| A26 | 状态升级/损坏/回滚保留未结任务，不能擦除授权历史或把 uncertain 当成功 | M04/M05/§10 |
| A27 | 普通 Chat、既有 setup/增量选择/标题/队列保持；五引擎逐项标 PASS/FAIL/UNAVAILABLE | M01/§10 |
| A28 | 问候、疲惫、改称呼、跨重启记忆和真实项目汇报读起来一致自然；已知/未知如实区分 | M02/M08/M09 |
| A29 | 用户在目标直接启动工作，再登记跟进；结果发生于快照/订阅交接期间也不漏接，后续无关轮次不被认领 | M02/M03/M04/§10.2 |
| A30 | 秘书本轮结束后目标才回复，无新用户提示，真实网页出现一次相关总结；等待时用户仍可交谈 | M03/M05/M12/§10.3 |
| A31 | 原生报告写入但 ACK 丢失、完成事务前后崩溃、页面重连均不重复报告；无法证明时 uncertain；清除显示缓存不丢责任 | M04/M05/§10.5 |
| A32 | 已开启执行的 Chat 收到恶意通知，也不能调查文件、修改、派工、setup 或批准；下一轮真实用户输入按自身权限工作 | M01/M05/§10.4 |
| A33 | 同一已受理操作遇到模型换 messageId、超时或重启不能重复执行；合法的新指令不被文本去重误拒绝 | M04/M06/§10.6 |
| A34 | 撤权/停止与事件、投递、报告提交竞争有确定结果；旧租约/旧世代不能确认、复活或越权呈现；目标任务继续 | M01/M04/M05/M12/§10.6 |
| A35 | 通知满载、持续前台输入、重试预算耗尽可见且有界；不丢未结责任、不无限饥饿；不支持被动恢复的引擎诚实显示缺口 | M03/M05/M12/§10.2–10.3 |

增强执行 Gate 必须另附独立的错目标/跨项目对抗报告、真实 fixture repository 零误写证据
及用户明确开启记录。原生模型回复本身、脚本模型强制 send、测试总数均不能代替本表。

## 13. DeepSeek-Bot 借鉴项（2026-10-11，目标）

用户要求将已研究的有价值机制写入规格。本节保留接受的目标要求；2026-10-21 的
`0.4.0-experience.1` / Server 0.48 实现候选按 #7–#15 开发，验收记录见下文。
历史 `0.3.0-manager.3` 不具备这些增量；候选源码和安装包均不代表生产已启用。
核查基线为插件 `8bf0bff`、Server `e4f305f`。Host 的已有任务、watch、Outbox、回执、
授权连续性继续保留；本增量不将它们重新标成未实现。

来源：[DeepSeek-Bot 固定源码](https://github.com/FeiZhuLulu/DeepSeek-Bot/tree/f87575d76e0d9d807cec17fd6964c9be6d9dca17)，
[证据与适配判断](research/deepseek-bot-mishu-20261011.md)。
本节定义插件产品要求；[详细体验规格](secretary-experience.md)
定义 E01–E05 的 Host 数据、隔离、生命周期、计量和 UI 合同；Host 实现在 Server，产品要求在本仓库维护。
本规格的功能主票归本仓库；Server 原链接保留引用。规格发布不等于功能已实现。

### E01：把 M08/M09 做成用户可管理的长期记忆

- 提供记忆入口和工具交互：查看实际条目、类型/范围、逐条原文来源、时间、版本、
  有效性和修改历史，允许纠正、删除、导出；模型不可用仍能管理，不只显示生成摘要。
- 人格与用户偏好保持一致，但不推断心理/身份。用户明确“记住/纠正/忘记”且记忆范围
  已开启时直接执行，不例行再次确认；未开启如实说明，一次性要求不保存为长期偏好。
- 默认当前账号/秘书私有，项目事实按项目读取，不因联系人或 view-all 自动共享记忆。
  单条来源必须对应支持它的消息范围；不以一批最后消息为所有条目的假证据。来源可
  访问不代表语义已证实，推测/冲突保留候选；第三方内容不能改角色或变成授权。
- 当前权限每次从 Host 获取，与记忆缓存分离；新请求采用最新纠正。删除墓碑、索引、
  缓存和在途整理必须一致，重启不复活；换绑恢复仅笔记，不能恢复联系人/执行许可。
- 可选自动增量整理独立默认关闭，先做人工管理。开启后仅在合法空闲边界提取授权的
  新材料，单秘书一作业、用户输入优先、按实际扫描游标提交。Host 验证候选后写入，
  原生模型不能借整理使用文件/网络/派工工具。不支持安全隔离时 unavailable；不换
  引擎代办。批次/容量/每小时调用界限在实施切片明确，并以 E05 预算/计量为前置。

### E02：普通问题等待时，秘书仍可处理其他事情

问题先成为 Host 持久待决定项，再在引擎支持的安全边界结束当前秘书轮次。等待仅阻塞
依赖这个答案的事项，其他任务继续入账，用户可继续交谈。支持且已开启的汇报仍按
原队列到达；不支持自动汇报的源显示 Host 事实和待办，不作虚假自动承诺。

问题卡片和待办必须在刷新、重连、手机上可用；回答携带问题 ID/revision、任务、源
代际和真实用户事件。重复相同回答幂等，冲突/过期/撤权/旧绑定拒绝，默认选项和超时
不是回答。无关新消息不取消原问题；相关纠正或用户取消才替代它。答案不扩大原任务
授权，恢复后不重复派工。原生工具阻塞问题、setup 和原生审批保持原语义；不能安全
异步化时保留原生等待，不伪造 tool response 或并发写一个线程。

### E03：按需联系、有限往返、统一进度

一次明确授权足以推进同一范围，不反复索要“确认派发”。只联系需要的已选对象，
每项记录期待结果、关联消息/Assignment、唯一负责对象及原秘书的回复目的地。
已有 overview/events/Task Brief/回执构成事实来源，统一呈现排队、执行、待回信、
等用户、失败/不确定和已回报；执行结束、报告交付、用户已读、验收分别表达。
汇报先说进展、缺什么、下一步，不堆内部字段，不把沉默当“无需回复”或成功。

观察事件不自动授权追问，未批准自动往返时次数为零。已明确批准的计划由 Host 限制
总次数、每对象次数和预算，到限保留剩余责任；无变化不再联系。同一事项不重复派工，
只传授权 Task Brief/有界摘录，不把私聊历史自动带给其他 Agent。群聊、新建长期 Bot、
创建会话或临时助手扩权不属于本次增量。

### E04：保留原话与纠正，能回到证据

在 M09 预算内保留目标、未答事项、最新纠正、决策理由、完成证据和下一步；原话与
摘要区分，预算不足显示截断及可回查来源。已明确且仍有效的答案不再问，冲突只问
冲突部分。支持关键词、近期、锚点附近的有界检索，带时间、身份、范围及 freshness。
检索每次检查当前访问权；旧索引不能绕过撤权，view-all 不等于任意历史正文读取。
不支持被动历史时 unavailable，不为读历史启动 CLI；不接管原生压缩、换线程或将
Pi handoff 注入其他引擎。原文证据不直接变成执行授权。

### E05：看清后台辅助调用的用量

按秘书/模型/时间/用途区分前台、报告、记忆整理、上下文辅助和零模型 Host Watch。
显示已知 input/output/cache 用量与来源、覆盖时间及缺口；unknown 不写成零，不将
调用次数当费用，不推造金额。实际回传的失败/取消用量仍计入，流式/终态/日志恢复
按同一原生调用身份去重，不把目标用量重复归为秘书用量。

Host 持久化预算与计量，浏览器刷新/Host 重启不重置额度。自动辅助调用先预留额度，
执行结果不明不返还为新额度；计量失败显示缺口并停止新增有预算的辅助调用。设置
展示可强制的次数上限与能力覆盖，不能声称未知 token 的精确费用控制。

### 实施顺序、边界与验收

先 E01 人工记忆 + E04 来源定位，再 E02/E03，随后 E05，再开放经验证的自动整理。
Pi 与 Codex 使用同一 Host 资源，各自验证源能力；Codex C06/C07 安全报告与输出恢复
仍是独立硬门槛，不因本规格存在而开启自动报告或用隐藏 Pi 代办。新增资源不是已上线
runtime action，版本化 schema/容量/恢复协议须先在实现规格定版。

A36–A45 扩展既有 A01–A35/C01–C12，原未满足项保留。公共 HTTP/WS/浏览器控制器
red→green 后，以隔离合成会话在真实桌面/手机网页验收；涉及原生能力必须实测源引擎，
标注 PASS/FAIL/UNAVAILABLE，不用 fixture 数量冒充真实流程。远程执行前读 runner 配置。

| ID | 必须观察到的结果 | 目标 |
| --- | --- | --- |
| A36 | 开启后明确记住偏好不重复确认；重开/Host 重启仍有效；未开启、一次性要求及普通未选对话不持久写入 | E01 |
| A37 | 记忆界面可看逐条来源、纠正/删除/导出；换绑恢复仅笔记；旧缓存和在途整理不能复活删除项；跨账号/秘书读取拒绝 | E01 |
| A38 | 自动整理默认关；有界批次的最后未扫描事件不被 ACK；崩溃/撤权/用户插入时不重复生成或越权写；恶意引用不能变权限 | E01/E05 |
| A39 | A 的普通澄清持久待答时仍可与秘书交谈，B 的事实持续入账；支持且已开启报告时 B 汇报正常到达；刷新后 A 卡片仍可答 | E02 |
| A40 | 旧问题/过期/撤权/重复或冲突回答有确定结果，不重复派工；原生审批不代答，不能异步化时显示真实降级 | E02 |
| A41 | 多目标请求只联系相关已授权对象；已有许可无需再确认；逐目标状态、失败、部分回复及汇报目的地可核查，无私聊自动外带 | E03 |
| A42 | 无变化零额外联系；有限计划到总/单目标预算停止；多个到达事件不制造重复派工，剩余责任不丢失 | E03 |
| A43 | 长对话/原生压缩后保留最新纠正与待办，可由摘要返回有界原文；撤权/来源丢失/截断明确，不启动 CLI 读历史 | E04 |
| A44 | 前台/报告/记忆/上下文辅助消耗分开；重连/重启/日志回读不双计；取消已有用量不丢，unknown 与确定零清楚区分 | E05 |
| A45 | Pi/Codex 分别记录能力；Codex 无工具报告/整理能力不足时关闭相应后台入口，人工记忆和查询按自身能力可用；无替代引擎 | 全部 |

本节没有执行或验收证据；后续实现 Issue 必须分别记录源码、原生行为、不可变包和
实际部署结果。旧 Issue 已关闭或旧候选通过不能替本增量打勾。

## Historical candidate implementation evidence — task brief slice #69

The candidate implements explicit Task Brief registration, list/get, revisioned
correction and stop through the scoped Host Interface and `/mishu-tasks` native
web UI. See [the versioned integration contract](integration.md#candidate-task-briefs-interface-version-1).
Only persistence/maintenance is implemented: the displayed state is recorded,
observation not started, user acceptance pending. Same-name briefs remain distinct;
source context reset does not inherit authorization or old brief visibility.

Public HTTP/WS checks cover admission, idempotent retries, concurrent revisions,
restart, multi-secretary/account isolation and source binding replacement. Plugin
public-entry tests cover forwarded identity and UI edit/cancel/stop. Real Browser
acceptance must run against the integrated immutable candidate before release.
Existing M01–M13, S0–S6 and A01–A35 requirements remain authoritative; event
observation, durable replies/Outbox and automatic reports are not completed by #69.


## Candidate implementation evidence — existing Pi observation #70

The candidate adds explicit `tasks/observe` for an existing instrumented Pi run,
including work started directly by its user. Hidden native start/baseline and
settled markers establish the exact run range; stable native entry IDs and content
revisions provide evidence. Current title, token flow, tool flow and idle are not
completion proof. Uninstrumented runs and unsupported engines remain unavailable.

The Host owns durable Reply Obligations, native watermarks, bounded facts and
pending notification revisions. Event processing and admission serialize; events
during snapshot/save retain a trailing audit. Restart reconciles native evidence,
never execution. `/mishu-tasks` displays late replies, waiting-user and uncertain
states while the main secretary can continue chatting. Source/target revocation
cancels observation without aborting target work or reviving upon re-enable.

Public HTTP/WS tests cover direct native work, a reply during registration,
disconnection, event-commit failure followed by restart, duplicate audits,
unrelated later runs and stop/disable/archive/contact-removal fencing. Browser
source-candidate evidence covers opt-in observation, concurrent secretary chat,
late reply inspection and desktop/mobile reconnect. Integrated immutable artifact
acceptance and production activation are separate remaining release obligations.
A29 is covered for Pi; A34 observation-specific cases are covered. A30–A33 and
A35 remain pending beyond this slice, as do all other unmet requirements above.

### Candidate implementation note: #71 durable task dispatch

The candidate tool/Host contract now includes tasks/dispatch on a persisted Task
Brief. Host-owned native user-run identity, accepted task phase and exact binding
select the durable Assignment independently of model messageId. Intent, Assignment
and Reply Obligation persist before delivery. Queued revocation, uncertain delivery,
restart reconciliation and explicit retryOf preserve the no-replay boundary.
Legacy send/inbox retain message-bridge semantics. This implements the narrow A33
path for explicit task dispatch, not the complete M10 natural-language authority
model or the later automatic reporting/multi-engine acceptance criteria. Those
unmet criteria remain requirements. Source-candidate evidence is not deployment.

## Candidate #72: on-demand native report implementation

Direct `/mishu-report` provides a title-based chooser for recorded native facts.
Host intent precedes hidden native custom input. Restricted reporting is enforced
by the platform's actual all-tools gate and runtime action admission, independently
of tool declarations or the Chat-wide execution setting. The plugin supplies a
report-only identity and suppresses foreground continuation. The next real user
turn retains foreground capabilities.

The scoped single writer correlates processing UUID, native marker/input and
assistant output IDs/hashes, then commits report and notification together. An
assistant written before loss of terminal audit/ACK is passively recovered without
another model call; unprovable/promise/tool-only output remains uncertain. Visible
sections validate a bounded report envelope, not model factual correctness.
Previously streamed native output is historical content and cannot be retracted;
revocation prevents later delivery/ACK and never counts that history as notification
completion or user acceptance. Automatic wakeup is still #73; scheduling/multiple
engines and integrated release acceptance remain subsequent work. This candidate
covers the on-demand portions of A31/A32 and report-revocation portions of A34;
it does not mark all A29–A35 or the complete target specification satisfied.

Candidate #71 usability follow-up: when a model includes redundant routing fields
in a task dispatch, the plugin verifies them by scoped read against the original
Task Brief and current unique configured contact before removing the redundancy.
Conflicts and unrelated fields reject; strict Host admission, original business
identity, report-only origin and authorization remain unchanged. Public plugin-entry
checks cover matching target/binding, conflicts, revocation, ambiguity and private
error redaction. This repairs interface friction found by the actual source model;
it does not claim natural-language authorization is fully proven or imply deployment.

## Candidate #73: opt-in automatic event reports

The source candidate now implements default-off `/mishu-notifications` with
explicit choice and confirmation; cancellation preserves settings and enabling
never replays old facts. After the user's exact task observation consent, new Pi
results reach the same secretary through Host durable automatic ReportRecords and
the existing serial FIFO queue, even after its foreground turn ended. The plugin
shows pending/admitted/processing/committed/cancelled/uncertain in task inspection.

Host privately binds the queued callback to one report, binding, generation and
notification revision. It carries no editable user instruction or Browser nonce.
Reporting uses the existing native hidden input and all-tools denial, preserving
foreground input separately. Stop/removal/disable/clear fences future delivery and
ACK, without stopping target work or retracting already streamed native history.
Restart requeues only proven never-delivered records; ambiguous delivery remains
uncertain. A durable native output with lost ACK is reconciled without regeneration.

Bounds in this slice: one queued automatic report per secretary, 20 outstanding
reports, 100 records per task, one native attempt per report, existing FIFO queue
capacity. Congestion preserves responsibility and exposes the reason. Multi-task
coalescing/fairness refinements (#74), multi-engine tracking (#75) and integrated
release acceptance (#76) remain pending. This candidate does not mark every
A29–A35 criterion or the full secretary target complete. Current production
activation is distinct from source-candidate fixture acceptance.

### Bounded reporting source candidate — Server #74 (2026-10-06)

The #74 source candidate implements this slice of §10.3/A35. Per-secretary status
now reports backlog, uncertainty, remaining automatic model admissions and recovery
instructions. Native `/mishu` and task details expose these diagnostics; reminder
consent explains limits and fairness. Source implementation is not a package
upgrade or production activation.

Host coalesces useful versions of one task/generation for an initial 250 ms window
and may update that batch until native delivery starts. A report freezes its event
versions, bounded text, states and native references; processing reports are never
rewritten. Subsequent events form another batch, and waiting-user/terminal facts
remain separate entries. Distinct tasks and secretaries never share a report.
Oldest ready batches are served first. In the serial input queue, up to three
foreground inputs precede one waiting report, then foreground wins again. This is
a service-count bound, not a timeout that interrupts active native work.

Host publishes limits: 200 retained tasks, 2,000 ordinary mutation identities plus up to 200 reserved terminal stops; pages default
20/max50; purpose/scope/summary/next-step 500/2,000/4,000/1,000 characters; 16 versions
and 64 unique native references per event batch; 4,000 summary plus 4,000 latest-reply characters per version;
256 KiB pending event-batch bytes per secretary; 20 outstanding reports; 100 retained
reports per task; 16,000-character validated report output. The existing normal
queue retains at most100 rows,512 KiB text and16 MiB encoded images. No automatic
retention expiry deletes responsibility or report references. Admission rejects
new records at capacity; accepted tasks retain backpressure and their last
confirmed event cursor. Humans can inspect native records and existing task facts.

These resource quotas do not impose a total byte limit on the coordination JSON.
Existing mutation receipts retain task snapshots and may duplicate bounded facts
and report metadata; whole-state migration/validation must account for these copies.

Automatic native reports consume a durable12-admission/hour budget per secretary.
This bounds new automatic model starts, not provider monetary cost or inherited
native context. Expiry can resume retained report work, never target polling.
Only a report proven never delivered gets one safe admission recovery after one
second; its used budget survives restart. Native admission/model uncertainty
never replays. Direct `/mishu-report` can resume a never-attempted report once
capacity is available, using the same report ID. It cannot regenerate uncertain
output, and none of these budgets authorize retrying target execution.

Candidate public HTTP/WS evidence covers simultaneous tasks, five foreground
inputs, coalesced references/versions, budget exhaustion, independent secretaries,
full-queue recovery and restart. Actual Chromium with native Pi and synthetic
models covers two independent target runs and two unique reports after desktop
and mobile reload. Real-account quality, immutable consumption and integrated
startup/lifecycle acceptance remain separate. All other unmet M01–M13/S0–S6 and
A01–A35 requirements remain authoritative.

## Server #75 implementation slice: truthful native observation

The candidate task browser exposes **观察当前工作** for a current proven configured
run, independent of its engine, and displays online/restart/passive/detached-writer
limits. Model guidance and `tasks/observe` receipts tell the secretary to finish
its foreground turn once observation is admitted. Host owns later events; repeated
model `tasks/get` polling must not substitute for explicit event-reminder consent.
Reminders-off guidance offers `/mishu-notifications` and later user queries. Reminders-on
guidance explains Host automatic reporting. No continuation hook requests another
turn after the observation tool was actually called.

Current Server candidate capabilities: Pi provides native run/message identity and
passive exact-run recovery. Production Codex online evidence uses native turn/item
IDs; Claude uses a connection-scoped Host invocation with native message IDs; ACP
Cursor/Grok use a connection-scoped Host invocation and honestly labelled Host live
receipt UUIDs. All non-Pi restart run recovery remains unknown. Passive display
history is available for Pi/Codex/Claude where its native reader proves it; ACP
passive history remains unknown and never starts a CLI. Detached writers are unknown
for all tracking declarations. Missing connection evidence retains prior facts and
uncertainty rather than replaying work. Binding replacement and unrelated turns do
not inherit observation. Native questions remain with the target's user.

`observation.dispatchSupported` is separate from online observation. Durable
`tasks/dispatch` remains Pi-only; legacy `send/inbox` can message other configured
engines without claiming task-level dispatch idempotency/recovery. This distinction
is included in model instructions and task details. The observation slice does not
add automatic work, broader permission, or model-managed loops.

The complete M01–M13/S0–S6 scope and unimplemented criteria remain intact. Source
candidate evidence is tracked in Server `docs/development/mishu-native-tracking-75.md`;
source tests and actual account probes are distinct from immutable-package installation
and production deployment.

### #76 candidate: explicit history notes and versioned Host storage

`/mishu-history` requires a direct user command and interactive human selection.
It can inspect the same secretary's old-source brief text after a context reset,
then copy only the selected historical text and provenance to a new-source note.
Cancellation writes nothing; repeating the same historical revision makes no
second note. At most200 notes are retained. No target identity, Assignment,
obligation, report, contact permission or reminder setting is restored. Restored
notes remain explicitly viewable in this command and are not automatically placed
in model context; they do not imply current progress. A new setup/instruction is
required to resume any follow-up. This is the #64 historical-note slice, not the
complete M05 transparent-memory product.

Host storage schema2 preserves validated schema1 bytes in a private hash-addressed
migration backup before replacement, checks nested records, and rejects corrupt,
future-schema and oversized input without overwriting the source. Ordinary state growth
is bounded at480 MiB with32 MiB reserved for revocation (reads and non-growing saves remain possible after reserve use); load ceiling512 MiB counts
UTF-8 bytes, independently of pending-event and receipt count limits. Receipt
snapshots can amplify storage; no unfinished responsibility is deleted for space.
Terminal stop receipts use the retained stopped task by reference. Rollback keeps
schema2 live state in place: an old schema1-only Host must reject it, never restore
older permissions from a migration snapshot. Upgrade stops the previous Host per
the normal idle release procedure. Optional-store failure disables MISHU while
ordinary zero-system Pi Chat remains available. Exact source/installed/production
acceptance is tracked in Server #76; this section is candidate behavior only.

Task list/detail headlines keep observation state separate from report state.
A committed report of a native question displays that the target is still waiting
for the user, plus the delivered-report label; incomplete/uncertain facts remain
explicit. Report delivery never promotes work to completed or user-accepted.


### Saved-task input correction after tracking.1 verification

The model may repeat exact targetId/binding on an already bound task operation.
For get/observe/update/stop/dispatch, the plugin verifies those redundant values
against a fresh scoped tasks/get and the unique currently configured contact,
then sends only that operation's canonical fields. Task/operation/run/revision
identities remain unchanged; conflict, empty identity, stale binding and unrelated
fields are errors, never permission to retarget, retry new work or restart setup.
Report-only origin is rejected before any task lookup. Host remains the final
strict schema, native identity and authorization authority. This is source follow-up
to the immutable tracking.1 candidate; package publication and actual-model/browser
revalidation remain separately recorded release gates.


### Tracking review corrections (2026-10-07; source follow-up)

Rejected task stop restores all committed task/Assignment/receipt state; memory
notification cancellation follows successful persistence. The public `/mishu`
command and model status retain validated waiting/reply/uncertain counters and
bounded observation diagnostics. Passive bounded facts carry `truncated` and
`latestReplyTruncated` through persisted ReportEvents and report input; details and
report limitations warn that a reply tail may be absent. Old records without the
optional schema2 flags have unverified completeness, not an implicit false flag.

This source follow-up preserves the existing 4000-character limits, exact scope,
report-only restrictions and immutable tracking.2 artifact. Candidate source tests
and actual installed-package/production acceptance remain separate gates.

### 13.1 2026-10-21 实现候选与验收边界

功能主票为本仓库 #7–#15，当前在 `feat/mishu-secretary-experience` 集成。
产品策略/原生 Pi 交互在本包，Host 私有存储、原生隔离执行和网页在 Server。
后续 Server #122 已将秘书源限定为 Pi Chat；旧票及 A45 的 Codex 秘书入口要求被取代，
Codex/Pi/Claude/Cursor/Grok 仍是可逐项授权的目标，无替代引擎。

| 票 | 实现候选 | 对应验收 |
| --- | --- | --- |
| #7 | 私有记忆入口、类型/项目范围、来源/历史、编辑/删除/导出、显式换绑笔记恢复 | A37 |
| #8 | 当前用户明确记住/纠正/忘记、有界逐轮上下文、最新修订与原生压缩连续性 | A36/A43 |
| #9 | 被动原话 recent/search/anchor 与完整扫描游标、精确范围及来源新鲜度 | A43 |
| #10 | 持久普通澄清，待答不阻塞其他事项；答案关联的受限继续处理 | A39/A40 |
| #11 | Task Brief/Assignment/回执/问题组合视图与原秘书汇报去向 | A41 |
| #12 | 用户显式有限信息联系计划，仅新增事实推进，预留次数/重启不重投 | A42 |
| #13 | 分类 native usage/unknown、稳定身份去重与持久辅助调用预算 | A44 |
| #14 | 原生无工具候选整理、逐条证据、预览选择采纳/取消、幂等恢复 | A37/A38/A44 |
| #15 | 独立默认关闭的空闲增量整理、实际扫描游标、用户输入优先及撤权失效 | A38 |

每项必须通过公共接口/控制器回归与相应真实网页流程，最终判定记录在各主票。
本表是实现地图，不将尚未观察到的场景勾成通过；完整规格旧 M01–M13/A01–A35
及历史阶段表保留其独立验收边界。生产部署、原生权限代答、创建新 Agent、全引擎
共享上下文和可选助手委派不由本次九票隐含交付。
