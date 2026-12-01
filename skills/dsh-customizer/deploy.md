# 部署

目标：装得上、看得见、用得了，且随时退得回去。

> **先确认走向。** 本流程按包里的清单**整套配一遍**。如果用户的机器上已经有一套能用的 DSH、
> 只想加几个功能，那要的是 `extend.md`——走本流程会按包的清单重装一遍，把用户现在能用的东西换掉。
> 判断不了就问一句「整套部署，还是只新增功能」，不要猜。

## Phase 0 接包

用户给什么就按什么处理：

| 形态 | 做法 |
|---|---|
| `.zip` | 解压到任意目录，七个文件应在**根目录**（没有外层文件夹）；若有外层文件夹，进去一层 |
| 目录 | 直接用 |
| 一堆散文件 | 直接用，核对七个是否齐 |

包里有 `checksum` 时先校验 zip 的 sha256 再解压。

**完成标准**
- [ ] 七个文件齐全且 JSON 能解析
- [ ] 缺哪个就说缺哪个，不要"先装了再说"

## Phase 1 预检

```bash
node scripts/preflight.mjs --bundle <包目录> [--profile <name> --runtime <本机版本>]
```

脚本会比对 `target.dsh`、拉取每个包的 `engines.dsh`、查磁盘与 registry，输出 `blocked[]` 和 `nextCommands[]`。判定规则见 `references/version-policy.md`。

**完成标准**
- [ ] 版本结论已落盘（`ok` / `blocked`）
- [ ] `blocked` 非空时**停止并报告**，不许带病往下走
- [ ] 网络 / 磁盘 / 权限三项有明确结果

## Phase 2 隔离

```bash
node scripts/isolate.mjs --name clone-<日期>-<包版本> --bundle <包目录>
```

记录原 `desktop` profile 的 `package.json`、`cordis.patch.yml` 哈希，作为「没动过」的证据。

**完成标准**
- [ ] 新 profile 名已确定且不与现有冲突
- [ ] `desktop` 两个文件的哈希已记录
- [ ] 回滚点写进 state

## Phase 3 分批安装

按 `tier` 依次：`core` → `ui` → `optional`。每批装完校验一次，失败只回退该批。

```bash
node scripts/install.mjs --bundle <包目录> --profile <name> --tier core --apply
```

单包失败的顺序：重试一次 → 降到 lock 版本 → 换 registry → 仍不行才跳过，并写 `reason`。

**完成标准**
- [ ] 三批都跑过
- [ ] 每个包有 `name@version` + `status` + `reason`
- [ ] 跳过的包与 state 一致

## Phase 4 配置

- 用 `merge-config.mjs` 合并，它按 id **追加**一条，不解析也不重写整个文件；写前自动备份
- `mode: prompt-recipient` 的项逐个问用户要值
- 不碰凭据、沙箱模式、审批策略

```bash
node scripts/merge-config.mjs --bundle <包目录> --profile <name>          # 预演，打印将要追加的块
node scripts/merge-config.mjs --bundle <包目录> --profile <name> --apply  # 追加并备份原文件
```

**完成标准**
- [ ] 每个 override 有值，或用户明确留空
- [ ] 不属于本包的配置项未被改动

## Phase 5 验收

```bash
node scripts/verify.mjs --bundle <包目录> --profile <name>
```

四项证据，缺一不算过：

| # | 查什么 | 判定 |
|---|---|---|
| 1 | 插件列表 | 应装的包都在且启用（脚本可查） |
| 2 | 界面入口 | 约定的面板/入口都在（人工看一眼） |
| 3 | 核心功能 | 抽一个实跑通过（人工跑） |
| 4 | 日志 | `~/.dsh/logs` 与 profile 下 `debug.log` 无 ERROR（脚本可查） |

**第 1 项和第 2 项必须分开查。** 包已安装 ≠ 界面已渲染；版本线不一致最典型的表现就是前者过、后者不过，且不报错。

## Phase 6 回执

```bash
node scripts/list-versions.mjs
```

生成 `install-report.md`，登记到 `~/.dsh/dsh-kit/versions.json`。

**回执必须是白话**，不是 JSON：

> 装了 4 个，3 个成功；`xxx` 因为需要 DSH ≥ 0.2.2 被跳过，不影响核心功能。验收 4 项过了 3 项，界面入口缺 1 个。要退回请说「回滚到 11 月 29 日那版」。

## 容错

判断权交给模型，**留痕义务写成格式**：任何跳过都要有 `reason`，任何偏离 lock 都要在回执里点名。不要为了「看起来成功」把失败项算作通过。

## 版本管理

**每一次变更都落在一个新建的 `clone-*` 里**，原 profile 原样保留。这样"回到过去"就等于"换一个启动目标"，
不需要删除任何东西。

```bash
node scripts/rollback.mjs                 # 看现有版本
node scripts/rollback.mjs --to <版本名>    # 切回某个版本（其余版本原样保留）
node scripts/rollback.mjs --archive <版本> --apply   # 收起来：移进 ~/.dsh/dsh-kit/trash/
node scripts/rollback.mjs --restore <归档路径> --apply  # 收错了？移回来
```

归档是**可逆**的：目录只是换了位置，随时能移回 `profiles/`。真正的清空由用户在文件管理器里完成。
回滚粒度是**整个 profile**；单插件的增减另开一次部署，各自有各自的回滚点。
