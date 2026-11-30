#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { PROFILES, parseArgs, out, die, listProfiles } from './lib.mjs';

const args = parseArgs();
const profiles = listProfiles();

if (args.remove) {
  const name = String(args.remove);
  if (name === 'desktop') die('拒绝删除 desktop profile');
  const dir = path.join(PROFILES, name);
  if (!fs.existsSync(dir)) die(`不存在：${dir}`);
  if (!args.apply) {
    out({ wouldRemove: dir }, `[rollback] 预演：将删除 ${dir}（加 --apply 执行）`);
    process.exit(0);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  out({ removed: dir }, `[rollback] 已删除 ${dir}`);
  process.exit(0);
}

if (args.to) {
  const name = String(args.to);
  const dir = path.join(PROFILES, name);
  if (!profiles.includes(name)) die(`不存在：${name}。可选：${profiles.join(', ')}`);
  out({
    target: name,
    dir,
    howTo: `退出当前 DSH，用 dsh --profile ${name} 启动；或在桌面端的 profile 切换里选它`,
    note: '回滚粒度是整个 profile；当前版本不要删，留着做对照',
  }, `[rollback] 回滚到 ${name}`);
  process.exit(0);
}

out({
  profiles,
  usage: {
    list: 'rollback.mjs',
    to: 'rollback.mjs --to <name>',
    remove: 'rollback.mjs --remove <name> --apply',
  },
}, `[rollback] 现有 profile：${profiles.join(', ') || '(无)'}`);
