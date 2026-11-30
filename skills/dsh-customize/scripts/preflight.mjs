#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  DSH_HOME, parseArgs, readJSON, writeJSON, loadState, saveState, nowISO, out, die,
  findDsh, runDsh, dshCommand,
} from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const bundle = readJSON(path.join(bundleDir, 'bundle.json'));
if (!bundle) die(`找不到 ${path.join(bundleDir, 'bundle.json')}`);
const manifest = readJSON(path.join(bundleDir, 'manifest.json'), { bundles: [] });
const lock = readJSON(path.join(bundleDir, 'plugins.lock.json'), { entries: [] });

function runtimeVersion() {
  if (args.runtime) return String(args.runtime);
  if (process.env.DSH_VERSION) return process.env.DSH_VERSION;
  const bin = findDsh();
  if (bin) {
    const r = runDsh(['--version'], 20000);
    if (r.ok) {
      const m = String(r.stdout).match(/\d+\.\d+\.\d+[-\w.]*/);
      if (m) return m[0];
    }
  }
  return null;
}

function verdict(runtime, target) {
  if (!runtime) return { status: 'unknown', action: '无法判定：先确认本机 DSH 版本（--runtime），再跑一次' };
  if (runtime === target) return { status: 'match', action: '直接装' };
  const core = s => String(s).split('-')[0].split('.').map(Number);
  const a = core(runtime), b = core(target);
  if (a[0] !== b[0]) return { status: 'major-mismatch', action: `跨大版本，不尝试；要求升级到 ${target}` };
  if (a[1] !== b[1]) {
    return a[1] < b[1]
      ? { status: 'older', action: `本机低于包目标，先不装；升级到 >= ${target}` }
      : { status: 'newer', action: '本机高于包目标，可装；UI 插件逐个验面板' };
  }
  return { status: 'patch-diff', action: '同一 minor，可装；验收时重点看面板是否出现' };
}

async function npmEngines(name, version) {
  if (!/^\d/.test(String(version))) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`, { signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    return (j && j.engines && j.engines.dsh) || null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

const runtime = runtimeVersion();
const target = bundle?.target?.dsh || null;
const v = verdict(runtime, target);

const packages = [];
for (const b of manifest.bundles || []) {
  const entry = (lock.entries || []).find(e => e.name === b.package) || {};
  const enginesDsh = entry.enginesDsh && entry.enginesDsh !== '未声明'
    ? entry.enginesDsh
    : await npmEngines(b.package, entry.version || b.version);
  let compat = 'unknown';
  if (enginesDsh) compat = enginesDsh.includes(String(runtime)) || enginesDsh === runtime ? 'likely-ok' : 'needsManualReview';
  packages.push({ name: b.package, spec: b.spec, tier: b.tier, enginesDsh: enginesDsh || '未声明', compat });
}

let diskFreeGB = null;
try {
  const st = fs.statfsSync(DSH_HOME);
  diskFreeGB = +(st.bavail * st.bsize / 1e9).toFixed(1);
} catch { /* not supported */ }

let registryReachable = null;
try {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  const r = await fetch('https://registry.npmjs.org/-/ping', { signal: ctl.signal });
  registryReachable = r.ok;
  clearTimeout(timer);
} catch { registryReachable = false; }

const blocked = [];
if (v.status === 'older' || v.status === 'major-mismatch') blocked.push({ kind: 'runtime', detail: v.action });
if (v.status === 'unknown') blocked.push({ kind: 'runtime', detail: v.action });

const profile = args.profile ? String(args.profile) : null;
const nextCommands = [];
if (profile) {
  for (const p of packages) nextCommands.push(dshCommand(['plugin', '--profile', profile, 'add', p.spec]));
}

const state = loadState(bundleDir);
Object.assign(state, {
  bundle: bundle.name,
  version: bundle.version,
  runtime,
  target,
  versionVerdict: v.status,
  packages,
  blocked,
  updatedAt: nowISO(),
});
saveState(bundleDir, state);

out({
  ok: blocked.length === 0,
  runtime,
  target,
  versionVerdict: v.status,
  action: v.action,
  diskFreeGB,
  registryReachable,
  cliAvailable: Boolean(findDsh()),
  packages,
  blocked,
  nextCommands,
}, `[preflight] ${v.status} — ${v.action}`);

if (blocked.length) process.exitCode = 2;
