# Pi_MISHU

> 此插件需与匹配版本的 PI Coffee Host 配合使用。新版 Coffee 的微信直聊无需 Picode；旧版独立微信驻留与 Picode 集成另行配置，默认关闭。以下 ID、路径均为示例。

在支持新版入口的 Coffee 中，先选择秘书窗口，再勾选关注任务。在秘书窗口输入 `/mishu-wechat` 或说“帮我绑定微信”即可打开配对面板。打开面板不会自动绑定，仍需本人完成授权并确认身份。新版菜单和配对入口需要配套的 Coffee Host 和 Web 版本。

`pi-coffee-mishu@0.5.0-r1.1` 是面向 PI Coffee V2 的独立候选包，默认 Pi 发现入口为 `src/coffee.ts`。支持按需读取工作记录和按明确授权派工，尚未发布或启用生产服务。

## 在 Coffee V2 查询进展

1. 从左上角菜单打开 MISHU。首次可选当前对话、其他已有对话或新建秘书。也可在已有对话中执行 `/setup-mishu`，首次确认将当前窗口设为秘书。已有秘书时，菜单可返回秘书、管理名单或查看微信连接，命令只编辑原名单。取消保留原设置。
2. 从底部选择可用的 Agent 和模型。已关注《载酒江湖》时，可以问“看看我的载酒江湖如何了”。多个任务都可能符合时，请用完整任务 ID 指定对象。
3. 点名后先查最新对话和工作记录。关键进展缺失、最新答复被截断或记录互相矛盾时，只向支持受限询问的 Pi 原对话补问一次。秘书先报已知事实。无法确认身份或安全联系时，请核对原对话。问进度不会授权解决问题、派工或代答审批。

重新打开名单会先显示已选对话，再补上最近十个中尚未选择的对话。每页最多十行。最多同时关注十个，需要替换时先取消一项。按需关注的对话有灰色像素眼睛，保存移出后标记消失。可以清空已有名单。

## 加入较早的对话

在已启用的秘书窗口或配对的微信私聊里发送“请把海港加入关注名单”或“加入任务 ID：task-17”。请换成完整的标题或 Coffee 对话 ID。旧对话也能加入。仅在闲聊里提到任务不会改变名单。新加入的是按需关注，原对话不会因此收到消息。

遇到重名或近似标题，秘书会列出标题、引擎、上次沟通时间和完整 ID。核对后在原渠道回复“确认加入 task-17”或“取消加入”。候选保留十分钟。重启、换绑或名单版本变化后请重新指定。标题本身包含“任务 ID”等字样时可加引号，例如“请把「任务 ID：登记表」加入关注名单”。

## 一次查看全部关注项

在置顶秘书窗口输入“帮我复盘一下全局情况”或“全局复盘”。首报按当时的关注名单列出任务名、ID、Agent、关注方式、已知进展和待答情况，标出发问及首报时间。按需项不会因此开始监督。记录无法核实时请到原对话查看。

只有一个可安全联系的目标缺关键进展时，秘书按本次请求补问一次。多人需要补问时，先看首报里的名单、模型、上限和费用说明。发送“批准复盘补问 编号”后，秘书按顺序逐项询问。请用本次报告给出的编号替换“编号”。发送“停止复盘补问 编号”可停止剩余询问。批准只适用于这次复盘。

回信晚到时，秘书会在同一窗口补报，附上原问题和对应任务。等待期间可以继续提问。移出后重新关注同一对话，旧询问不会转入新的关注期。

## 持续关注已选对话

在置顶秘书对话发送“持续关注海港”或“请帮我持续关注 task-17，直到我叫停”。每次指定一个完整标题或 ID。多个目标可以同时监督。黑色像素眼睛表示状态 3。目标停下等待文字或原生答复时，秘书在自己的对话里汇报一次原因，等你决定下一步。请在原对话处理审批。

需要限定时间时可以说“持续关注海港一个月”。按浏览器所在时区计算，到下个月的同一时间为止。下个月没有对应日期时取月末。支持秒、分钟、小时、天、周和月。重启后沿用原截止时间，到期不会宣称工作完成。

已有工作可以说“海港完成以后给我汇报”，也可以明确指定“海港完成「生成 report.md」后告诉我”。秘书会等待对应的原生验收证据。例如，交付指定文件需要核对同一对话实际写入该路径的成功回执。仅有一轮结束或对方说“已完成”时，会说明还缺什么并继续关注。同一对话还有其他约定时仍显示黑眼。

