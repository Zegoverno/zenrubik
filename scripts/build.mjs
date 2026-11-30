// Builds the two files a release ships, each self-contained (no node_modules, no network, no other files):
//   ui/dist/index.html      the cube: three.js, the MCP Apps client, the page and its styles, all inline
//   mcp/dist/server.js      the MCP server, with its dependencies bundled
// and dist/zenrubiks.html, the same page as a standalone file to open anywhere.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const at = (...p) => path.join(root, ...p);

const js = await build({
  entryPoints: [at('ui/main.js')], bundle: true, write: false, format: 'esm', target: 'es2022', minify: true, legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
});
const css = readFileSync(at('ui/app.css'), 'utf8').replace(/\s*\n\s*/g, ' ').replace(/\s*([{};:,])\s*/g, '$1');
const html = readFileSync(at('ui/index.html'), 'utf8')
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
mkdirSync(at('ui/dist'), { recursive: true }); mkdirSync(at('dist'), { recursive: true });
writeFileSync(at('ui/dist/index.html'), html);
writeFileSync(at('dist/zenrubiks.html'), html);

await build({
  entryPoints: [at('mcp/server.js')], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: at('mcp/dist/server.js'),
  legalComments: 'none', logLevel: 'warning',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log(`ui/dist/index.html ${(html.length / 1024).toFixed(0)} KB, mcp/dist/server.js built`);
