// The cube page: wires the model (core/), the picture (scene.js) and the host (host.js) to the controls.
// The model is the truth. Every action changes the model first, then tells the scene which turns to play.
import { FACES, toString } from '../core/cube.js';
import { whiteCross } from '../core/guide.js';
import { nextLesson, STEPS } from '../core/lessons.js';
import { Game } from '../core/game.js';
import { CubeScene, COLORS } from './scene.js';
import { connectHost, host, zenSend } from './host.js';
import { version } from '../plugin.json';

const $ = id => document.getElementById(id);
const NAMES = { U: 'Up', R: 'Right', F: 'Front', D: 'Down', L: 'Left', B: 'Back' };
const STORE = 'zenrubiks.v1';

let game = new Game();
let scene = null, app = null;

let selectedFace = 'F';
// Two isometric halves keep all six keypad hints visible at once.
const pad = $('number-pad');
const padFaces = { 8: 'U', 4: 'L', 5: 'F', 6: 'R', 2: 'D', 0: 'B' };
const SVG = 'http://www.w3.org/2000/svg';
const map = document.createElementNS(SVG, 'svg');
map.setAttribute('viewBox', '0 0 134 78');
const shapes = {
  U: ['34,3 64,16 34,30 4,16', 34, 17],
  F: ['4,16 34,30 34,62 4,48', 19, 40],
  R: ['34,30 64,16 64,48 34,62', 49, 40],
  // Flip the far half 180° so Down is underneath; keep the labels upright.
  D: ['100,62 70,49 100,35 130,49', 100, 49],
  L: ['130,49 100,35 100,3 130,17', 115, 25],
  B: ['100,35 70,49 70,17 100,3', 85, 25],
};
const mapTiles = new Map();
for (const [digit, face] of Object.entries(padFaces)) {
  const key = document.createElementNS(SVG, 'g');
  key.dataset.face = face;
  key.style.setProperty('--swatch', COLORS[FACES.indexOf(face)]);
  key.setAttribute('role', 'button');
  key.setAttribute('tabindex', '0');
  key.setAttribute('aria-label', `Select ${NAMES[face]} face (${face} or numpad ${digit})`);
  const tile = document.createElementNS(SVG, 'polygon');
  const badge = document.createElementNS(SVG, 'rect');
  badge.setAttribute('class', 'face-badge');
  badge.setAttribute('width', 26);
  badge.setAttribute('height', 14);
  badge.setAttribute('rx', 4);
  const dot = document.createElementNS(SVG, 'circle');
  dot.setAttribute('class', 'face-dot');
  dot.setAttribute('r', 5.5);
  const text = document.createElementNS(SVG, 'text');
  text.textContent = `${face} · ${digit}`;
  key.append(tile, badge, text, dot);
  key.onclick = () => selectFace(face);
  key.onkeydown = e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectFace(face); }
  };
  mapTiles.set(face, { tile, badge, text, dot });
  map.append(key);
}
for (const [view, label, x] of [['main', 'Main', 34], ['opposite', 'Opposite', 100]]) {
  const marker = document.createElementNS(SVG, 'g');
  marker.dataset.view = view;
  marker.setAttribute('class', 'map-view-marker');
  marker.setAttribute('aria-hidden', 'true');
  const rail = document.createElementNS(SVG, 'rect');
  rail.setAttribute('x', x - 9);
  rail.setAttribute('y', 66);
  rail.setAttribute('width', 18);
  rail.setAttribute('height', 2.6);
  rail.setAttribute('rx', 1.3);
  const text = document.createElementNS(SVG, 'text');
  text.setAttribute('x', x);
  text.setAttribute('y', 73);
  text.textContent = label;
  marker.append(rail, text);
  map.append(marker);
}
pad.append(map);
let mapOrder = '';
function syncMapView() {
  pad.dataset.activeView = mapOrder.indexOf(selectedFace) < 3 ? 'main' : 'opposite';
}
function orientMap(faces) {
  if (faces === mapOrder) return;
  mapOrder = faces;
  [...'UFRDBL'].forEach((slot, i) => {
    const { tile, badge, text, dot } = mapTiles.get(faces[i]);
    const [points, x, y] = shapes[slot];
    tile.setAttribute('points', points);
    badge.setAttribute('x', x - 13);
    badge.setAttribute('y', y - 7);
    text.setAttribute('x', x);
    text.setAttribute('y', y);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
  });
  syncMapView();
}
orientMap('UFRDBL');
const compact = matchMedia('(max-width: 760px)');
function layoutMap() {
  if (compact.matches) $('view').after(pad);
  else $('guide').before(pad);
}
layoutMap();
compact.addEventListener('change', () => { layoutMap(); scene?.resize(); renderGuide(); });
function twist(ccw) { turn(selectedFace + (ccw ? "'" : '')); }

