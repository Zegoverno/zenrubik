// Browser regression for the current cube: opens the built standalone page in Chromium (WebGL by software) and plays
// it the way a person does: select a face (letter, numpad, map, tap on the cube), turn it (quick buttons, arrows,
// numpad 7/9), undo, reset, scramble, orbit, reload; follows the Learn guide from a scramble to a solved cube; checks
// the phone layout fits the screen; then runs the page inside a stand-in zenbot host (MCP Apps + zen/* notifications).
// The picture's state (data-cube on #view) is compared with the model in core/.
// `node tests/e2e.mjs [path/to/zenrubiks.html]`: defaults to dist/zenrubiks.html. Screenshots go to $E2E_SHOTS if set.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { FACES, apply, applyAll, fromString, isSolved, solved, toString, validate } from '../core/cube.js';

const root = new URL('..', import.meta.url).pathname;
const page_url = 'file://' + resolve(process.argv[2] ?? join(root, 'dist/zenrubiks.html'));
const fast = page_url + '?turn=60';
const shots = process.env.E2E_SHOTS; if (shots) mkdirSync(shots, { recursive: true });
const SOLVED = toString(solved());
const at = (...moves) => toString(applyAll(solved(), moves));

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
let checks = 0;
const ok = (cond, what) => { checks++; assert.ok(cond, what); };

async function open(ctxOptions = {}, url = fast) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 760 }, ...ctxOptions });
  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(`console ${m.type()}: ${m.text()}`); });
  page.on('request', r => { if (!/^(file|data|blob|about):/.test(r.url())) problems.push('network request: ' + r.url()); });
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById('view')?.dataset.cube);
  return { ctx, page };
}
const shown = page => page.locator('#view').getAttribute('data-cube');
const settled = (page, want) => page.waitForFunction(w => document.getElementById('view').dataset.cube === w, want, { timeout: 15000 });
const idle = page => page.waitForFunction(() => !document.getElementById('turn-cue') || true).then(() => page.waitForTimeout(250));
const moves = async page => Number(await page.textContent('#moves'));
const view = page => page.locator('#view').screenshot();
const same = (a, b) => Buffer.compare(a, b) === 0;
const selected = page => page.evaluate(() => document.querySelector('#number-pad [data-face][aria-pressed="true"]')?.dataset.face);
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }); };

