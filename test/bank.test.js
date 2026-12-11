'use strict';
// StepFables' checks. Every move, answer and check is worked out by tools/build-bank.js and worked
// out again, by a separate code path, in tools/check.js. These tests rebuild the bank, confirm the
// committed file matches, prove the checker catches planted mistakes, and hold the promises the
// game makes to children and their grown-ups. Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');
const Fables = require('../fables-core/fables.js');
const { build, allProblems, KINDS, UNLIMITED_PER_KIND } = require('../tools/build-bank.js');
const { problems, parseEq, solve, Q } = require('../tools/check.js');

const ROOT = join(__dirname, '..');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const committed = (() => {
  const w = {};
  new Function('window', read('puzzles/bank.js'))(w);
  return w.STEPFABLES_BANK;
})();
const all = [...committed.set, ...committed.unlimited];
const equations = all.filter((p) => p.kind !== 'slip');
const slips = all.filter((p) => p.kind === 'slip');
const copy = (x) => JSON.parse(JSON.stringify(x));

test('the committed bank is exactly what the builder makes', () => {
  assert.deepEqual(committed, copy(build()));
});

test('the bank passes the core checks as the Lab set, played as one day', () => {
  const asPlayed = Fables.lab.day(committed, 'lab-steps', '2026-12-11');
  assert.deepEqual(Fables.validateBank(asPlayed, { ramp: false }), { ok: true, errors: [] });
  assert.equal(asPlayed.daily[0].parts.length, 14);
});

test('the Lab set is fourteen puzzles, two of each kind, in order, showing both forms of each', () => {
  assert.deepEqual(committed.set.map((p) => p.kind), KINDS.flatMap((k) => [k, k]));
  committed.set.forEach((p, i) => assert.equal(p.id, `lab-steps-${String(i + 1).padStart(2, '0')}`));
  const starts = committed.set.map((p) => (p.kind === 'slip' ? p.big.lines[0].text : p.big.start.text));
  assert.ok(/−/.test(starts[1]) && !/−/.test(starts[0]), 'add, then take away');
  assert.ok(/÷/.test(starts[3]) && !/÷/.test(starts[2]), 'times, then divide');
  assert.ok(/^−/.test(starts[7]) && !/^−/.test(starts[6]), 'ax − b, then −ax + b');
});

test('Unlimited has every kind, and its level is the kind (1 to 7), for Pick and More like this', () => {
  KINDS.forEach((k, i) => {
    const of = committed.unlimited.filter((p) => p.kind === k);
    assert.equal(of.length, UNLIMITED_PER_KIND, k);
    assert.ok(of.every((p) => p.level === i + 1 && p.concept === 'equations'), k);
  });
});

test('every puzzle passes the independent checker, and every prompt is at most 35 words', () => {
  assert.deepEqual(allProblems(committed), []);
});

test('every answer is a whole number; only the minus kinds have negative answers', () => {
  for (const p of equations) {
    const x = solve(parseEq(p.big.start.text));
    assert.equal(x.d, 1n, `${p.id}: a whole number`);
    assert.equal(Number(x.n), p.big.x, p.id);
    if (['addsub', 'muldiv', 'two', 'brackets'].includes(p.kind)) assert.ok(p.big.x >= 1, `${p.id}: ${p.big.x} is positive`);
    assert.ok(Math.abs(p.big.x) <= 100, `${p.id}: ${p.big.x} is small`);
  }
  for (const p of slips) assert.ok(Number.isInteger(p.big.x) && Number.isInteger(p.big.bad.said), p.id);
});

test('no two puzzles are alike', () => {
  const keys = all.map((p) => (p.kind === 'slip' ? p.big.lines.map((l) => l.text).join('|') : p.big.start.text));
  assert.equal(new Set(keys).size, keys.length);
});

