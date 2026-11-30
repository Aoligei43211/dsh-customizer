#!/usr/bin/env node
/**
 * preflight — 装之前把能确定的事都确定掉。
 *
 * 原则：**未知不等于通过。** 每个探测都返回 pass / fail / unavailable，
 * unavailable 会进 warnings，并且把 verified 置为 false。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  DSH_HOME, REQUIRED_FILES, TIERS, parseArgs, readJSON, loadState, saveState, nowISO,
  out, die, findDsh, runDsh, dshCommand, checkBundleFiles, checkTiers, checkLockManifest,
  satisfiesEngines, compareVersions, snapshotSkills, normalizeOS, normalizeArch,
} from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const profile = args.profile ? String(args.profile) : null;

const blocked = [];
const warnings = [];

/* ── 1. 契约：七个文件 ── */
const files = checkBundleFiles(bundleDir);
if (!files.ok) {
  die(`包不完整，缺少：${files.missing.join(', ')}\n（合法包必须齐这七个：${REQUIRED_FILES.join(' / ')}）`, 2);
}

let bundle, manifest, lock;
try {
  bundle = readJSON(path.join(bundleDir, 'bundle.json'));
  manifest = readJSON(path.join(bundleDir, 'manifest.json'));
  lock = readJSON(path.join(bundleDir, 'plugins.lock.json'));
} catch (e) {
  die(e.message, 2);
}

/* ── 2. 契约：tier 与 lock/manifest 一致性 ── */
const tiers = checkTiers(manifest);
if (!tiers.ok) {
  blocked.push({
    kind: 'tier',
    detail: `非法 tier（只认 ${TIERS.join(' / ')}，区分大小写）：` +
      tiers.bad.map(b => `${b.package} → ${JSON.stringify(b.tier)}`).join('；'),
  });
}

const pair = checkLockManifest(manifest, lock);
if (!pair.ok) {
  blocked.push({
    kind: 'lock-manifest',
    detail: `manifest 与 lock 对不上。只在 manifest：${pair.onlyManifest.join(', ') || '无'}；只在 lock：${pair.onlyLock.join(', ') || '无'}`,
  });
}

/* ── 3. 平台 ── */
const target = bundle?.target || {};
if (target.os && normalizeOS(target.os) !== process.platform) {
  blocked.push({ kind: 'os', detail: `包目标系统 ${target.os}，本机 ${process.platform}` });
}
if (target.arch && normalizeArch(target.arch) !== process.arch) {
  blocked.push({ kind: 'arch', detail: `包目标架构 ${target.arch}，本机 ${process.arch}` });
}

/* ── 4. 版本 ── */
function runtimeVersion() {
  if (args.runtime) return String(args.runtime);
  if (process.env.DSH_VERSION) return process.env.DSH_VERSION;
  const bin = findDsh();
  if (!bin) return null;
  const r = runDsh(['--version'], 20000);
  if (!r.ok) return null;
  const m = String(r.stdout).match(/\d+\.\d+\.\d+[-\w.]*/);
  return m ? m[0] : null;
}

function verdict(runtime, tgt) {
  if (!runtime) return { state: 'unavailable', action: '拿不到本机版本：加 --runtime <版本> 再跑一次' };
  if (!tgt) return { state: 'unavailable', action: '包没声明 target.dsh' };
  if (runtime === tgt) return { state: 'match', action: '同版本，直接装' };
  const core = s => String(s).split('-')[0].split('.').map(Number);
  const a = core(runtime), b = core(tgt);
  if (a[0] !== b[0]) return { state: 'major-mismatch', action: `跨大版本，不尝试；要求升级到 ${tgt}` };
  if (a[1] !== b[1]) {
    return a[1] < b[1]
      ? { state: 'older', action: `本机低于包目标，先升级到 >= ${tgt}` }
      : { state: 'newer', action: '本机高于包目标，可装；UI 插件逐个验面板' };
  }
  return { state: 'patch-diff', action: '同一 minor，可装；验收重点看界面是否出现' };
}

const runtime = runtimeVersion();
const v = verdict(runtime, target.dsh);
if (v.state === 'older' || v.state === 'major-mismatch') {
  blocked.push({ kind: 'runtime', detail: v.action });
}
if (v.state === 'unavailable') {
  warnings.push({ kind: 'runtime', detail: v.action });
}