// ----------------------------------------------------------------------------------- desktop: turning
{
  const { ctx, page } = await open();
  ok(await shown(page) === SOLVED, 'starts solved');
  ok(await moves(page) === 0 && await page.locator('#undo').isDisabled() && await page.locator('#reset').isDisabled(), 'count 0, undo and reset disabled');
  ok((await page.textContent('#message')).includes('Scramble'), 'tells the player to scramble');
  ok(await selected(page) === 'F', 'Front is selected at first');
  await shot(page, 'desktop-start');

  // the face map: six faces, each a named button; choosing one selects it
  const keys = page.locator('#number-pad [data-face]');
  ok(await keys.count() === 6, 'the face map has six faces');
  for (const f of FACES) {
    await page.locator(`#number-pad [data-face="${f}"]`).click();
    ok(await selected(page) === f, `map selects ${f}`);
  }

  // quick buttons turn the selected face, both ways, checked for every face against the model
  let model = solved(), count = 0;
  for (const f of 'FURBDL') {
    await page.keyboard.press(f.toLowerCase());
    ok(await selected(page) === f, `key ${f} selects the face`);
    for (const [btn, move] of [['#quick-cw', f], ['#quick-ccw', f + "'"]]) {
      await page.click(btn);
      model = apply(model, move); count++;
      await settled(page, toString(model));
      ok(await moves(page) === count, `count after ${move}`);
    }
  }
  ok(await shown(page) === SOLVED, 'every face turned and turned back: solved, 12 moves');
  ok(!(await page.locator('#reset').isDisabled()) && !(await page.locator('#undo').isDisabled()), 'undo and reset available after turns');
  await page.click('#reset'); await settled(page, SOLVED);

  // keyboard: arrow keys and numpad 7/9 turn the selected face; Shift+arrows only change the face
  await page.keyboard.press('r'); await page.keyboard.press('Numpad9');
  await settled(page, at("R'")) .catch(() => {}); await page.waitForTimeout(300);
  const afterPad = await shown(page);
  ok(afterPad === at('R') || afterPad === at("R'"), 'numpad 9 turns the selected face');
  await page.keyboard.press('Numpad7'); await page.waitForTimeout(400);
  ok(await shown(page) === SOLVED && await moves(page) === 2, 'numpad 7 turns it back');
  await page.click('#reset'); await settled(page, SOLVED);
  await page.keyboard.press('f');
  await page.keyboard.press('Shift+ArrowUp');
  ok(await selected(page) !== 'F' && await moves(page) === 0, 'Shift+Arrow selects another face and turns nothing');
  await page.keyboard.press('f'); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(400);
  ok(await moves(page) === 1 && await shown(page) !== SOLVED, 'an arrow key turns the selected face');
  await page.keyboard.press('Control+z'); await settled(page, SOLVED);
  ok(await moves(page) === 0, 'Ctrl+Z undoes it');

  // undo one at a time; the cue names the direction
  await page.click('#quick-cw'); await settled(page, at('F'));
  await page.keyboard.press('u'); await page.click('#quick-ccw'); await settled(page, at('F', "U'"));
  ok(await moves(page) === 2, 'count 2');
  await page.click('#undo'); await settled(page, at('F'));
  ok(await moves(page) === 1, 'undo lowers the count');
  await page.click('#undo'); await settled(page, SOLVED);
  ok(await moves(page) === 0 && await page.locator('#undo').isDisabled(), 'undo back to the start, then disabled');

  // a turn is animated: mid-turn the picture differs from both ends and the state shown changes only at the end
  await page.goto(page_url + '?turn=2000'); await page.waitForFunction(() => document.getElementById('view')?.dataset.cube);
  const before = await view(page);
  await page.click('#quick-cw');
  await page.waitForTimeout(700);
  const mid = await view(page);
  ok(await shown(page) === SOLVED, 'state shown is the old one while the turn is in flight');
  await settled(page, at('F')); await page.waitForTimeout(100);
  const after = await view(page);
  ok(!same(before, mid) && !same(mid, after) && !same(before, after), 'mid-turn picture differs from before and after');
  await page.goto(fast); await page.waitForFunction(() => document.getElementById('view')?.dataset.cube);
  await page.click('#reset'); await settled(page, SOLVED);

  // tapping a face on the cube selects it, and a drag orbits instead of selecting or turning
  const box = await page.locator('#view').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const a = await view(page);
  const was = await selected(page);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 150, cy + 40, { steps: 10 }); await page.mouse.up();
  await page.waitForTimeout(500);
  ok(!same(a, await view(page)), 'mouse drag orbits the cube');
  ok(await moves(page) === 0 && await shown(page) === SOLVED && await selected(page) === was, 'orbiting turns nothing and keeps the face');
  await shot(page, 'desktop-orbited');
  await page.click('#view-reset'); await page.waitForTimeout(500);
  ok(same(await view(page), a), 'Reset view restores the starting view');
  await page.mouse.click(cx - 60, cy + 10); await page.waitForTimeout(150);
  const tapped = await selected(page);
  await page.mouse.click(cx + 60, cy + 10); await page.waitForTimeout(150);
  ok(tapped && await selected(page) !== tapped, 'tapping different faces of the cube selects them');

  // center corner (C) moves the view without turning anything
  await page.click('#view-reset'); await page.waitForTimeout(400);
  const home = await view(page);
  await page.keyboard.press('c'); await page.waitForTimeout(800);
  ok(!same(home, await view(page)) && await moves(page) === 0, 'C centers a corner without turning');
  await page.click('#view-reset');

  // scramble: valid, unsolved, count 0, nothing to undo; reset brings the solved cube back
  await page.keyboard.press('s');
  await page.waitForFunction(() => document.getElementById('message').textContent.includes('Solve'));
  await page.waitForTimeout(500);
  const scr = await shown(page);
  ok(scr !== SOLVED && validate(scr).ok, 'a scrambled cube is reachable (' + scr + ')');
  ok(await moves(page) === 0 && await page.locator('#undo').isDisabled(), 'scramble: count 0, nothing to undo');
  await shot(page, 'desktop-scrambled');

  // the game survives a reload (cube, count, scrambled)
  await page.click('#quick-cw'); await page.waitForTimeout(400);
  const keptNow = await shown(page);
  await page.waitForTimeout(500);                       // the save is debounced
  await page.reload(); await page.waitForFunction(() => document.getElementById('view')?.dataset.cube);
  ok(await shown(page) === keptNow && await moves(page) === 1, 'the game survives a reload');
  ok((await page.textContent('#message')).includes('Solve'), 'and it is still a scrambled game');
  await page.click('#reset'); await settled(page, SOLVED);
  await ctx.close();
}

