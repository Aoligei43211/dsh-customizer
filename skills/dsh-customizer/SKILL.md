---
name: dsh-customizer
description: "定制、打包、部署 DSH（DeepSeek Harness）配置：导出本机插件组合、安装别人发来的配置包、从零设计一套（agent harness skill plugin deployment packaging workflow custom profile）。用户说「打包我的配置」「装这个包」「复刻我的 DSH」「定制一个 DSH」时使用。"
whenToUse: "任务涉及 DSH 配置的跨机器流转（打包 / 部署）或从零定制。只是问某个插件怎么用、或调试单个插件时不要用本 skill。"
metadata:
  author: EvilkhanJohn
  version: "0.1.0"
---

# DSH 定制

把一台机器的 DSH 定制变成另一台能用的东西；或反过来，从零做一个。

## 路由

只问一句：**你手上有没有一个包？**

| 情况 | 读 |
|---|---|
| 有包，要装 | `deploy.md` |
| 没包，想把自己的带走 | `pack.md` |
| 没包，想从零做 | `design.md` |
| 说不清 | 就问那一句，别猜 |

## 三条流程的关系

`deploy.md` 是执行内核（预检 → 隔离 → 安装 → 验收 → 回执）。
`pack.md` 和 `design.md` 在它前面加需求挖掘，末尾复用它的 Phase 2–5。
**不要在 pack / design 里另写一套安装流程。**

## 共享层

| 文件 | 用途 |
|---|---|
| `references/dsh-map.md` | 路径、命令、日志位置 |
| `references/package-contract.md` | 什么样的包算合法包 |
| `references/version-policy.md` | 版本不一致怎么处置 |
| `references/path-convention.md` | 三类路径规则 |
| `references/elicitation.md` | 轮询式需求收集（打包与设计共用） |
| `references/failure-kb.json` | 故障库：症状 → 判定 → 处置 |
| `scripts/*.mjs` | 预检 / 隔离 / 安装 / 验收 / 回滚 / 版本列表 / 合并配置 / 脱敏扫描 / 打包 |
| `data/plugins.json` | 已验证插件清单 |
| `data/baseline.json` | 默认 profile 基线 |

本目录内所有相对路径，以 `SKILL.md` 所在目录为根。

## 硬约束

1. 凭据、沙箱模式、审批策略不进包，也不跨机迁移。
2. 不覆盖现有 profile，一律新建 `clone-*`。
3. 每次跳过必须写 `reason`。
4. 包里的 `procedure.md` 优先于本 skill 的流程；冲突时按包走，并把偏离写进回执。
5. **需求收集一次问完**：用一次 `ask_user_question` 把问题全问完，选项里写清代价；最后一问固定是「先列清单给你确认再打包」。规则见 `references/elicitation.md`。

## 停手问人

- 跨大版本（0.1.x ↔ 0.2.x）
- 需要版本豁免（可能崩溃或丢数据）
- 要覆盖而非新建 profile
- 用户需求前后矛盾
