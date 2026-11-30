#!/usr/bin/env node
/**
 * install — 分批安装，每批结束给一次小结。
 *
 * 单包失败按阶梯走：原 spec → 降到 lock 精确版本 → 换 registry → 才跳过。
 * 装完自己读一下包的 engines.dsh：`dsh plugin` 只是转发给 pnpm，它不认识这个字段。
 *
 * `--add-only`（增量部署用）：先读目标 profile 现有的 dependencies，
 * 已经在的包**一律跳过，不重装、不升降级**，只装缺的；并把保留项写进报告，
 * 让"原有功能没被动过"成为可验证的事实而不是口头承诺。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  PROFILES, TIERS, parseArgs, readJSON, loadState, saveState, nowISO, out, die,
  runDsh, findDsh, dshCommand, satisfiesEngines,
} from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');
const manifest = readJSON(path.join(bundleDir, 'manifest.json'));
const lock = readJSON(path.join(bundleDir, 'plugins.lock.json'));
const profile = args.profile ? String(args.profile) : 'clone-default';
const apply = Boolean(args.apply);
const addOnly = Boolean(args['add-only']);
const registry = args.registry ? String(args.registry) : null;
const tiers = args.tier ? String(args.tier).split(',').map(s => s.trim()) : TIERS;

const badTier = (manifest.bundles || []).filter(b => !TIERS.includes(b.tier));
if (badTier.length) {
  die(`非法 tier（只认 ${TIERS.join(' / ')}）：` +
    badTier.map(b => `${b.package} → ${JSON.stringify(b.tier)}`).join('；'), 2);
}

const plan = (manifest.bundles || [])
  .filter(b => tiers.includes(b.tier))
  .sort((a, b) => tiers.indexOf(a.tier) - tiers.indexOf(b.tier));

if (!plan.length) die(`没有匹配 tier=${tiers.join(',')} 的包`);

const lockOf = name => (lock.entries || []).find(e => e.name === name) || {};

/**
 * 目标 profile 现有的依赖与挂载。--add-only 靠它判断"这个包已经在跑了"。
 * 读不到 profile 时返回 null，让调用方明确报错而不是假装没装过。
 */
function currentProfile() {
  const pkgPath = path.join(PROFILES, profile, 'package.json');
  if (!fs.existsSync(pkgPath)) return null;
  try {
    // 去掉可能的 BOM：某些编辑器/工具写的 UTF-8 带 BOM，JSON.parse 会直接抛错。
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''));
    return {
      deps: pkg.dependencies || {},
      bundles: pkg?.dsh?.profile?.bundles || [],
    };
  } catch {
    return null;
  }
}

const current = currentProfile();

/** 已在目标 profile 里（有依赖声明，或已挂载）就视为存在，不动它。 */
function alreadyThere(name) {
  if (!current) return null;
  const declared = Object.prototype.hasOwnProperty.call(current.deps, name);
  const mounted = current.bundles.includes(name);
  if (!declared && !mounted) return null;
  return { declared, mounted, version: current.deps[name] || null };
}

const state = loadState(bundleDir, profile);
state.profile = profile;
state.startedAt = state.startedAt || nowISO();

/** 阶梯：每一步都是一次真实的尝试，不是把同一个命令重跑一遍。 */
function ladder(b) {
  const steps = [{ label: 'spec', spec: b.spec }];
  const locked = lockOf(b.package).version;
  if (locked && /^\d+\.\d+\.\d+/.test(locked)) {
    const pinned = `${b.package}@${locked}`;
    if (pinned !== b.spec) steps.push({ label: 'lock-version', spec: pinned });
  }
  if (registry) steps.push({ label: 'registry', spec: b.spec, extra: ['--registry', registry] });
  return steps;
}

function enginesAfterInstall(name, runtime) {
  const p = path.join(PROFILES, profile, 'node_modules', name, 'package.json');
  try {
    const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
    const range = pkg?.engines?.dsh;
    if (!range) return { range: null, verdict: 'unknown' };
    return { range, verdict: satisfiesEngines(range, runtime) };
  } catch {
    return { range: null, verdict: 'unavailable' };
  }
}

/**
 * 增量模式下把计划切成两堆：要装的、已经在因而要保留的。
 * 非增量模式不做这个切分，行为与改造前一致。
 */
let preserved = [];
let toInstall = plan;
if (addOnly) {
  if (!current) {
    die(`--add-only 需要目标 profile 已存在且 package.json 可读：${path.join(PROFILES, profile, 'package.json')}\n` +
      '增量部署应当在一个已复制好的 profile 上做；新建 profile 请用 isolate.mjs --from。', 5);
  }
  preserved = [];
  toInstall = [];
  for (const b of plan) {
    const there = alreadyThere(b.package);
    if (there) preserved.push({ package: b.package, tier: b.tier, ...there });
    else toInstall.push(b);
  }
}

