#!/usr/bin/env node
/**
 * dsh-pack — 把目录打成压缩包。
 *
 * 固定中文 UTF-8 文件名（zip 规范的本意；Windows 解压不乱码），
 * 只用 Node 内置模块，跨 Windows / macOS / Linux。
 *
 * 用法：
 *   node dsh-pack.mjs --from <目录> [--out <文件.zip>] [--exclude a,b]
 *
 * 退出码：0 成功；1 用法/IO 错误。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function parseArgs(argv = process.argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const n = argv[i + 1];
      if (n !== undefined && !String(n).startsWith('--')) { out[k] = n; i++; }
      else out[k] = true;
    }
  }
  return out;
}

function walk(dir, base = dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, acc);
    else if (entry.isFile()) acc.push(full);
  }
  return acc;
}

function dosTime(d) {
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31);
  const date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, date };
}

export function makeZip(fromDir, outFile, exclude = []) {
  const root = path.resolve(fromDir);
  const skip = new Set(exclude);
  const files = walk(root)
    .map(f => path.relative(root, f).split(path.sep).join('/'))
    .filter(rel => !skip.has(rel) && !rel.split('/').some(seg => seg === 'node_modules' || seg === '.git' || seg === '.state'))
    .sort();

  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const rel of files) {
    const source = path.join(root, rel);
    const raw = fs.readFileSync(source);
    const crc = zlib.crc32(raw) >>> 0;
    const stored = zlib.deflateRawSync(raw, { level: 9 });
    const useStored = stored.length >= raw.length;
    const body = useStored ? raw : stored;
    const method = useStored ? 0 : 8;
    const name = Buffer.from(rel, 'utf8');
    const { time, date } = dosTime(fs.statSync(source).mtime);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);

  fs.writeFileSync(outFile, Buffer.concat([...locals, centralBuf, end]));
  return { outFile, files: files.length, bytes: fs.statSync(outFile).size };
}

/**
 * 默认文件名按包内容起：`<name>-<version>.zip`，落在目录的同级。
 * 没有 bundle.json（不是配置包）就退回目录名。--out 始终优先。
 */
function defaultOutName(dir) {
  try {
    const raw = fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8').replace(/^\uFEFF/, '');
    const b = JSON.parse(raw);
    const clean = s => String(s || '').trim().replace(/[^\w.+-]+/g, '-').replace(/^-+|-+$/g, '');
    const name = clean(b.name);
    const ver = clean(b.version);
    if (name) return path.join(path.dirname(dir), `${name}${ver ? `-${ver}` : ''}.zip`);
  } catch { /* 不是配置包 */ }
  return `${dir}.zip`;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('dsh-pack.mjs')) {
  const args = parseArgs();
  if (!args.from) {
    console.error('用法：node dsh-pack.mjs --from <目录> [--out <文件.zip>] [--exclude a,b]');
    process.exit(1);
  }
  const from = path.resolve(String(args.from));
  if (!fs.existsSync(from)) { console.error(`目录不存在：${from}`); process.exit(1); }
  const out = args.out ? path.resolve(String(args.out)) : defaultOutName(from);
  const exclude = args.exclude ? String(args.exclude).split(',').map(s => s.trim()) : [];
  console.error(`[pack] 输出：${out}`);
  const result = makeZip(from, out, exclude);
  console.log(JSON.stringify(result, null, 2));
}
