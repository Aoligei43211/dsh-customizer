#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { KIT_HOME, PROFILES, parseArgs, readJSON, writeJSON, nowISO, out, listProfiles } from './lib.mjs';

const args = parseArgs();
const registryPath = path.join(KIT_HOME, 'versions.json');
const registry = readJSON(registryPath, { format: 'dsh-kit-versions/v1', versions: [] });

const rows = listProfiles().map(name => {
  const dir = path.join(PROFILES, name);
  const pkg = readJSON(path.join(dir, 'package.json'), {});
  let mtime = null;
  try { mtime = fs.statSync(dir).mtime.toISOString(); } catch { /* ignore */ }
  const known = (registry.versions || []).find(v => v.name === name) || {};
  return {
    name,
    bundles: (pkg?.dsh?.profile?.bundles || []).length,
    packages: Object.keys(pkg.dependencies || {}).length,
    createdAt: known.createdAt || mtime,
    sourceBundle: known.sourceBundle || null,
    dshVersion: known.dshVersion || null,
    status: known.status || 'unregistered',
  };
}).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

if (args.register) {
  const name = String(args.register);
  const row = rows.find(r => r.name === name);
  if (!row) { console.error(`[versions] 不存在：${name}`); process.exit(1); }
  registry.versions = (registry.versions || []).filter(v => v.name !== name).concat({
    name,
    createdAt: row.createdAt,
    sourceBundle: args.bundle ? String(args.bundle) : null,
    dshVersion: args.runtime ? String(args.runtime) : null,
    status: args.status ? String(args.status) : 'ok',
    registeredAt: nowISO(),
  });
  writeJSON(registryPath, registry);
  console.error(`[versions] 已登记 ${name}`);
}

out({ registry: registryPath, profiles: rows },
  `[versions] ${rows.length} 个 profile${rows.length ? '：' + rows.map(r => r.name).join(', ') : ''}`);
