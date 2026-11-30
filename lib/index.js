/**
 * dsh-customizer — package, deploy and design DeepSeek Harness configurations.
 *
 * The plugin has exactly one job: put the bundled `dsh-customizer` agent skill
 * on disk where DSH already scans for skills, so the model can use it.
 *
 * Deliberate choices:
 *   - the skill lands in the shared agents home (`~/.agents/skills`), not in an
 *     in-memory provider, so the user can read, edit, diff or delete it;
 *   - the write is idempotent and stamped, so upgrading the plugin refreshes
 *     the skill but re-loading the same version does nothing;
 *   - no network, no credentials, no profile mutation, no tool registration.
 *
 * @module dsh-customizer
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'dsh-customizer';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED = path.join(HERE, '..', 'skills', 'dsh-customizer');
const SKILL_NAME = 'dsh-customizer';

/** Read the version instead of hard-coding it, so package.json stays the only source. */
function version() {
  try {
    return JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

/**
 * Recursive copy, written by hand on purpose.
 *
 * `fs.cpSync` is not used: on some repackaged Node runtimes it fail-fasts the
 * whole process instead of throwing, which would take DSH down with it.
 */
function copyTree(from, to, ctx) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyTree(source, target, ctx);
    } else if (entry.isFile()) {
      fs.copyFileSync(source, target);
    } else {
      ctx?.logger?.warn?.(`[dsh-customizer] skipped non-regular entry: ${entry.name}`);
    }
  }
}

/** Resolve the shared agents root: explicit config, then $DSH_AGENTS_HOME, then ~/.agents. */
function agentsHome(config) {
  if (config && typeof config.skillsDir === 'string' && config.skillsDir.length > 0) return config.skillsDir;
  if (process.env.DSH_AGENTS_HOME) return process.env.DSH_AGENTS_HOME;
  return path.join(os.homedir(), '.agents');
}

/** Copy the bundled skill into the agents home once per version. Never throws. */
export function apply(ctx, config) {
  if (config && config.installSkill === false) return;

  try {
    if (!fs.existsSync(BUNDLED)) return;

    const dest = path.join(agentsHome(config), 'skills', SKILL_NAME);
    const stamp = path.join(dest, '.bundled-version');
    const current = version();

    let installed = null;
    try {
      installed = fs.readFileSync(stamp, 'utf8').trim();
    } catch {
      installed = null;
    }
    if (installed === current) return;

    copyTree(BUNDLED, dest, ctx);
    fs.writeFileSync(stamp, `${current}\n`, 'utf8');

    ctx?.logger?.info?.(`[dsh-customizer] skill ${current} installed to ${dest}`);
  } catch (error) {
    // Prefix + stack: an unprefixed "boot: entry failed" tells nobody anything.
    const detail = error instanceof Error ? (error.stack || error.message) : String(error);
    ctx?.logger?.warn?.(`[dsh-customizer] skill not installed: ${detail}`);
  }
}