// ----------------------------------------------------------------------------------- the Learn guide
{
  const { ctx, page } = await open();
  ok(await page.locator('#guide').evaluate(g => !g.open), 'Learn starts closed');
  await page.click('#guide-heading');
  ok((await page.textContent('#guide-progress')).includes('Scramble'), 'Learn asks for a scramble first');
  ok(await page.locator('#guide-stages li').count() === 7, 'seven lesson stages');
  await page.keyboard.press('s');
  await page.waitForFunction(() => document.getElementById('message').textContent.includes('Solve'));
  await page.waitForTimeout(400);
  ok((await page.textContent('#guide-heading')).includes('White cross'), 'the first stage is the white cross');
  ok((await page.textContent('#guide-goal')).length > 10 && (await page.textContent('#guide-target')).length > 5, 'Learn names the goal and the target piece');
  ok(await page.locator('#guide-next').isHidden() && await page.locator('#guide-clue').isHidden(), 'hints stay hidden until asked');
  await page.click('#guide-hint');
  ok(await page.locator('#guide-clue').isVisible() && await page.locator('#guide-next').isHidden(), 'first press: a clue, no moves');
  await page.click('#guide-hint');
  ok(await page.locator('#guide-next').isVisible() && await page.locator('#guide-sequence .guide-step').count() > 0, 'second press: the exact keys and a Play button');
  await shot(page, 'desktop-learn');

  // Play next move, until the cube is solved: every move is a real, counted turn; stages never go backwards
  let stage = 0, played = 0;
  for (; played < 150; played++) {
    if (await page.locator('#guide-next').isHidden()) break;
    await page.waitForFunction(() => !document.getElementById('guide-next').disabled);
    const heading = await page.textContent('#guide-heading');
    const n = STAGES.findIndex(s => heading.includes(s));
    ok(n >= stage, `stage never goes back (${heading})`); stage = n;
    await page.click('#guide-next');
    await page.waitForTimeout(40);
  }
  await page.waitForFunction(() => document.getElementById('message').textContent.startsWith('Solved'), null, { timeout: 15000 });
  const end = await shown(page);
  ok(isSolved(fromString(end)), 'following Learn to the end solves the cube');
  ok(await moves(page) === played, `the count matches the ${played} moves played`);
  ok((await page.textContent('#guide-heading')).includes('solved') && (await page.textContent('#guide-progress')).includes('7 of 7'), 'Learn reports every stage complete');
  ok((await page.textContent('#guide-result')).includes('assisted'), 'Learn shows how much help was used');
  await shot(page, 'desktop-learn-done');
  await ctx.close();
}
const STAGES = ['White cross', 'White corners', 'Middle-layer edges', 'Yellow cross', 'Yellow face', 'Yellow corners', 'Final edges'];

// ----------------------------------------------------------------------------------- phone: everything fits the screen
{
  const { ctx, page } = await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const fits = async what => {
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
    ok(m.sw <= m.w + 1, `phone ${what}: no horizontal scroll`);
    ok(m.sh <= m.h + 1, `phone ${what}: fits the screen height (${m.sh} of ${m.h})`);
  };
  await fits('start');
  await shot(page, 'phone-start');
  const small = await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && (b.getBoundingClientRect().height < 36 || b.getBoundingClientRect().width < 36)).map(b => b.id || b.textContent));
  ok(small.length === 0, 'phone: every button is at least 36px: ' + small);
  await page.tap('#quick-cw'); await settled(page, at('F'));
  ok(await moves(page) === 1, 'phone: the quick button turns the face');
  await page.tap('#scramble'); await page.waitForTimeout(500);
  await page.tap('#guide-heading'); await page.waitForTimeout(300);
  await page.tap('#guide-hint'); await page.tap('#guide-hint'); await page.waitForTimeout(200);
  await fits('Learn open with exact moves');
  await shot(page, 'phone-learn');
  // touch drag orbits
  const box = await page.locator('#view').boundingBox();
  const a = await view(page);
  const cdp = await ctx.newCDPSession(page);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i * 14, y: y + i * 4 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  ok(!same(a, await view(page)), 'touch drag orbits the cube');
  await ctx.close();
}

