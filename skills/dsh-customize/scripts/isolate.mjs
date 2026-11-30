#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  PROFILES, parseArgs, sha256File, loadState, saveState, nowISO, out, die, dshCommand, listProfiles,
} from './lib.mjs';

const args = parseArgs();
const name = args.name ? String(args.name) : null;
if (!name) die('用法：isolate.mjs --name clone-YYYYMMDD-v1 [--bundle <dir>]');
if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) die(`profile 名必须是 kebab-case：${name}`);
if (name.startsWith('desktop')) die('desktop 是 Electron 保留 profile，换一个名字（推荐 clone-*）');

const profileDir = path.join(PROFILES, name);
const exists = fs.existsSync(profileDir);
if (exists) die(`profile 已存在：${profileDir}（换名字，或先确认它是不是上次失败的残留）`);

const desktopDir = path.join(PROFILES, 'desktop');
const guard = {
  packageJson: sha256File(path.join(desktopDir, 'package.json')),
  cordisPatch: sha256File(path.join(desktopDir, 'cordis.patch.yml')),
};

const bundleDir = args.bundle ? path.resolve(String(args.bundle)) : null;
const command = dshCommand(['plugin', '--profile', name, 'install']);

let state = null;
if (bundleDir) {
  state = loadState(bundleDir);
  state.profile = name;
  state.profileDir = profileDir;
  state.rollbackPoint = { profile: 'desktop', dir: desktopDir, hashes: guard, at: nowISO() };
  saveState(bundleDir, state);
}

out({
  profile: name,
  profileDir,
  exists,
  desktopGuard: guard,
  createCommand: command,
  existingProfiles: listProfiles(),
  note: '先记录哈希，再执行 createCommand 初始化 profile；装包走 install.mjs',
}, `[isolate] 目标 profile: ${name}\n下一步：${command}`);
