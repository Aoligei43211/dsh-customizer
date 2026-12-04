# dsh-customizer

Ship a DeepSeek Harness setup from one machine to another — packaged as an agent skill.

`dsh-customizer` installs one skill, `/dsh-customizer`, that teaches the agent four routes:
pack a working DSH into a portable bundle, deploy someone else's bundle, **add to a DSH you are
already using without disturbing what works**, or design a new one from scratch.

## Install

Three ways in. Pick one:

```bash
# from a local checkout
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-customizer

# straight from GitHub (needs git and network)
dsh plugin --profile <profile> add github:Aoligei43211/dsh-customizer

# from the plugin index, in the UI: 插件 → 发现 → 添加索引源
# https://raw.githubusercontent.com/Aoligei43211/dsh-customizer/main/market/index.json
```

Not on npm yet; `dsh plugin --profile <profile> add dsh-customizer` becomes valid the day it is.

Restart DSH. The skill lands in `~/.agents/skills/dsh-customizer`, which DSH already scans.
Invoke it with `/dsh-customizer`, or just describe the task and let it route.

## Four routes, two questions

The skill asks **do you have a bundle?** and, if you do, **deploy the whole thing or just add to it?**

| Route | Use when | Produces |
| --- | --- | --- |
| [pack](skills/dsh-customizer/pack.md) | you want to hand your setup to someone | a bundle: manifest, lock, procedure, verify, failure notes, redaction |
| [deploy](skills/dsh-customizer/deploy.md) | someone handed you a bundle, or you are configuring a machine from nothing | a working profile plus a human-readable receipt |
| [extend](skills/dsh-customizer/extend.md) | **you have a DSH in use and only want new features** | a copy of your profile with the additions, everything you had still there |
| [design](skills/dsh-customizer/design.md) | you are starting from nothing | a chosen plan, after requirement work |

`deploy` is the execution core: preflight → isolate → install in tiers → verify → receipt.
`extend` reuses its preflight and version policy, but **copies your current profile instead of
starting empty**, installs only what is missing, refuses to overwrite existing config by default,
and adds a fifth verification check: that every plugin you had is still there.
`pack` and `design` reuse the core instead of writing their own install loop.

Add-only is deliberately mechanical, not a promise. `isolate.mjs --from` copies the profile and
hash-checks the copy; `install.mjs --add-only` skips anything already declared and reports what it
preserved; `merge-config.mjs` recognises an existing config entry in three YAML spellings and keeps
the original value; `verify.mjs` compares against the baseline it recorded and fails loudly if a
plugin that used to be there is gone.

## The bundle format

A valid bundle is seven files. Each answers one question.

| File | Question |
| --- | --- |
| `bundle.json` | what is this package, and what DSH does it target |
| `manifest.json` | what should the profile look like (with `tier` and `notIncluded`) |
| `plugins.lock.json` | which exact versions, and where to roll back to |
| `procedure.md` | how to install it, step by step, with completion criteria |
| `verify.md` | what counts as success — objective evidence only |
| `failure-notes.md` | what went wrong before, and how it was fixed |
| `redaction.json` | what was removed before handing it over |

## Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `skillsDir` | `$DSH_AGENTS_HOME` or `~/.agents` | base directory; the skill goes to `<skillsDir>/skills/dsh-customizer` |
| `installSkill` | `true` | set `false` to mount the plugin without writing any file |

## What the plugin does not do

No tool registration, no UI, no network request, no profile mutation. The only side effect is
writing the skill files once per version, stamped with `.bundled-version`. The copy is written
by hand rather than with `fs.cpSync`, which fail-fasts the process on some repackaged Node
runtimes instead of throwing.

## Uninstall

```bash
dsh plugin --profile <profile> remove dsh-customizer
```

The skill stays on disk — `~/.agents/skills/dsh-customizer` is left in place on purpose so you
can read, edit or diff it. Delete that directory yourself if you want it gone.

## Compatibility

- DSH `>=0.1.5-rc.2 <0.3.0-0`
- Node `>=22`
- Windows, macOS, Linux — the bundled scripts use Node built-ins only and degrade to printing
  commands when the `dsh` CLI is not on `PATH`

## License

MIT

---

# 中文版

把一台机器上的 DeepSeek Harness 配置，搬到另一台机器 —— 以 agent skill 的形式分发。

