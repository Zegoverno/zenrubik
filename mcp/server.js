// The zenrubiks MCP server (stdio). Thin on purpose: the game runs in the page.
//
//   resource  ui://zenrubiks/app   the cube, one self-contained HTML file (ui/dist/index.html)
//   zenrubiks_new                  open the cube; `scramble: true` also starts a fresh scrambled one
//   zenrubiks_resume               the page only: load or save the game, in the plugin's data folder
//
// No network, no files outside ZEN_PLUGIN_DATA (one fixed file name, never a path from a caller), and the
// plugin asks the host for no permission (`kernel: []`). A saved game is checked by the same model the page uses.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { Game, MAX_HISTORY } from '../core/game.js';
import plugin from '../plugin.json' with { type: 'json' };

export const UI_URI = 'ui://zenrubiks/app';
const FILE = 'resume.json';
const reply = (text, structured) => ({ content: [{ type: 'text', text }], structuredContent: structured });

const dataDir = () => process.env.ZEN_PLUGIN_DATA || '';

/** The saved game, or null: no data folder, no file, or a file that is not a reachable cube. */
export function loadResume(dir = dataDir()) {
  if (!dir) return null;
  try {
    const game = Game.restore(JSON.parse(readFileSync(join(dir, FILE), 'utf8')));
    return game ? game.snapshot() : null;
  } catch { return null; }
}

/** Saves a game the model accepts; returns whether it was written. */
export function saveResume(snapshot, dir = dataDir()) {
  if (!dir) return false;
  const game = Game.restore(snapshot);
  if (!game) return false;
  try {
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `${FILE}.tmp`);
    writeFileSync(tmp, JSON.stringify(game.snapshot()));
    renameSync(tmp, join(dir, FILE));
    return true;
  } catch { return false; }
}

const snapshotSchema = z.object({
  v: z.literal(1),
  cube: z.string().length(54),
  history: z.array(z.string().max(2)).max(MAX_HISTORY),
  scrambled: z.boolean(),
});

export function createServer(loadHtml = defaultHtml) {
  const server = new McpServer({ name: 'zenrubiks', version: plugin.version });
  const meta = { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } } };

  registerAppResource(server, 'Cube', UI_URI, {
    description: 'A 3x3 cube to play: orbit it, turn its faces, scramble, undo.',
    _meta: meta,
  }, async () => ({ contents: [{ uri: UI_URI, mimeType: RESOURCE_MIME_TYPE, text: loadHtml(), _meta: meta }] }));

  registerAppTool(server, 'zenrubiks_new', {
    title: 'Open the cube',
    description: 'Open the 3x3 cube for the player (it resumes the game they left). With `scramble: true` it scrambles the cube first. The player turns it by hand; there is nothing to read back.',
    inputSchema: { scramble: z.boolean().optional().describe('Start a fresh scrambled cube.') },
    annotations: { readOnlyHint: false, openWorldHint: false },
    _meta: { ui: { resourceUri: UI_URI } },
  }, async ({ scramble }) => reply(scramble ? 'The cube is open and scrambled.' : 'The cube is open.', { scramble: scramble === true }));

  registerAppTool(server, 'zenrubiks_resume', {
    title: 'Resume the cube',
    description: 'For the app only: load or save the cube game in the plugin\'s data folder.',
    inputSchema: { save: snapshotSchema.optional() },
    annotations: { readOnlyHint: false, openWorldHint: false },
    _meta: { ui: { resourceUri: UI_URI, visibility: ['app'] } },
  }, async ({ save }) => save
    ? reply('ok', { saved: saveResume(save) })
    : reply('ok', { save: loadResume() }));

  return server;
}

function defaultHtml() {
  try { return readFileSync(new URL('../../ui/dist/index.html', import.meta.url), 'utf8'); }
  catch { throw new Error('The cube UI is not built. Run `npm run build` in the plugin folder.'); }
}

// Run as the plugin's server (not when a test imports it).
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  await createServer().connect(new StdioServerTransport());
}
