# 包契约（dsh-bundle/v1）

一个合法的包 = **七个文件**。少一个就不算合法包，agent 应当拒绝执行并说明缺什么。

| 文件                  | 回答的问题        | 必填  |
| ------------------- | ------------ | --- |
| `bundle.json`       | 怎么认这个包       | 是   |
| `manifest.json`     | 应该是什么状态      | 是   |
| `plugins.lock.json` | 装哪个版本 / 炸了退哪 | 是   |
| `procedure.md`      | 怎么做、做到什么算完   | 是   |
| `verify.md`         | 凭什么算成了       | 是   |
| `failure-notes.md`  | 踩过什么坑        | 是   |
| `redaction.json`    | 洗过没有         | 是   |
| `export/`           | 过程要不要给       | 否   |

## 交付形态

**默认交付一个 zip**，不要发文件夹。用户要转发、要传群、要扔网盘，散文件最容易被漏掉一个。

- 用 `scripts/dsh-pack.mjs` 打，不要用系统自带压缩工具——后者可能写出 GBK 文件名，换语言环境就乱码
- 压缩包是**扁平结构**：七个文件直接在根目录，没有外层文件夹
- 打包后把 zip 的 sha256 记进 `bundle.json.checksum`，接收方解压前可校验
- 想查文件内容的用户解压即可，不必额外提供散文件

## 硬性约束

1. **`manifest.spec` 与 `lock.version` 分离。**
   manifest 表达意图（可以变），lock 表达事实（是回滚锚点）。冲突时以 lock 为准。
2. **每个包必须有 `tier`**：`core` / `ui` / `optional`。
   没有分档就无法分批回退，失败时只能整包作废。
3. **`lock.version` 必须精确**，不许写 range 或 `latest`。
4. **`manifest.notIncluded` 必须显式声明**不包含什么（凭据、沙箱策略、会话、布局）。
5. **`bundle.json.target` 必须写清 `dsh` / `os` / `arch`。**
6. **不允许出现导出方的绝对路径**（见 `path-convention.md`）。

## 校验方式

`preflight.mjs` 一条命令跑完前五条，任何一条不过就非零退出：

```
1. 七个文件都在                        → 缺一个直接 die，不往下走
2. 三个 JSON 能解析（缺失 vs 损坏分开报）
3. manifest.bundles[].tier 合法         → 非法值列出包名与取值
4. lock 与 manifest 一一对应            → 列出只在一边出现的名字
5. target.os / arch 与本机一致          → windows/win32、x64/x86_64 都认
6. target.dsh 与本机版本比对
7. 每个包的 engines.dsh 判定
```

第 7 条默认只警告（宿主不强制），`--strict` 才阻断。

## 交付前另跑一条

```
node scripts/redact-scan.mjs --bundle <目录>
```

扫绝对路径、密钥特征串，并检查带 `export/` 时 `redaction.json` 有没有审阅人。命中即非零退出。

任何一项不过，**不要"先装了再说"**——报告哪一项不过，停下来。
