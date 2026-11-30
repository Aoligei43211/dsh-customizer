#!/usr/bin/env node
/**
 * install — 分批安装，每批结束给一次小结。
 *
 * 单包失败按阶梯走：原 spec → 降到 lock 精确版本 → 换 registry → 才跳过。
 * 装完自己读一下包的 engines.dsh：`dsh plugin` 只是转发给 pnpm，它不认识这个字段。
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

const commands = plan.map(b => dshCommand(['plugin', '--profile', profile, 'add', b.spec]));

if (!apply) {
  out({
    applied: false,
    profile,
    tiers,
    plan: plan.map((b, i) => ({ tier: b.tier, package: b.package, ladder: ladder(b), command: commands[i] })),
    cliAvailable: Boolean(findDsh()),
  }, `[install] 预演：${plan.length} 个包，加 --apply 才执行`);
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
  const batch = plan.filter(b => b.tier === tier);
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
  total: results.length,
  ok: results.length - failed.length,
  failed: failed.map(r => r.name),
  warnings: results.filter(r => r.warning).map(r => ({ name: r.name, warning: r.warning })),
  results,
}, `[install] ${results.length - failed.length}/${results.length} 成功` +
  (failed.length ? `，失败：${failed.map(r => r.name).join(', ')}` : ''));

if (failed.length) process.exitCode = 2;
