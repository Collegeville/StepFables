#!/usr/bin/env node
// Builds StepFables' puzzles, puzzles/bank.js, and the review page, review.html:
//   node tools/build-bank.js
//
// Each puzzle is one equation, solved one move at a time on a balance. At every step the child
// taps one of three or four moves; every wrong move is a named mistake:
//   one-side    changing only one side (the balance tips)
//   sign        a sign slip: adding when we should take away (or the reverse), or dropping a minus
//   undo        an operation that doesn't undo the one in the equation (taking away from 4x)
//   order       undoing in the wrong order (dividing before taking away gives fractions)
//   distribute  multiplying out the brackets but only the first term
//   move        moving a term across without changing its sign
// Then the child picks x from four numbers, and the robot checks it in the original equation.
//
// Seven kinds, in this order (the week, when the game is promoted; the Lab set plays two of each):
//   1 One step, adding or taking away     x + 7 = 12          6.EE.B.7
//   2 One step, multiplying or dividing   4x = 28, x ÷ 3 = 5  6.EE.B.7
//   3 Two steps                           3x + 4 = 19         7.EE.B.4a
//   4 Two steps with a minus              5x − 8 = 12         7.EE.B.4a
//   5 Brackets first                      2(x + 4) = 18       7.EE.B.4a
//   6 x on both sides                     3x + 5 = x + 13     8.EE.C.7
//   7 Spot the slip: the robot's worked solution with one wrong line
//
// The answer is picked first and the equation built from it, so every answer is a whole number in
// range. Then tools/check.js, a separate code path with its own parser and exact fractions, solves
// every line again and confirms every move does what its label and explanation say.
'use strict';
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const Fables = require('../fables-core/fables.js');
const { ROBOTS } = require('../fables-core/kids/robots.js');
const { problems } = require('./check.js');

const ROOT = join(__dirname, '..');
const SEED = 20261211;
const UNLIMITED_PER_KIND = 30;
const KINDS = ['addsub', 'muldiv', 'two', 'neg', 'brackets', 'both', 'slip'];
const LABEL = {
  addsub: 'One step: add or take away',
  muldiv: 'One step: times or divide',
  two: 'Two steps',
  neg: 'Two steps with a minus',
  brackets: 'Brackets first',
  both: 'x on both sides',
  slip: 'Spot the slip',
};
const STANDARD = { addsub: '6.EE.B.7', muldiv: '6.EE.B.7', two: '7.EE.B.4a', neg: '7.EE.B.4a', brackets: '7.EE.B.4a', both: '8.EE.C.7', slip: 'mixed' };
const MORAL = {
  addsub: 'To undo adding, take away. To undo taking away, add. Do it to both sides.',
  muldiv: 'To undo times, divide. To undo divide, multiply. Do it to both sides.',
  two: 'Undo in reverse order: last thing done, first thing undone.',
  neg: 'Watch the signs: to undo a minus, add.',
  brackets: 'Brackets are done first, so they are undone last.',
  both: 'Get the x’s on one side first, by taking away from both sides.',
  slip: 'Check each line: does it keep the balance?',
};
const WORD_LIMIT = 35;

// ------------------------------------------------------------------ randomness, seeded
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(SEED);
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
const pick = (list) => list[Math.floor(R() * list.length)];
function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const MINUS = '−';

