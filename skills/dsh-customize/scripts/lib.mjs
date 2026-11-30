import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

export const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
export const KIT_HOME = path.join(DSH_HOME, 'dsh-kit');
export const PROFILES = path.join(DSH_HOME, 'profiles');

export function readJSON(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

export function writeJSON(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

export function sha256File(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
  catch { return null; }
}

export function nowISO() { return new Date().toISOString(); }

export function parseArgs(argv = process.argv) {
  const out = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const n = argv[i + 1];
      if (n !== undefined && !String(n).startsWith('--')) { out[k] = n; i++; }
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

export function out(obj, human) {
  console.log(JSON.stringify(obj, null, 2));
  if (human) console.error(human);
}

export function die(msg, code = 1) {
  console.error('[dsh-kit] ' + msg);
  process.exit(code);
}

let _dsh;
export function findDsh() {
  if (_dsh !== undefined) return _dsh;
  const win = process.platform === 'win32';
  for (const cand of win ? ['dsh', 'dsh.cmd', 'dsh.exe'] : ['dsh']) {
    try {
      const r = spawnSync(cand, ['--version'], { shell: win, encoding: 'utf8', timeout: 20000 });
      if (r.status === 0) { _dsh = cand; return _dsh; }
    } catch { /* keep trying */ }
  }
  _dsh = null;
  return _dsh;
}

const q = s => (/\s/.test(String(s)) ? `"${s}"` : String(s));

export function runDsh(args, timeout = 900000) {
  const bin = findDsh();
  if (!bin) return { ok: false, status: null, stdout: '', stderr: 'dsh CLI 不在 PATH 上' };
  try {
    const r = spawnSync(bin, args, {
      shell: process.platform === 'win32',
      encoding: 'utf8',
      timeout,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { ok: r.status === 0, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
  } catch (e) {
    return { ok: false, status: null, stdout: '', stderr: String(e && e.message) };
  }
}

export function dshCommand(args) {
  return ['dsh', ...args].map(q).join(' ');
}

export function statePath(bundleDir) {
  return path.join(bundleDir, '.state', 'state.json');
}

export function loadState(bundleDir) {
  return readJSON(statePath(bundleDir), {
    bundle: path.basename(bundleDir),
    createdAt: nowISO(),
    rollbackPoint: null,
    runtime: null,
    installed: [],
  });
}

export function saveState(bundleDir, state) {
  writeJSON(statePath(bundleDir), state);
  return state;
}

export function listProfiles() {
  try {
    return fs.readdirSync(PROFILES, { withFileTypes: true })
      .filter(d => d.isDirectory() && d.name !== 'node_modules')
      .map(d => d.name);
  } catch { return []; }
}