/* ── 5. 每个包的 engines.dsh ── */
const packages = (manifest.bundles || []).map(b => {
  const entry = (lock.entries || []).find(e => e.name === b.package) || {};
  const enginesDsh = entry.enginesDsh && entry.enginesDsh !== '未声明' ? entry.enginesDsh : null;
  const enginesVerdict = enginesDsh ? satisfiesEngines(enginesDsh, runtime) : 'unknown';
  return {
    name: b.package,
    spec: b.spec,
    version: entry.version || b.version || null,
    tier: b.tier,
    enginesDsh: enginesDsh || '未声明',
    enginesVerdict,
  };
});

for (const p of packages) {
  if (p.enginesVerdict === 'no') {
    const detail = `${p.name} 要求 engines.dsh ${p.enginesDsh}，本机 ${runtime}`;
    // 宿主在 `dsh plugin` 这条路上不强制 engines（它只是转发给 pnpm）。
    // 所以默认只记风险；--strict 才升级成阻断。
    if (args.strict && p.tier !== 'optional') blocked.push({ kind: 'engines', detail });
    else warnings.push({
      kind: 'engines',
      detail: detail + (p.tier === 'optional' ? '（optional 档，装不上不影响核心）' : '（宿主不强制，继续但记录风险）'),
    });
  } else if (p.enginesVerdict === 'unknown' && p.enginesDsh !== '未声明' && runtime) {
    warnings.push({ kind: 'engines', detail: `${p.name} 的 engines 写法无法判定：${p.enginesDsh}` });
  }
}

/* ── 6. 环境（三态） ── */
const environment = {};

let diskFreeGB = null;
try {
  const st = fs.statfsSync(DSH_HOME);
  diskFreeGB = +(st.bavail * st.bsize / 1e9).toFixed(1);
  environment.disk = diskFreeGB >= 2
    ? { state: 'pass', detail: `${diskFreeGB} GB` }
    : { state: 'fail', detail: `只剩 ${diskFreeGB} GB，建议先清理` };
} catch {
  environment.disk = { state: 'unavailable', detail: '无法读取磁盘信息' };
}

try {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  const r = await fetch('https://registry.npmjs.org/-/ping', { signal: ctl.signal });
  clearTimeout(timer);
  environment.registry = r.ok ? { state: 'pass' } : { state: 'fail', detail: `registry 返回 ${r.status}` };
} catch {
  environment.registry = { state: 'unavailable', detail: '连不上 registry（可能只是网络受限，未接入的包仍可用本地缓存）' };
}

const cli = findDsh();
environment.cli = cli
  ? { state: 'pass', detail: cli }
  : { state: 'unavailable', detail: 'dsh 不在 PATH：脚本会输出命令，由 agent 用 shell 执行' };

for (const [k, s] of Object.entries(environment)) {
  if (s.state === 'fail') warnings.push({ kind: k, detail: s.detail || k });
  if (s.state === 'unavailable') warnings.push({ kind: k, detail: s.detail || k });
}

/* ── 7. 落盘（写在包外面） ── */
const state = loadState(bundleDir, profile || 'unset');
Object.assign(state, {
  bundle: bundle.name,
  bundleVersion: bundle.version,
  startedAt: state.startedAt || nowISO(),
  runtime,
  target: target.dsh || null,
  hostOs: process.platform,
  hostArch: process.arch,
  versionVerdict: v.state,
  packages,
  blocked,
  warnings,
  skillsBefore: snapshotSkills(),
  updatedAt: nowISO(),
});
saveState(bundleDir, profile || 'unset', state);

const nextCommands = profile
  ? packages.map(p => dshCommand(['plugin', '--profile', profile, 'add', p.spec]))
  : [];

const ok = blocked.length === 0;
const verified = ok && warnings.length === 0 && v.state !== 'unavailable';

out({
  ok,
  verified,
  contract: { files, tiers, lockManifest: pair },
  target,
  host: { dsh: runtime, os: process.platform, arch: process.arch },
  version: v,
  packages,
  environment,
  blocked,
  warnings,
  nextCommands,
  stateFile: state.file || undefined,
}, ok
  ? `[preflight] ${verified ? '全部可判定' : '有项未知'} — ${v.action}`
  : `[preflight] 阻断 ${blocked.length} 项，先处理再往下`);

if (blocked.length) process.exit(2);
