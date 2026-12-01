#!/usr/bin/env node
/**
 * verify — 四项证据。**只有 pass 才算过，unavailable 不算。**
 *
 * 1 插件：读 dependencies（下载了）与 dsh.profile.bundles（挂载了），并比对版本
 * 2 界面：人工
 * 3 功能：人工
 * 4 日志：三态
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  DSH_HOME, PROFILES, SKILLS_DIR, parseArgs, readJSON, loadState, out, die,
  checkBundleFiles, compareVersions, snapshotSkills, sha256File,
} from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const profile = args.profile ? String(args.profile) : null;
if (!profile) die('用法：verify.mjs --bundle <dir> --profile <name>');

const files = checkBundleFiles(bundleDir);
if (!files.ok) die(`包不完整，缺少：${files.missing.join(', ')}`, 2);

const lock = readJSON(path.join(bundleDir, 'plugins.lock.json'));
const profileDir = path.join(PROFILES, profile);
if (!fs.existsSync(profileDir)) die(`profile 不存在：${profileDir}`);

const pkg = readJSON(path.join(profileDir, 'package.json'), {});
const deps = Object.keys(pkg.dependencies || {});
const mounted = pkg?.dsh?.profile?.bundles || [];

const checks = {};

/* ── 1 插件：下载 / 挂载 / 版本，三件事分开查 ── */
const expected = lock.entries || [];
const notDownloaded = expected.filter(e => !deps.includes(e.name)).map(e => e.name);
const notMounted = expected.filter(e => !mounted.includes(e.name)).map(e => e.name);
/** 真正装上的版本，来自 node_modules，而不是 package.json 里的范围写法。 */
function installedVersion(name) {
  try {
    const p = path.join(PROFILES, profile, 'node_modules', name, 'package.json');
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')).version || null;
  } catch { return null; }
}

const versionBad = [];
const unverified = [];
for (const e of expected) {
  const spec = pkg.dependencies?.[e.name];
  if (!spec) { if (!notDownloaded.includes(e.name)) notDownloaded.push(e.name); continue; }

  const got = installedVersion(e.name);
  if (!got) { if (!notDownloaded.includes(e.name)) notDownloaded.push(e.name); continue; }

  if (!e.version) { unverified.push({ name: e.name, reason: 'lock 没写版本' }); continue; }

  if (got !== e.version) versionBad.push({ name: e.name, want: e.version, got });
}

checks.plugins = {
  state: (notDownloaded.length || notMounted.length || versionBad.length) ? 'fail' : 'pass',
  expected: expected.length,
  notDownloaded,
  notMounted,
  versionBad,
  unverified,
};

/* ── 2/3 人工项 ── */
checks.ui = { state: 'manual', note: '包已挂载 ≠ 界面已渲染。看约定要出现的面板/入口在不在' };
checks.function = { state: 'manual', note: '抽一个核心功能实跑一次' };

/* ── 4 日志：三态。没有基线就说不确定，不当作干净 ── */
const state = loadState(bundleDir, profile);
const since = state.startedAt ? Date.parse(state.startedAt) : null;
let logState = 'unavailable';
let logDetail = null;
let errorCount = 0;
const samples = [];
try {
  const logDir = path.join(DSH_HOME, 'logs');
  const all = fs.readdirSync(logDir).filter(f => f.endsWith('.jsonl'));
  if (!all.length) {
    logDetail = `${logDir} 下没有 .jsonl 日志`;
  } else if (!since) {
    logDetail = '没有安装起始时间（先跑一次 preflight），无法区分历史错误与本次错误';
  } else {
    const newest = all
      .map(f => ({ f, m: fs.statSync(path.join(logDir, f)).mtimeMs }))
      .sort((a, b) => b.m - a.m)
      .slice(0, 3);
    for (const { f } of newest) {
      const lines = fs.readFileSync(path.join(logDir, f), 'utf8').split('\n');
      for (const line of lines) {
        if (!line.includes('"level":"error"')) continue;
        try {
          const o = JSON.parse(line);
          if (o.level === 'error' && Date.parse(o.time) >= since) {
            errorCount++;
            if (samples.length < 5) samples.push({ time: o.time, source: o.source, message: String(o.message || '').slice(0, 160) });
          }
        } catch { /* 跳过坏行 */ }
      }
    }
    logState = errorCount === 0 ? 'pass' : 'fail';
    logDetail = `扫了最近 ${newest.length} 个日志文件，起点 ${state.startedAt}`;
  }
} catch (e) {
  logDetail = `日志目录不可读：${e.message}`;
}
checks.logs = { state: logState, errors: errorCount, detail: logDetail, samples };