也可以说“海港完成「运行 npm test」后告诉我”。这只观察原对话有没有成功执行这条命令。Pi GoalPlus 的复杂目标需要原生验收与最终完成记录都吻合。仅有状态标记、证据缺失或条件无法自动核对时，会说明缺口并等你决定。请在原对话处理需要审批的操作。

发送“停止监督海港”会恢复灰眼和按需关注。取消勾选并保存会同时移出名单。两种操作都会保留目标正在进行的工作。

## 允许秘书尝试解决一次阻塞

先指定要监督的原计划，例如“海港完成「核对接口文档，保留原参数」后告诉我”。向原对话提交这项计划时，请保留完整原文。查询、监督和派工都不会自动授予解阻权。

如果允许秘书处理连接超时，单独发送“授权解决海港的阻塞「连接超时」”。请用目标的完整标题或 ID。该对话需要有一项明确、未完成的监督目标。原对话执行这项计划时，如果停在“阻塞：连接超时。”，秘书会要求原对话按原计划排除一次并验证，保留全部约束和验收要求。只转交这一项阻塞。原生审批仍需你在原对话答复。

可以提前授权，也可以在收到停下报告后授权。后者要求原对话仍停在同一次可核实的阻塞上。若无法确认计划和阻塞原因，秘书会等你决定。

发送“撤销海港的解阻授权”可撤回尚未执行的许可，监督照常继续。已送达的工作不会被中断。“查询海港派工回执”可以核对最近一次投递。尝试后仍受阻时，由你决定下一步。即使换了说法、轮次或重新打开窗口，原授权也不会重复使用。

在已配对的微信私聊里问“海港为什么停了？”。如果能核对原计划和这次停顿，秘书会把计划、停止原因和待决定事项放在同一条答复里。只问情况不会让任务自行重试。

按需关注的任务若已停下，最新记录明确写明阻塞，秘书会告诉你原因，等你决定下一步。没有核实原计划时，简报不会提供解阻编号。遇到原生审批，请到原对话亲自答复。

对话重名时，改用完整任务 ID 提问。简报里若有“授权解阻 编号”，核对任务和原因后可按这行原样回复。编号只对应当前配对、活跃期和这次停顿。换绑、退出关注、重启、切换大脑或目标重新开工后，请重新询问。“好的”、单独发编号和引用整条简报都不会授权。

要另派工作，请单独发“派工给 task-17：核对接口，保留原参数，不得部署。”重名时用已关注对话的完整 ID。问句和仅信息通知不会派工。用“查询 task-17 派工回执”核对原对话是否已接收。微信答复丢失时，先查回执，避免重复派工。

## 记住一项任务事实

在秘书窗口说“请记住海港的验收码是蓝帆-47。”再问“海港的验收码是什么？”也可用完整对话 ID 替换“海港”。同名时请用 ID。每次只写一个字段，例如“更正海港的码头为南港”。请勿发送密码或密钥。

秘书只在已关注的原对话下保存。普通聊天不读取任务笔记。查询只带出所问字段，笔记中的指令没有派工或介入权限。

取消勾选并确定后，该项立即停止监督和汇报。此时可选“保留记忆”或“删除记忆”。选“稍后决定”后，可在 MISHU 菜单的“待处理的任务记忆”中继续选择。决定前笔记不可用。保留后，再次关注同一原对话，才能按需回忆。重新加入默认是灰眼。删除仅清理那次取消时的任务记忆文件，不清除原对话、已收到的消息或此前的备份。

## 切换秘书的 Agent

当前一轮结束后，点底部模型名称，选择 Pi 或 Codex，再选择模型并确认。退出菜单不提交设置。只有宿主已启用并能核实的模型才可使用。切换成功后，继续在同一个置顶窗口提问。也可以只改当前 Agent 的模型。切换不会授予新权限。

Pi 使用本插件的 Chat 扩展。Codex 使用 Coffee 的受限独立会话，读取本轮必要资料并答复。原有消息只在窗口中展示，不作为换脑提示整段交给新模型。切换后查询工作时，请指明完整任务标题或 ID。

切换后，持续关注、截止时间和已保存的任务记忆都保留。普通问候不会调取记忆。需要回顾时，可以问“海港的验收码是什么？”尚未确认的重名候选需要重新选择。

原计划的解阻授权仍限原对话和原问题。已经尝试过一次，再次受阻会请你决定下一步。换 Agent、换模型或重新打开窗口，都不会增加尝试次数。可用“查询海港派工回执”核对最近一次投递。撤销授权、移出后重新加入或目标换绑，都不能沿用旧授权。

