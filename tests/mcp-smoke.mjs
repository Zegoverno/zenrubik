// MCP smoke test: start the built server (mcp/dist/server.js) over stdio with the SDK client, check the tools,
// the ui:// resource and the save/resume round trip in a data folder (ZEN_PLUGIN_DATA), then that a bad save is refused.
// `node tests/mcp-smoke.mjs [plugin-folder]`: defaults to this repository; tests/pack-test.mjs passes the
// unpacked release archive, so the same checks run against exactly what ships.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const repo = new URL('..', import.meta.url).pathname;
const root = process.argv[2] ? resolve(process.argv[2]) + '/' : repo;
const manifest = JSON.parse(readFileSync(root + 'plugin.json', 'utf8'));
const data = mkdtempSync(resolve(tmpdir(), 'zr-data-'));

const client = new Client({ name: 'smoke', version: '0' });
await client.connect(new StdioClientTransport({
  command: manifest.server.command, args: manifest.server.args, cwd: root,
  env: { PATH: process.env.PATH ?? '', ZEN_PLUGIN_DATA: data },
}));
try {
  const { tools } = await client.listTools();
  const names = tools.map(t => t.name).sort();
  assert.deepEqual(names, ['zenrubiks_new', 'zenrubiks_resume']);
  const byName = Object.fromEntries(tools.map(t => [t.name, t]));
  assert.equal(byName.zenrubiks_new._meta.ui.resourceUri, 'ui://zenrubiks/app');
  assert.deepEqual(byName.zenrubiks_resume._meta.ui.visibility, ['app']);
  assert.ok(names.includes(manifest.contributes.commands[0].tool));
  assert.equal(manifest.name, 'zenrubiks');
  assert.deepEqual(manifest.kernel, []);
  assert.deepEqual(manifest.contributes.games.map(g => g.ui), ['ui://zenrubiks/app']);

  const { resources } = await client.listResources();
  assert.deepEqual(resources.map(r => r.uri), ['ui://zenrubiks/app']);
  const ui = await client.readResource({ uri: 'ui://zenrubiks/app' });
  assert.equal(ui.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(ui.contents[0].text, /<html[\s\S]*<\/html>\s*$/i);
  assert.ok(ui.contents[0].text.length > 200_000, 'the UI is one self-contained file');
  assert.doesNotMatch(ui.contents[0].text, /<script[^>]+src=|<link[^>]+href=/i, 'no external files');

  const opened = await client.callTool({ name: 'zenrubiks_new', arguments: { scramble: true } });
  assert.ok(!opened.isError);
  assert.equal(opened.structuredContent.scramble, true);

  // resume: nothing saved, then a real game (one move from solved) comes back, a bogus cube is refused
  assert.equal((await client.callTool({ name: 'zenrubiks_resume', arguments: {} })).structuredContent.save, null);
  const solvedCube = 'U'.repeat(9) + 'R'.repeat(9) + 'F'.repeat(9) + 'D'.repeat(9) + 'L'.repeat(9) + 'B'.repeat(9);
  const good = { v: 1, cube: solvedCube, history: [], scrambled: false };
  assert.equal((await client.callTool({ name: 'zenrubiks_resume', arguments: { save: good } })).structuredContent.saved, true);
  assert.deepEqual((await client.callTool({ name: 'zenrubiks_resume', arguments: {} })).structuredContent.save, good);
  const bad = { v: 1, cube: 'U'.repeat(54), history: [], scrambled: true };
  assert.equal((await client.callTool({ name: 'zenrubiks_resume', arguments: { save: bad } })).structuredContent.saved, false, 'an unreachable cube is not saved');
  assert.deepEqual((await client.callTool({ name: 'zenrubiks_resume', arguments: {} })).structuredContent.save, good, 'the good save survives');
  console.log(`mcp smoke ok: ${names.length} tools, ${resources.length} resource`);
} finally {
  await client.close(); rmSync(data, { recursive: true, force: true });
}