function selectFace(face) {
  selectedFace = face;
  syncMapView();
  for (const button of pad.querySelectorAll('[data-face]')) {
    button.setAttribute('aria-pressed', String(button.dataset.face === face));
  }
  scene?.selectFace(face);
}
selectFace('F');
$('quick-cw').onclick = () => twist(false);
$('quick-ccw').onclick = () => twist(true);

function bindFaceTap(surface, opposite = false) {
  let tap;
  surface.addEventListener('pointerdown', e => {
    tap = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  });
  surface.addEventListener('pointermove', e => {
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) tap = null;
  });
  surface.addEventListener('pointercancel', () => { tap = null; });
  surface.addEventListener('pointerup', e => {
    if (tap?.id === e.pointerId) {
      const face = scene?.faceAt(e.clientX, e.clientY, opposite);
      if (face) selectFace(face);
    }
    tap = null;
  });
}
bindFaceTap($('view'));
bindFaceTap($('opposite-view'), true);

// ---- actions -------------------------------------------------------------------------------------------
function turn(move) { if (game.turn(move)) { guidePlayed(move); scene?.play([move]); changed(); } }
function undo() { clearGuide(); const back = game.undo(); if (back) { scene?.play([back]); changed(); } }
function scramble() { beginPractice(); clearGuide(); $('turn-cue').hidden = true; const moves = game.scramble(); scene?.play(moves, 0); changed(); }
function reset() { practice = null; resetHints(); clearGuide(); $('turn-cue').hidden = true; game.reset(); scene?.setState(game.state); changed(); }
const resetView = () => scene?.resetView();
const centerCorner = () => scene?.centerCorner();

const COMMANDS = {
  scramble, undo, reset, 'reset-view': resetView, 'center-corner': centerCorner,
};
$('scramble').onclick = scramble;
$('undo').onclick = undo;
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('undo-key').textContent = '⌘Z';
$('reset').onclick = reset;
$('view-reset').onclick = resetView;
$('center-corner').onclick = centerCorner;