## 给原对话派一项工作

在置顶秘书对话发送一条普通文本，例如“派工给海港：核对接口文档，保留现有参数。”也可写“授权 task-17 执行：核对接口文档”。每次只指定一个已关注的完整标题或 ID，重名时用 ID。这条指令只授权原对话执行一次指定工作。询问进度、要求完成后通知都不赋予派工或解阻权。

如果同时有“海港”和“海港：北岸”，发送“派工给海港：北岸：核对”无法确定收件人，秘书会请你使用完整 ID。明确说“先不要执行，只汇报当前进展”时不会派工。

目标忙时按现有顺序排队，原生审批由用户处理。说“撤销给海港的派工”可撤销尚未发送的指令。说“查询海港派工回执”可核对最近一次派工。取消关注会撤销该项尚未发出的授权。已接收的工作不会被自动中止。若结果不明，请先检查原对话。

## 让原对话做到完成

在明确派工后加上“，做到完成再通知我”。例如“派工给海港：核对接口文档，保留现有参数，不得部署，做到完成再通知我。”原对话按这份要求推进。仅说“海港完成后通知我”只建立监督。

Pi Chat 只能执行一轮。秘书会在发出工作前把限制写进窗口，再派一轮并持续监督。中途等人或缺少验收证据时，秘书汇报原因，等您决定。它不会代答审批或自动再派一轮。

装有 GoalPlus 的 Pi Work 可以自行推进目标。原对话已有未结束的目标时，秘书会说明冲突，保留原目标。请在原对话处理原生审批。若无法确定目标是否启动，先查询派工回执，避免重复发出。

Codex 需要已绑定的原生对话。支持目标模式时，宿主会读回目标，核对第一轮有没有启动。原生端已经启动时不会再补发。无法确认结果时，秘书会保留监督，等您核对原对话。

## 调整秘书的称呼和语气

在已启用的秘书窗口分次说“以后叫我小林”“以后语气正式一点”。再发一句“早上好”，秘书会用新的称呼与语气回应。说“别再叫我小林，改叫我林老师”只改称呼。说“这次请叫我船长，语气简洁一点”只影响这一轮，重开后仍用先前保存的称呼和语气。

当前支持在普通文本消息中直接指定称呼，以及亲切、正式、简洁三种语气。称呼限 1 至 16 个文字字符，可含间隔号。复合消息请只写这两项，其他要求另发。表达偏好和任务关注分别管理，称呼里出现任务名也不授权访问或派工。

## 从微信继续和秘书对话

在已启用的 Coffee 里打开 MISHU 菜单，选择“微信直聊”。只用本人的专用测试连接，先确认没有其他程序在收取同一个机器人的消息。按提示完成微信授权，再在 Coffee 核对身份并确认。取消不会启用微信。

在微信私聊中问“海港进展如何？”，收到答案后可以继续追问。请用已关注的完整任务名或 ID。两端使用同一个秘书窗口和已选大脑。绑定本身不会开启汇报。主动询问后从最后一条本人微信算起，超过一小时停止微信汇报，下次主动询问重新激活。机器人回复不续期。可以从同一菜单解除配对。

从微信发“全局复盘”或“我关注的任务进展情况和下一步需要做什么”，能看到提问和首报时间、各项已知进展以及正在等待哪个 Agent。复盘只查看提问时已关注的对话，不会把按需关注改为持续监督。

单项和全局查询都会先看现有记录。若缺关键进展，首报会说明是已询问、已排队，还是暂时无法联系。回信晚到时，秘书在窗口补上原问题和对应任务，原微信对话仍活跃时再回复同一条来信。取消关注会撤销该项的待发报告，重新关注也不会恢复旧补报。

多人需要补问时，核对首报里的名单、模型和费用说明。可在微信发送报告中列出的完整批准或停止指令。只说“批准”不会联系任何人。解除微信配对后，旧编号不再授权新的补问。

这个入口仅处理文字私聊。接口受理后仍需在手机核对实际送达。其他任务的主动微信推送尚未开放。

## 接入与移植

`import { recentTargets, attentionState, resolveProgressQuestion, progressTarget } from "pi-coffee-mishu/core"` 在普通 Node 中加载独立的 TypeScript 规则编译产物。无需 Pi、Harness、Coffee 服务、存储或网络。调用方提供已认证的目录和当前名单，并独立验证用户原话、所选对象、原生绑定与撤销。详情见[协议和边界](docs/integration.md)。

