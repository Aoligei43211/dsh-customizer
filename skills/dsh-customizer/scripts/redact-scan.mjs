#!/usr/bin/env node
/**
 * redact-scan — 交付前扫一遍包里有没有不该带出去的东西。
 *
 * 命中任何一条即非零退出；红action.json 在带 export/ 时必须有审阅人。
 *
 * 用法：node redact-scan.mjs --bundle <dir> [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, readJSON, out } from './lib.mjs';

const args = parseArgs();
const bundleDir = path.resolve(args.bundle || '.');

const RULES = [
  { id: 'win-home', re: /C:\\\\Users\\\\[^\\\s"']+|C:\\Users\\[^\\\s"']+/g, why: 'Windows 用户目录绝对路径' },
  { id: 'posix-home', re: /\/home\/[A-Za-z0-9._-]+/g, why: 'Linux 家目录绝对路径' },
  { id: 'mac-home', re: /\/Users\/[A-Za-z0-9._-]+/g, why: 'macOS 家目录绝对路径' },
  { id: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{16,}/g, why: '疑似 API Key' },
  { id: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}/g, why: '疑似 GitHub Token' },
  { id: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g, why: '疑似 Slack Token' },
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, why: '私钥块' },
];

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, acc);
    else if (e.isFile()) acc.push(full);
  }
  return acc;
}

const hits = [];
for (const file of walk(bundleDir)) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
  for (const rule of RULES) {
    const found = text.match(rule.re);
    if (!found) continue;
    for (const sample of [...new Set(found)].slice(0, 3)) {
      hits.push({
        file: path.relative(bundleDir, file),
        rule: rule.id,
        why: rule.why,
        sample: sample.length > 60 ? sample.slice(0, 57) + '...' : sample,
      });
    }
  }
}

const problems = [];
if (hits.length) problems.push(`命中 ${hits.length} 处敏感串`);

const redaction = readJSON(path.join(bundleDir, 'redaction.json'), null);
const hasExport = fs.existsSync(path.join(bundleDir, 'export'));
if (hasExport) {
  if (!redaction) problems.push('有 export/ 但没有 redaction.json');
  else if (!redaction.reviewedBy || !redaction.reviewedAt) {
    problems.push('有 export/ 但 redaction.json 没有审阅人/审阅时间');
  }
}

out({
  bundle: bundleDir,
  files: walk(bundleDir).length,
  hits,
  problems,
  ok: problems.length === 0,
}, problems.length
  ? `[redact-scan] 不能交付：${problems.join('；')}`
  : `[redact-scan] 干净（扫了 ${walk(bundleDir).length} 个文件）`);

if (problems.length) process.exit(2);
