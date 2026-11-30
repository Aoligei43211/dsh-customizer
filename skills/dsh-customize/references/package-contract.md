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

```
1. 七个文件存在且 JSON 可解析
2. manifest.bundles[].tier 齐全且取值合法
3. lock 条目与 manifest 条目一一对应
4. 全包搜索 C:\Users\ 与 /home/，命中即拒绝
5. bundle.json.target.dsh 与本机比对，按 version-policy 处置
```

任何一项不过，**不要"先装了再说"**——报告哪一项不过，停下来。