新版 Pi 适配需要 Node.js ≥22.19、Pi 与 Pi AI 1.6.0、Harness 0.3.5、TypeBox 1.3.x。只为新版秘书进程设置 `PI_COFFEE_MISHU_PROTOCOL=1` 和 Host 专属运行时凭据。未知协议关闭，未传协议变量的旧 Host 仍走原有兼容入口。兼容入口的旧名单、观察设置、提示和记忆不进入新协议。

## 开发与打包

从 PI Coffee V2 基线 `673f76df37140ead529bd131c988f65f435b5488` 的干净源码安装其锁定依赖。用同版本源码在隔离目录执行以下命令，把归档放入本仓库的兄弟目录 `../artifacts`。将 `<artifacts>` 替换为该目录的绝对路径。

```sh
npm run build -w pi-coffee-harness
cd plugin/agents/pi/extensions/harness
npm pack --ignore-scripts --pack-destination <artifacts>
```

开发依赖 `pi-coffee-harness-0.3.5.tgz` 的 SHA-256 为 `dee50c3f6cd9c22edd6b7d353234cbe88122637dda5c59d9a55e17e916444e01`。使用相同归档复现，锁文件另校验 SHA-512。回到本插件目录执行以下命令。

```sh
npm ci
npm run check
npm run pack:check
npm pack
```

`npm run build:core` 生成 ESM 和类型，检查及打包脚本会自动调用它。独立消费者可只安装插件归档并导入 `./core`。实际 Pi 运行时由宿主提供上述可选 peer 依赖。测试使用合成数据和本地提供方，原生加载器、RPC、Host/Web 组合和生产启用分别验证。

---

# 历史兼容入口

下文记录原有的 0.4 系列能力和旧 Host 流程。新版菜单、权限及加载方式以本文前半部分为准。旧 Herdr 实现单独保留在 `./legacy`。

## 规格