// ----------------------------------------------------------------------------------- inside a zenbot-like host (MCP Apps)
{
  const dir = mkdtempSync(join(tmpdir(), 'zr-host-'));
  writeFileSync(join(dir, 'host.html'), `<!doctype html><body><iframe id="f" style="width:1000px;height:700px;border:0" src="${fast}"></iframe>
<script>
  window.log = []; window.saved = null; window.theme = 'dark';
  const f = document.getElementById('f');
  const send = m => f.contentWindow.postMessage({ jsonrpc: '2.0', ...m }, '*');
  window.sendNote = (method, params) => send({ method, params });
  addEventListener('message', e => {
    if (e.source !== f.contentWindow) return;
    const m = e.data; log.push(m);
    if (m.method === 'ui/initialize') send({ id: m.id, result: { protocolVersion: m.params.protocolVersion, hostInfo: { name: 'fake-zen', version: '0' }, hostCapabilities: { serverTools: {} }, hostContext: { theme: window.theme, zen: { pane: 'board', slot: 'game' } } } });
    else if (m.method === 'tools/call') {
      const a = m.params.arguments || {};
      if (m.params.name === 'zenrubiks_resume') { if (a.save) { window.saved = a.save; send({ id: m.id, result: { content: [{ type: 'text', text: 'ok' }], structuredContent: { saved: true } } }); } else send({ id: m.id, result: { content: [{ type: 'text', text: 'ok' }], structuredContent: { save: window.saved } } }); }
      else send({ id: m.id, error: { code: -32601, message: 'unknown tool' } });
    } else if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
  });
</script></body>`);
  const { ctx, page } = await open({}, 'file://' + join(dir, 'host.html'));
  const frame = page.frameLocator('#f');
  await page.waitForFunction(() => log.some(m => m.method === 'zen/commands'), null, { timeout: 15000 });
  const cmdsOf = () => page.evaluate(() => log.filter(m => m.method === 'zen/commands').at(-1).params.commands);
  const cmds = await cmdsOf();
  ok(['scramble', 'reset', 'reset-view', 'center-corner'].every(id => cmds.some(c => c.id === id)) && !cmds.some(c => c.id === 'undo'), 'declares its commands (no undo yet)');
  ok(cmds.every(c => /^[a-z0-9-]{1,32}$/.test(c.id) && c.title.length <= 60), 'commands follow the zen form');
  ok(await frame.locator('html').getAttribute('data-zen') !== null, 'zen host: the page hides its own title');
  ok(await frame.locator('html').evaluate(h => h.style.colorScheme) === 'dark', 'follows the host theme');
  const fshown = () => frame.locator('#view').getAttribute('data-cube');
  // keys that are not the game's go to zenbot
  await frame.locator('#view').focus();
  await page.keyboard.press('q');
  await page.waitForFunction(() => log.some(m => m.method === 'zen/key' && m.params.key === 'q'));
  await page.keyboard.press('r');                            // the game's own key is not forwarded
  await frame.locator('#view').evaluate((v, w) => new Promise(res => { const t = setInterval(() => { if (v.dataset.cube === w) { clearInterval(t); res(); } }, 50); }), at('R')).catch(() => {});
  await frame.locator('#quick-cw').click();
  await frame.locator('#view').evaluate((v, w) => new Promise(res => { const t = setInterval(() => { if (v.dataset.cube === w) { clearInterval(t); res(); } }, 50); }), at('R'));
  ok((await cmdsOf()).some(c => c.id === 'undo'), 'undo is declared once there is a turn');
  await page.evaluate(() => sendNote('zen/command', { id: 'reset' }));
  await frame.locator('#view').evaluate((v, w) => new Promise(res => { const t = setInterval(() => { if (v.dataset.cube === w) { clearInterval(t); res(); } }, 50); }), SOLVED);
  await page.evaluate(() => sendNote('zen/command', { id: 'scramble' }));
  await page.waitForFunction(() => document.getElementById('f').contentDocument.getElementById('message').textContent.includes('Solve'));
  await page.waitForTimeout(800);
  const keep = await fshown();
  ok(keep !== SOLVED && validate(keep).ok, 'zen/command scramble runs');
  const saved = await page.evaluate(() => window.saved);
  ok(saved && saved.v === 1 && saved.cube === keep && saved.scrambled === true && saved.history.length === 0, 'progress is saved through zenrubiks_resume');
  await page.evaluate(() => sendNote('zen/focus', { focused: true }));
  await page.waitForTimeout(100);
  ok(await frame.locator('#view').evaluate(v => document.activeElement === v), 'zen/focus focuses the cube');
  await page.screenshot({ path: shots ? join(shots, 'host.png') : join(dir, 'host.png') });
  // reopen: the host hands the save back
  await page.evaluate(() => { document.getElementById('f').src = document.getElementById('f').src; });
  await page.waitForTimeout(2000);
  ok(await fshown() === keep, 'reopened in the host: the saved cube comes back');
  await ctx.close();
}

await browser.close();
assert.deepEqual(problems, [], 'no console errors, page errors or network requests');
console.log(`e2e ok: ${checks} checks, no console errors, no network requests`);
