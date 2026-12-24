/**
 * omp (oh-my-pi) target.
 *
 *   - MCP server entry under `mcpServers` in `mcp.json`: the agent directory
 *     when global — `~/.omp/agent` (`PI_CONFIG_DIR` renames the `.omp` folder,
 *     `PI_CODING_AGENT_DIR` overrides the default profile's agent dir), or
 *     `~/.omp/profiles/<name>/agent` when `OMP_PROFILE` / legacy `PI_PROFILE`
 *     names a profile; `./.omp` when local.
 *   - Instructions to `AGENTS.md`: in the agent directory when global, at the
 *     project root when local.
 *
 * `PI_CODING_AGENT_DIR` is shared with Pi, so when both agents point at one
 * directory they manage the same files. Pi's entry carries `exposure: "direct"`;
 * omp's loader ignores keys it does not know, so it still reads the server.
 *
 * `autoAllow` is a no-op and there is no prompt hook.
 *
 * Docs: https://omp.sh/docs/mcp
 *       https://omp.sh/docs/env
 *       https://omp.sh/docs/context-files
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AgentTarget, DetectionResult, InstallOptions, Location, WriteResult } from './types';
import { hasCodegraphServer, removeCodegraphServer, upsertCodegraphServer } from './json-config';
import {
  configDirFromEnv,
  getStdioServerConfig,
  removeInstructionsEntry,
  upsertInstructionsEntry,
} from './shared';

const PROFILE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\..*)?$/i;

/**
 * The profile omp resolves from the environment. `OMP_PROFILE` is canonical and
 * wins whenever it is defined, even when explicitly empty; `PI_PROFILE` is the
 * legacy fallback only when `OMP_PROFILE` is undefined. Blank and `default`
 * select the default profile. A name omp rejects falls back to the default
 * profile too (`readProfileFromEnvSafe`), never escaping the config root.
 */
function profileFromEnv(): string | undefined {
  const raw = process.env.OMP_PROFILE !== undefined ? process.env.OMP_PROFILE : process.env.PI_PROFILE;
  const name = raw?.trim();
  if (!name || name === 'default') return undefined;
  if (name === '.' || name === '..' || name.endsWith('.') || !PROFILE_NAME_RE.test(name) || WINDOWS_RESERVED_RE.test(name)) {
    return undefined;
  }
  return name;
}

function configDir(loc: Location): string {
  if (loc === 'global') {
    // PI_CONFIG_DIR is a folder NAME under home, not a path: trim it, never resolve or expand `~`.
    const root = path.join(os.homedir(), process.env.PI_CONFIG_DIR?.trim() || '.omp');
    const profile = profileFromEnv();
    // A named profile has its own agent dir and ignores PI_CODING_AGENT_DIR.
    if (profile) return path.join(root, 'profiles', profile, 'agent');
    return configDirFromEnv('PI_CODING_AGENT_DIR', path.join(root, 'agent'));
  }
  return path.join(process.cwd(), '.omp');
}

/** omp's user-level agent directory — for noticing a directory shared with Pi. */
export function ompGlobalAgentDir(): string {
  return configDir('global');
}

function mcpJsonPath(loc: Location): string {
  return path.join(configDir(loc), 'mcp.json');
}

function instructionsPath(loc: Location): string {
  return loc === 'global' ? path.join(configDir('global'), 'AGENTS.md') : path.join(process.cwd(), 'AGENTS.md');
}

class OmpTarget implements AgentTarget {
  readonly id = 'omp' as const;
  readonly displayName = 'omp';
  readonly docsUrl = 'https://omp.sh/docs/mcp';

  supportsLocation(_loc: Location): boolean {
    return true;
  }

  detect(loc: Location): DetectionResult {
    const file = mcpJsonPath(loc);
    return {
      installed: fs.existsSync(configDir(loc)),
      alreadyConfigured: hasCodegraphServer(file),
      configPath: file,
    };
  }

  install(loc: Location, _opts: InstallOptions): WriteResult {
    const notes = [
      'Run /mcp reload in a running omp session, or restart it, to pick up the MCP server.',
      'omp connects MCP servers in the background, so the first turn may start before CodeGraph connects; set OMP_MCP_STARTUP_TIMEOUT_MS=0 to make omp wait.',
    ];
    if (loc === 'global') {
      notes.push(
        'A global install covers the default omp profile (or the profile named by OMP_PROFILE/PI_PROFILE); other profiles need their own entry.',
      );
    }
    return {
      files: [
        upsertCodegraphServer(mcpJsonPath(loc), getStdioServerConfig()),
        upsertInstructionsEntry(instructionsPath(loc)),
      ],
      notes,
    };
  }

  uninstall(loc: Location): WriteResult {
    const notes = [
      "omp also reads a project's Claude/OpenCode/root MCP configs, so CodeGraph may remain available from those files.",
    ];
    if (loc === 'global') {
      const dir = configDir('global');
      const piDir = configDirFromEnv('PI_CODING_AGENT_DIR', path.join(os.homedir(), '.pi', 'agent'));
      if (piDir === dir) {
        notes.push(`Pi and omp share ${dir}: removing this entry unconfigures the server for Pi too.`);
      }
    }
    return {
      files: [
        removeCodegraphServer(mcpJsonPath(loc)),
        removeInstructionsEntry(instructionsPath(loc)),
      ],
      notes,
    };
  }

  printConfig(loc: Location): string {
    const snippet = JSON.stringify({ mcpServers: { codegraph: getStdioServerConfig() } }, null, 2);
    return `# Add to ${mcpJsonPath(loc)}\n\n${snippet}\n`;
  }

  describePaths(loc: Location): string[] {
    return [mcpJsonPath(loc), instructionsPath(loc)];
  }
}

export const ompTarget: AgentTarget = new OmpTarget();
