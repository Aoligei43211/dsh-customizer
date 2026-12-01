---
name: dsh-customizer
description: "定制、打包、部署 DSH（DeepSeek Harness）配置：导出本机插件组合、安装别人发来的配置包、在自己的 DSH 上只新增功能而不动原有配置、从零设计一套（agent harness skill plugin deployment packaging workflow custom profile incremental add-only）。用户说「打包我的配置」「装这个包」「复刻我的 DSH」「定制一个 DSH」「只加个功能」「别动我现在的」时使用。"
whenToUse: "任务涉及 DSH 配置的跨机器流转（打包 / 部署 / 增量安装）或从零定制。只是问某个插件怎么用、或调试单个插件时不要用本 skill。"
metadata:
  author: EvilkhanJohn
  version: "0.2.0"
---

# DSH 定制

把一台机器的 DSH 定制变成另一台能用的东西；或反过来，从零做一个；
或者在**不破坏现有环境**的前提下，给一个已经在用的 DSH 加东西。

## 路由

**第一问永远是同一个：你手上有没有一个包？** 有包，再问一句**装的意图**——整套换掉，还是只加新的。

| 有包？ | 意图 | 读 |
|---|---|---|
| 有 | 整套部署 / 从零配好 / 给别人的机器装 | `deploy.md` |
| 有 | **只新增功能，现有的要留着** | `extend.md` |
| 没有 | 想把自己的带走 | `pack.md` |
| 没有 | 想从零做 | `design.md` |
| 说不清 | 就问那一句，别猜 | — |

**「有包 + 只加功能」是最容易判断错的一档。** 用户说「装这个插件」「加个功能」「别动我现在的」，
走 `extend.md`，不要走 `deploy.md`——整机部署会按包的清单重装一遍，把用户现在能用的东西换掉。

判定不了意图时，用一次二选一卡片问清（这是唯一允许拆成两轮的地方）：
整套部署 / 只新增；选"只新增"才继续问增量那一组问题。

## 四条流程的关系

`deploy.md` 是执行内核（预检 → 隔离 → 安装 → 验收 → 回执）。
`extend.md` 复用它的预检与版本策略，但把**隔离**换成"复制现状"、把**安装**换成"只装缺的"、
把**验收**加了第五查。差异点都在 `extend.md` 里写明，不要另写一套。
`pack.md` 和 `design.md` 在它前面加需求挖掘，末尾复用它的 Phase 2–5。
**不要在 pack / design / extend 里各写一套安装流程。**

## 共享层

| 文件 | 用途 |
|---|---|
| `references/dsh-map.md` | 路径、命令、日志位置 |
| `references/package-contract.md` | 什么样的包算合法包 |
| `references/version-policy.md` | 版本不一致怎么处置 |
| `references/path-convention.md` | 三类路径规则 |
| `references/elicitation.md` | 轮询式需求收集（打包 / 设计 / 增量共用，含两个"门"问题） |
| `references/failure-kb.json` | 故障库：症状 → 判定 → 处置 |
| `scripts/*.mjs` | 预检 / 隔离(可复制现状) / 安装(可只装缺的) / 验收(含原有功能校验) / 回滚 / 版本列表 / 合并配置(可保留原值) / 脱敏扫描 / 打包 |
| `data/plugins.json` | 已验证插件清单 |
| `data/baseline.json` | 默认 profile 基线 |

本目录内所有相对路径，以 `SKILL.md` 所在目录为根。

## 硬约束

1. 凭据、沙箱模式、审批策略不进包，也不跨机迁移。
2. 不覆盖现有 profile，一律新建 `clone-*`。
3. 每次跳过必须写 `reason`。
4. 包里的 `procedure.md` 优先于本 skill 的流程；冲突时按包走，并把偏离写进回执。
5. **需求收集一次问完**：用一次 `ask_user_question` 把问题全问完，选项里写清代价；最后一问固定是「先列清单给你确认再动手」（打包流程即「再正式打包」，增量流程即「再动你的环境」）。唯一的例外是决定走向的门问题，见 `references/elicitation.md`。
6. **「只加不改」是独立路径**：用户说「只新增」「别动我现在的」时走 `extend.md`。
   要点是复制现状再往上加（`isolate.mjs --from`）、只装缺的（`install.mjs --add-only`）、
   已有配置默认不覆盖（`merge-config.mjs --keep-existing`）、验收要查原有插件没少（`verify.mjs` 第 5 项）。
7. **动用户现有环境前必须先给清单**：新增什么、保留什么，确认后才动手。

## 停手问人

- 跨大版本（0.1.x ↔ 0.2.x）
- 需要版本豁免（可能崩溃或丢数据）
- 要覆盖而非新建 profile
- 用户需求前后矛盾
- **增量部署中要覆盖某个已存在的配置项**（必须逐项确认新旧值）
- **增量验收发现原有插件缺失**（不准继续，先回退）