const SCORES = STORE + '.practice';
let practice = null, previous = null, completed = null;
try {
  const saved = JSON.parse(localStorage.getItem(SCORES) ?? 'null');
  if (Number.isInteger(saved?.turns) && Number.isInteger(saved?.assisted) && Number.isInteger(saved?.clues)) previous = saved;
} catch {}
let hintLevel = 0, hintStage = -1;
function resetHints() { hintLevel = 0; hintStage = -1; }
function beginPractice() {
  practice = { assisted: 0, clues: 0 };
  completed = null;
  resetHints();
}
function finishPractice() {
  if (!practice || !game.won || completed) return;
  const record = { ...practice, turns: game.moves };
  completed = { record, previous };
  previous = record;
  try { localStorage.setItem(SCORES, JSON.stringify(record)); } catch {}
}
const stageMarks = STEPS.map(({ title }, i) => {
  const li = document.createElement('li');
  li.textContent = String(i + 1);
  li.title = title;
  li.setAttribute('aria-label', title);
  $('guide-stages').append(li);
  return li;
});
const guideColors = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];
let guideFocus = null, guidePlan = null, guideMove = null;
function clearGuide() { guideFocus = null; guidePlan = null; }
function guidePlayed(move) {
  if (practice && !completed && hintLevel === 2 && $('guide').open) practice.assisted++;
  const expected = guidePlan?.moves[0];
  if (!expected) return;
  if (move === expected) guidePlan.moves.shift();
  else if (expected === move[0] + '2' && !move.endsWith('2')) guidePlan.moves[0] = move;
  else clearGuide(); // Free play is welcome: replan from the cube as it is now.
}
function planLesson(shorter) {
  const cross = whiteCross(game.state, { shortest: shorter, focus: guideFocus });
  guideFocus = cross.focus ?? null;
  if (cross.count < 4) return {
    stage: 0, count: cross.count, moves: cross.moves,
    colors: shorter ? null : [0, cross.target],
    target: shorter ? 'Solve the whole cross in the fewest face turns.' :
      `Match the marked white–${guideColors[cross.target]} edge to both centers.`,
  };
  return nextLesson(game.state, { shorter });
}
let guideSequence = [], shownKeys = '';
const compactGoals = [
  'Match the white edges to both centers.',
  'Finish the white corners.',
  'Match the middle edges to both centers.',
  'Point the yellow edges toward yellow.',
  'Turn all four corner stickers toward yellow.',
  'Match the yellow corners to their side centers.',
  'Match the last edges to their side centers.',
];
const compactClues = [
  'Match the side color first, then turn the edge toward white.',
  'Bring the marked corner below its matching slot.',
  'Match one side color on yellow. The other tells you left or right.',
  'Look for a dot, L, or line. Ignore the corners.',
  'Look for a corner that already faces yellow.',
  'Look for two corners with matching side stickers.',
  'Look for one edge that already matches its side center.',
];
const guideArrowNames = { ArrowUp: 'Up', ArrowDown: 'Down' };
const guideArrowGlyphs = { ArrowUp: '↑', ArrowDown: '↓' };
function renderGuideKeys() {
  if (!$('guide').open) return;
  const touch = compact.matches;
  const sequence = (touch ? guideSequence.slice(0, 1) : guideSequence).map(move => {
    if (touch) return [move[0], move.endsWith('2') ? '½' : move.endsWith("'") ? '↺' : '↻'];
    const ccw = scene?.arrowDirections(move[0])[1] ?? 'ArrowUp';
    const clockwise = ccw === 'ArrowUp' ? 'ArrowDown' : 'ArrowUp';
    const arrow = move.endsWith("'") ? ccw : clockwise;
    return [move[0], arrow, ...(move.endsWith('2') ? [arrow] : [])];
  });
  const signature = JSON.stringify([touch, sequence]);
  if (signature === shownKeys) return;
  shownKeys = signature;
  $('guide-sequence').replaceChildren(...sequence.map(keys => {
    const step = document.createElement('span');
    step.className = 'guide-step';
    for (const key of keys) {
      const kbd = document.createElement(touch ? 'span' : 'kbd');
      kbd.textContent = touch && key === keys[0] ? NAMES[key] : guideArrowGlyphs[key] ?? key;
      if (guideArrowNames[key]) kbd.setAttribute('aria-label', `${guideArrowNames[key]} arrow`);
      step.append(kbd);
    }
    return step;
  }));
  const [face, arrow, repeat] = sequence[0] ?? [];
  $('guide-instruction').textContent = !face ? '' : touch
    ? `Select ${NAMES[face].toLowerCase()} and turn ${arrow === '½' ? 'clockwise twice' : arrow === '↺' ? 'counterclockwise' : 'clockwise'}, or tap Play next move.`
    : `Press ${face} to select ${NAMES[face].toLowerCase()}, then ${guideArrowNames[arrow]} Arrow${repeat ? ' twice' : ''}.`;
}
function renderGuide() {
  if (!$('guide').open) { scene?.setGuideTarget(null); return; }
  const shorter = $('guide-mode').value === 'shortest';
  if (game.scrambled && !guidePlan?.moves?.length) guidePlan = planLesson(shorter);
  const plan = game.scrambled ? guidePlan : null;
  const stage = plan?.stage ?? 0;
  const step = STEPS[stage];
  if (stage !== hintStage) { hintStage = stage; hintLevel = 0; }
  for (const [i, mark] of stageMarks.entries()) {
    mark.classList.toggle('passed', i < stage);
    if (i === stage) mark.setAttribute('aria-current', 'step');
    else mark.removeAttribute('aria-current');
  }
  const done = game.scrambled && !step;
  guideMove = plan?.moves?.[0] ?? null;
  const ready = Boolean(guideMove);
  $('guide-heading').textContent = done ? 'Learn · Cube solved' : `Learn · ${step.title}`;
  $('guide-goal').textContent = done ? 'You completed every stage.' : compact.matches ? compactGoals[stage] : step.description;
  $('guide-progress').textContent = !game.scrambled ? 'Scramble to begin.' : done ? `${STEPS.length} of ${STEPS.length} stages complete`
    : compact.matches ? `${plan.count}/4 pieces ready` : `Stage ${stage + 1} of ${STEPS.length} · ${plan.count} of 4 pieces ready`;
  $('guide-target').textContent = plan?.target ?? (plan?.colors
    ? `Find the marked ${plan.colors.map(c => guideColors[c]).join('–')} piece and match its centers.`
    : (game.scrambled && !done && !ready ? 'No sequence from this position. Try undoing the last turn.' : ''));
  if (compact.matches && ready && plan.colors) $('guide-target').textContent = `Match the marked ${plan.colors.map(c => guideColors[c]).join('–')} piece.`;
  scene?.setGuideTarget(ready ? plan.colors : null);
  $('guide-hint').hidden = !ready;
  $('guide-hint').textContent = (compact.matches ? ['Show a clue', 'Show exact moves', 'Hide exact moves'] : ['Show a clue', 'Show exact keys', 'Hide exact keys'])[hintLevel];
  $('guide-clue').hidden = !ready || hintLevel === 0;
  $('guide-clue').textContent = (compact.matches ? compactClues[stage] : step?.clue) ?? '';
  $('guide-result').hidden = !done || !completed;
  if (done && completed) {
    const { record, previous } = completed;
    $('guide-result').textContent = `${record.assisted} assisted turns · ${record.clues} clues opened.` +
      (previous ? ` Previous solve: ${previous.assisted} assisted turns and ${previous.clues} clues.` :
        ' Try a new scramble and see if you can use less help.');
  }
  guideSequence = ready && hintLevel === 2 ? plan.moves : [];
  renderGuideKeys();
  $('guide-next').textContent = compact.matches ? 'Play move' : 'Play next move';
  $('guide-next').hidden = !ready || hintLevel !== 2;
  $('guide-next').disabled = Boolean(scene?.busy);
}
$('guide').ontoggle = () => { if (!$('guide').open) { clearGuide(); resetHints(); } renderGuide(); };
$('guide-hint').onclick = () => {
  if (hintLevel === 0 && practice && !completed) practice.clues++;
  hintLevel = hintLevel === 2 ? 1 : hintLevel + 1;
  renderGuide();
};
$('guide-mode').onchange = () => { clearGuide(); renderGuide(); };
$('guide-next').onclick = () => {
  if (!guideMove || scene?.busy) return;
  selectFace(guideMove[0]);
  turn(guideMove);
};

