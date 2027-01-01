# MISHU R2 验收说明

**候选版本 0.5.0-r2.0.0 · 19 张工单已本地集成 · 完整产品验收待补**

本分支以 GitHub 的 `57bccbc` 为起点，提供本轮插件源码、测试、新旧计划、Coffee 配套差异和受控回放截图。保留旧版公开仓库的脱敏内容。以下结果来自开发集成版本的专机记录。本次公开分支只做源码一致性核对，未重新执行全套测试。

- [R2 任务书](.scratch/mishu-rust-core/plan.md) 保留制订时的原文，当前状态见本页。[R1 公开版](.scratch/mishu-rust-core/plan-r1.md) 供对照。
- [Rust 说明](rust/README.md) · [决策模块](rust/src/) · [公开接口测试](rust/tests/) · [TypeScript 插件入口](src/coffee.ts)
- [Coffee 配套差异](.scratch/mishu-rust-core/coffee-r2.patch) 包含本次修改的 16 个文件，对应 `54c9a59` 到 `5d7e8f1`。公开 Coffee `707a0fe` 有 8 个前置文件内容不同。此补丁用于审查，直接套用到公开 Coffee 主线未经验证。补丁 SHA-256 为 `20a4e24f8642be4463b03db331c7b482a85f4e96cc4804d992e3fc823dcf7caf`。

## 建议先看这三处

1. **委托回执**　[解析](src/assignment-goal.ts)保留指定提交及原始限制。[回执文案](src/progress-context.ts)在缺少原生确认时保留待核实状态。查看[对应反例](test/core-dispatch.test.ts)。
2. **同一个秘书窗口追问**　Edge、Web、Host、SQLite 与 Pi RPC 参与受控回放，使用合成账号和预设回复。目标收到一次只读审查指令。闲聊后问“海港进展如何了？”，原窗口与进度卡显示同一合成报告，未重复派工。“海港审查结果如何？”仍未读到目标记录。真实 Work 委托、执行中的追问和可单独打开的报告文件待验。
3. **独立更新**　固定实验调用方，A 对“载酒江湖进展呢”返回澄清，B 可以识别，切回 A 不恢复已撤销权限。当前 Coffee 业务入口仍为 TypeScript。固定实际 Coffee Host 只更新 Rust 规则、真实通道送达和持久重启恢复都尚未得到证明。

<details>
<summary>查看受控回放中的进度卡</summary>

![桌面委托进度](.scratch/mishu-rust-core/progress-desktop.png)

![窄屏委托进度](.scratch/mishu-rust-core/progress-narrow.png)

窄屏图来自浏览器，未在真实手机或微信账号上运行。

</details>

## 独立 Rust 复核

在隔离 Linux 测试环境的仓库根目录使用 Rust、Cargo 与 Python 3。Rust 包没有外部 crate 依赖。实验不接入真实对话。

```sh
cargo test --offline --locked --manifest-path rust/Cargo.toml
cargo build --offline --locked --manifest-path rust/Cargo.toml --target-dir rust/target/a --bin rules
cargo build --offline --locked --manifest-path rust/Cargo.toml --target-dir rust/target/b --bin rules --features new-questions
python3 rust/demo/update_test.py rust/target/a/debug/rules rust/target/b/debug/rules
python3 rust/demo/recovery_test.py rust/target/a/debug/rules rust/target/b/debug/rules
```

插件 TypeScript 的依赖锁引用 `../artifacts/pi-coffee-harness-0.3.5.tgz`。本分支不附带该外部归档。复核插件前需有与依赖锁一致的归档，避免把安装前置缺失当作测试结果。

## 工单与证据边界