test('every step has one right move, and every wrong move is a named mistake with an explanation', () => {
  const NAMES = new Set(['one-side', 'sign', 'undo', 'order', 'distribute', 'move']);
  for (const p of equations) {
    for (const s of p.big.steps) {
      assert.equal(s.choices.filter((c) => c.ok).length, 1, p.id);
      assert.ok(s.choices.length >= 3 && s.choices.length <= 4, p.id);
      for (const c of s.choices.filter((x) => !x.ok)) assert.ok(NAMES.has(c.mistake) && c.why, `${p.id}: ${c.label}`);
    }
    assert.equal(p.big.answer.choices.length, 4, p.id);
    assert.equal(new Set(p.big.answer.choices).size, 4, p.id);
  }
  const seen = new Set(equations.flatMap((p) => p.big.steps.flatMap((s) => s.choices.map((c) => c.mistake))).filter(Boolean));
  for (const m of NAMES) assert.ok(seen.has(m), `${m} turns up somewhere`);
});

// The checker is only worth something if it catches mistakes. Plant one of each kind and look.
test('the checker catches planted mistakes', () => {
  const two = copy(committed.set.find((p) => p.kind === 'two'));
  const plant = (fn) => { const p = copy(two); fn(p.big); return problems(p); };
  assert.deepEqual(problems(two), []);
  assert.ok(plant((d) => { d.steps[0].after.text = d.steps[0].after.text.replace(/\d+$/, (n) => String(Number(n) + 1)); }).length, 'a wrong next line');
  assert.ok(plant((d) => { d.steps[0].choices.find((c) => !c.ok).ok = true; }).length, 'two right moves');
  assert.ok(plant((d) => { d.steps[0].choices.find((c) => c.mistake === 'one-side').mistake = 'sign'; }).length, 'a mistake named wrong');
  assert.ok(plant((d) => { d.steps[0].choices.find((c) => c.mistake === 'sign').why = 'That tips the balance: we changed only one side.'; }).length, 'an explanation that says the wrong thing');
  assert.ok(plant((d) => { d.answer.right = (d.answer.right + 1) % 4; }).length, 'the wrong answer marked right');
  assert.ok(plant((d) => { d.check.text = d.check.text.replace(/Both sides are (\d+)/, (m, n) => `Both sides are ${Number(n) + 1}`); }).length, 'a check that doesn’t add up');
  assert.ok(plant((d) => { d.x += 1; }).length, 'the wrong x');
  const slip = copy(slips[0]);
  assert.deepEqual(problems(slip), []);
  const plantSlip = (fn) => { const p = copy(slip); fn(p.big); return problems(p); };
  assert.ok(plantSlip((d) => { d.slip = d.slip === 1 ? 2 : 1; }).length, 'the slip on the wrong line');
  assert.ok(plantSlip((d) => { d.fix.right = (d.fix.right + 1) % d.fix.choices.length; }).length, 'the wrong fix marked right');
  assert.ok(plantSlip((d) => { d.bad.text = d.bad.text.replace('Not the same!', 'Both sides match!'); }).length, 'a check that hides the slip');
});

test('the checker reads equations and solves them exactly', () => {
  assert.deepEqual(solve(parseEq('3x + 4 = 19')), Q(5));
  assert.deepEqual(solve(parseEq('2(x − 3) = 12')), Q(9));
  assert.deepEqual(solve(parseEq('x ÷ 4 = 5')), Q(20));
  assert.deepEqual(solve(parseEq('−2x + 3 = 11')), Q(-4));
  assert.deepEqual(solve(parseEq('3x + 5 = x + 13')), Q(4));
  assert.deepEqual(solve(parseEq('7 + x = 12')), Q(5));
});

test('read-aloud covers every line and button, in words a voice can say', () => {
  const spoken = [];
  for (const p of equations) {
    const d = p.big;
    spoken.push(d.start.speak, d.check.speak, ...d.steps.flatMap((s) => [s.after.speak, ...s.choices.map((c) => c.speak)]));
  }
  for (const p of slips) {
    spoken.push(...p.big.lines.map((l) => l.speak), ...p.big.fix.speak);
    assert.equal(p.big.fix.speak.length, p.big.fix.choices.length, p.id);
  }
  for (const s of spoken) {
    assert.ok(s && s.trim(), 'nothing is silent');
    assert.doesNotMatch(s, /[−÷×=]/, `"${s}" has a symbol a voice may skip`);
  }
  // The game reads each question with its choices, and labels every button for screen readers.
  const js = read('game.js');
  assert.match(js, /listSay\(step\.choices\.map\(\(c\) => c\.speak\)\)/);
  assert.match(js, /listSay\(d\.fix\.speak\)/);
  assert.match(js, /'aria-label': `x equals \$\{sayNumber\(c\)\}/);
  assert.match(js, /'aria-label': `Line \$\{i \+ 1\}: \$\{l\.speak\}/);
});

