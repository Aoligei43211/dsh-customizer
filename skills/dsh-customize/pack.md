# 打包

目标：产出一个别人**装得上、用得了**的包，不是一份「我当时装了这些」的清单。

## 为什么不能直接问用户

用户不记得自己装了什么，也说不清为什么留下某几个。顺序必须是：**先扫 → 再勾 → 最后问为什么**。

## Phase 1 扫描

读 `~/.dsh/profiles/<name>/` 下四个位置：

- `package.json` → `dependencies` + `dsh.profile.bundles`
- `cordis.patch.yml` → 本地覆盖
- `compatibility.json` → 版本豁免（可能不存在）
- 与 `data/baseline.json` 相减 → 得到 delta

**完成标准**
- [ ] 包清单：名称 + 版本 + 来源（npm / github / file）
- [ ] 配置覆盖项清单
- [ ] delta 与全量清单分开存放

## Phase 2 一次性问完（四问）

扫描后把问题**一次问完**——一次 `ask_user_question` 调用传全部四个问题。
用户通常有别的事，分轮追问很烦人。协议见 `references/elicitation.md`。

| # | 问题 | 说明 |
|---|---|---|
| 1 | 已安装但**禁用**的插件（列出名字），要不要带上？ | 已启用的默认带，不必逐个问 |
| 2 | 配置覆盖（`cordis.patch.yml` 里的改动）带不带？ | 全带 / 只带模型与主题 / 不带 |
| 3 | 避坑：有「装了又禁用 / 装了好几次 / 装重了」的吗？ | 产出 `failure-notes.md` |
| 4 | **要不要先把清单列到对话里，你确认后再正式打包？** | 固定最后一问，默认「要」 |

**完成标准**
- [ ] 四问一次问完，没有分轮
- [ ] 禁用项有明确结论
- [ ] 选了「要」时，清单已经列出来并得到确认
- [ ] 拿不准的按「默认带上」处理，并在 `failure-notes.md` 标为可选

## Phase 3 确认清单

用户选了「先列清单」时，在对话里给出将要打包的内容：

- 包名 + 版本 + 来源 + 档位
- 包含哪些配置覆盖
- 明确排除的项及原因

等用户回「对」再进入 Phase 4。没确认就打包，是最贵的返工。

**完成标准**
- [ ] 清单包含包、配置、排除项三部分
- [ ] 用户明确确认过

## Phase 4 生成包

按 `references/package-contract.md` 生成七个文件。硬要求：

- 每个包标 `tier`（core / ui / optional）
- 外部路径一律 `mode: prompt-recipient`
- lock 的 `version` 精确，不许 range

**完成标准**
- [ ] 七个文件齐全且 JSON 可解析
- [ ] 无绝对路径泄漏

## Phase 5 脱敏

- 凭据、内网地址、个人目录不出包
- 带会话导出时逐条审阅：删无关私人对话，**保留决策依据**
- 结果写进 `redaction.json`

```bash
node scripts/redact-scan.mjs --bundle <包目录>   # 命中即非零退出，先修再发
```

它会扫绝对路径、密钥特征串，并检查带 `export/` 时 `redaction.json` 有没有 `reviewedBy` / `reviewedAt`。

**完成标准**
- [ ] `redaction.json` 有 `reviewedBy` 和 `reviewedAt`
- [ ] 全包搜不到 `C:\Users\` 与 `/home/`
- [ ] 全包搜不到形似密钥的串

## Phase 6 自测与打包

把包当成别人的包，走一遍 `deploy.md`。跑不通就不要发。

自测通过后打包：

```bash
node scripts/dsh-pack.mjs --from <bundle目录> --out <bundle目录>.zip
```

产物是一个扁平结构的 zip（七个文件在根目录，没有外层文件夹），对方解压即可。
不要用系统自带压缩工具手工打包——它可能写出 GBK 文件名，换语言环境就乱码。
脚本固定 UTF-8 文件名，Windows / macOS / Linux 通用。

**完成标准**
- [ ] 在干净 profile 上装成功
- [ ] 四项验收全过
- [ ] zip 已生成，解压后七个文件在根目录
- [ ] `bundle.json` 的 `checksum` 已填 zip 的 sha256
