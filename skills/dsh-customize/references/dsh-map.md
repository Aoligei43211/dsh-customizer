# DSH 速查

## 路径

| 位置 | 路径 |
|---|---|
| 用户数据根 | `~/.dsh`（`DSH_HOME` 可覆盖） |
| profile | `~/.dsh/profiles/<name>/` |
| 日志 | `~/.dsh/logs/desktop-next-YYYY-MM-DD.0.jsonl` |
| 技能库 | `~/.agents/skills/<name>/SKILL.md` |

## profile 里有什么

| 文件 | 作用 |
|---|---|
| `package.json` | `dependencies` 是装的包；`dsh.profile.bundles` 是挂载顺序 |
| `cordis.patch.yml` | 本地覆盖——**改这个**，不要改 `cordis.yml` |
| `cordis.yml` | 空的入口列表，不要动 |
| `compatibility.json` | 版本豁免记录（`allow-version` 写这里） |
| `pnpm-lock.yaml` | 依赖锁 |

## 三种命令入口

| 目的 | 命令 |
|---|---|
| 装 / 卸 / 查插件 | `dsh plugin --profile <name> add\|remove <pkg>` |
| 启动某个 profile | `dsh --profile <name>` |
| 从模板建 profile | `dsh --profile <name> --from-default-profile web` |

管理插件还有 agent 工具 `plugin_manager`：**只在创造模式启用**，每次调用需要 `danger-full-access` 或当次批准。

## 四个坑

1. `desktop` 是 Electron 保留 profile，由应用持有，不暴露给 CLI 的 profile 查找。要动它，先完全退出桌面端。
2. 改配置要重启才生效（HMR 只在 web 模板开启）。
3. 桌面版可能没有 `dsh` 命令（不在 PATH 上）。脚本一律要能降级成「输出命令，让 agent 用自己的 shell 跑」。
4. bundle 加载失败会被**跳过并继续启动**，只在启动时打印一次。不主动记录就会出现「能开机、少一半功能、没人发现」。
