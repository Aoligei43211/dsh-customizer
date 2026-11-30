# dsh-customize

Ship a DeepSeek Harness setup from one machine to another — packaged as an agent skill.

`dsh-customize` installs one skill, `/dsh-customize`, that teaches the agent three routes:
pack a working DSH into a portable bundle, deploy someone else's bundle, or design a new one
from scratch.

## Install

```bash
dsh plugin --profile <profile> add dsh-customize
```

Restart DSH. The skill lands in `~/.agents/skills/dsh-customize`, which DSH already scans.
Invoke it with `/dsh-customize`, or just describe the task and let it route.

## Three routes, one question

The skill asks exactly one thing: **do you have a bundle?**

| Route | Use when | Produces |
| --- | --- | --- |
| [pack](skills/dsh-customize/pack.md) | you want to hand your setup to someone | a bundle: manifest, lock, procedure, verify, failure notes, redaction |
| [deploy](skills/dsh-customize/deploy.md) | someone handed you a bundle | a working profile plus a human-readable receipt |
| [design](skills/dsh-customize/design.md) | you are starting from nothing | a chosen plan, after requirement work |

`deploy` is the execution core: preflight → isolate → install in tiers → verify → receipt.
`pack` and `design` reuse it instead of writing their own install loop.

## The bundle format

A valid bundle is seven files. Each answers one question.

| File | Question |
| --- | --- |
| `bundle.json` | what is this package, and what DSH does it target |
| `manifest.json` | what should the profile look like (with `tier` and `notIncluded`) |
| `plugins.lock.json` | which exact versions, and where to roll back to |
| `procedure.md` | how to install it, step by step, with completion criteria |
| `verify.md` | what counts as success — objective evidence only |
| `failure-notes.md` | what went wrong before, and how it was fixed |
| `redaction.json` | what was removed before handing it over |

## Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `skillsDir` | `$DSH_AGENTS_HOME` or `~/.agents` | base directory; the skill goes to `<skillsDir>/skills/dsh-customize` |
| `installSkill` | `true` | set `false` to mount the plugin without writing any file |

## What the plugin does not do

No tool registration, no UI, no network request, no profile mutation. The only side effect is
writing the skill files once per version, stamped with `.bundled-version`. The copy is written
by hand rather than with `fs.cpSync`, which fail-fasts the process on some repackaged Node
runtimes instead of throwing.

## Uninstall

```bash
dsh plugin --profile <profile> remove dsh-customize
```

The skill stays on disk — `~/.agents/skills/dsh-customize` is left in place on purpose so you
can read, edit or diff it. Delete that directory yourself if you want it gone.

## Compatibility

- DSH `>=0.1.5-rc.2 <0.3.0-0`
- Node `>=22`
- Windows, macOS, Linux — the bundled scripts use Node built-ins only and degrade to printing
  commands when the `dsh` CLI is not on `PATH`

## License

MIT