| 工单 | 已观察到的行为 | 待验部分 |
| --- | --- | --- |
| [01 派工与回执](src/assignment-goal.ts) | 新包在真实 Host 与受控 Pi 中保留 SHA、只审代码、禁测和禁上线，实际适配器只收件一次。未确认时不再报告开始。 | N02 真实委托待验，安装方仍需保证包目录可信且不可变。 |
| [02 进度卡](.scratch/mishu-rust-core/coffee-r2.patch) | 按主秘书和成员绑定先过滤，再取最近 50 条。可展开原生 Pi 回信。 | 写入中可能暂时无记录或返回 409，提交后需重开。缺完整时间线与 Codex 原生证据。 |
| [03 中途追问与回报](.scratch/mishu-rust-core/coffee-r2.patch) | 受控 Edge 里闲聊后问“海港进展如何了？”，原秘书与进度卡显示同一合成报告，目标没有再次启动。 | 真实在途工作、可单独打开的报告文件、自动完成交付待验。“海港审查结果如何？”未读取到目标记录。 |
| [04 新旧入口](.scratch/mishu-rust-core/coffee-r2.patch) | 旧 Host 配新版 Web 可用 /setup-mishu，匹配版先确定秘书。取消及其他冲突有对照。 | 多窗口、全权限、名单与记忆的组合仍需实测。 |
| [05 Rust 单查](rust/src/lib.rs) | 独立消费方对原句、完整标题与 ID 定位，歧义和撤权不读错，缺口仅建议一次补问。 | 仅覆盖已测语料，真实 Coffee 仍用原入口。 |
| [06 两版替换](rust/demo/update_test.py) | 两份不同 Rust 二进制在相同合成调用方 A→B→A，错包、异常与重放不扩大权限。 | 真实 Coffee 固定 Host 更新、生产信任来源、并发和落盘恢复未验。 |
| [07 前台与队列](rust/src/adapter.rs) | 两种引擎的独立适配器保留原文和对象，执行或投影前改文、换绑和撤权拒绝。 | 重放状态在合成调用方内存。尚无跨进程还原和真实双引擎调用 Rust 的证据。 |
| [08 换脑连续性](rust/src/continuity.rs) | 只读交接保留目标、限制、纠正、有效监督与尝试计数，失效或重复输入不交接。 | 真实新引擎应用交接未验。输入必须由可信端先净化。 |
| [09 全局复盘](rust/src/survey.rs) | 混合名单排除未选项，多项缺口待批准。合成调用方交错追加补报并原子预留同一回执。 | 真实收件数、持久原子去重与外部通道仍待核实。 |
| [10 任务记忆](rust/src/task_memory.rs) | 专机独立文件验证保留和删除，撤权或旧代次报告被抑制。 | 尚未验证真实 Host 两端的全路径撤权。 |
| [11 表达偏好](rust/src/expression.rs) | 后续答复采用纠正，临时偏好只用一轮，不触发无关任务查询。 | 受限语料。无效称呼时回退整个样式，真实换脑后注入未验。 |
| [12 原任务推进](rust/src/dispatch.rs) | 同一限制原文进入原任务，单轮先告知并监督，重复与未知回执不再投。 | 合成执行与计数，实际派发和持久回执由 Host 负责。 |
| [13 监督和停顿](rust/src/watch.rs) | 同次等待只报一次，期限只影响其所辖约定，未达目标继续，达标依赖已核证据。 | 真实事件的完整性、事实判定及持久化仍依赖 Host。 |
| [14 授权解阻](rust/src/intervention.rs) | 合成目标仅收到一次带限制的处理指令。原生审批不代答，同因再次停下或回执不明交还用户。 | 要由 Host 在投递前核对身份与已用次数。 |
| [15 微信配置入口](rust/src/wechat_setup.rs) | Rust 三入口只给打开面板意向。原 Coffee 三入口和模拟配对另有浏览器回归。 | 两组结果独立，未证明页面已调用 Rust 意图或完成本人真机绑定。 |
| [16 微信窗口](rust/src/wechat.rs) | 本人直接询问开启，活跃期本人消息重计。整小时有效，超时仅保留符合权限的秘书报告。 | 模拟时钟和内存重建，不代表已接管真实 iLink。 |
| [17 微信单查](rust/src/wechat_inquiry.rs) | 原问题和任务、授权代次绑定，合成通道对改文、换绑、重加及回执不明拒绝重复动作。 | 真实出站与手机持续对话另验。 |
| [18 微信迟答](rust/src/wechat_reply.rs) | 同窗口两轮复盘回复交错不串问，过期、错配、重放和移出不误投。 | 仍需实际端到端配对、恢复与实收。 |
| [19 跨任务汇报](rust/src/wechat_watch.rs) | 问 A 不改变 B。合成场景核对 B 应报、超时、撤权、目标错配和未知回执。 | S26b 需要本人手机在没有新增入站时真正收到 B 的报告。 |

## 专机记录

| 范围 | 结果 |
| --- | --- |
| 插件 | Windows 类型检查、260/260 测试和打包预检通过。Linux Rust 最终 78/78、release 构建和格式检查通过。开发版插件最终提交为 `d964d97`，TypeScript 核验后仅变动 Rust 文件。 |
| Coffee 专项 | `0b4b759` 上 Edge 5/5。Windows 另一组 46 通过、2 失败、1 跳过，两条失败涉及系统用户标识与租约目录检查，Linux 对照 2 条通过。 |
| Coffee 进度卡 | 修复无效记录挤占有效收据的问题。写入时序测试保留原权限保护，写入完成后可读回同一收据。`5d7e8f1` 上 assignment HTTP 25/25、类型检查通过。 |
| Coffee 全仓 | Windows `0b4b759` 默认检查失败。1,638 通过、1,066 失败、274 跳过。默认排除 MISHU，未做同环境全仓基线，不能统一归因。最终专项后未重跑全仓。 |

本分支仅供代码与规格验收。真实账号、真实微信实收、正式发布和生产激活均不在本次提交范围。