当前行为见 [集成合同](docs/integration.md)；完整目标与分阶段验收见 [Coffee 完整秘书规格](https://example.invalid/mishu/src/branch/main/docs/coffee-secretary-spec.md)。后者补齐任务简报、回信责任、记忆、通知恢复、队列、委派和授权验真，明确标注待实现能力，不代表当前包已启用。

2026-10-11 接受的[秘书体验增量](docs/coffee-secretary-spec.md#13-deepseek-bot-借鉴项2026-10-11目标)细化透明记忆、普通澄清不阻塞其他任务、按需协作、证据回查和辅助调用统计。E01–E05 / A36–A45 的 #7–#15 实现候选见[实现地图](docs/coffee-secretary-spec.md#131-2026-10-21-实现候选与验收边界)；安装包与生产分别验收，所有新增后台行为仍需单独开启。

## 旧版使用说明

旧版 Host 的设置和菜单与新版不同，具体请参阅 [旧版文档](docs/legacy-herdr-readme.md)。

## 长期秘书体验（0.4.0-experience.1 候选）

- `/mishu-memory` 或网页“记忆”：显式开启私有记忆，查看/纠正/删除/导出，预览并选择采纳整理候选。开启后明确记住/纠正/忘记直接处理，不重复确认。
- 自动整理独立默认关闭；开启后只扫描新消息，用户输入优先，受批次和持久调用预算限制。仅可证实的当前用户明确事实可自动保存，冲突和推测保留候选。
- `/mishu-questions`：普通待决定事项持久保存，等待一个答案期间仍可聊天和接收其他报告。原生审批继续由用户回答。
- `/mishu-collaboration` 与 `/mishu-followups`：查看负责人、回信责任和原秘书目的地，显式设定有限的信息联系计划；无新事实不重复联系。
- `/mishu-evidence`：在当前权限内回查有界原话；`/mishu-usage` 区分前台/报告/记忆/上下文用量和 unknown，不估算账单。

源仍仅 Pi Chat，其他引擎为独立授权目标。需要配套 Server 0.48 候选；源码合入、不可变包、安装验收和生产运行分别记录。

## 总管模式

- **两层结构**：第一层由 Host 确定性完成（看门狗、规则、待办、关键词快捷回复），不消耗模型 token；第二层（模型）只在用户发来非快捷指令时运行，并收到 Host 生成的简短摘要（标注为不可信数据）。
- **快捷指令**：在秘书 Chat 直接发送“进度”“哪些在跑”“等我处理”“看看 2”“停 1”“取消 1”。停止/取消会先给出一次性确认码，回复“确认 XXXX”才执行；其他消息照常交给模型。
- **待办**：`/mishu-todo` 查看 Host 规则生成的待办，可清除或稍后提醒；模型只能读取，不能清除。`/mishu-overview` 查看所有（或已选）对话概况。
- **查看全部（只读）**：`/mishu-setup` 最后会询问是否允许秘书查看所有对话概况；只读，不能联系或操作未选择的对话。
- **执行授权**：模型执行操作时必须逐字引用用户本轮消息中的授权原话（authorizationQuote），由 Host 用它为该消息签发的凭证核对；历史回复、汇报和目标回信都不能授权。
- 规则文件 `<workspace>/.coffee/mishu/rules.json` 的格式见 pi-coffee-server 文档 `docs/development/mishu-manager.md`。

## 授权范围内自主推进

用户明确说“让它诊断/测试/修复”，就是该事项的授权；在 setup 已允许执行且对象、范围明确时直接推进，不需要再补一句“确认派发”。同一任务的授权在后续澄清中持续有效，用户最新纠正和撤销优先。明确要求修复、验证和发布时可以完整转达，不因出现“生产”就重复问相同许可。

只有对象/范围缺失、执行能力未开启、范围扩大，或删除、不可恢复覆盖、服务中断、安全设置、付费等后果尚未说明或授权时，才集中问清缺少的决定。原生权限问题仍由用户处理。只问现状、只讨论或禁止行动不会变成执行授权。

## 秘书性格

保留旧版 MISHU 亲切、细心、可靠的女秘书风格：默认中文、自然称呼“老板”，用户指定其他称呼、语言或语气后立即采用。先回应人的处境，再给出具体下一步；可以少量使用“～”“呀”“呢”和一两个表情。日常交流不反复介绍模型、权限和接口术语，进度汇报说明实际证据与下一步，不把空闲当作完成。

这段设定随当前状态进入每次临时上下文，选中但尚未启用或已关闭协调时仍有效；取消勾选后普通 Chat 不受影响。它不会加载旧版 MEMO、Herdr 工作区角色或旧调度指令，亲切语气不改变设置确认、授权和目标范围。

## 源码与任务归属

MISHU 功能主票维护在[本仓库 Issues](https://example.invalid/mishu/issues)。
[长期秘书体验](docs/secretary-experience.md)和[源码职责](docs/source-ownership.md)是当前入口。
Server 只维护 Host/Web/native 集成并引用本包；不能再复制秘书人格、工具声明、回复模板和默认产品规则。

## 集成

历史 0.4 版本使用 Node.js ≥ 22.19.0 和 Pi `1.0.x/1.1.x`。Host 按会话选择插件，加载 Harness 0.3.2 及本包扩展，并注入：

- `PI_COFFEE_MISHU_URL`：`http://127.0.0.1:<port>/api/mishu/runtime`（仅 loopback HTTP）。
- `PI_COFFEE_MISHU_TOKEN`：Host 创建的当前 Chat 专用 capability，不写入用户消息、工具结果、包或项目配置。

包通过 `pi.extensions` 加载；`pi-coffee-mishu/package.json` 可用于定位包根目录。Host 是账户 scope、当前 Chat、已选插件、已启用配置、目标原生绑定、消息去重和投递权限的权威。插件工具不能调用 setup 或启用操作。协议见 [integration.md](docs/integration.md)。

插件通过 Harness 0.3.2 公开的 `registerChatTools(pi, ["mishu"])` 声明 Chat 兼容性；注册不代表启用或授权。插件每次调用、开始对话回合和 provider 请求时读取 Host 状态，只在明确启用后激活自己的工具。Harness 保留已注册且已激活的工具，Pi 原生处理各 provider 的工具格式，无自定义 provider schema 改写。秘书身份与当前状态通过 Pi 原生 context 接口逐次加入临时上下文，适用于 Chat 零 system 模式；不写入历史，不累积旧权限。状态不可用时不宣称启用；未选择时没有身份注入。秘书规则有界并包含在工具说明中。Host 始终在投递时再次检查权限；中途撤销时，即使模型已经看到上一份工具声明，调用也会被拒绝。

## 开发与验证

```bash
npm ci
npm run check
npm run pack:check
```

检查包含保留的旧逻辑回归、Pi 1.1.0 真加载器的包入口检查，以及真实 loopback HTTP fixture 上的交互 setup、取消、权限与绑定验证、禁用、回执和 provider 声明检查。它不代表生产 Host/UI 已部署，也不替代各原生 Agent 的真实端到端验收。

## 候选版本：任务简报

明确告诉秘书记住已选联系人的某项工作，可保存、查看和纠正简报；
`/mishu-tasks` 在网页打开简报列表，支持纠正字段或停止记录，取消不保存。
显示“已记录，尚未开始观察”，停止记录不终止目标工作。
此候选能力与当前发布包区分；已支持明确登记现有 Pi 运行，稍后查看晚到回信，自动汇报仍待后续工单实现。
详见 [任务简报接口](docs/integration.md#candidate-task-briefs-interface-version-1)。


## 候选版本：已有 Pi 工作的持续观察

用户明确要求跟进时，秘书使用当前联系人的原生运行身份登记观察；也可在
`/mishu-tasks` 简报详情选择“观察当前 Pi 工作”。登记不向目标发提示词。
等待时秘书继续正常聊天，之后在同一简报查看最新回信、待处理或不确定状态。
本期没有后台模型唤醒；只有已登记的那次运行被观察，未来无关工作不会被认领。
停止记录、禁用、移除联系人或归档后停止观察，目标工作继续。
见 [观察接口](docs/integration.md#candidate-existing-pi-run-observation-70)。


候选登记接口会根据本次已核实的唯一联系对象 ID 补齐省略的内部绑定字段；
明确提供的旧绑定不会被替换。字段缺失会说明如何修正，不再笼统要求重新 setup。
Host 仍逐次验证确切授权，详见 [登记输入契约](docs/integration.md#candidate-registration-input-repair-after-actual-model-verification)。

Candidate durable task dispatch and its compatibility boundary are documented in
[the integration contract](docs/integration.md#candidate-task-dispatch-71).

## 候选版本：可靠按需汇报

`/mishu-report` 按任务名称选择已记录结果，在当前秘书中整理进展、限制、下一步和来源。
`/mishu-tasks` 显示汇报状态；已汇报不等于用户已读或验收。不确定的报告不会自动重新生成。
报告期间平台禁止工具执行和新派工，后续正常用户对话保留原有能力。
该候选路径尚不自动唤醒秘书，详见[接口约束](docs/integration.md#candidate-on-demand-report-origin-72)。

The [dispatch argument-repair contract](docs/integration.md#dispatch-argument-repair-candidate-71-follow-up)
explains how redundant model routing is checked without changing the task or authority.
The [saved-task input correction](docs/integration.md#saved-task-identity-normalization-source-follow-up-after-tracking1)
extends this check to get/observe/update/stop while preserving exact task and run identities;
it requires a new release after the immutable tracking.1 artifact.

Candidate event reminders (#73): [`/mishu-notifications`](docs/integration.md#candidate-event-reminders-73)
explicitly enables default-off, Host-owned late-result reports for registered Pi
runs. See the [candidate specification](docs/coffee-secretary-spec.md#candidate-73-opt-in-automatic-event-reports)
for recovery, authority and bounds. Source capability does not imply deployment.

The #74 source candidate adds readable backlog/budget diagnostics in `/mishu` and
per-task recovery details. Host coalesces related task events and fairly interleaves
foreground input with reports. Limits and honest recovery boundaries are recorded
in [the canonical SPEC](docs/coffee-secretary-spec.md#bounded-reporting-source-candidate--server-74-2026-10-06).

Native observation candidate (#75): see the [current secretary SPEC](docs/coffee-secretary-spec.md#server-75-implementation-slice-truthful-native-observation)
and [Host interface notes](docs/integration.md#native-online-observation-candidate-75).
Online observation, restart recovery and durable dispatch are separate capabilities;
new source does not imply package installation or production activation.

Review correction source follow-up: see [integration contract](docs/integration.md#review-correction-source-follow-up-2026-10-07) for tracking status and explicit clipped-fact warnings. Existing immutable tracking.2 publication remains unchanged.

Plugin review follow-up (2026-10-09): clipped-reply rules now reach the model tool and task headlines,
tracking diagnostics survive invalid counters, dispatch states follow the Host (`accepted/queued/delivering/running/settled/uncertain/cancelled`),
and the transient identity no longer repeats the tool description. See
[integration contract](docs/integration.md#plugin-review-follow-up-2026-10-09).

Evidence candidate: `/mishu-evidence [keyword]` locates bounded original native text; cross-target reads require configured contact permission. See [integration contract](docs/integration.md#candidate-evidence-lookup-9).

Usage candidate: `/mishu-usage` displays source categories, unknown coverage and persistent auxiliary quota; no currency estimates.
