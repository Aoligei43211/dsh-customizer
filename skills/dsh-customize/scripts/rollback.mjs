#!/usr/bin/env node
/**
 * rollback — 版本管理与回滚。
 *
 * 设计原则（肯定式）：**旧版本原样保留，靠"切换启动目标"回到过去。**
 * 要清理时用 `--archive`：目录移进 `~/.dsh/dsh-kit/trash/`，随时可以移回来。
 * 本脚本不删除任何东西——真正的清理留给用户在文件管理器里做。
 */
import fs from 'node:fs';
import path from 'node:path';
import { KIT_HOME, PROFILES, parseArgs, out, die, listProfiles } from './lib.mjs';

const args = parseArgs();
const profiles = listProfiles();
const TRASH = path.join(KIT_HOME, 'trash');

if (args.archive) {
  const name = String(args.archive);
  if (name === 'desktop') die('desktop 是宿主保留 profile，保持原样即可');
  const dir = path.join(PROFILES, name);
  if (!fs.existsSync(dir)) die(`不存在：${dir}`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(TRASH, `${name}-${stamp}`);

  if (!args.apply) {
    out({ wouldArchive: dir, to: dest }, `[rollback] 预演：把 ${name} 归档到回收站（加 --apply 执行）`);
    process.exit(0);
  }

  fs.mkdirSync(TRASH, { recursive: true });
  fs.renameSync(dir, dest);
  out({
    archived: name,
    from: dir,
    to: dest,
    restore: `node scripts/rollback.mjs --restore "${dest}"`,
  }, `[rollback] ${name} 已归档到 ${dest}（随时可以移回来）`);
  process.exit(0);
}

if (args.restore) {
  const from = path.resolve(String(args.restore));
  if (!fs.existsSync(from)) die(`不存在：${from}`);
  const name = path.basename(from).replace(/-\d{4}-\d{2}-\d{2}T.*$/, '');
  const dest = path.join(PROFILES, name);
  if (fs.existsSync(dest)) die(`目标已存在，先给它换个名字：${dest}`);
  if (!args.apply) {
    out({ wouldRestore: from, to: dest }, `[rollback] 预演：把归档移回 ${dest}（加 --apply 执行）`);
    process.exit(0);
  }
  fs.mkdirSync(PROFILES, { recursive: true });
  fs.renameSync(from, dest);
  out({ restored: name, to: dest }, `[rollback] ${name} 已恢复`);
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
    note: '回滚 = 切换启动目标。所有旧版本都原样保留，随时可以切回去。',
  }, `[rollback] 切回 ${name}（旧版本原样保留）`);
  process.exit(0);
}

out({
  profiles,
  trash: TRASH,
  usage: {
    list: 'rollback.mjs',
    switchTo: 'rollback.mjs --to <name>',
    archive: 'rollback.mjs --archive <name> --apply',
    restore: 'rollback.mjs --restore <归档路径> --apply',
  },
}, `[rollback] 现有 profile：${profiles.join(', ') || '(无)'}`);
