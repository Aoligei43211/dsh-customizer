import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
export const KIT_HOME = path.join(DSH_HOME, 'dsh-kit');
export const PROFILES = path.join(DSH_HOME, 'profiles');
export const AGENTS_HOME = process.env.DSH_AGENTS_HOME || path.join(os.homedir(), '.agents');
export const SKILLS_DIR = path.join(AGENTS_HOME, 'skills');

/** 合法包必须齐的七个文件。少一个就不是包，是半成品。 */
export const REQUIRED_FILES = [
  'bundle.json', 'manifest.json', 'plugins.lock.json',
  'procedure.md', 'verify.md', 'failure-notes.md', 'redaction.json',
];

/** tier 只认这三个词，区分大小写。 */
export const TIERS = ['core', 'ui', 'optional'];

/** 不存在 → fallback；存在但坏了 → 抛错（带文件名和原文第一行）。 */
export function readJSON(p, fallback = null) {
  let raw;
  try { raw = fs.readFileSync(p, 'utf8'); }
  catch { return fallback; }
  try { return JSON.parse(raw.replace(/^\uFEFF/, '')); }
  catch (e) { throw new Error(`${p} 不是合法 JSON：${e.message}`); }
}

export function writeJSON(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

export function sha256File(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
  catch { return null; }
}

export function nowISO() { return new Date().toISOString(); }

export function parseArgs(argv = process.argv) {
  const out = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const n = argv[i + 1];
      if (n !== undefined && !String(n).startsWith('--')) { out[k] = n; i++; }
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

export function out(obj, human) {
  console.log(JSON.stringify(obj, null, 2));
  if (human) console.error(human);
}

export function die(msg, code = 1) {
  console.error('[dsh-kit] ' + msg);
  process.exit(code);
}

/** 三态：只有 pass 才算过；unavailable 表示没查到，绝不等于通过。 */
export function threeState(pass, detail) {
  if (detail !== undefined) return { state: 'unavailable', detail };
  return { state: pass ? 'pass' : 'fail' };
}

/* ── 状态文件放在包外面，避免把导出方的运行事实塞进包里 ── */
export function statePath(bundleDir, profile = 'unset') {
  const name = path.basename(path.resolve(bundleDir));
  return path.join(KIT_HOME, 'state', `${name}--${profile}.json`);
}

export function loadState(bundleDir, profile) {
  return readJSON(statePath(bundleDir, profile), {
    bundle: path.basename(path.resolve(bundleDir)),
    createdAt: nowISO(),
    rollbackPoint: null,
    runtime: null,
    installed: [],
  });
}

export function saveState(bundleDir, profile, state) {
  writeJSON(statePath(bundleDir, profile), state);
  return state;
}

let _dsh;
export function findDsh() {
  if (_dsh !== undefined) return _dsh;
  const candidates = [];
  if (process.env.DSH_CLI) candidates.push(process.env.DSH_CLI);
  candidates.push(process.platform === 'win32' ? 'dsh.cmd' : 'dsh');
  candidates.push('dsh');
  for (const cand of candidates) {
    try {
      const r = spawnSync(cand, ['--version'], { shell: process.platform === 'win32', encoding: 'utf8', timeout: 20000 });
      if (r.status === 0) { _dsh = cand; return _dsh; }
    } catch { /* 试下一个 */ }
  }
  _dsh = null;
  return _dsh;
}

const q = s => (/\s/.test(String(s)) ? `"${s}"` : String(s));

export function runDsh(args, timeout = 180000) {
  const bin = findDsh();
  if (!bin) return { ok: false, status: null, stdout: '', stderr: 'dsh CLI 不在 PATH 上' };
  try {
    const r = spawnSync(bin, args, {
      shell: process.platform === 'win32',
      encoding: 'utf8',
      timeout,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { ok: r.status === 0, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
  } catch (e) {
    return { ok: false, status: null, stdout: '', stderr: String(e && e.message) };
  }
}

export function dshCommand(args) {
  return ['dsh', ...args].map(q).join(' ');
}

export function listProfiles() {
  try {
    return fs.readdirSync(PROFILES, { withFileTypes: true })
      .filter(d => d.isDirectory() && d.name !== 'node_modules')
      .map(d => d.name);
  } catch { return []; }
}

/* ── 版本比较（含预发布），够用即可，不追求完整 semver ── */
function parseVer(v) {
  const [core, pre] = String(v).split('-');
  const nums = core.split('.').map(n => Number(n) || 0);
  return { nums, pre: pre || null };
}

export function compareVersions(a, b) {
  const A = parseVer(a), B = parseVer(b);
  for (let i = 0; i < 3; i++) {
    const x = A.nums[i] || 0, y = B.nums[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (A.pre === B.pre) return 0;
  if (A.pre === null) return 1;   // 正式版高于同号预发布
  if (B.pre === null) return -1;
  return A.pre < B.pre ? -1 : 1;
}

/**
 * 'yes' | 'no' | 'unknown'。看不懂的写法一律 unknown，不猜。
 *
 * 预发布规则（semver 原意）：候选版本带预发布标签时，同一分支里必须有
 * 一个**元组完全相同**且带预发布的比较符，否则不算满足。
 * 例如 `^0.2.0-rc.1` 不匹配 `0.2.1-rc.3`（元组 0.2.0 ≠ 0.2.1）。
 */
export function satisfiesEngines(range, version) {
  if (!range || typeof range !== 'string') return 'unknown';
  const text = range.trim();
  if (!version) return 'unknown';
  if (text === version) return 'yes';

  const cand = parseVer(version);
  const branches = text.split('||').map(s => s.trim()).filter(Boolean);
  let sawUnknown = false;

  for (const branch of branches) {
    const parts = branch.split(/\s+/).filter(Boolean);
    const comparators = [];
    let parsed = true;

    for (const part of parts) {
      const m = /^(>=|<=|>|<|\^|=)?(\d+\.\d+\.\d+(?:-[\w.]+)?)$/.exec(part);
      if (!m) { parsed = false; break; }
      comparators.push({ op: m[1] || '=', target: m[2] });
    }
    if (!parsed) { sawUnknown = true; continue; }

    let ok = true;
    for (const c of comparators) {
      const cmp = compareVersions(version, c.target);
      const t = parseVer(c.target);
      const sameMajor = cand.nums[0] === t.nums[0];
      const sameMinor = cand.nums[1] === t.nums[1];
      if (c.op === '=' && cmp !== 0) ok = false;
      if (c.op === '>=' && cmp < 0) ok = false;
      if (c.op === '<=' && cmp > 0) ok = false;
      if (c.op === '>' && cmp <= 0) ok = false;
      if (c.op === '<' && cmp >= 0) ok = false;
      if (c.op === '^' && (cmp < 0 || !sameMajor || (cand.nums[0] === 0 && !sameMinor))) ok = false;
      if (!ok) break;
    }

    if (ok && cand.pre) {
      const anchored = comparators.some(c => {
        const t = parseVer(c.target);
        return Boolean(t.pre) && t.nums[0] === cand.nums[0] && t.nums[1] === cand.nums[1] && t.nums[2] === cand.nums[2];
      });
      if (!anchored) ok = false;
    }

    if (ok) return 'yes';
  }
  return sawUnknown ? 'unknown' : 'no';
}

/* ── 包检查：文件齐不齐、tier 合不合法、lock 与 manifest 对不对得上 ── */
export function checkBundleFiles(bundleDir) {
  const missing = REQUIRED_FILES.filter(f => !fs.existsSync(path.join(bundleDir, f)));
  return { ok: missing.length === 0, missing };
}

export function checkTiers(manifest) {
  const bad = [];
  for (const b of manifest?.bundles || []) {
    if (!TIERS.includes(b.tier)) bad.push({ package: b.package, tier: b.tier ?? null });
  }
  return { ok: bad.length === 0, bad };
}

export function checkLockManifest(manifest, lock) {
  const mNames = new Set((manifest?.bundles || []).map(b => b.package));
  const lNames = new Set((lock?.entries || []).map(e => e.name));
  const onlyManifest = [...mNames].filter(n => !lNames.has(n));
  const onlyLock = [...lNames].filter(n => !mNames.has(n));
  return { ok: onlyManifest.length === 0 && onlyLock.length === 0, onlyManifest, onlyLock };
}

/** 平台名归一化：包里写 windows / win32 都算数。 */
export function normalizeOS(v) {
  if (!v) return null;
  const s = String(v).toLowerCase();
  const table = { windows: 'win32', win: 'win32', win32: 'win32', darwin: 'darwin', macos: 'darwin', mac: 'darwin', linux: 'linux' };
  return table[s] || s;
}

/** 架构名归一化：x86_64 / amd64 都归一成 x64。 */
export function normalizeArch(v) {
  if (!v) return null;
  const s = String(v).toLowerCase();
  const table = { x64: 'x64', x86_64: 'x64', amd64: 'x64', arm64: 'arm64', aarch64: 'arm64' };
  return table[s] || s;
}

/** 记录 ~/.agents/skills 的现状，用于发现 profile 之外被写入了什么。 */
export function snapshotSkills() {
  try {
    return fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name)
      .sort();
  } catch { return []; }
}