// ------------------------------------------------------------------ writing equations
// A side is a linear expression a·x + b (integers), or a special form for the first line:
// { div: k } for x ÷ k, { br: [k, b] } for k(x + b), { swap: true } for b + x.
const num = (n) => (n < 0 ? `${MINUS}${-n}` : String(n));
const xTerm = (a) => (a === 1 ? 'x' : a === -1 ? `${MINUS}x` : `${num(a)}x`);
function side(s) {
  if (s.div) return `x ÷ ${s.div}`;
  if (s.br) return `${s.br[0]}(x ${s.br[1] < 0 ? MINUS : '+'} ${Math.abs(s.br[1])})`;
  const { a = 0, b = 0 } = s;
  if (s.swap && a === 1 && b > 0) return `${b} + x`;
  if (!a) return num(b);
  if (!b) return xTerm(a);
  return `${xTerm(a)} ${b < 0 ? MINUS : '+'} ${Math.abs(b)}`;
}
const eqText = (L, Rt) => `${side(L)} = ${side(Rt)}`;
// What read-aloud says: "3 x plus 4 equals 19".
function speakEq(text) {
  return text
    .replace(/(\d)\(/g, '$1 times, ')
    .replace(/\)/g, ',')
    .replace(/(^|[\s(:])−(\d)/g, '$1negative $2')
    .replace(/(^|[\s(:])−x/g, '$1negative x')
    .replace(/(\d)x/g, '$1 x')
    .replace(/ \+ /g, ' plus ')
    .replace(/ − /g, ' minus ')
    .replace(/ ÷ /g, ' divided by ')
    .replace(/ × /g, ' times ')
    .replace(/ = /g, ' equals ')
    .replace(/,\s*,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}
// What the balance pans can show as pictures: x-boxes and counters while the numbers are small and
// not negative; otherwise the pan shows the expression as text.
function pan(s) {
  if (s.div || s.br) return null;
  const { a = 0, b = 0 } = s;
  if (a < 0 || b < 0 || a > 6 || b > 12) return null;
  return { x: a, c: b };
}
const line = (L, Rt) => {
  const text = eqText(L, Rt);
  return { text, speak: speakEq(text), pans: [pan(L), pan(Rt)] };
};

// ------------------------------------------------------------------ the moves, in words
// Every label is read back by tools/check.js, which works out what the move really does.
const xs = (n) => (n === 1 ? 'x' : `${n}x`);
const MOVE = {
  sub: (n) => `Take away ${n} from both sides`,
  add: (n) => `Add ${n} to both sides`,
  div: (n) => `Divide both sides by ${num(n)}`,
  mul: (n) => `Multiply both sides by ${n}`,
  subOnly: (n) => `Take away ${n} from the left side only`,
  addOnly: (n) => `Add ${n} to the left side only`,
  divOnly: (n) => `Divide the left side only by ${num(n)}`,
  mulOnly: (n) => `Multiply the left side only by ${n}`,
  subX: (n) => `Take away ${xs(n)} from both sides`,
  subXOnly: (n) => `Take away ${xs(n)} from the left side only`,
  expandFirst: (k, b, c) => `Multiply out the brackets: ${k}x ${b < 0 ? MINUS : '+'} ${Math.abs(b)} = ${c}`,
  moveAcross: (n, claim) => `Move the ${xs(n)} across: ${claim}`,
};
const WHY = {
  oneSide: 'That tips the balance: we changed only one side.',
  signAdd: (n) => `That’s a sign slip: to undo + ${n}, take away ${n}.`,
  signSub: (n) => `That’s a sign slip: to undo ${MINUS} ${n}, add ${n}.`,
  signDiv: (a) => `Careful with the sign: that leaves ${MINUS}x. Divide by ${num(a)} to get x.`,
  undoMul: (n) => `Taking away ${n} doesn’t undo times ${n}. Dividing by ${n} does.`,
  undoDiv: (n) => `Dividing doesn’t undo ÷ ${n}. Multiplying by ${n} does.`,
  order: (t) => `Not yet: dividing first makes fractions. Undo the ${t} first: last thing done, first thing undone.`,
  orderBr: (k) => `The brackets were done first, so undo them last. Divide by ${k} first.`,
  distribute: (k, b) => `Careful: the ${k} multiplies both x and ${Math.abs(b)}, so it’s ${xTerm(k)} ${b < 0 ? MINUS : '+'} ${Math.abs(k * b)}.`,
  move: 'Moving x across changes its sign. Better: take away x from both sides.',
};
const choice = (label, why = null, mistake = null) => ({ label, speak: speakEq(label), ok: !why, ...(why && { mistake, why }) });

// ------------------------------------------------------------------ one step at a time
function stepSub(L, Rt, b, first) {
  // a·x + b = c, b > 0: take away b.
  return {
    choices: [
      choice(MOVE.sub(b)),
      choice(MOVE.add(b), WHY.signAdd(b), 'sign'),
      choice(MOVE.subOnly(b), WHY.oneSide, 'one-side'),
      ...(first && Math.abs(L.a) > 1 && b % L.a && Rt.b % L.a ? [choice(MOVE.div(L.a), WHY.order(`+ ${b}`), 'order')] : []),
    ],
    after: [{ a: L.a }, { b: Rt.b - b }],
    praise: first ? `You undid the + ${b} first. That’s the trick!` : `You took away ${b} from both sides. Still balanced!`,
  };
}
function stepAdd(L, Rt, b, first) {
  // a·x − b = c: add b.
  return {
    choices: [
      choice(MOVE.add(b)),
      choice(MOVE.sub(b), WHY.signSub(b), 'sign'),
      choice(MOVE.addOnly(b), WHY.oneSide, 'one-side'),
      ...(first && Math.abs(L.a) > 1 && b % L.a && Rt.b % L.a ? [choice(MOVE.div(L.a), WHY.order(`${MINUS} ${b}`), 'order')] : []),
    ],
    after: [{ a: L.a }, { b: Rt.b + b }],
    praise: first ? `You undid the ${MINUS} ${b} first. That’s the trick!` : `You added ${b} to both sides. Still balanced!`,
  };
}
function stepDiv(a, c) {
  // a·x = c: divide by a.
  const choices = [choice(MOVE.div(a)), choice(MOVE.divOnly(a), WHY.oneSide, 'one-side')];
  if (a < 0) choices.push(choice(MOVE.div(-a), WHY.signDiv(a), 'sign'));
  else choices.push(choice(MOVE.sub(a), WHY.undoMul(a), 'undo'));
  return { choices, after: [{ a: 1 }, { b: c / a }], praise: `You divided both sides by ${num(a)}. Just x is left!` };
}
function stepMul(k, c) {
  // x ÷ k = c: multiply by k.
  return {
    choices: [choice(MOVE.mul(k)), choice(MOVE.div(k), WHY.undoDiv(k), 'undo'), choice(MOVE.mulOnly(k), WHY.oneSide, 'one-side')],
    after: [{ a: 1 }, { b: c * k }],
    praise: `You multiplied both sides by ${k}. That undoes ÷ ${k}!`,
  };
}
// The number step for a·x + b = c (either sign of b).
const stepConst = (L, Rt, first) => (L.b > 0 ? stepSub(L, Rt, L.b, first) : stepAdd(L, Rt, -L.b, first));

// ------------------------------------------------------------------ the kinds
// Each maker returns { start: [L, R], steps: [{ choices, after: [L, R], praise }], x }.
const MAKERS = {
  addsub(v) {
    const x = int(1, 20);
    const b = int(1, 15);
    const form = v === 0 ? pick(['plus', 'swap']) : v === 1 ? 'minus' : pick(['plus', 'plus', 'swap', 'minus']);
    if (form === 'minus') {
      if (x - b < 1) return MAKERS.addsub(v);
      const L = { a: 1, b: -b };
      return { start: [L, { b: x - b }], steps: [stepAdd(L, { b: x - b }, b, false)], x };
    }
    const L = { a: 1, b, ...(form === 'swap' && { swap: true }) };
    return { start: [L, { b: x + b }], steps: [stepSub({ a: 1, b }, { b: x + b }, b, false)], x };
  },
  muldiv(v) {
    const a = int(2, 9);
    if (v === 1 || (v === undefined && R() < 0.35)) {
      const c = int(1, Math.floor(20 / a));
      return { start: [{ div: a }, { b: c }], steps: [stepMul(a, c)], x: c * a };
    }
    const x = int(1, 20);
    return { start: [{ a }, { b: a * x }], steps: [stepDiv(a, a * x)], x };
  },
  two() {
    const x = int(1, 20);
    const a = int(2, 9);
    let b = int(1, 20);
    while (b % a === 0) b = int(1, 20);
    const L = { a, b };
    const Rt = { b: a * x + b };
    return { start: [L, Rt], steps: [stepConst(L, Rt, true), stepDiv(a, Rt.b - b)], x };
  },
  neg(v) {
    const x = int(-10, 20) || 3;
    let a = int(2, 9);
    let b = int(1, 15);
    if (v === 1 || (v === undefined && R() < 0.35)) a = -a; // −2x + 3 = 11
    else b = -b; // 5x − 8 = 12
    if (b % a === 0) b += b > 0 ? 1 : -1;
    const L = { a, b };
    const Rt = { b: a * x + b };
    return { start: [L, Rt], steps: [stepConst(L, Rt, true), stepDiv(a, Rt.b - b)], x };
  },
  brackets() {
    const x = int(1, 15);
    const k = int(2, 6);
    let b = int(1, 9);
    if (R() < 0.3 && x > b) b = -b;
    const c = k * (x + b);
    const s1 = {
      choices: [
        choice(MOVE.div(k)),
        choice(b > 0 ? MOVE.sub(b) : MOVE.add(-b), WHY.orderBr(k), 'order'),
        choice(MOVE.expandFirst(k, b, c), WHY.distribute(k, b), 'distribute'),
        choice(MOVE.divOnly(k), WHY.oneSide, 'one-side'),
      ],
      after: [{ a: 1, b }, { b: x + b }],
      praise: `You undid the times ${k} first. The brackets come off!`,
    };
    return { start: [{ br: [k, b] }, { b: c }], steps: [s1, stepConst({ a: 1, b }, { b: x + b }, false)], x };
  },
  both() {
    const x = int(1, 15);
    const c = int(1, 4);
    const a = c + int(1, 4);
    const b = int(1, 12);
    const d = (a - c) * x + b;
    const L = { a, b };
    const Rt = { a: c, b: d };
    const s1 = {
      choices: [
        choice(MOVE.subX(c)),
        choice(MOVE.moveAcross(c, eqText({ a: a + c, b }, { b: d })), WHY.move, 'move'),
        choice(MOVE.subXOnly(c), WHY.oneSide, 'one-side'),
      ],
      after: [{ a: a - c, b }, { b: d }],
      praise: `You took away ${xs(c)} from both sides. Now x is on one side!`,
    };
    const L2 = { a: a - c, b };
    const steps = [s1, stepConst(L2, { b: d }, false)];
    if (a - c > 1) steps.push(stepDiv(a - c, d - b));
    return { start: [L, Rt], steps, x };
  },
};

// Wrong numbers to pick from at the end: what the usual slips give.
function answerChoices(start, steps, x) {
  const near = new Set([x + 1, x - 1, -x, x + 2, x * 2]);
  const first = steps[0].after;
  if (first[0].a === 1 && first[1].b !== x) near.add(first[1].b);
  const [L, Rt] = start;
  if (L.b && !L.br) near.add(Rt.b + L.b); // the sign slip carried through
  const pool = [...near].filter((n) => n !== x && Number.isInteger(n));
  const all = shuffle([x, ...shuffle(pool).slice(0, 3)]);
  return { choices: all.map(num), right: all.indexOf(x) };
}

// The answer put back into the original equation: each side worked out.
function substitute(start, x) {
  const v = x < 0 ? `(${num(x)})` : String(x);
  const show = (s) => {
    if (s.div) return { text: `${v} ÷ ${s.div}`, value: x / s.div };
    if (s.br) return { text: `${s.br[0]} × (${v} ${s.br[1] < 0 ? MINUS : '+'} ${Math.abs(s.br[1])})`, value: s.br[0] * (x + s.br[1]) };
    const { a = 0, b = 0 } = s;
    if (!a) return { text: num(b), value: b };
    const t = a === 1 ? v : a === -1 ? `${MINUS}${v}` : `${num(a)} × ${v}`;
    return { text: !b ? t : s.swap ? `${b} + ${v}` : `${t} ${b < 0 ? MINUS : '+'} ${Math.abs(b)}`, value: a * x + b };
  };
  return start.map(show);
}
const worked = ({ text, value }) => (text === num(value) ? text : `${text} = ${num(value)}`);
function checkLine(start, x) {
  const [l, r] = substitute(start, x);
  const text = `Left side: ${worked(l)}. Right side: ${worked(r)}. Both sides are ${num(l.value)}.`;
  return { text, speak: speakEq(text).replace(/[()]/g, '') };
}

function equationPuzzle(kind, v) {
  const { start, steps, x } = MAKERS[kind](v);
  const lines = [line(...start), ...steps.map((s) => line(...s.after))];
  const first = lines[0].text;
  return {
    key: first,
    d: {
      say: `Let’s solve ${first}. The balance is level. Let’s keep it that way!`,
      ask: steps.length > 1 ? 'What should we undo first?' : 'What should we do to both sides?',
      start: lines[0],
      steps: steps.map((s, i) => ({ ask: i === 0 ? null : 'What’s next?', choices: shuffle(s.choices), after: lines[i + 1], praise: s.praise })),
      answer: { ask: 'So what is x?', ...answerChoices(start, steps, x) },
      x,
      check: checkLine(start, x),
      why: `${first}: ${steps.map((s) => s.choices.find((c) => c.ok).label.toLowerCase()).join(', then ')}. So x = ${num(x)}.`,
    },
  };
}

// ------------------------------------------------------------------ spot the slip
// The robot solves a two-step or brackets equation, with one wrong line. The lines after it follow
// correctly from the wrong one, so the slip is the only line that doesn't keep the balance.
// v: 0 a sign slip, 1 a slip in brackets, undefined any.
function slipPuzzle(v) {
  for (;;) {
    const { start, steps, x } = MAKERS[v === 1 ? 'brackets' : pick(['two', 'neg', 'brackets'])]();
    const right = [start, ...steps.map((s) => s.after)];
    const at = v === 1 ? 1 : int(1, right.length - 1); // which line goes wrong (never the first)
    if (v === 0 && !right[at - 1][0].b) continue;
    const [pl, pr] = right[at - 1];
    let wrong;
    let mistake;
    let fixes;
    if (pl.br) {
      // 2(x + 4) = 18 written as 2x + 4 = 18: the 2 multiplies only the x.
      const [k, b] = pl.br;
      wrong = [{ a: k, b }, { b: pr.b }];
      mistake = 'distribute';
      fixes = [right[1], [{ a: 1, b }, { b: pr.b }], [{ a: 1, b: k * b }, { b: pr.b / k }]];
    } else if (pl.b) {
      // the sign slip: 3x + 4 = 19 written as 3x = 23
      wrong = [{ a: pl.a }, { b: pr.b + pl.b }];
      mistake = 'sign';
      fixes = [right[at], [{ a: pl.a }, { b: pr.b - 2 * pl.b }], [{ a: pl.a, b: -pl.b }, { b: pr.b }]];
    } else if (pl.a !== 1) {
      // dividing only one side: 3x = 15 written as x = 15
      wrong = [{ a: 1 }, { b: pr.b }];
      mistake = 'one-side';
      fixes = [right[at], [{ a: 1 }, { b: pr.b * pl.a }], [{ a: 1 }, { b: pr.b - pl.a }]];
    } else continue;
    // The rest follows from the wrong line, in whole numbers.
    const lines = [...right.slice(0, at).map((s) => line(...s)), line(...wrong)];
    let cur = wrong;
    let whole = true;
    while (!(cur[0].a === 1 && !cur[0].b)) {
      const [l, r] = cur;
      if (l.b) cur = [{ a: l.a }, { b: r.b - l.b }];
      else if (r.b % l.a === 0) cur = [{ a: 1 }, { b: r.b / l.a }];
      else { whole = false; break; }
      lines.push(line(...cur));
    }
    const said = cur[1].b;
    if (!whole || lines.length > 5 || said === x) continue;
    const fixTexts = [...new Set(fixes.map((f) => eqText(...f)))].filter((t) => t !== lines[at].text);
    if (fixTexts.length < 3) continue;
    const order = shuffle(fixTexts);
    const [l, r] = substitute(start, said);
    return {
      key: `slip:${lines.map((ln) => ln.text).join('|')}`,
      d: {
        say: `I solved ${lines[0].text} and got x = ${num(said)}. But when I check it, the sides don’t match! One line is wrong.`,
        ask: 'Tap the line where I went wrong.',
        lines,
        slip: at,
        mistake,
        fix: { ask: 'What should that line say?', choices: order, speak: order.map(speakEq), right: order.indexOf(eqText(...right[at])) },
        x,
        bad: { said, text: `Left side: ${worked(l)}. Right side: ${worked(r)}. Not the same!` },
        why: `Line ${at + 1} was the slip. From ${lines[at - 1].text}, the next line is ${eqText(...right[at])}. Then x = ${num(x)}.`,
      },
    };
  }
}

// ------------------------------------------------------------------ the bank
let robotTurn = 0;
const seen = new Set();
// v: which of the Lab set's two puzzles of a kind (0 or 1), so the set shows both forms of each kind.
function make(kind, v) {
  for (;;) {
    const { key, d } = kind === 'slip' ? slipPuzzle(v) : equationPuzzle(kind, v);
    if (seen.has(key)) continue;
    seen.add(key);
    return { kind, robot: robotTurn++ % ROBOTS.length, label: LABEL[kind], moral: MORAL[kind], big: d };
  }
}

function build() {
  robotTurn = 0;
  seen.clear();
  // The Lab set: two of each kind, in the week's order.
  const set = KINDS.flatMap((k) => [make(k, 0), make(k, 1)]).map((p, i) => ({ id: `lab-steps-${String(i + 1).padStart(2, '0')}`, ...p }));
  // Unlimited by kind: a puzzle's level is its kind (1 to 7), so Pick, and More like this, choose a kind.
  const unlimited = Fables.assignSerials(KINDS.flatMap((k, i) => Array.from({ length: UNLIMITED_PER_KIND }, () => ({
    concept: 'equations', level: i + 1, difficulty: i + 1, ...make(k),
  })))).map((p) => ({ id: `steps-u-${String(p.serial).padStart(4, '0')}`, ...p }));
  const bank = Fables.versionPuzzles({ game: 'StepFables', seed: SEED, generator: 'build-bank.js v1', set, daily: [], unlimited }, committedBank());
  const found = allProblems(bank);
  if (found.length) throw new Error(`Puzzle checks failed:\n${found.join('\n')}`);
  return bank;
}

// The word limit, plus the independent checker (tools/check.js) on every puzzle.
function allProblems(bank) {
  const out = [];
  for (const p of [...bank.set, ...bank.unlimited]) {
    const d = p.big;
    for (const t of [d.say, d.ask, ...(d.steps ?? []).map((s) => s.ask ?? ''), d.answer?.ask ?? '', d.fix?.ask ?? '']) {
      if (words(t) > WORD_LIMIT) out.push(`${p.id}: "${t}" is over ${WORD_LIMIT} words`);
    }
    for (const msg of problems(p)) out.push(`${p.id}: ${msg}`);
  }
  return out;
}

function committedBank() {
  try {
    const sandbox = {};
    new Function('window', readFileSync(join(ROOT, 'puzzles', 'bank.js'), 'utf8'))(sandbox);
    return sandbox.STEPFABLES_BANK ?? null;
  } catch {
    return null;
  }
}

module.exports = { build, allProblems, KINDS, LABEL, STANDARD, MORAL, WORD_LIMIT, speakEq, UNLIMITED_PER_KIND };

if (require.main === module) {
  const bank = build();
  writeFileSync(join(ROOT, 'puzzles', 'bank.js'), `// Generated by tools/build-bank.js. Do not edit by hand.\nwindow.STEPFABLES_BANK = ${JSON.stringify(bank, null, 1)};\n`);
  require('./review.js').writeReview(bank);
  console.log(`Wrote ${bank.set.length} Lab puzzles, ${bank.unlimited.length} Unlimited (${UNLIMITED_PER_KIND} of each kind) and review.html.`);
}
