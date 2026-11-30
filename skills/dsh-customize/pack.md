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

## Phase 2 摆清单让用户勾

每行四列：**包名 / 版本 / 一句话用途 / 建议**。不要开放式问「你想打包什么」。

**完成标准**
- [ ] 每一项都有明确取舍（留 / 不留 / 待定）
- [ ] 「不留」的写了原因（进 `failure-notes.md`，别人最需要这段）

## Phase 3 五个问题

1. 哪个装了又禁用了？为什么？
2. 哪个装了好几次才成功？
3. 改过哪些默认参数？改成什么、为什么？
4. 有没有为同一功能装过多个、最后只留一个？
5. 重装一次，你会跳过哪一步？

**完成标准**
- [ ] 五问都有答案，或用户明确说「没有」
- [ ] 答案写进 `failure-notes.md` 的「本包特有坑」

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

**完成标准**
- [ ] `redaction.json` 有 `reviewedBy` 和 `reviewedAt`
- [ ] 全包搜不到 `C:\Users\` 与 `/home/`
- [ ] 全包搜不到形似密钥的串

## Phase 6 自测

把包当成别人的包，走一遍 `deploy.md`。跑不通就不要发。

**完成标准**
- [ ] 在干净 profile 上装成功
- [ ] 四项验收全过
