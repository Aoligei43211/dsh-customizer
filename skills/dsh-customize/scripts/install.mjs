#!/usr/bin/env node
import path from 'node:path';
import {
  parseArgs, readJSON, loadState, saveState, nowISO, out, die, runDsh, findDsh, dshCommand,
} from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const bundle = readJSON(path.join(bundleDir, 'bundle.json'));
if (!bundle) die(`找不到 ${path.join(bundleDir, 'bundle.json')}`);
const manifest = readJSON(path.join(bundleDir, 'manifest.json'), { bundles: [] });
const profile = args.profile ? String(args.profile) : 'clone-default';
const apply = Boolean(args.apply);
const retry = args.retry === undefined ? 1 : Number(args.retry);
const tiers = args.tier ? String(args.tier).split(',').map(s => s.trim()) : ['core', 'ui', 'optional'];

const plan = (manifest.bundles || [])
  .filter(b => tiers.includes(b.tier))
  .sort((a, b) => tiers.indexOf(a.tier) - tiers.indexOf(b.tier));

if (!plan.length) die(`没有匹配 tier=${tiers.join(',')} 的包`);

const state = loadState(bundleDir);
state.profile = profile;
state.startedAt = state.startedAt || nowISO();

const results = [];
const commands = plan.map(b => dshCommand(['plugin', '--profile', profile, 'add', b.spec]));

if (!apply) {
  out({
    applied: false,
    profile,
    tiers,
    plan: plan.map((b, i) => ({ tier: b.tier, package: b.package, spec: b.spec, command: commands[i] })),
    cliAvailable: Boolean(findDsh()),
  }, `[install] 预演：${plan.length} 个包，加 --apply 才执行`);
  process.exit(0);
}

if (!findDsh()) {
  out({
    applied: false,
    reason: 'dsh CLI 不在 PATH 上——让 agent 用自己的 shell 逐条执行 commands，或改用 plugin_manager',
    commands,
  }, '[install] 无法直接执行，已输出命令');
  process.exit(3);
}

for (let i = 0; i < plan.length; i++) {
  const b = plan[i];
  let last = null;
  let ok = false;
  for (let attempt = 0; attempt <= retry && !ok; attempt++) {
    const r = runDsh(['plugin', '--profile', profile, 'add', b.spec]);
    last = r;
    ok = r.ok;
  }
  const rec = {
    name: b.package,
    version: (readJSON(path.join(bundleDir, 'plugins.lock.json'), { entries: [] }).entries || [])
      .find(e => e.name === b.package)?.version || b.version,
    tier: b.tier,
    spec: b.spec,
    status: ok ? 'ok' : 'failed',
    reason: ok ? null : String(last?.stderr || last?.stdout || 'unknown').slice(0, 500),
    at: nowISO(),
  };
  results.push(rec);
  state.installed = (state.installed || []).filter(x => x.name !== rec.name).concat(rec);
  saveState(bundleDir, state);
  console.error(`[install] ${ok ? 'ok  ' : 'FAIL'} ${b.package}`);
}

const failed = results.filter(r => r.status !== 'ok');
out({
  applied: true,
  profile,
  total: results.length,
  ok: results.length - failed.length,
  failed: failed.map(r => r.name),
  results,
}, `[install] ${results.length - failed.length}/${results.length} 成功${failed.length ? '，失败：' + failed.map(r => r.name).join(', ') : ''}`);

if (failed.length) process.exitCode = 2;
