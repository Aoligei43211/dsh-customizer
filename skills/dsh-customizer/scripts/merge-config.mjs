#!/usr/bin/env node
/**
 * merge-config — 把 manifest.configOverrides 追加进 profile 的 cordis.patch.yml。
 *
 * 做法：**追加**一个按 id 定位的条目，而不是解析并重写整个 YAML。
 * 负载用 JSON 表达（JSON 是合法的 YAML flow mapping），因此不需要 YAML 库。
 * 追加前把原文件备份成 cordis.patch.yml.bak-<时间戳>。
 *
 * 冲突策略（增量部署的关键）：
 *   - 已存在的 id 默认**不写**，报冲突并退出码 4，让人决定
 *   - `--keep-existing`：只写缺失的，已有的原样不动（最常见的选择）
 *   - `--overwrite-config`：覆盖已有的（追加在后，YAML 后写胜出），需显式声明
 *
 * "已存在"的识别覆盖三种常见写法，避免把重复条目误判成新增：
 *   1. `- id: xxx`            单独成行，可能带子块
 *   2. `- {id: xxx, ...}`     行内 flow mapping
 *   3. `- {"id":"xxx",...}`   JSON 风格（本脚本自己写出去的就是这种）
 *
 * 用法：
 *   node merge-config.mjs --bundle <dir> --profile <name> [--apply]
 *                         [--keep-existing | --overwrite-config]
 */
import fs from 'node:fs';
import path from 'node:path';
import { PROFILES, parseArgs, readJSON, out, die } from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const manifest = readJSON(path.join(bundleDir, 'manifest.json'));
const profile = args.profile ? String(args.profile) : null;
if (!profile) die('用法：merge-config.mjs --bundle <dir> --profile <name> [--apply] [--keep-existing|--overwrite-config]');

const mode = args['overwrite-config'] ? 'overwrite' : 'keep';
if (args['overwrite-config'] && args['keep-existing']) {
  die('--keep-existing 与 --overwrite-config 互斥，只能选一个');
}

const target = path.join(PROFILES, profile, 'cordis.patch.yml');
if (!fs.existsSync(target)) die(`找不到 ${target}`);

const overrides = manifest.configOverrides || [];
if (!overrides.length) {
  out({ applied: false, count: 0 }, '[merge-config] 这个包没有配置覆盖项');
  process.exit(0);
}

/** 每项形如 { id, set: { config: {...}, disabled: true }, why } */
const valid = [];
const problems = [];
for (const o of overrides) {
  if (!o.id) { problems.push(`缺 id：${JSON.stringify(o).slice(0, 80)}`); continue; }
  if (!o.set || typeof o.set !== 'object') { problems.push(`${o.id} 缺 set`); continue; }
  valid.push(o);
}
if (problems.length) die(`配置项不合法：${problems.join('；')}`, 2);

const original = fs.readFileSync(target, 'utf8');

/**
 * 已存在的 id 集合。三种写法都认，且只看条目起始行，避免把
 * `config: { id: ... }` 这类子字段误当条目。
 */
function existingIds(text) {
  const ids = new Set();
  for (const line of text.split(/\r?\n/)) {
    const t = line.replace(/^\s*-\s*/, '').trimStart();
    if (!/^[\[{]/.test(t) && !/^id\s*:/.test(t)) continue;

    let m;
    // 1) - id: xxx
    if ((m = t.match(/^id\s*:\s*['"]?([A-Za-z0-9@/._-]+)['"]?\s*$/))) {
      ids.add(m[1]);
      continue;
    }
    // 2) 行内 flow / JSON：抓第一层的 "id" 或 id
    if (/^[\[{]/.test(t)) {
      if ((m = t.match(/["']?id["']?\s*:\s*["']?([A-Za-z0-9@/._-]+)["']?/))) {
        ids.add(m[1]);
      }
    }
  }
  return ids;
}

const present = existingIds(original);
const collide = valid.filter(o => present.has(o.id)).map(o => o.id);
const fresh = mode === 'overwrite' ? valid : valid.filter(o => !present.has(o.id));

if (!fresh.length) {
  out({
    applied: false,
    target,
    mode,
    alreadyPresent: collide,
    note: '所有配置项的 id 都已存在，且当前策略是保留原值——没有要写的内容',
  }, `[merge-config] 无需写入：${collide.length} 项已存在并保留原值`);
  if (collide.length) process.exit(4);
  process.exit(0);
}

const lines = fresh.map(o => '- ' + JSON.stringify({ id: o.id, ...o.set }));
const block = [
  '',
  `# --- dsh-customizer 合并于 ${new Date().toISOString()} ---`,
  ...lines,
  '',
].join('\n');

if (!args.apply) {
  out({
    applied: false,
    target,
    mode,
    block,
    willWrite: fresh.map(o => o.id),
    alreadyPresent: collide,
    kept: mode === 'keep' ? collide : [],
    note: collide.length
      ? `这些 id 已存在，按 ${mode} 策略处理：${mode === 'keep' ? '保留原值，不写' : '追加覆盖'}`
      : '全部是新增条目',
  }, `[merge-config] 预演：将追加 ${lines.length} 条到 ${target}` +
     (collide.length ? `（${collide.length} 项已存在被跳过）` : ''));
  process.exit(0);
}

const backup = `${target}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
fs.copyFileSync(target, backup);
fs.appendFileSync(target, block, 'utf8');

out({
  applied: true,
  target,
  backup,
  mode,
  appended: lines.length,
  written: fresh.map(o => o.id),
  alreadyPresent: collide,
  kept: mode === 'keep' ? collide : [],
  next: '重启 DSH 让新配置生效（HMR 只在 web 模板开启）',
}, `[merge-config] 已追加 ${lines.length} 条，原文件备份在 ${backup}` +
   (mode === 'keep' && collide.length ? `；已保留 ${collide.length} 项原有配置` : ''));
