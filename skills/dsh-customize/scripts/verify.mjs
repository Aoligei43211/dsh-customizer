#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { DSH_HOME, PROFILES, parseArgs, readJSON, loadState, out, die } from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const bundle = readJSON(path.join(bundleDir, 'bundle.json'));
if (!bundle) die(`找不到 ${path.join(bundleDir, 'bundle.json')}`);
const lock = readJSON(path.join(bundleDir, 'plugins.lock.json'), { entries: [] });
const profile = args.profile ? String(args.profile) : null;
if (!profile) die('用法：verify.mjs --bundle <dir> --profile <name>');

const profileDir = path.join(PROFILES, profile);
if (!fs.existsSync(profileDir)) die(`profile 不存在：${profileDir}`);

const pkg = readJSON(path.join(profileDir, 'package.json'), { dependencies: {} });
const installed = Object.keys(pkg.dependencies || {});
const expected = (lock.entries || []).map(e => e.name);

const missing = expected.filter(n => !installed.includes(n));
const pluginsPass = missing.length === 0;

const today = new Date();
const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const logDir = path.join(DSH_HOME, 'logs');
const state = loadState(bundleDir);
const since = state.startedAt ? Date.parse(state.startedAt) : 0;

let errorCount = 0;
const samples = [];
try {
  const files = fs.readdirSync(logDir).filter(f => f.startsWith(`desktop-next-${stamp}`) && f.endsWith('.jsonl'));
  for (const f of files) {
    const lines = fs.readFileSync(path.join(logDir, f), 'utf8').split('\n');
    for (const line of lines) {
      if (!line.includes('"level":"error"')) continue;
      try {
        const o = JSON.parse(line);
        if (o.level === 'error' && (!since || Date.parse(o.time) >= since)) {
          errorCount++;
          if (samples.length < 5) samples.push({ time: o.time, source: o.source, message: String(o.message || '').slice(0, 200) });
        }
      } catch { /* skip malformed */ }
    }
  }
} catch { /* no logs */ }

const logsPass = errorCount === 0;

out({
  profile,
  profileDir,
  checks: {
    plugins: { pass: pluginsPass, expected: expected.length, installed: expected.length - missing.length, missing },
    ui: { pass: null, note: '人工：约定的面板/入口是否都在？包已安装 ≠ 界面已渲染' },
    function: { pass: null, note: '人工：抽一个核心功能实跑一次' },
    logs: { pass: logsPass, errors: errorCount, samples },
  },
  automatedPass: pluginsPass && logsPass,
  manualPending: true,
}, `[verify] 插件 ${pluginsPass ? 'PASS' : 'FAIL'} / 日志 ${logsPass ? 'PASS' : 'FAIL'}；界面与功能需人工确认`);

if (!pluginsPass || !logsPass) process.exitCode = 2;
