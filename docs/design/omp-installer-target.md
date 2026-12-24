# omp installer target — design

> Status: design, not yet implemented. omp = [oh-my-pi](https://github.com/can1357/oh-my-pi)
> (Stencil Labs), a terminal coding agent at [omp.sh](https://omp.sh/docs). Adding codegraph
> support = one new installer target, per the standard
> "one new file in `targets/` + one entry in `registry.ts`" rule.
>
> Facts below were verified against omp.sh/docs **and the oh-my-pi source tree**
> (2026-12-24): `packages/utils/src/dirs.ts`, `packages/coding-agent/src/discovery/builtin.ts`,
> `…/discovery/claude.ts`, `…/discovery/mcp-json.ts`, `…/capability/index.ts`,
> `…/config/mcp-schema.json`.

## Summary

`codegraph install` cannot target omp today: `ALL_TARGETS` (`src/installer/targets/registry.ts:32-53`)
has 20 targets and none is omp; there are no omp/oh-my-pi references anywhere in `src/`.
omp is MCP-capable with a Claude-compatible `mcpServers` shape, so support is a small,
well-templated target — closest analogs are `pi.ts` (agent-dir layout, same `mcp.json`
filename, same `AGENTS.md` instructions convention) and the `json-config.ts` writer family
(Bob/Droid/Windsurf/Qwen/Kimi/Qoder/Pi).

omp reuses **pi's environment-variable names** (`PI_CODING_AGENT_DIR`, `PI_CONFIG_DIR`,
`PI_PROXY`, …) against its own defaults — so the env-override plumbing the `pi` target
already set up covers most of this, but with three genuinely new considerations:

1. the two agents resolve **different default directories** from the same variable, and
   when both agents are pointed at one directory the two targets end up managing the
   **same file** (see "Shared variable" below);
2. **named profiles** relocate omp's user-level config entirely (`~/.omp/profiles/<name>/agent`),
   and `PI_CODING_AGENT_DIR` is ignored under them;
3. omp reads other tools' **project-level** MCP configs with documented first-wins
   precedence, which changes what uninstall and `detect()` honestly mean.

## omp facts (verified against omp.sh/docs + oh-my-pi source, 2026-12)

| Fact | Value | Source |
|---|---|---|
| MCP config, project | `.omp/mcp.json` in the project root (cwd only — no ancestor walk; `.omp/.mcp.json` also read for compatibility) | [/docs/mcp](https://omp.sh/docs/mcp), `discovery/builtin.ts:251-256` |
| MCP config, user | `~/.omp/agent/mcp.json`; with a named profile, `~/.omp/profiles/<name>/agent/mcp.json` — a profile sees **only** its own file, never the default profile's | [/docs/mcp](https://omp.sh/docs/mcp) |
| MCP entry shape | `{ "mcpServers": { "<name>": { "command", "args", "env"?, "cwd"? } } }` — stdio via `command`+`args` (`type: "stdio"` optional), remote via `url` (either/or) | [/docs/mcp](https://omp.sh/docs/mcp) |
| File format | plain JSON (`/mcp add` writes it; hand-editable). No JSONC requirement | [/docs/mcp](https://omp.sh/docs/mcp) |
| MCP server precedence | `.omp/mcp.json` (project) → omp extensions → `.claude/mcp.json`/`.claude/.mcp.json` → plugins/`.codex/config.toml` → `opencode.json(c)` → root `mcp.json`/`.mcp.json`. **"When two sources define the same server, the first one wins. Definitions are not merged."** | [/docs/mcp](https://omp.sh/docs/mcp) |
| Agent dir env override | `PI_CODING_AGENT_DIR` — "Full path of the folder that holds settings, sign-ins, and sessions", default `~/.omp/agent`, **default profile only** | [/docs/env](https://omp.sh/docs/env), `utils/dirs.ts:577-581` |
| Home config-dir name override | `PI_CONFIG_DIR` — "Name of omp's folder in your home directory", default `.omp`. A **name**, not a path. Home-directory only; the project folder is always `<cwd>/.omp` | [/docs/env](https://omp.sh/docs/env), `utils/dirs.ts:395-398,803-805` |
| Profile env | `OMP_PROFILE` (canonical, wins even when explicitly empty) or legacy `PI_PROFILE`; `default`/blank → default profile. Resolved at process start, so it relocates everything user-level, MCP included | `utils/dirs.ts:101-130` |
| MCP env vars | `OMP_MCP_STARTUP_TIMEOUT_MS` (initial-discovery window, default **250 ms**; `0` waits for connections to settle), `OMP_MCP_TIMEOUT_MS` (30 s), `OMP_MCP_REQUIRE_READY`. Interactive sessions connect MCP in the background and the **first turn waits up to 1.5 s** for startup | [/docs/env](https://omp.sh/docs/env), [/docs/mcp](https://omp.sh/docs/mcp) |
| Server process model | OMP sessions do **not** spawn MCP servers; the per-user **omp daemon** hosts them, starting a stdio server on first use. A server without `cwd` is shared per project | [/docs/mcp](https://omp.sh/docs/mcp) |
| Instructions chain (per directory, first wins) | `.omp/AGENTS.md` → `.claude/CLAUDE.md` → `.agents/AGENTS.md`/`.agent/AGENTS.md` → `AGENTS.md` → `CLAUDE.md`; one project file per directory; files in different directories all load, outermost first | [/docs/context-files](https://omp.sh/docs/context-files) |
| Instructions file, user | `~/.omp/agent/AGENTS.md` (then `~/.agents/AGENTS.md` as fallback); under a named profile, `~/.omp/profiles/<name>/agent/AGENTS.md` | [/docs/context-files](https://omp.sh/docs/context-files) |
| Cross-agent reads | omp reads a project's Claude `.claude/mcp.json`/`.claude/.mcp.json`, `.codex/config.toml` `[mcp_servers.*]`, and `opencode.json(c)` (both flat `mcp` and nested `mcp.servers`, `{env:VAR}` substitutions), plus root `mcp.json`/`.mcp.json`; `CLAUDE.md`/`AGENTS.md` for instructions; session import via `omp --from-claude`/`--from-codex` | [/docs/coming-from](https://omp.sh/docs/coming-from) |
| Not read | `~/.claude`, `~/.codex`, `~/.config/opencode`, `~/.pi`, and other tools' home directories | [/docs/coming-from](https://omp.sh/docs/coming-from) |
| Reload after hand edit | "After you edit the file, run `/mcp reload`" — a running omp session does not pick up `mcp.json` changes on its own | [/docs/mcp](https://omp.sh/docs/mcp) |

Two implications worth stating up front:

1. **On a project where codegraph is already wired into Claude Code** (`.claude/mcp.json`
   or root `.mcp.json`) **or opencode**, omp picks the server up from those files with
   lower precedence than `.omp/mcp.json` — no double registration is possible (first
   source wins, definitions are not merged). The omp target's value is: user-level
   installs, machines where only omp runs, and explicit uninstall control of the
   omp-owned entry.
2. **First-turn tool availability** — interactive omp connects MCP servers in the
   background; the first turn waits up to 1.5 s for startup. CodeGraph's server takes
   ~2–3 s (re-exec + SQLite open; the P2 startup-latency issue in
   `docs/design/agent-codegraph-adoption.md`), so the first turn may run without
   codegraph tools and they arrive on a later turn. Not a defect — same class of
   behavior as Claude Code's background connect — but it belongs in the install notes
   line, with `OMP_MCP_STARTUP_TIMEOUT_MS=0` documented for users who want omp to wait.

## Design

### Registry + types

- `src/installer/targets/types.ts`: add `'omp'` to the `TargetId` union (line 22).
- `src/installer/targets/registry.ts`: add `ompTarget` at the **end**, after `piTarget`
  (append keeps existing ordering stable; pi-adjacent grouping reads naturally).
- `src/installer/targets/omp.ts`: new file, modeled on `pi.ts`.

### Paths

```ts
function configDir(loc: Location): string {
  if (loc === 'global') {
    // PI_CONFIG_DIR renames the folder under home — a NAME, not a path. Trim only;
    // never path-resolve or ~-expand it (omp's utils/dirs.ts:395-398 reads it the
    // same way: `process.env.PI_CONFIG_DIR || CONFIG_DIR_NAME`).
    const root = path.join(os.homedir(), process.env.PI_CONFIG_DIR?.trim() || '.omp');
    // Named profiles derive their own agent dir and ignore PI_CODING_AGENT_DIR
    // (utils/dirs.ts:577-581). OMP_PROFILE is canonical and wins over PI_PROFILE;
    // 'default', empty, or blank selects the default profile.
    const profile = ompProfileFromEnv(); // reads OMP_PROFILE ?? PI_PROFILE
    if (profile) return path.join(root, 'profiles', profile, 'agent');
    // The agent-dir override goes through the shared helper so blank values count
    // as unset and `~`/`~/` expand (#1627 silent-no-op class).
    return configDirFromEnv('PI_CODING_AGENT_DIR', path.join(root, 'agent'));
  }
  return path.join(process.cwd(), '.omp');
}

const mcpJsonPath      = (loc: Location) => path.join(configDir(loc), 'mcp.json');
const instructionsPath = (loc: Location) => loc === 'global'
  ? path.join(configDir('global'), 'AGENTS.md')
  : path.join(process.cwd(), 'AGENTS.md');
```

- Global MCP: `<agentDir>/mcp.json` — named profile first (when `OMP_PROFILE`/`PI_PROFILE`
  says so), else `PI_CODING_AGENT_DIR` via `configDirFromEnv`, else
  `~/.omp/agent/mcp.json`, with the home `.omp` segment renamable via `PI_CONFIG_DIR`.
  Same variable as pi.ts, **omp's fallback** (`~/.omp/agent`, not `~/.pi/agent`).
- Local MCP: `.omp/mcp.json` in the project root. Verified from omp source: the project
  folder is always `<cwd>/.omp` (`utils/dirs.ts:803-805` — `getProjectAgentDir` joins
  `CONFIG_DIR_NAME` unconditionally); `PI_CONFIG_DIR` never touches it. (This was open
  question 2; now settled.)
- Instructions: global → `<agentDir>/AGENTS.md` (omp's user context file, profile-scoped
  like the MCP config); local → project-root `AGENTS.md`. Root `AGENTS.md` is in omp's
  chain at priority 4 of 5; note that a same-directory `.omp/AGENTS.md` would shadow it,
  which is why the block goes to the root file (the `.omp/` folder is ours to write but
  a user's own `.omp/AGENTS.md` must keep winning its directory). Same split as pi.ts.
- **Profile caveat, honestly stated**: the installer can only follow the profile *env
  vars*. A user who selects a profile solely via the `omp --profile <name>` flag still
  reads `~/.omp/profiles/<name>/agent/mcp.json`, which this install does not touch. The
  install notes line and the README row must say: a global omp install covers the
  **default profile** (or the profile named by `OMP_PROFILE`/`PI_PROFILE` in the
  environment); other profiles need their own entry, made by launching under them and
  running `/mcp add`, or by copying the row to
  `~/.omp/profiles/<name>/agent/mcp.json`.

#### Shared `PI_CODING_AGENT_DIR` with pi — one file, two owners

If a user has both pi and omp and points both at the same `PI_CODING_AGENT_DIR`, the two
targets manage the **same `mcp.json` and the same `AGENTS.md`** — same directory, same
filenames, there is nothing to collide or not collide; it is one file. Consequences the
design must own:

- pi's entry carries `exposure: "direct"`; `upsertCodegraphServer` only fills keys an
  existing entry is missing, so once pi has installed, omp's re-install leaves
  `exposure` in place. omp's `mcp-schema.json` declares the stdio server
  `additionalProperties: false` with no `exposure` field — the shared entry is
  schema-invalid for omp. Whether omp's loader tolerates unknown keys at runtime (its
  discovery parsers read known fields and ignore the rest, but the schema validator
  gates editor tooling) **must be verified in the smoke test** before shipping; if it
  does not, the omp target must refuse to write into a file whose `codegraph` entry
  already carries `exposure`, and say so.
- `codegraph uninstall --target pi` removes the server omp is still configured to read,
  and vice versa. This is inherent to a shared file; the uninstall notes line for both
  targets should say so when the agent dir is shared.

### MCP entry

Reuse `json-config.ts` (`hasCodegraphServer` / `upsertCodegraphServer` /
`removeCodegraphServer`) — omp's shape is plain `mcpServers`, identical to the
Claude-family layout that writer already handles. `jsonc-parser` round-trips plain JSON
without adding comments, so no format concern. Build the server config with
`getStdioServerConfig()` — which returns the same bare launcher every JSON target
writes, **not** the npx form:

```json
{
  "mcpServers": {
    "codegraph": { "command": "codegraph", "args": ["serve", "--mcp"] }
  }
}
```

`printConfig(loc)` prints exactly this entry (the snippet's parsed
`mcpServers.codegraph` must deep-equal what `install` writes — see the parity test
below). There is **no Windows shim on this path**: the `codegraph.cmd` spelling exists
only for the prompt-hook command; every JSON target ships the bare `codegraph` name, and
whether omp (Bun-hosted) resolves `codegraph` through PATHEXT on Windows is a smoke-test
question, not an assumption.

Deliberately **not** written:

- **No `exposure`/`codemode` key.** Pi's entry carries `exposure: "direct"` because pi's
  codemode default hides tools from the model. omp's documented shape is plain
  `{command, args}` with no such field — omp declares MCP tools natively. (The shared-dir
  case above is the one way an `exposure` can still end up in omp's file, and it is
  handled there.)
- **No `$schema` injection.** If the user's file carries omp's `$schema` link we leave it
  untouched; we never add keys beyond `mcpServers.codegraph`.
- **No `--path` injection.** omp does not spawn MCP servers from the session at all —
  the per-user **omp daemon** hosts them, and a stdio server without `cwd` is shared per
  project, which implies the spawn cwd is the project directory but is nowhere stated.
  The Cursor quirk is not documented for omp. Add `--path` only if a real-omp smoke test
  proves the server's project resolution is wrong, mirroring how the Cursor target earns
  it.
- **No `autoAllow` surface** (no allowlist concept documented) and **no prompt hook**
  (`supportsPromptHook` unset — no omp hook analog found; stream rules are not a
  prompt hook).

`uninstall` follows the house rule: remove only `mcpServers.codegraph`, preserve siblings,
delete a file that has nothing left in it via `removeFileUnlessLinked`, strip the
instructions block via `removeInstructionsEntry`, and be safe on never-installed configs
(`not-found` actions). `detect()` stays read-only and quiet (issue #1870): `installed` =
agent dir / project `.omp/` presence; `alreadyConfigured` = `hasCodegraphServer` at the
location's `mcp.json`.

**What uninstall and detect honestly mean under omp's cross-agent reads.** Because omp
loads a project's Claude/opencode/root MCP configs with first-wins precedence:

- Uninstalling the omp target from a project whose root `.mcp.json` also carries
  codegraph leaves the server **loaded in omp** (it now resolves from the lower-priority
  source). `--check` reports unconfigured; tools keep working. This must be an uninstall
  note, not a surprise: "omp also reads this project's Claude/OpenCode MCP configs, so
  the server may still be available from those."
- `detect('local').alreadyConfigured` deliberately checks **omp's own files only** —
  the qoder precedent (`__tests__/installer-targets.test.ts:4309-4319`, "a local install
  stays out of the .mcp.json Claude Code shares"). Consequence: installing omp where
  Claude's `.mcp.json` already has codegraph logs "Added" rather than "Updated"; that is
  accepted and documented here rather than papered over.

### instructions-template.ts / server-instructions.ts

Unchanged. The MCP `initialize` instructions are client-agnostic and remain the single
source of truth for tool guidance; the block written into `AGENTS.md` is the standard
`CODEGRAPH_INSTRUCTIONS_BLOCK` marker-fenced short block via `upsertInstructionsEntry`
(names the tool + the CLI for subagents and non-MCP harnesses — noting omp's own docs
say subagents do not receive `AGENTS.md` but do receive `RULES.md`/`CLAUDE.md`; the
block's non-MCP-harness audience still justifies the file).

## Contract tests

Adding `'omp'` to the union + registry runs the ~47 parameterized contract tests in
`__tests__/installer-targets.test.ts` automatically (install idempotency, sibling
preservation, uninstall-reverses-install, byte-equal re-run `unchanged`, partial-state
recovery). Explicit additions:

- **`JSON_TARGETS` row** (the table at `__tests__/installer-targets.test.ts:4080-4088`
  that pins every JSON target's documented paths and entry — this one row buys most of
  the targeted tests below for free):

  ```ts
  { id: 'omp', global: ['.omp', 'agent', 'mcp.json'], local: ['.omp', 'mcp.json'],
    entry: STDIO_ENTRY,
    globalInstructions: ['.omp', 'agent', 'AGENTS.md'], localInstructions: ['AGENTS.md'] },
  ```

- **Env-override parameterization** (line ~4321, the `it.each` over
  `['pi', 'PI_CODING_AGENT_DIR', ['mcp.json', 'AGENTS.md']]`): add the mirror row
  `['omp', 'PI_CODING_AGENT_DIR', ['mcp.json', 'AGENTS.md']]`.
- **Fallback pinning** — the shared-variable regression guard: with `PI_CODING_AGENT_DIR`
  unset, a global install lands in `~/.omp/agent/` (not pi's `~/.pi/agent`), and with
  `PI_CONFIG_DIR=.renamed` it lands in `~/.renamed/agent/`.
- **Profile resolution**: with `OMP_PROFILE=work` set, a global install writes
  `~/.omp/profiles/work/agent/mcp.json` and ignores a simultaneously-set
  `PI_CODING_AGENT_DIR`; with `OMP_PROFILE` explicitly empty, the default profile is
  used (an explicitly empty `OMP_PROFILE` wins over `PI_PROFILE`, per upstream);
  with `OMP_PROFILE=default` (or blank `PI_PROFILE`), the default profile is used.
- **Sandbox clearing — both variables.** `AGENT_HOME_OVERRIDES`
  (`installer-targets.test.ts:90`) and `__tests__/setup-home-sandbox.ts:57` currently
  clear `PI_CODING_AGENT_DIR` only; both must also clear **`PI_CONFIG_DIR`** and the
  profile vars (`OMP_PROFILE`, `PI_PROFILE`) — otherwise a developer machine with any of
  them set redirects every omp global path and the fallback-pinning test above silently
  passes or fails with the environment.
- **printConfig parity**: the JSON parsed out of `printConfig(loc)` equals the
  `mcpServers.codegraph` entry `install(loc)` wrote (the generic contract test only
  asserts non-empty output, which is why the npx/bare mismatch in an earlier draft of
  this doc would have shipped unnoticed).
- **`$schema` survival**: a `mcp.json` that also carries omp's `$schema` key survives
  install + uninstall byte-identically apart from the codegraph entry.
- **`.mcp.json` untouched**: omp reads a project's Claude `.mcp.json` too —
  install/uninstall of the omp target must not touch it (omp owns only
  `.omp/mcp.json`); same shape as the qoder test at line 4309.
- **Shared-dir cross-removal** (only if the smoke test says omp tolerates pi's
  `exposure` key at runtime): installing pi then omp into one shared agent dir leaves
  one entry; uninstalling either target removes it for both.

## Docs / rollout checklist

- `README.md`: supported-agents badge (~line 47, beside Pi's), agent lists at lines
  118 / 406 / 438, per-agent config row near line 871 — `omp` — `.omp/mcp.json`
  project / `~/.omp/agent/mcp.json` user, **naming the default-profile limitation**.
- `site/src/content/docs/reference/integrations.md`: the supported-agents list (line 31,
  after Pi) and the instructions-file paragraph (line 33) — the second user-facing
  surface the README changes must be mirrored into.
- `src/installer/index.ts`: the uninstaller's location hints enumerate every agent dir
  (lines ~509-510, currently ending at `~/.pi`) — append `~/.omp` (global) and
  `./.omp` (local), and the header doc comment's agent list.
- `CHANGELOG.md`: one user-facing sentence under `## [Unreleased]` → `### New Features`
  (no internal paths or symbol names, `(#NNN)` by number only).
- Install notes line (target `notes[]`):
  - run `/mcp reload` in a running omp session (or restart it) to pick up the server —
    omp does not reload `mcp.json` on its own;
  - the first turn may start before the MCP server connects (background connect, 1.5 s
    first-turn window); `OMP_MCP_STARTUP_TIMEOUT_MS=0` makes omp wait;
  - global installs cover the default profile (or the one in `OMP_PROFILE`/`PI_PROFILE`);
    other profiles need their own entry.
- Uninstall note: omp also reads a project's Claude/OpenCode/root MCP configs, so the
  tools may remain available from those files after an omp uninstall.
- Registry order / `--print-config` help listing update automatically from the registry.

## Validation plan

1. **Contract suite**: `npx vitest run __tests__/installer-targets.test.ts` (all green
   before/after; watch the fallback-pinning, profile, and printConfig-parity tests).
2. **Real-omp smoke (Windows, this machine)**: scratch project, `codegraph install --target omp`,
   open omp in the project, confirm `mcp__codegraph__*` tools connect and one
   `codegraph_explore` answers. Specifically verify:
   - **daemon spawn cwd** — the server is hosted by the omp daemon, not the session;
     does it resolve the project? If not → `--path` injection like Cursor, with this
     test as the evidence.
   - **bare `codegraph` command on Windows** — omp hosts stdio servers through Bun;
     confirm PATHEXT-style resolution works (every JSON target ships the bare name;
     nothing about this is omp-specific, but it has never been smoke-tested for omp).
   - **`exposure` tolerance** — a shared agent dir with pi's `exposure: "direct"` entry:
     does omp load the server or reject the schema-invalid key? Decides the shared-dir
     guard above.
   - **profile behavior** — `OMP_PROFILE=work omp` in a project: user-scope tools come
     from the profile dir, project-scope from `.omp/mcp.json` regardless of profile.
3. **Cross-agent overlap (settled from the docs — verify, don't discover)**: omp's
   documented precedence is first-wins with no merging, `.omp/mcp.json` above
   `.claude/mcp.json` and root `.mcp.json`. Confirm in the smoke project that a
   Claude-wired project gains nothing duplicated by an omp install, and that removing
   the omp entry leaves the Claude-sourced server loaded (the uninstall note above).
4. **macOS/Linux**: Docker run of the installer + suite (per the standard cross-platform
   rules) — nothing platform-sensitive in this target beyond paths, so this is cheap.

## Open questions — settled by the real-omp smoke (Windows, 2026-12-24, omp 19.8.12)

1. **Daemon spawn cwd** — settled: a `cwd`-less server spawned by the daemon resolved
   the scratch project's own graph (one-shot `omp -p` explore answered from it); no
   `--path` injection. The bare `codegraph` command also resolved through omp's Bun
   host on Windows.
2. **`exposure` key tolerance in a shared agent dir** — settled: omp loaded a
   `~/.omp/agent/mcp.json` whose codegraph entry carried pi's `exposure: "direct"` and
   served `mcp__codegraph_explore`; no refusal guard is needed.
3. **Cross-agent overlap** — verified live: with the omp entry removed and only
   `.claude/mcp.json` present, omp still served the server (first-wins precedence
   works as documented; the uninstall note is honest).
4. **Profile behavior through omp itself** — the one smoke item not run: a named
   profile's auth is isolated from the default profile's, so a profile-scoped session
   could not be driven without touching the user's credentials; omp's documented
   profile behavior (profile sees only its own `mcp.json`) is relied on as documented,
   and the installer-side profile resolution is pinned by the contract tests.