// ---- what the player sees ------------------------------------------------------------------------------
let sentCommands = '';
function render() {
  finishPractice();
  renderGuide();
  $('moves').textContent = String(game.moves);
  const msg = $('message');
  msg.classList.toggle('won', game.won);
  msg.textContent = game.won ? `Solved in ${game.moves} ${game.moves === 1 ? 'move' : 'moves'}.`
    : game.scrambled ? 'Solve the cube.' : 'A solved cube. Scramble to play.';
  $('undo').disabled = !game.canUndo;
  $('reset').disabled = game.isSolved && !game.scrambled && game.moves === 0;
  if (host.zen) {
    const list = [
      { id: 'scramble', title: 'Scramble', key: 's', ring: true },
      ...(game.canUndo ? [{ id: 'undo', title: 'Undo', key: 'Mod+z', ring: true }] : []),
      { id: 'reset', title: 'Reset', key: 'Shift+r', ring: true },
      { id: 'reset-view', title: 'Reset view', key: 'v' },
      { id: 'center-corner', title: 'Center corner', key: 'c' },
    ];
    const json = JSON.stringify(list);
    if (json !== sentCommands) { sentCommands = json; zenSend(app, 'zen/commands', { commands: list }); }
  }
}

let saveTimer = 0;
function changed() {
  render();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

// ---- keeping the game --------------------------------------------------------------------------------
// In a host: the plugin's data folder, through zenrubiks_resume. Otherwise (or when the host has no data
// folder) this page's localStorage, and memory when even that is refused.
async function save() {
  const snap = game.snapshot();
  if (app) {
    try { const r = await app.callServerTool({ name: 'zenrubiks_resume', arguments: { save: snap } }, { timeout: 2500 }); if (r.structuredContent?.saved) return; } catch {}
  }
  try { localStorage.setItem(STORE, JSON.stringify(snap)); } catch {}
}
async function load() {
  if (app) {
    try { const r = await app.callServerTool({ name: 'zenrubiks_resume', arguments: {} }, { timeout: 2500 }); if (r.structuredContent?.save) return r.structuredContent.save; } catch {}
  }
  try { return JSON.parse(localStorage.getItem(STORE) ?? 'null'); } catch { return null; }
}

// ---- keyboard ------------------------------------------------------------------------------------------
const faceOrder = 'FURBDL'; // green, white, red, blue, yellow, orange
const faceStep = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
document.addEventListener('keydown', e => {
  if (e.defaultPrevented) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (!e.altKey) {
    const action = mod && !e.shiftKey && k === 'z' ? undo
      : !mod && !e.shiftKey && k === 's' ? scramble
      : !mod && e.shiftKey && k === 'r' ? reset
      : !mod && !e.shiftKey && k === 'v' ? resetView
      : !mod && !e.shiftKey && k === 'c' ? centerCorner : null;
    if (action) {
      e.preventDefault();
      if (!e.repeat) action();
      return;
    }
  }
  if (!mod && !e.altKey) {
    const digit = /^Numpad([0-9])$/.exec(e.code)?.[1];
    if (digit in padFaces) { e.preventDefault(); selectFace(padFaces[digit]); return; }
    if (digit === '7' || digit === '9') {
      e.preventDefault(); if (!e.repeat) twist(digit === '7'); return;
    }
    if (k.length === 1 && FACES.toLowerCase().includes(k)) {
      e.preventDefault(); selectFace(k.toUpperCase()); return;
    }
    const step = faceStep[e.key];
    if (step && !e.code.startsWith('Numpad')) {
      e.preventDefault();
      if (e.shiftKey) selectFace(faceOrder[(faceOrder.indexOf(selectedFace) + step + faceOrder.length) % faceOrder.length]);
      else if (!e.repeat) twist((scene?.arrowDirections(selectedFace) ?? ['ArrowLeft', 'ArrowUp']).includes(e.key));
      return;
    }
  }
  if (host.zen) {                                   // zenbot owns the shortcuts: forward, and wait for zen/command
    zenSend(app, 'zen/key', { key: e.key, code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey, typing: false });
    return;
  }
});

// ---- start ---------------------------------------------------------------------------------------------
async function start() {
  app = await connectHost(version, {
    command: id => COMMANDS[id]?.(),
    focus: () => $('view').focus({ preventScroll: true }),
    toolResult: sc => { if (sc?.scramble === true) scramble(); },
  });
  try {
    scene = new CubeScene($('view'), {
      oppositeHost: $('opposite-view'),
      compactOpposite: () => compact.matches,
      onOrientation: faces => { orientMap(faces); renderGuideKeys(); },
      reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      turnMs: Number(new URLSearchParams(location.search).get('turn')) || 1050,   // ?turn=1500 slows the turns (for tests and curiosity)
      onTurn: (move, ms) => {
        if (ms === 0) { $('turn-cue').hidden = true; return; } // scramble commits in one frame
        const ccw = move.endsWith("'");
        const cue = $('turn-cue');
        cue.textContent = move.endsWith('2') ? `${NAMES[move[0]]} · half turn` : `${ccw ? '↺' : '↻'} ${NAMES[move[0]]} · ${ccw ? 'counterclockwise' : 'clockwise'}`;
        cue.title = 'Direction as seen looking straight at that face';
        cue.hidden = false;
      },
      onShown: s => { $('view').dataset.cube = s; renderGuide(); },
    });
    selectFace(selectedFace);
    $('opposite').hidden = false;
    scene.resize();
  } catch {
    $('nogl').hidden = false; $('view').hidden = true;
  }
  game = Game.restore(await load()) ?? game;
  scene?.setState(game.state);
  render();
}
start();
