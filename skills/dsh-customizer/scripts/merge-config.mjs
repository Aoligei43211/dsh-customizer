#!/usr/bin/env node
/**
 * merge-config — 把 manifest.configOverrides 追加进 profile 的 cordis.patch.yml。
 *
 * 做法：**追加**一个按 id 定位的条目，而不是解析并重写整个 YAML。
 * 负载用 JSON 表达（JSON 是合法的 YAML flow mapping），因此不需要 YAML 库。
 * 追加前把原文件备份成 cordis.patch.yml.bak-<时间戳>。
 *
 * 用法：
 *   node merge-config.mjs --bundle <dir> --profile <name> [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import { PROFILES, parseArgs, readJSON, out, die } from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const manifest = readJSON(path.join(bundleDir, 'manifest.json'));
const profile = args.profile ? String(args.profile) : null;
if (!profile) die('用法：merge-config.mjs --bundle <dir> --profile <name> [--apply]');

const target = path.join(PROFILES, profile, 'cordis.patch.yml');
if (!fs.existsSync(target)) die(`找不到 ${target}`);

const overrides = manifest.configOverrides || [];
if (!overrides.length) {
  out({ applied: false, count: 0 }, '[merge-config] 这个包没有配置覆盖项');
  process.exit(0);
}

/** 每项形如 { id, set: { config: {...}, disabled: true }, why } */
const lines = [];
const problems = [];
for (const o of overrides) {
  if (!o.id) { problems.push(`缺 id：${JSON.stringify(o).slice(0, 80)}`); continue; }
  if (!o.set || typeof o.set !== 'object') { problems.push(`${o.id} 缺 set`); continue; }
  lines.push('- ' + JSON.stringify({ id: o.id, ...o.set }));
}
if (problems.length) die(`配置项不合法：${problems.join('；')}`, 2);

const block = [
  '',
  `# --- dsh-customizer 合并于 ${new Date().toISOString()} ---`,
  ...lines,
  '',
].join('\n');

const original = fs.readFileSync(target, 'utf8');
const already = overrides
  .filter(o => new RegExp(`^-\\s*id:\\s*['"]?${o.id}['"]?\\s*$`, 'm').test(original))
  .map(o => o.id);

if (!args.apply) {
  out({
    applied: false,
    target,
    block,
    alreadyPresent: already,
    note: already.length ? `这些 id 在文件里已存在，追加会覆盖它们（YAML 后写胜出）` : '全部是新增条目',
  }, `[merge-config] 预演：将追加 ${lines.length} 条到 ${target}`);
  process.exit(0);
}

const backup = `${target}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
fs.copyFileSync(target, backup);
fs.appendFileSync(target, block, 'utf8');

out({
  applied: true,
  target,
  backup,
  appended: lines.length,
  alreadyPresent: already,
  next: '重启 DSH 让新配置生效（HMR 只在 web 模板开启）',
}, `[merge-config] 已追加 ${lines.length} 条，原文件备份在 ${backup}`);
