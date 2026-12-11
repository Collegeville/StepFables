// StepFables? BalanceKids? UndoFables? A Fables Lab experiment: solve an equation one move at a
// time, with a robot friend, on a balance. Built on FablesCore: lab: true plays the fixed set in
// order with Play again, shows the strip and the name ideas, and adds Give feedback; the robots,
// read-aloud, players and big buttons are FablesCore's kids kit. Progress is kept under the stable
// id lab-steps, which never changes, even if the game is promoted and renamed. Every move, answer
// and check was worked out by tools/build-bank.js and checked again by tools/check.js.
// Code: MIT, © 2026 Michael A. Heroux.
(function () {
  'use strict';
  const { FablesKids, StepBalance } = window;
  const BANK = window.STEPFABLES_BANK;
  const GAME_ID = 'lab-steps'; // stable: storage keys use it; never change it
  const KINDS = ['addsub', 'muldiv', 'two', 'neg', 'brackets', 'both', 'slip'];
  const LEVEL_LABELS = {
    1: 'One step: add or take away', 2: 'One step: times or divide', 3: 'Two steps', 4: 'Two steps with a minus',
    5: 'Brackets first', 6: 'x on both sides', 7: 'Spot the slip',
  };
  const levelOfKind = (kind) => KINDS.indexOf(kind) + 1;

  // This tab's player's store (kids/players.js): each child keeps their own stars and progress.
  const store = FablesKids.players.store(GAME_ID);
  // One level for everyone; the player's level only turns reading aloud on for an Early reader.
  const who = FablesKids.players.chosen();
  if (who && store.settings().readAloud === undefined) store.saveSettings({ ...store.settings(), readAloud: who.level === 1 });
  const kit = FablesKids.kit({
    store,
    intro: (robots) => {
      const names = robots.map((r) => r.name);
      return `Hi! We're ${names.slice(0, -1).join(', ')} and ${names.at(-1)}. Let's solve equations together, one move at a time, and keep the balance level. You get a star for every puzzle you play.`;
    },
  });
  const { el, svg, named } = kit;
  const LEVEL = 'big'; // every puzzle has one level, stored as `big`

  // ------------------------------------------------------------------ progress inside a puzzle
  // Kept as the player goes, so a reload carries on from the same move.
  const DRAFT = (id) => `__draft:${id}`;
  const draftOf = (puzzle) => store.loadState(DRAFT(puzzle.id)) ?? (puzzle.kind === 'slip' ? { phase: 'line', taps: [], fixes: [] } : { phase: 'moves', step: 0, picks: [[]], answer: [] });
  const saveDraft = (puzzle, draft) => store.saveState(DRAFT(puzzle.id), draft);
  const clearDraft = (puzzle) => store.saveState(DRAFT(puzzle.id), null);
  const okAt = (d, k, i) => d.steps[k].choices[i]?.ok === true;
  // A step is over when its right move is found or two tries are used.
  const stepOver = (d, k, picks) => picks.length > 0 && (okAt(d, k, picks.at(-1)) || picks.length >= 2);

  // ------------------------------------------------------------------ the answers, checked
  // Right means every move and the answer were found, within two tries each.
  function check(puzzle, answer) {
    const d = puzzle.big;
    const v = answer?.v ?? {};
    let correct;
    if (puzzle.kind === 'slip') {
      correct = Array.isArray(v.taps) && v.taps.length <= 2 && v.taps.at(-1) === d.slip
        && Array.isArray(v.fixes) && v.fixes.length <= 2 && v.fixes.at(-1) === d.fix.right;
    } else {
      correct = Array.isArray(v.picks) && v.picks.length === d.steps.length
        && v.picks.every((p, k) => p.length <= 2 && okAt(d, k, p.at(-1)))
        && Array.isArray(v.answer) && v.answer.length <= 2 && v.answer.at(-1) === d.answer.right;
    }
    return { correct: !!correct, mark: correct ? 'hit' : 'miss' };
  }

  // ------------------------------------------------------------------ pieces of the screen
  const balance = (line, opts = {}) => {
    const sides = StepBalance.sidesOf(line);
    if (opts.hideRight) sides.right = { text: '?', pan: null };
    return el('div', { class: `step-balance${opts.tilt ? ' tipped' : ''}` }, svg(StepBalance.balanceSvg({ ...sides, tilt: opts.tilt ?? 0 })));
  };
  // The worked solution so far, one line per move, with the move beside it.
  function workedLines(d, upTo, { hideLast = false, check = null } = {}) {
    const rows = [el('li', {}, el('span', { class: 'step-eq' }, d.start.text))];
    for (let k = 0; k < upTo; k++) {
      const move = d.steps[k].choices.find((c) => c.ok).label;
      const last = k === upTo - 1;
      rows.push(el('li', {}, el('span', { class: 'step-move' }, move), el('span', { class: 'step-eq' }, last && hideLast ? 'x = ?' : d.steps[k].after.text)));
    }
    if (check) rows.push(el('li', { class: 'step-check' }, el('span', { class: 'step-move' }, 'Check it'), el('span', {}, check)));
    return el('ol', { class: 'step-lines', 'aria-label': 'Our working' }, rows);
  }
  // Which way a wrong move tips the balance: only a one-side move tips it.
  const tiltOf = (c) => (c?.mistake !== 'one-side' ? 0 : /^(Take away|Divide)/.test(c.label) ? 1 : -1);

  // Big move buttons; tried ones fade.
  function moveButtons(list, tried, onPick, speakOf) {
    return el('div', { class: 'kids-answers list step-moves' }, list.map((c, i) => el('button', {
      type: 'button', class: `kids-answer${tried.includes(i) ? ' tried' : ''}`, disabled: tried.includes(i),
      'aria-label': `${speakOf(c, i)}${tried.includes(i) ? ', already tried' : ''}`,
      onclick: () => { kit.markTapped(); kit.speech.stop(); onPick(i); },
    }, el('span', {}, typeof c === 'string' ? c : c.label))));
  }

  // Read each new question aloud by itself when reading aloud is on, once.
  let lastSpoken = null;
  function readOnce(key, text) {
    if (lastSpoken === key) return;
    lastSpoken = key;
    if (kit.autoRead(LEVEL)) kit.speech.sayIfAllowed(text);
  }
  const listSay = (items) => items.map((t, i) => (i ? `Or: ${t}.` : `${t}.`)).join(' ');
  const sayNumber = (c) => c.replace('−', 'negative ');

  // ------------------------------------------------------------------ an equation, move by move
  function equationScreen(puzzle, area, play) {
    const d = puzzle.big;
    const robot = kit.robotOf(puzzle);
    const redraw = () => equationScreen(puzzle, area, play);
    if (play.done) {
      kit.screen(area, {
        puzzle, play, level: LEVEL, mood: play.solved ? 'proud' : 'happy',
        say: play.solved ? 'We did it! Let’s check it in the first equation.' : 'Here’s how it goes. Let’s check it in the first equation.',
        board: [balance(d.steps.at(-1).after), workedLines(d, d.steps.length, { check: `${d.check.text} ✓` })],
        speak: d.check.speak, redraw,
      });
      return;
    }
    const draft = draftOf(puzzle);
    const k = draft.step;
    let say;
    let mood = 'think';
    if (draft.phase === 'moves') {
      const picks = draft.picks[k] ?? [];
      const step = d.steps[k];
      const prev = k > 0 ? d.steps[k - 1] : null;
      let tilt = 0;
      if (picks.length) {
        const c = step.choices[picks.at(-1)];
        say = `Let’s look again. ${c.why}`;
        mood = 'oops';
        tilt = tiltOf(c);
      } else if (prev) {
        const found = okAt(d, k - 1, draft.picks[k - 1].at(-1));
        say = found ? prev.praise : `Here’s the move: ${prev.choices.find((c) => c.ok).label.toLowerCase()}.`;
        mood = found ? 'happy' : 'think';
      } else say = d.say;
      const ask = step.ask ?? d.ask;
      const pick = (i) => {
        const now = [...picks, i];
        const next = { ...draft, picks: [...draft.picks.slice(0, k), now] };
        if (stepOver(d, k, now)) {
          if (k + 1 < d.steps.length) Object.assign(next, { step: k + 1, picks: [...next.picks, []] });
          else next.phase = 'answer';
        }
        saveDraft(puzzle, next);
        redraw();
      };
      const line = k === 0 ? d.start : d.steps[k - 1].after;
      const text = `${named(say, robot)} ${line.speak}. ${ask} ${listSay(step.choices.map((c) => c.speak))}`;
      kit.screen(area, {
        puzzle, play, level: LEVEL, mood, say, ask, speak: text, redraw,
        board: [balance(line, { tilt }), workedLines(d, k)],
        answers: moveButtons(step.choices, picks, pick, (c) => c.speak),
      });
      readOnce(`${puzzle.id}:${k}:${picks.length}`, text);
      return;
    }
    // The answer: what is x?
    const tries = draft.answer;
    const lastStep = d.steps.length - 1;
    const found = okAt(d, lastStep, draft.picks[lastStep].at(-1));
    if (tries.length) {
      say = `Let’s look again. Put ${d.answer.choices[tries.at(-1)]} back in for x: do both sides match?`;
      mood = 'oops';
    } else say = found ? d.steps[lastStep].praise : `Here’s the move: ${d.steps[lastStep].choices.find((c) => c.ok).label.toLowerCase()}.`;
    const pick = (i) => {
      const now = [...tries, i];
      if (i === d.answer.right || now.length >= 2) {
        clearDraft(puzzle);
        play.submit({ lvl: LEVEL, v: { picks: draft.picks, answer: now } });
        return;
      }
      saveDraft(puzzle, { ...draft, answer: now });
      redraw();
    };
    const text = `${named(say, robot)} ${d.answer.ask} ${listSay(d.answer.choices.map((c) => `x equals ${sayNumber(c)}`))}`;
    kit.screen(area, {
      puzzle, play, level: LEVEL, mood, say, ask: d.answer.ask, speak: text, redraw,
      board: [balance(d.steps[lastStep].after, { hideRight: true }), workedLines(d, d.steps.length, { hideLast: true })],
      answers: el('div', { class: 'kids-answers two step-numbers' }, d.answer.choices.map((c, i) => el('button', {
        type: 'button', class: `kids-answer${tries.includes(i) ? ' tried' : ''}`, disabled: tries.includes(i),
        'aria-label': `x equals ${sayNumber(c)}${tries.includes(i) ? ', already tried' : ''}`,
        onclick: () => { kit.markTapped(); kit.speech.stop(); pick(i); },
      }, `x = ${c}`))),
    });
    readOnce(`${puzzle.id}:answer:${tries.length}`, text);
  }

  // ------------------------------------------------------------------ spot the slip
  function slipScreen(puzzle, area, play) {
    const d = puzzle.big;
    const robot = kit.robotOf(puzzle);
    const redraw = () => slipScreen(puzzle, area, play);
    const right = d.fix.choices[d.fix.right];
    if (play.done) {
      const lines = el('ol', { class: 'step-lines', 'aria-label': 'The robot’s working' }, d.lines.map((l, i) => el('li', { class: i === d.slip ? 'step-slip' : '' },
        el('span', { class: 'step-eq' }, l.text),
        i === d.slip ? el('span', { class: 'step-move' }, `should say ${right}`) : null)));
      kit.screen(area, {
        puzzle, play, level: LEVEL, mood: play.solved ? 'proud' : 'happy', redraw, board: [lines],
        say: `${play.solved ? 'You found my slip! ' : ''}Line ${d.slip + 1} should say ${right}. Then x = ${d.x}.`,
      });
      return;
    }
    const draft = draftOf(puzzle);
    const failed = el('p', { class: 'step-bad' }, `Checking x = ${d.bad.said}. ${d.bad.text}`);
    if (draft.phase === 'line') {
      const taps = draft.taps;
      const say = taps.length ? 'Let’s look again. That line keeps the balance: it follows from the line before it.' : d.say;
      const tap = (i) => {
        const now = [...taps, i];
        saveDraft(puzzle, i === d.slip || now.length >= 2 ? { ...draft, taps: now, phase: 'fix' } : { ...draft, taps: now });
        redraw();
      };
      const lines = el('ol', { class: 'step-lines step-tap', 'aria-label': 'The robot’s working: tap the wrong line' }, d.lines.map((l, i) => el('li', {},
        i === 0 ? el('span', { class: 'step-eq step-given' }, l.text) : el('button', {
          type: 'button', class: `kids-answer step-line${taps.includes(i) ? ' tried' : ''}`, disabled: taps.includes(i),
          'aria-label': `Line ${i + 1}: ${l.speak}${taps.includes(i) ? ', already tried' : ''}`,
          onclick: () => { kit.markTapped(); kit.speech.stop(); tap(i); },
        }, l.text))));
      const text = `${named(say, robot)} ${d.lines.map((l, i) => `Line ${i + 1}: ${l.speak}.`).join(' ')} ${d.ask}`;
      kit.screen(area, { puzzle, play, level: LEVEL, mood: taps.length ? 'oops' : 'think', say, ask: d.ask, speak: text, board: [failed, lines], redraw });
      readOnce(`${puzzle.id}:line:${taps.length}`, text);
      return;
    }
    const fixes = draft.fixes;
    const say = fixes.length ? 'Let’s look again. Does that line keep the balance with the line before it?'
      : draft.taps.at(-1) === d.slip ? `Yes! Line ${d.slip + 1} is my slip.` : `My slip was on line ${d.slip + 1}.`;
    const pick = (i) => {
      const now = [...fixes, i];
      if (i === d.fix.right || now.length >= 2) {
        clearDraft(puzzle);
        play.submit({ lvl: LEVEL, v: { taps: draft.taps, fixes: now } });
        return;
      }
      saveDraft(puzzle, { ...draft, fixes: now });
      redraw();
    };
    const lines = el('ol', { class: 'step-lines' }, d.lines.slice(0, d.slip + 1).map((l, i) => el('li', { class: i === d.slip ? 'step-slip' : '' }, el('span', { class: 'step-eq' }, l.text))));
    const text = `${named(say, robot)} ${d.fix.ask} ${listSay(d.fix.speak)}`;
    kit.screen(area, {
      puzzle, play, level: LEVEL, mood: fixes.length ? 'oops' : 'happy', say, ask: d.fix.ask, speak: text, redraw,
      board: [lines],
      answers: moveButtons(d.fix.choices, fixes, pick, (c, i) => d.fix.speak[i]),
    });
    readOnce(`${puzzle.id}:fix:${fixes.length}`, text);
  }

  function render(puzzle, area, play) {
    area.replaceChildren();
    if (!FablesKids.players.chosen()) return kit.welcome(area, () => render(puzzle, area, play));
    return puzzle.kind === 'slip' ? slipScreen(puzzle, area, play) : equationScreen(puzzle, area, play);
  }

  // ------------------------------------------------------------------ More like this
  // Unlimited's levels are the seven kinds; setting My level to a kind opens Unlimited on it.
  function moreLike(level) {
    store.saveSettings({ ...store.settings(), myLevel: level });
    window.location.hash = '#unlimited';
    window.scrollTo({ top: 0 });
  }
  function resultNote(puzzle, { screen, track } = {}) {
    const why = kit.resultNote(puzzle);
    if (screen === 'results') {
      return [why, el('div', { class: 'step-more' },
        el('p', {}, 'Practice one kind in Unlimited:'),
        el('div', { class: 'step-more-kinds' }, KINDS.map((k) => el('button', { type: 'button', class: 'fables-button secondary', onclick: () => moreLike(levelOfKind(k)) }, LEVEL_LABELS[levelOfKind(k)]))))];
    }
    return [why,
      track === 'daily' ? el('p', {}, el('button', { type: 'button', class: 'fables-button secondary step-more-one', onclick: () => moreLike(levelOfKind(puzzle.kind)) }, `More like this: ${LEVEL_LABELS[levelOfKind(puzzle.kind)]}`)) : null];
  }

  window.Fables.start({
    game: {
      id: GAME_ID,
      name: 'StepFables',
      nameIdeas: ['StepFables', 'BalanceKids', 'UndoFables'],
      lab: true,
      tagline: 'Solve it one move at a time',
      icon: 'icons/icon.svg',
      color: '#2f6f6a',
      colorDark: '#7fd1c6',
      year: 2026,
      maxAttempts: 1, // one puzzle is one answer; the tries happen move by move inside it
      effort: true, // a star for every puzzle played, right or wrong; no score, no streak
      newGames: false,
      url: 'https://collegeville.github.io/StepFables/',
      version: BANK.version ?? 1,
      feedbackUrl: 'https://github.com/Collegeville/StepFables/issues/new?title=Puzzle%20{id}%20({serial})',
      conceptLabels: { equations: 'Equations' },
      levelLabels: LEVEL_LABELS,
      messages: { played: [
        'Undo in reverse order: last thing done, first thing undone.',
        'One move at a time, and the balance stays level. Great work!',
        'Whatever you do to one side, do to the other.',
      ] },
      help: `
        <h2>How to play</h2>
        <p>Each puzzle is an equation on a balance. Tap a move to undo one thing at a time, and keep
        the balance level: whatever you do to one side, do to the other. If a move isn't right, the
        robot says why and you get one more try. Then pick what x is, and the robot checks it.</p>
        <p><b>Spot the slip:</b> the robot solved one itself, with one wrong line. Tap that line,
        then pick what it should say.</p>
        <p>Tap the speaker to hear it. You get a star for every puzzle you play, right or wrong.
        Want more of one kind? Tap <b>More like this</b>, or open <b>Unlimited</b> and pick a kind.</p>
        <p>This is a <strong>Fables Lab</strong> experiment, a first try at a new game idea. Its
        puzzles may change or reset.</p>
        <p><a href="grown-ups.html">For grown-ups</a>: what each kind teaches, the named mistakes, and privacy.</p>`,
    },
    store,
    bank: BANK,
    intro: false, // "Who's playing?" comes first
    render,
    check,
    resultNote,
  });
})();