/** 命令按最终要装的清单生成，避免与 plan 索引错位。 */
const commands = toInstall.map(b => dshCommand(['plugin', '--profile', profile, 'add', b.spec]));

if (!apply) {
  out({
    applied: false,
    profile,
    tiers,
    addOnly,
    plan: toInstall.map((b, i) => ({
      tier: b.tier, package: b.package, ladder: ladder(b), command: commands[i],
    })),
    preserved: preserved.map(p => ({ package: p.package, version: p.version, mounted: p.mounted })),
    cliAvailable: Boolean(findDsh()),
  }, `[install] 预演：${toInstall.length} 个包待装` +
     (addOnly ? `，${preserved.length} 个已在 profile 里将保持不动` : '') +
     '，加 --apply 才执行');
  process.exit(0);
}

if (!toInstall.length) {
  out({
    applied: true,
    profile,
    addOnly,
    total: 0,
    ok: 0,
    failed: [],
    preserved: preserved.map(p => ({ package: p.package, version: p.version, mounted: p.mounted })),
    note: '包里要装的东西全都已经在目标 profile 里了，本次没有任何改动',
  }, `[install] 无需安装：${preserved.length} 个包都已在 profile 里，未做任何改动`);
  process.exit(0);
}

if (!findDsh()) {
  out({
    applied: false,
    reason: 'dsh CLI 不在 PATH 上：让 agent 用自己的 shell 逐条执行 commands',
    commands,
  }, '[install] 无法直接执行，已输出命令');
  process.exit(3);
}

const results = [];
const runtime = state.runtime || process.env.DSH_VERSION || null;

for (const tier of tiers) {
  const batch = toInstall.filter(b => b.tier === tier);
  if (!batch.length) continue;

  const summary = { tier, total: batch.length, ok: 0, failed: [], skipped: [] };

  for (const b of batch) {
    let record = null;

    for (const step of ladder(b)) {
      const r = runDsh(['plugin', '--profile', profile, 'add', step.spec, ...(step.extra || [])]);
      if (r.ok) {
        const eng = enginesAfterInstall(b.package, runtime);
        record = {
          name: b.package,
          version: lockOf(b.package).version || b.version || null,
          tier: b.tier,
          spec: step.spec,
          via: step.label,
          status: 'ok',
          engines: eng,
          at: nowISO(),
        };
        break;
      }
      record = {
        name: b.package,
        tier: b.tier,
        spec: step.spec,
        via: step.label,
        status: 'failed',
        reason: String(r.stderr || r.stdout || 'unknown').slice(0, 400),
        at: nowISO(),
      };
    }

    if (record.engines?.verdict === 'no') {
      record.warning = `装上了，但 engines.dsh ${record.engines.range} 与本机 ${runtime} 不匹配——界面类插件请重点验面板`;
    }

    results.push(record);
    state.installed = (state.installed || []).filter(x => x.name !== record.name).concat(record);
    saveState(bundleDir, profile, state);

    if (record.status === 'ok') { summary.ok++; console.error(`[install] ok   ${record.name} (${record.via})`); }
    else { summary.failed.push(record.name); console.error(`[install] FAIL ${record.name}`); }
  }

  const after = readJSON(path.join(PROFILES, profile, 'package.json'), {});
  const mounted = after?.dsh?.profile?.bundles || [];
  summary.notMounted = batch.filter(b => !mounted.includes(b.package)).map(b => b.package);
  state.batches = (state.batches || []).filter(x => x.tier !== tier).concat(summary);
  saveState(bundleDir, profile, state);
  console.error(`[install] 批 ${tier}：${summary.ok}/${summary.total} 成功` +
    (summary.notMounted.length ? `，未挂载：${summary.notMounted.join(', ')}` : ''));
}

const failed = results.filter(r => r.status !== 'ok');
out({
  applied: true,
  profile,
  addOnly,
  total: results.length,
  ok: results.length - failed.length,
  failed: failed.map(r => r.name),
  preserved: preserved.map(p => ({ package: p.package, version: p.version, mounted: p.mounted })),
  warnings: results.filter(r => r.warning).map(r => ({ name: r.name, warning: r.warning })),
  results,
}, `[install] ${results.length - failed.length}/${results.length} 成功` +
  (failed.length ? `，失败：${failed.map(r => r.name).join(', ')}` : '') +
  (addOnly ? `；原有 ${preserved.length} 个包未改动` : ''));

if (failed.length) process.exitCode = 2;