test('no typing anywhere in the game: every answer is a tap', () => {
  for (const f of ['index.html', 'game.js', 'art/balance.js']) {
    assert.doesNotMatch(read(f), /<input|<textarea|contenteditable|'input'|'textarea'|prompt\(/, f);
  }
});

test('the shared player profiles: the game uses them, and two players keep separate progress', () => {
  const html = read('index.html');
  const at = (s) => html.indexOf(s);
  assert.ok(at('kids/players.js') > 0 && at('kids/players.js') < at('kids/kit.js'), 'players.js loads before kit.js');
  assert.match(read('game.js'), /const store = FablesKids\.players\.store\(GAME_ID\);/);
  const storage = Fables.memoryStorage();
  const a = Fables.createStore('lab-steps', storage, [], { player: 'p1' });
  const b = Fables.createStore('lab-steps', storage, [], { player: 'p2' });
  a.record({ id: 'lab-steps-01', serial: 1, track: 'daily', date: '2026-12-11', solved: true, attempts: 1, maxAttempts: 1 });
  a.saveState('__draft:lab-steps-02', { phase: 'moves', step: 1 });
  assert.equal(a.records().length, 1);
  assert.equal(b.records().length, 0);
  assert.equal(b.loadState('__draft:lab-steps-02'), null);
});

test('nothing is loaded from other sites', () => {
  for (const f of ['index.html', 'grown-ups.html', 'game.js', 'game.css', 'art/balance.js']) {
    const text = read(f);
    assert.doesNotMatch(text, /<(?:script|link|img|iframe)[^>]+(?:src|href)="(?:https?:)?\/\//, `${f} loads something from another site`);
    assert.doesNotMatch(text, /@import|url\((?:'|")?(?:https?:)?\/\//, f);
    assert.doesNotMatch(text, /fetch\(|XMLHttpRequest|sendBeacon/, f);
  }
});

test('a Lab page: noindex, lab.js, lab: true, the three name ideas and the stable id', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /fables-core\/lab\.js/);
  assert.match(read('grown-ups.html'), /<meta name="robots" content="noindex">/);
  const js = read('game.js');
  assert.match(js, /lab: true/);
  assert.match(js, /const GAME_ID = 'lab-steps';/);
  assert.equal(JSON.parse(js.match(/nameIdeas: (\[[^\]]*\])/)[1].replace(/'/g, '"')).length, 3);
  assert.match(js, /effort: true/);
});

test('For grown-ups: the standards, the named mistakes, the next step, practice not a grade, the notice', () => {
  const html = read('grown-ups.html');
  for (const code of ['6.EE.B.7', '7.EE.B.4a', '8.EE.C.7']) assert.ok(html.includes(code), code);
  for (const m of ['Changing only one side', 'A sign slip', 'The wrong undo', 'Undoing in the wrong order', 'Multiplying out only the first term', 'Moving a term across']) assert.ok(html.includes(m), m);
  assert.match(html, /BalanceFables/);
  assert.match(html, /practice, not a grade/);
  assert.match(html, /© 2026 Michael A\. Heroux/);
  assert.match(html, /FablesKids\.players\.manage\(/);
  // Standard codes are for grown-ups only, never on the child's screen.
  assert.doesNotMatch(read('game.js') + JSON.stringify(committed), /\d\.EE\./);
});

test('no email address or phone number in any file', () => {
  const walk = (d) => readdirSync(d).flatMap((f) => (['node_modules', '.git', 'dist'].includes(f) ? [] : statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  for (const f of walk(ROOT)) {
    if (!/\.(js|html|css|md|json|yml|txt)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, `${f} has an email address`);
    assert.doesNotMatch(text, /(?:\+?1[ .-]?)?\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/, `${f} has a phone number`);
  }
});
