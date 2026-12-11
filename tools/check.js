// The independent checker for StepFables. It shares nothing with the builder: it reads the
// equations and the move labels as text, with its own parser and exact fractions, and works out
// everything again.
//
// For an equation puzzle it confirms that:
//   - the first equation has exactly one solution, x, a whole number, and the answer choices
//     have exactly one number that makes both sides equal (that x);
//   - at every step exactly one move is marked right, and that move, read from its label and done
//     to the line before, keeps the balance (the same solution), stays in whole numbers, makes the
//     equation simpler, and gives exactly the next line shown;
//   - every wrong move does what its mistake says, and its explanation says so:
//       one-side    changes one side only, so the solution changes ("only one side")
//       distribute  the claimed line multiplies only the x, so the solution changes
//       move        the claimed line moves x across without changing its sign; solution changes
//       order       keeps the balance but makes fractions (or undoes the brackets' inside first),
//                   and makes no progress
//       sign        keeps the balance but goes the wrong way (adds where it should take away,
//                   or divides by the number without its minus), and makes no progress
//       undo        keeps the balance but doesn't undo the operation, and makes no progress
//   - "Check it" puts x back into the first equation and both sides come out equal.
// For Spot the slip it confirms that exactly one line doesn't follow from the line before (the
// slip), every other line follows, the robot's answer is wrong, and exactly one fix keeps the
// balance and makes progress. Code: MIT, © 2026 Michael A. Heroux.
'use strict';

// ------------------------------------------------------------------ exact fractions
const gcd = (a, b) => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));
function Q(n, d = 1n) {
  n = BigInt(n);
  d = BigInt(d);
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}
const add = (a, b) => Q(a.n * b.d + b.n * a.d, a.d * b.d);
const neg = (a) => Q(-a.n, a.d);
const sub = (a, b) => add(a, neg(b));
const mul = (a, b) => Q(a.n * b.n, a.d * b.d);
const div = (a, b) => Q(a.n * b.d, a.d * b.n);
const eq = (a, b) => a.n === b.n && a.d === b.d;
const isZero = (a) => a.n === 0n;
const whole = (a) => a.d === 1n;
const ONE = Q(1);
const ZERO = Q(0);

// A side is { x, c }: x·(the unknown) + c.
const lin = (x, c) => ({ x, c });
const linAdd = (p, q) => lin(add(p.x, q.x), add(p.c, q.c));
const linScale = (p, k) => lin(mul(p.x, k), mul(p.c, k));
const linEq = (p, q) => eq(p.x, q.x) && eq(p.c, q.c);

// ------------------------------------------------------------------ reading equations
// Accepts: 3x + 4, −2x − 5, x ÷ 3, 2(x + 4), 7 + x, −x, 12, and products like 3 × 5 for checks.
function parseSide(text) {
  const s = text.replace(/−/g, '-').replace(/\s+/g, '');
  let i = 0;
  const peek = () => s[i];
  const number = () => {
    const m = /^\d+/.exec(s.slice(i));
    if (!m) throw new Error(`a number expected in "${text}"`);
    i += m[0].length;
    return Q(m[0]);
  };
  // term := [-] ( number [x | (x ± number)] | x [÷ number] )
  const term = () => {
    let sign = ONE;
    if (peek() === '-') { sign = Q(-1); i++; }
    if (peek() === 'x') {
      i++;
      if (peek() === '÷') { i++; return linScale(lin(ONE, ZERO), div(sign, number())); }
      return lin(sign, ZERO);
    }
    const k = mul(sign, number());
    if (peek() === 'x') { i++; return lin(k, ZERO); }
    if (peek() === '(') {
      i++;
      const inner = expr();
      if (peek() !== ')') throw new Error(`")" expected in "${text}"`);
      i++;
      return linScale(inner, k);
    }
    return lin(ZERO, k);
  };
  const expr = () => {
    let total = term();
    while (peek() === '+' || peek() === '-') {
      if (peek() === '+') i++;
      total = linAdd(total, term());
    }
    return total;
  };
  const out = expr();
  if (i !== s.length) throw new Error(`can't read "${text}"`);
  return out;
}
function parseEq(text) {
  const parts = text.split('=');
  if (parts.length !== 2) throw new Error(`not one equation: "${text}"`);
  return parts.map(parseSide);
}
// The one solution of L = R, or null if there isn't exactly one.
function solve([L, R]) {
  const a = sub(L.x, R.x);
  if (isZero(a)) return null;
  return div(sub(R.c, L.c), a);
}
const at = (side, x) => add(mul(side.x, x), side.c);