/* ── 附加：profile 外的副作用（需要基线） ── */
const before = state.skillsBefore || null;
const now = snapshotSkills();
checks.externalWrites = before
  ? {
      state: now.filter(n => !before.includes(n)).length ? 'warn' : 'pass',
      skillsDir: SKILLS_DIR,
      added: now.filter(n => !before.includes(n)),
      note: '这些目录写在 profile 之外，换 profile 不会带走',
    }
  : { state: 'unavailable', skillsDir: SKILLS_DIR, note: '没有 preflight 记录的前置快照' };

/* ── 附加：原 profile 是否被动过 ── */
const guard = state.rollbackPoint?.hashes;
if (guard) {
  const desktopDir = path.join(PROFILES, state.rollbackPoint.profile || 'desktop');
  const nowHash = {
    packageJson: sha256File(path.join(desktopDir, 'package.json')),
    cordisPatch: sha256File(path.join(desktopDir, 'cordis.patch.yml')),
  };
  const changed = Object.keys(guard).filter(k => guard[k] && nowHash[k] && guard[k] !== nowHash[k]);
  checks.originalProfileUntouched = { state: changed.length ? 'fail' : 'pass', changed };
}

/* ── 5 增量：原有插件一个都不能少 ──
 * 基线取自 isolate.mjs --from 记下的 basedOn 依赖清单。
 * 只查"少了什么"：原有版本被升级不算破坏（那是显式决定的），
 * 但原有包消失一定意味着功能丢了，必须报 fail。
 */
const basedOn = state.basedOn || null;
if (basedOn) {
  const missing = (basedOn.packages || []).filter(n => !deps.includes(n));
  const unmounted = (basedOn.packages || []).filter(n => basedOn.mounted?.includes(n) && !mounted.includes(n));
  checks.originalPluginsKept = {
    state: missing.length || unmounted.length ? 'fail' : 'pass',
    baseline: basedOn.profile,
    baselineCount: (basedOn.packages || []).length,
    nowCount: deps.length,
    missingFromDeps: missing,
    becameUnmounted: unmounted,
    added: deps.filter(n => !(basedOn.packages || []).includes(n)),
    note: missing.length || unmounted.length
      ? '原有插件有缺失，这就是"原有功能被改动"的证据'
      : '原有插件全部在位',
  };
} else {
  checks.originalPluginsKept = {
    state: 'unavailable',
    note: '不是增量部署（没有 isolate.mjs --from 的基线），无法判断原有功能是否完整',
  };
}

/**
 * 计入自动判定的检查。
 * `originalPluginsKept` 的 unavailable 是正常状态：非增量流程本来就没有基线，
 * 不能因此把结论拉成 unknown。但一旦有基线，它的 fail 必须影响退出码——
 * 只算出来不参与判定，就是"安静地通过"。
 */
const tracked = {
  plugins: checks.plugins.state,
  logs: checks.logs.state,
  ...(checks.originalPluginsKept.state === 'unavailable'
    ? {}
    : { originalPluginsKept: checks.originalPluginsKept.state }),
  ...(checks.originalProfileUntouched
    ? { originalProfileUntouched: checks.originalProfileUntouched.state }
    : {}),
};

const failedNames = Object.entries(tracked).filter(([, s]) => s === 'fail').map(([k]) => k);
const unknownNames = Object.entries(tracked).filter(([, s]) => s === 'unavailable').map(([k]) => k);

out({
  profile,
  profileDir,
  checks,
  checked: tracked,
  automatedVerdict: failedNames.length ? 'fail' : unknownNames.length ? 'unknown' : 'pass',
  manualPending: true,
}, failedNames.length
  ? `[verify] 失败：${failedNames.join(', ')}` +
    (failedNames.includes('originalPluginsKept')
      ? '——原有插件缺失，属于"原有功能被改动"，请回到增量流程的 Phase 2 重做，不要继续'
      : '')
  : unknownNames.length
    ? `[verify] 有项无法验证（${unknownNames.join(', ')}），不算通过`
    : '[verify] 自动项通过；界面与功能仍需人工确认');

if (failedNames.length) process.exit(2);
if (unknownNames.length) process.exit(3);
