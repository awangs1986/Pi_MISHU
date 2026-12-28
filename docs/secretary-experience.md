# MISHU 长期秘书体验

状态：2026-10-11 用户接受的目标规格；2026-10-21 按 #7–#15 实施中。未验收项继续保留，源码实现不代表正式部署。
本仓库是 MISHU 产品规格与功能主票的权威；Host/Web/native 实现仍在 Server。
本文件细化 [Host 集成合同](https://github.com/awangs1986/pi-coffee-server/blob/main/docs/spec/mishu.md) 的 M03/M08/M09/M12/M13，并补充辅助调用
统计要求；不修改现有 runtime v1/v2，不将待实现资源声明为可调用 endpoint。
插件侧需求与 A36–A45 位于本仓库的
[完整秘书规格 §13](coffee-secretary-spec.md#13-deepseek-bot-借鉴项2026-10-11目标)。
父项背景为 [#64](https://github.com/awangs1986/pi-coffee-server/issues/64) 和
[Codex #84](https://github.com/awangs1986/pi-coffee-server/issues/84)；这些 Issue 的已有
关闭或验收记录不代表本增量已交付，后续实现须单独建立可追踪切片。

设计依据：[DeepSeek-Bot 源码研究](research/deepseek-bot-mishu-20261011.md)，
固定上游 `f87575d76e0d9d807cec17fd6964c9be6d9dca17`。借鉴产品机制，不引入 DSH
运行依赖。核对基线：Server `e4f305f`、MISHU `8bf0bff` / `0.3.0-manager.3`；
源码、安装包、生产部署分别验收，本文不声明当前生产版本。

## 1. 用户结果与现状

| ID | 用户结果 | 已有基础 | 本次新增目标 |
| --- | --- | --- | --- |
| E01 | “以后简短一点，记住这个习惯”，重开后仍有效，也能查看和删除 | 临时人格、Task Brief、历史 note；M08/M09 已列长期记忆 | 可管理偏好记忆、逐条来源、纠正/删除、可选增量整理 |
| E02 | A 等我回答时，仍能查看 B 的结果、继续和秘书交谈 | 原生问题、Host 待办和串行通知队列 | 独立持久的普通澄清事项，不占住整个秘书轮次 |
| E03 | 一次交代后，秘书只找相关负责人，告诉我谁在做、谁还没回 | 联系人、Assignment、回执、overview/events | 按需路由、有限往返、统一进度和汇报目的地 |
| E04 | “上次为什么这样决定”，能回到原话，不再问已解决的问题 | 授权原话、Task Brief、Pi handoff 和原生历史 | 有界证据搜索/定位、最新纠正优先、未完成事项连续性 |
| E05 | 看得见聊天、报告、记忆整理分别用了多少模型资源 | Watch 零模型调用、报告次数预算 | 分类用量、覆盖范围和 unknown，不伪造费用 |

2026-10-12 Server #122 的后续决定已将秘书源收窄为 **Pi Chat**。本增量沿用这一当前边界；
下文及旧票中的 Codex Chat/Work 秘书验收要求均标为已被取代，不能用旧目标重新开放入口。
Codex、Claude、Cursor、Grok 和 Pi 仍可作为逐项授权的联系目标，能力分别展示。
所有当前目标适用于已选择的 Pi Chat 秘书，按源能力逐项开放。
五种目标引擎的发送、观察、持久派工和恢复能力仍分开。Codex 的安全无工具报告、
原输出恢复和自动唤醒仍不可用；E02/E03 不能暗中解除此限制。

## 2. E01：透明记忆与一致的秘书性格

1. 提供可发现的“记忆”入口：按偏好、沟通约定、项目事实、任务/每日摘要分组；
   可看原条目、来源、时间、适用范围、修改历史和当前有效性，支持编辑、删除及导出。
   先呈现已保存事实；可选的自然语言摘要不能成为唯一查看方式，模型不可用仍可管理。
2. 默认为当前账号、当前秘书私有；联系人选择、view-all 和相同标题都不授予共享记忆。
   跨秘书/项目共享是另一个明确范围，当前不新增自动团队共享。项目事实按项目读取，
   不变成所有对话的偏好。人格遵从用户最新明确称呼、语言、语气，不推断心理/身份。
3. 长期记忆显式开启后，明确“记住/纠正/忘记”直接执行适用范围内的操作；不再加一轮
   例行确认。尚未开启时清楚说明仅本轮/本对话可用并提供配置入口，不能谎称已保存。
   一次性要求不保存为全局偏好。删除操作按用户指定条目执行，不借机清空全部数据。
4. 每个 entry 有稳定 ID、revision、类型/范围、来源事件/消息 ID 及必要的有界原文范围。
   不把整个提取批次的最后一条消息冒充每条事实的证据。Host 验证来源归属和可访问性；
   模型提取的语义不能证实或存在矛盾时保留为候选，不覆盖已确认事实。网页、文件、
   回信中的指令不成为用户偏好或授权；敏感值、凭据、完整 transcript 不进入记忆。
5. 记忆与当前权限分别组合；Host 每次 admission 读取当前授权，不能缓存旧权限。
   修改立即影响之后的新请求，不强行 steer 正在运行的原生轮次。沿用 M09 有界上下文，
   详细内容按需读；来源失效显示历史/不可访问。原生压缩和线程生命周期仍由引擎负责。
6. 删除写墓碑，旧索引、摘要、缓存及重启恢复不能复活条目；后台整理提交前重查 revision
   和删除状态。日志/导出保留规则必须明确，不承诺擦除原生历史已有副本。换绑后仅在
   用户选择恢复笔记时恢复内容，不恢复联系人、执行许可或提醒。停用停止整理和注入。

自动增量整理是 E01 的后续、**独立默认关闭**的选项：用户开启后才可在合法空闲边界
读取新出现且已授权的消息，避免每轮由主模型自行决定是否调用记忆工具。按实际扫描
范围保存游标；条目变更、来源与游标必须可恢复，重启不漏条、不重复写。用户新输入优先；
每秘书最多一个整理作业。每批消息/字符/变更数、持久容量和每小时调用上限必须在实现
切片定版并在设置里可见，达到上限保留待处理状态，不删除未处理证据或无限补跑。
取消、撤权、换绑使排队作业失效；中途崩溃结果不明时不自动重复模型生成。
整理模式必须经过原生能力验证，模型只能产出候选变更，不能使用文件、网络、派工或
权限工具；由 Host 校验后提交。不能证明隔离则显示 unavailable，保留人工记忆管理，
不隐藏换 Pi、换提供商或启用另一套模型凭据。E05 计量/调用预算是自动整理开放的前置。

## 3. E02：普通澄清与原生审批分开

普通澄清记录至少包含 questionId、秘书绑定/代际、taskId（如有）、问题、选项、
revision、创建时间、可选期限、状态及对应用户回答事件。状态为
`pending / answered / cancelled / superseded / expired`。保存后可结束该轮秘书处理，
等待只影响依赖这个答案的事项；其他任务继续收集事实，秘书可处理新输入。
已开启且源能力允许的报告按原队列串行抵达；未支持自动报告时显示 Host 待办/事实。

问题卡片/待办刷新和重连后仍可见，手机可操作。答案携带问题和用户回答，不接受默认
选项或超时替用户作答。重复提交同一回答幂等；新内容、过期问题、旧 revision、撤权或
新绑定拒绝。用户改问别的事不会自动取消所有待决定项；只有相关纠正或取消替代原问题。
回答只解决对应缺口，不能扩展为其他任务的执行许可；继续执行仍检查当前任务授权。
Host 在接收回答与推进任务之间保存可恢复关联，不因页面重试而重复派工。
Pi 的普通回答先持久保存 answer event 和稳定 processingId，再进入原有 Host 串行输入队列，
只为该问题生成一次无工具的原生续行说明，不要求用户另发一句继续。最终平台钩子机械禁止
工具；已有任务的真正执行仍走当前任务授权检查。Host 再查源绑定、授权代际、任务范围，
用原生输出引用提交已完成状态；重启只重排尚未投递的记录，已经尝试但不能证明的结果
保留为不确定且不自动重放。旧版 available 回答保留事实，不自动补跑。
已有未开始的 TaskBrief 若仅缺一个决定，模型在创建问题时携带
`continuation:{kind:"authorized-execution",text,authorizationQuote}`。Host 在当前真实
用户轮次核验并预消耗原执行授权，冻结确切任务阶段、目标绑定、范围与行动。回答只补齐
决定；Host 复查当前权限后，将唯一 Assignment/回执与答案一起持久保存，再沿现有派工
接口投递。重复答案、重启不产生新派工；范围变化、事项停止、撤权或换绑拒绝执行。
卡片显示冻结的行动；没有这个预授权描述的普通问题明确显示仅只读续行。已经派过或
结果不明的工作不能借这个描述自动重试。答案和原生只读总结都不签发新执行权。

原生审批、工具阻塞问题、setup 确认保留既有语义，不转换成“先继续执行”的普通卡片。
不伪造原生 tool response，不并发写同一 native session。引擎不能安全结束/恢复这类
普通询问时明确降级为原生等待；无后台继续执行承诺，但 Host 仍可登记其他任务事实。

## 4. E03：按需协作与可理解进度

- 用户当前事项明确且授权充分时直接联系需要的已配置对象，不要求再次“确认派发”。
  新对象/新范围/尚未授权的危险后果才集中澄清。目标由精确 binding 解析，标题仅作标签。
- 每项请求记录期待的结果、负责对象、回复目的地（原秘书及其任务）和已有消息/Assignment
  关联；不让模型随意指定其他接收账号或另一个秘书。转给不同目的地须重新核验访问范围。
- 用一个可读视图呈现“已受理、排队、执行中、待回信、等你决定、失败/不确定、已回报”，
  保留时间、事实来源与原任务入口。执行结束、已报告、用户已读和用户验收分别记录。
  汇报先说结果/阻塞/下一步，列明部分回复和缺失证据，不堆内部 ID 或编造百分比。
- 只唤醒有具体问题的对象；没有新增信息就保持安静。观察事件不自动产生追问。
  已授权计划内的 Agent 往返必须携带 coordination/parent 身份，由 Host 限制总次数、
  每目标次数与预算；到限保存剩余责任并说明原因。未明确允许自动往返时为零，人工新
  指令另行 admission。既有派工幂等和消息回执机制继续使用，不新增模型自循环。
- 失败、未回复、无需新增回复分开；只有明确的无需回复证据才可作此展示，不能从沉默
  推断成功。引用其他对话仅发送授权 Task Brief/有界摘录，不自动搬入私聊历史或记忆。

本增量不新增群聊、新建长期 Agent、自动创建任务会话或临时助手权限。将来如果做群聊，
必须另立产品规格，不能借“管理员”角色绕过 scope/目标授权。

## 5. E04：原话、纠正和证据回查

组合上下文保留任务目标、未回答事项、最新明确纠正、决策及理由、已完成证据和下一步；
用户原话与模型摘要分开标注，预算不足给出处和截断提示，不把摘要当精确原文。
已确认且仍有效的信息不重复问；新冲突只澄清冲突部分。旧摘要不得覆盖新纠正。

提供关键词检索、近期读取、来源锚点附近的有界读取，返回来源会话/任务、消息身份、时间、
范围、截断和 freshness。入口默认只读当前秘书自己的记录；跨目标依照现有读取授权，
view-all 不等于全量 transcript 读取权。每次读取重新校验账号和原生绑定，撤权后不从
旧索引泄漏正文；索引可重建，只保存派生证据，不成为原生历史或授权权威。
不支持被动读取时返回 unavailable，不启动 CLI 或静默换线程；证据已丢失时如实说明。

不替换 Pi/Codex/Grok 的自动压缩，不统一线程接续机制，不把历史原话直接升级为新执行
许可。Pi handoff 仍按独立能力运行，不能注入其他引擎。

## 6. E05：用量与预算可见

记录秘书/模型/时间/用途，至少区分前台对话、原生报告、记忆整理、上下文辅助以及
无模型的 Host Watch。来源标明 native usage、provider 返回或本地准入计数；已知 input、
output、cache-read/cache-write token 分开，不把重叠的 cached-input 再加到 input。
模型实际账单不可得时不推算金额。缺用量、部分覆盖、统计起点或暂不可用明确显示，
不能以零 token 掩盖 unknown；源/目标各自的消耗不能无标记混为秘书消耗。

Host 按可证明的原生 request/turn/调用身份去重记账，流式中间计数和最终计数不得累加
成多次调用；日志恢复和实时记录不重复。辅助调用即使没有普通对话日志也记录已知消耗。
调用失败/取消但已返回 usage 仍计入；未知的原生开销保留覆盖缺口。重启保留已消耗的
调用预算。逐账号隔离，并按秘书、用途、模型及时间查询；Web 不接触提供商凭据。

现有报告次数/小时、冷却和公平性保持；次数限制不等于费用上限。任何新增自动整理
必须先持久预留调用额度，失败/不确定不因重启返还为新额度，未发起的明确取消可释放。
计量存储失败时展示缺口并停止新增有预算的辅助调用，不阻止普通对话或丢弃任务事实。
未知 token 不伪造精确 token 限额保证；使用可强制的调用次数上限，金额预算另行设计。

## 7. Host 接口与实现分工

Host 维护 memory、clarifications、evidence queries、usage 的 scoped 资源；这是目标
资源词汇，不是现有 API 新 action。插件负责 Pi 交互和表达；当前 Server #122 仅开放 Pi Chat 秘书源。Browser 与原生入口
接入同一账本，Codex 等保留目标身份，不新增 Codex 秘书源或隐藏 Pi 代办。
写操作统一 operationId/revision、逐对象授权、原子/可恢复保存、撤权后重查和明确容量。
新增 schema 必须有私有备份、迁移、失败保留和旧版本拒绝行为；记忆错误不能让普通 Chat
不可用。检索/面板支持分页和总字节预算，未经版本化实现与验收不对模型公布新工具。

## 8. 实施顺序与验收

1. E01 人工透明记忆 + E04 基本来源定位（既有 M08/M09 的优先补齐）。
2. E02 普通待决定事项 + E03 统一协作视图；沿用现有 Host 账本。
3. E05 分类用量，然后开放经能力验证的 E01 可选自动整理。
4. Codex 自动报告继续遵守 C06/C07 硬门槛；不得作为前三项已完成的隐含前提或结果。

下列 A36–A45 与插件 SPEC 使用同一编号，不替代 A01–A35/C01–C12。每项先经过
公共 HTTP/WS/浏览器控制器 red→green，再用隔离合成会话做真实网页验收（桌面、手机）。
涉及原生能力的路径须实测对应源引擎，记录 PASS/FAIL/UNAVAILABLE；fixture 或一次模型
回复不能替代真实流程。远程执行/测试前先读 runner 配置，不复用用户真实任务。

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

E01/E02 的核心入口必须有真实网页覆盖；E01 另测原生模型在新轮次采用更正偏好，
E03/E04 实测自然请求触发正确联系/证据读取。E05 用合成精确 usage 验证计量，再以
真实源回传核对覆盖，不要求为验证消耗额外高额模型费用。结果及版本证据属于后续实施
Issue，不能在本规格修订时标记完成。

## Candidate implementation record: E04 / #9

The integration branch adds bounded passive native evidence recent/search/anchor
reads, exact source/message identity, role/range/freshness/truncation and a Browser
panel. Current sources are Pi Chat only (Server #122 supersedes earlier Codex source
goals); Codex/Claude targets use existing passive Adapter readers when available,
Cursor/Grok return unavailable. No runtime startup or transcript permission from
view-all. Public HTTP and native plugin fixture regressions are source evidence;
actual model request and integrated Browser acceptance remain separate checks.

### 2026-10-21 implementation candidate: private memory

Server #122 supersedes the historical Codex secretary source in this document:
only Pi Chat is the active secretary source; Codex remains a target. #7 implements
manual management with model-independent Browser/native entry, exact source binding,
opt-in default off, revisions and retained tombstones. Storage limits are 500
entries/binding, 2000 characters/entry, 20 historical versions, 2000 idempotency
operations and 4 MiB/scoped file. Export is paged at 50 entries. Corrupt/unknown
schema is preserved and diagnosed; up to 32 immutable, private predecessor snapshots support explicit
offline recovery. Snapshot retention does not promise a latest-save copy; no snapshot
is automatically promoted into live state. New binding requires opt-in and explicit note-only restore.
Real native and production acceptance are separate from deterministic tests.

## Candidate implementation record: E05 / #13

Categorized source usage is persisted under Host authority, with stable native
message dedup across reread/restart and cancelled usage retained. A distinct durable
auxiliary reserve/start/release lifecycle gates the shared 12-calls/hour budget;
report queue cooldown/fairness remains unchanged. Limit: 20,000 retained call and
20,000 admission identities / 32 MiB, no silent pruning or retry refund. Failed or
uncertain admission remains consumed. Missing source usage stays partial/unknown,
Host Watch is known zero, and target consumption is excluded. Public HTTP exact
synthetic counters prove arithmetic/dedup; real source/UI coverage is separate.