// How far an equation is from "x = number": x on both sides (two), a number beside x, a coefficient
// that isn't 1, and any fraction each count one.
function distance([L, R]) {
  const both = !isZero(L.x) && !isZero(R.x);
  const xs = isZero(L.x) ? R : L;
  const fractions = [L.x, L.c, R.x, R.c].some((q) => !whole(q));
  return (both ? 2 : 0) + (!both && !isZero(xs.c) ? 1 : 0) + (!eq(xs.x, ONE) ? 1 : 0) + (fractions ? 1 : 0);
}
const hasFraction = ([L, R]) => [L.x, L.c, R.x, R.c].some((q) => !whole(q));

// ------------------------------------------------------------------ reading moves
// Returns { result: [L, R], op, n, sides } for a label, done to the equation before it.
function doMove(label, [L, R]) {
  let m = /^Multiply out the brackets: (.+)$/.exec(label);
  if (m) return { result: parseEq(m[1]), op: 'claim', claim: 'distribute' };
  m = /^Move the (\d*)x across: (.+)$/.exec(label);
  if (m) return { result: parseEq(m[2]), op: 'claim', claim: 'move', n: Q(m[1] || 1) };
  m = /^(Take away|Add) (\d*x|\d+) (?:from|to) (both sides|the left side only)$/.exec(label);
  if (m) {
    const isX = m[2].endsWith('x');
    const n = Q(isX ? m[2].slice(0, -1) || 1 : m[2]);
    const amount = isX ? lin(n, ZERO) : lin(ZERO, n);
    const delta = m[1] === 'Add' ? amount : linScale(amount, Q(-1));
    const both = m[3] === 'both sides';
    return { result: [linAdd(L, delta), both ? linAdd(R, delta) : R], op: m[1] === 'Add' ? 'add' : 'sub', n, isX, both };
  }
  m = /^(Divide|Multiply) (both sides|the left side only) by (−?\d+)$/.exec(label);
  if (m) {
    const n = Q(Number(m[3].replace('−', '-')));
    const k = m[1] === 'Divide' ? div(ONE, n) : n;
    const both = m[2] === 'both sides';
    return { result: [linScale(L, k), both ? linScale(R, k) : R], op: m[1] === 'Divide' ? 'div' : 'mul', n, both };
  }
  throw new Error(`can't read the move "${label}"`);
}

const WHY_SAYS = {
  'one-side': /only one side/,
  distribute: /multiplies both x and/,
  move: /changes its sign/,
  order: /fractions|brackets were done first/,
  sign: /sign/,
  undo: /doesn’t undo/,
};

