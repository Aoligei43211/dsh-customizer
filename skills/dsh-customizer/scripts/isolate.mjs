#!/usr/bin/env node
/**
 * isolate — 新建一个 profile 做变更，原 profile 原样保留。
 *
 * 两种基底：
 *   默认        从 desktop 的"空壳"起步（完整部署：只要包里那套）
 *   --from <p>  先完整复制现有 profile p 再往上加（增量部署：原有功能必须还在）
 *
 * 复制时跳过的只有 node_modules 和 pnpm 缓存这类可重建的东西——
 * 它们由 `dsh plugin --profile <name> install` 重新生成。
 * 其余文件（包括 cordis.patch.yml、compatibility.json）一律原样拷贝，
 * 因为"原有功能不动"包含"原有配置不动"。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  PROFILES, parseArgs, readJSON, sha256File, loadState, saveState, nowISO, out, die, dshCommand, listProfiles,
} from './lib.mjs';

const args = parseArgs();
const name = args.name ? String(args.name) : null;
if (!name) die('用法：isolate.mjs --name clone-YYYYMMDD-v1 [--from <现有profile>] [--bundle <dir>]');
if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) die(`profile 名必须是 kebab-case：${name}`);
if (name.startsWith('desktop')) die('desktop 是 Electron 保留 profile，换一个名字（推荐 clone-*）');

const profileDir = path.join(PROFILES, name);
if (fs.existsSync(profileDir)) die(`profile 已存在：${profileDir}（换名字，或先确认它是不是上次失败的残留）`);

const from = args.from ? String(args.from) : null;
const sourceDir = from ? path.join(PROFILES, from) : path.join(PROFILES, 'desktop');
if (from && !fs.existsSync(sourceDir)) {
  die(`要复制的来源 profile 不存在：${sourceDir}\n` +
    `现有 profile：${listProfiles().join(', ') || '（无）'}`, 5);
}

/** 复制 profile 目录，跳过可由 install 重建的部分。 */
const SKIP = new Set(['node_modules', '.pnpm-store', '.pnpm', '.cache']);
function copyProfile(src, dest, stats) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) { stats.skipped.push(entry.name); continue; }
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyProfile(s, d, stats);
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      stats.files++;
    } else {
      stats.skipped.push(entry.name);
    }
  }
}

let imported = null;
if (from) {
  const stats = { files: 0, skipped: [] };
  copyProfile(sourceDir, profileDir, stats);

  /** 基线清单：verify.mjs 靠它判断"原有插件一个都不能少"。 */
  const srcPkg = readJSON(path.join(sourceDir, 'package.json'), {});
  const baseline = {
    packages: Object.keys(srcPkg.dependencies || {}),
    mounted: srcPkg?.dsh?.profile?.bundles || [],
  };

  imported = {
    from,
    sourceDir,
    profileDir,
    filesCopied: stats.files,
    skippedRebuildable: stats.skipped,
    baselinePackages: baseline.packages.length,
    sourceHashes: {
      packageJson: sha256File(path.join(sourceDir, 'package.json')),
      cordisPatch: sha256File(path.join(sourceDir, 'cordis.patch.yml')),
    },
    copiedHashes: {
      packageJson: sha256File(path.join(profileDir, 'package.json')),
      cordisPatch: sha256File(path.join(profileDir, 'cordis.patch.yml')),
    },
  };
  const same =
    imported.sourceHashes.packageJson === imported.copiedHashes.packageJson &&
    imported.sourceHashes.cordisPatch === imported.copiedHashes.cordisPatch;
  imported.identical = same;
  if (!same) {
    die(`复制后哈希对不上，复制不可信：${JSON.stringify(imported, null, 2)}`, 6);
  }
  imported.baseline = baseline;
}

const desktopDir = path.join(PROFILES, 'desktop');
const guard = {
  packageJson: sha256File(path.join(desktopDir, 'package.json')),
  cordisPatch: sha256File(path.join(desktopDir, 'cordis.patch.yml')),
};

const bundleDir = args.bundle ? path.resolve(String(args.bundle)) : null;
const command = dshCommand(['plugin', '--profile', name, 'install']);

let state = null;
if (bundleDir) {
  // 必须带上 name 一起读写：statePath 按 bundle--profile 命名，
  // 漏传 profile 会让 verify 读不到这份 state（它会退化成 unavailable，静默不报错）。
  state = loadState(bundleDir, name);
  state.profile = name;
  state.profileDir = profileDir;
  state.rollbackPoint = { profile: 'desktop', dir: desktopDir, hashes: guard, at: nowISO() };
  if (from) {
    state.basedOn = {
      profile: from,
      dir: sourceDir,
      hashes: imported.sourceHashes,
      packages: imported.baseline.packages,
      mounted: imported.baseline.mounted,
      at: nowISO(),
    };
  }
  saveState(bundleDir, name, state);
}

out({
  profile: name,
  profileDir,
  exists: false,
  mode: from ? 'incremental-from' : 'fresh',
  imported,
  desktopGuard: guard,
  createCommand: from ? dshCommand(['plugin', '--profile', name, 'install']) : command,
  existingProfiles: listProfiles(),
  note: from
    ? `已从 ${from} 完整复制（${imported.filesCopied} 个文件），接下来用 install.mjs --add-only 只补缺的`
    : '先记录哈希，再执行 createCommand 初始化 profile；装包走 install.mjs',
}, from
  ? `[isolate] 已复制 ${from} → ${name}（${imported.filesCopied} 个文件，哈希校验一致）`
  : `[isolate] 目标 profile: ${name}\n下一步：${command}`);