`dsh-customizer` 只装一个技能 `/dsh-customizer`，教会 agent 四条路线：把能用的 DSH 打包成可交付的
配置包、部署别人发来的包、**给正在用的 DSH 加功能而不动现有的**、或者从零设计一套。

## 安装

这个包还没发布到 npm，所以按来源安装，不要用裸包名：

```bash
# 从本地目录
dsh plugin --profile <profile> add link:/绝对路径/dsh-customizer

# 或者直接从 GitHub（需要 git 和网络）
dsh plugin --profile <profile> add github:Aoligei43211/dsh-customizer
```

发布到 npm 之后，`dsh plugin --profile <profile> add dsh-customizer` 也可用。

重启 DSH。技能会落在 `~/.agents/skills/dsh-customizer`，这个目录 DSH 本来就会扫描。
用 `/dsh-customizer` 调用，或者直接描述任务让它自己路由。

## 四条路线，两个问题

技能先问**你手上有没有一个包？**；有包的话再问**整套部署还是只加新的？**

| 路线 | 什么时候用 | 产出 |
| --- | --- | --- |
| [pack](skills/dsh-customizer/pack.md) | 想把本机配置交给别人 | 配置包：清单、锁、步骤、验收、避坑、脱敏记录 |
| [deploy](skills/dsh-customizer/deploy.md) | 别人给了你一个包，或给一台空机器配环境 | 可用的 profile，外加一份人话回执 |
| [extend](skills/dsh-customizer/extend.md) | **已经有一套在用的 DSH，只想加几个功能** | 现有 profile 的一份副本加新增内容，原有的东西都在 |
| [design](skills/dsh-customizer/design.md) | 从零开始 | 一份选定方案，经过需求挖掘与复述确认 |

`deploy` 是执行内核：预检 → 隔离 → 分批安装 → 验收 → 回执。
`extend` 复用它的预检与版本策略，但**复制现有 profile 而不是从空开始**、只装缺的、
默认拒绝覆盖已有配置，并多查一项：原有插件一个都不能少。
`pack` 和 `design` 复用内核，不另写一套安装流程。

"只加不改"是靠机制保证的，不是靠嘴上承诺：`isolate.mjs --from` 复制 profile 并校验哈希；
`install.mjs --add-only` 跳过已声明的一切并报告保留了哪些；`merge-config.mjs` 能识别三种 YAML
写法下的已有配置项并保留原值；`verify.mjs` 拿基线和现状比对，原有插件一旦缺失就报 fail。

## 配置包格式

一个合法的包是七个文件，每个回答一个问题。

| 文件 | 回答 |
| --- | --- |
| `bundle.json` | 这是什么包，面向哪个 DSH 版本 |
| `manifest.json` | profile 应该长什么样（含 `tier` 与 `notIncluded`） |
| `plugins.lock.json` | 装哪个精确版本，炸了退回哪 |
| `procedure.md` | 怎么装，每一步的完成标准 |
| `verify.md` | 凭什么算成功 —— 只认客观证据 |
| `failure-notes.md` | 以前踩过什么坑，怎么解决的 |
| `redaction.json` | 交出去之前删掉了什么 |

## 配置项

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `skillsDir` | `$DSH_AGENTS_HOME` 或 `~/.agents` | 根目录；技能落在 `<skillsDir>/skills/dsh-customizer` |
| `installSkill` | `true` | 设为 `false` 只挂载插件、不写任何文件 |

## 插件不做什么

不注册工具、不开界面、不联网、不改 profile。唯一副作用是按版本写一次技能文件，并留下
`.bundled-version` 标记。复制用手写的递归实现，不用 `fs.cpSync` —— 后者在某些重打包的 Node
运行时上会直接让进程 fail-fast，而不是抛异常。

## 卸载

```bash
dsh plugin --profile <profile> remove dsh-customizer
```

技能会留在磁盘上 —— `~/.agents/skills/dsh-customizer` 是刻意不删的，方便你读、改、diff。
想清理就自己删掉那个目录。

## 兼容性

- DSH `>=0.1.5-rc.2 <0.3.0-0`
- Node `>=22`
- Windows / macOS / Linux —— 内置脚本只用 Node 原生模块，`dsh` 命令不在 `PATH` 上时降级为输出命令

## 许可

MIT