// What a wrong move really does, worked out from its effect.
function classify(move, before, startText) {
  const keeps = (() => {
    const s0 = solve(before);
    const s1 = solve(move.result);
    return s0 && s1 && eq(s0, s1);
  })();
  if (move.op === 'claim') {
    if (keeps) return 'keeps the balance';
    if (move.claim === 'distribute') {
      // The claimed left side is the bracket's factor times x, plus the inside number unchanged.
      const m = /^(\d+)\(x ([+−]) (\d+)\)/.exec(startText);
      if (!m) return 'not a bracket';
      const k = Q(m[1]);
      const b = Q(Number(m[3]) * (m[2] === '−' ? -1 : 1));
      return linEq(move.result[0], lin(k, b)) && linEq(move.result[1], before[1]) ? 'distribute' : 'a different slip';
    }
    // move: the x term from the right is added on the left, its sign unchanged.
    const [L, R] = before;
    return linEq(move.result[0], lin(add(L.x, R.x), L.c)) && linEq(move.result[1], lin(ZERO, R.c)) && eq(R.x, move.n) ? 'move' : 'a different slip';
  }
  if (!move.both) return keeps ? 'keeps the balance' : 'one-side';
  if (!keeps) return 'changes the solution';
  if (distance(move.result) < distance(before)) return 'makes progress';
  if (hasFraction(move.result) && !hasFraction(before)) return 'order';
  if (/^\d+\(x/.test(startText) && (move.op === 'add' || move.op === 'sub') && !move.isX) return 'order';
  return 'no progress';
}

function problemsEquation(d) {
  const out = [];
  const start = parseEq(d.start.text);
  const x = solve(start);
  if (!x) return ['the first equation has no single solution'];
  if (!whole(x)) out.push('the answer is not a whole number');
  if (!eq(x, Q(d.x))) out.push(`the answer is ${x.n}, not ${d.x}`);
  let before = start;
  let beforeText = d.start.text;
  d.steps.forEach((step, k) => {
    const right = step.choices.filter((c) => c.ok);
    if (right.length !== 1) out.push(`step ${k + 1}: ${right.length} moves are marked right`);
    const next = parseEq(step.after.text);
    for (const c of step.choices) {
      let move;
      try {
        move = doMove(c.label, before);
      } catch (e) {
        out.push(`step ${k + 1}: ${e.message}`);
        continue;
      }
      if (c.ok) {
        const s = solve(move.result);
        if (!s || !eq(s, x)) out.push(`step ${k + 1}: "${c.label}" doesn't keep the balance`);
        if (hasFraction(move.result)) out.push(`step ${k + 1}: "${c.label}" makes fractions`);
        if (distance(move.result) >= distance(before)) out.push(`step ${k + 1}: "${c.label}" doesn't make it simpler`);
        if (!(linEq(move.result[0], next[0]) && linEq(move.result[1], next[1]))) out.push(`step ${k + 1}: "${c.label}" doesn't give ${step.after.text}`);
        continue;
      }
      const what = classify(move, before, beforeText);
      let expected = c.mistake;
      if (c.mistake === 'sign' || c.mistake === 'undo') {
        // Both keep the balance with no progress; sign goes the wrong way on the same number.
        const good = doMove(right[0]?.label ?? '', before);
        const flipped = (move.op === 'add' && good.op === 'sub') || (move.op === 'sub' && good.op === 'add');
        const dropped = move.op === 'div' && good.op === 'div' && eq(move.n, neg(good.n));
        const isSign = (flipped && eq(move.n, good.n)) || dropped;
        if (what !== 'no progress') out.push(`step ${k + 1}: "${c.label}" (${c.mistake}) ${what}`);
        else if (isSign !== (c.mistake === 'sign')) out.push(`step ${k + 1}: "${c.label}" is marked ${c.mistake} but is ${isSign ? 'a sign slip' : 'not a sign slip'}`);
        expected = null;
      }
      if (expected && what !== expected) out.push(`step ${k + 1}: "${c.label}" is marked ${c.mistake} but ${what}`);
      if (!WHY_SAYS[c.mistake]?.test(c.why ?? '')) out.push(`step ${k + 1}: the explanation for "${c.label}" doesn't say ${c.mistake}`);
    }
    before = next;
    beforeText = step.after.text;
  });
  const last = d.steps.at(-1).after.text;
  if (!/^x = −?\d+$/.test(last)) out.push(`the last line is "${last}", not x = a number`);
  const fits = d.answer.choices.filter((c) => {
    const v = Q(Number(c.replace('−', '-')));
    return eq(at(start[0], v), at(start[1], v));
  });
  if (fits.length !== 1) out.push(`${fits.length} answer choices make both sides equal`);
  if (!eq(Q(Number(d.answer.choices[d.answer.right].replace('−', '-'))), Q(d.x))) out.push('the right answer choice is not x');
  if (new Set(d.answer.choices).size !== d.answer.choices.length) out.push('two answer choices are the same');
  // Check it: each side, worked out, equals the same number.
  const sides = /^Left side: (.*)\. Right side: (.*)\. Both sides are (−?\d+)\.$/.exec(d.check.text);
  if (!sides) out.push('the check line is not "Left side: …. Right side: …. Both sides are n."');
  else {
    const value = (t) => evaluate(t.includes(' = ') ? t.split(' = ').at(-1) : t);
    const both = Q(Number(sides[3].replace('−', '-')));
    if (!eq(value(sides[1]), both) || !eq(value(sides[2]), both)) out.push('the check line\'s sides are not equal');
    for (const t of [sides[1], sides[2]]) {
      if (t.includes(' = ') && !eq(evaluate(t.split(' = ')[0]), value(t))) out.push(`"${t}" is worked out wrong`);
    }
    if (!eq(evaluate(sides[1].split(' = ')[0]), at(start[0], x))) out.push('the check doesn\'t put x into the left side');
    if (!eq(evaluate(sides[2].split(' = ')[0]), at(start[1], x))) out.push('the check doesn\'t put x into the right side');
  }
  return out;
}

// Arithmetic with ×, ÷, +, −, brackets and negative numbers, for the check lines.
function evaluate(text) {
  const s = text.replace(/−/g, '-').replace(/\s+/g, '');
  let i = 0;
  const factor = () => {
    if (s[i] === '-') { i++; return neg(factor()); }
    if (s[i] === '(') { i++; const v = sum(); i++; return v; }
    const m = /^\d+/.exec(s.slice(i));
    if (!m) throw new Error(`can't work out "${text}"`);
    i += m[0].length;
    return Q(m[0]);
  };
  const product = () => {
    let v = factor();
    while (s[i] === '×' || s[i] === '÷') v = s[i++] === '×' ? mul(v, factor()) : div(v, factor());
    return v;
  };
  const sum = () => {
    let v = product();
    while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? add(v, product()) : sub(v, product());
    return v;
  };
  const v = sum();
  if (i !== s.length) throw new Error(`can't work out "${text}"`);
  return v;
}

function problemsSlip(d) {
  const out = [];
  const eqs = d.lines.map((l) => parseEq(l.text));
  const sols = eqs.map(solve);
  if (sols.some((s) => !s)) return ['a line has no single solution'];
  const breaks = [];
  for (let k = 1; k < eqs.length; k++) if (!eq(sols[k], sols[k - 1])) breaks.push(k);
  if (breaks.length !== 1) out.push(`${breaks.length} lines don't follow from the line before`);
  else if (breaks[0] !== d.slip) out.push(`the slip is line ${breaks[0] + 1}, not ${d.slip + 1}`);
  const last = d.lines.at(-1).text;
  const said = /^x = (−?\d+)$/.exec(last);
  if (!said) out.push('the robot\'s last line is not x = a number');
  else {
    if (eq(sols[0], Q(Number(said[1].replace('−', '-'))))) out.push('the robot\'s answer is right, so there is no slip');
    if (Number(said[1].replace('−', '-')) !== d.bad.said) out.push('the robot\'s answer is not what it says');
  }
  if (!eq(sols[0], Q(d.x))) out.push(`the answer is not ${d.x}`);
  const prev = eqs[d.slip - 1];
  const good = d.fix.choices.filter((t) => {
    const e = parseEq(t);
    const s = solve(e);
    return s && eq(s, sols[d.slip - 1]) && distance(e) < distance(prev);
  });
  if (good.length !== 1) out.push(`${good.length} fixes keep the balance and make progress`);
  else if (d.fix.choices[d.fix.right] !== good[0]) out.push('the fix marked right is not the one that keeps the balance');
  // Checking the robot's answer shows the sides differ.
  const m = /^Left side: (.*)\. Right side: (.*)\. Not the same!$/.exec(d.bad.text);
  if (!m) out.push('the failed check line is not "Left side: …. Right side: …. Not the same!"');
  else {
    const v = (t) => evaluate(t.split(' = ').at(-1));
    if (eq(v(m[1]), v(m[2]))) out.push('the failed check\'s sides are equal');
  }
  return out;
}

// Every problem with one puzzle, as messages (none means it checks).
function problems(p) {
  try {
    return p.kind === 'slip' ? problemsSlip(p.big) : problemsEquation(p.big);
  } catch (e) {
    return [e.message];
  }
}

module.exports = { problems, parseEq, parseSide, solve, doMove, classify, evaluate, distance, Q };
