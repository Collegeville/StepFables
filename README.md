# StepFables? BalanceKids? UndoFables?

> **Fables Lab experiment.** A first try at a new game idea, with just a few puzzles. It may change, move or disappear, and progress may reset. Working names: StepFables, BalanceKids, UndoFables; the name is picked later. See [Fables Lab](https://collegeville.github.io/lab/).

Play it at https://collegeville.github.io/StepFables/. Part of the Fables family, built on [FablesCore](https://github.com/Collegeville/FablesCore).

> **Spoiler notice:** the puzzles and their answers are open content, and you're welcome to browse them. Reading ahead will spoil your own fun, so play first: [play StepFables](https://collegeville.github.io/StepFables/).

## What this is

A small first version to try with a few invited testers before deciding whether to build a full game. The question it tests: does solving one move at a time help students, about 10 to 13, who get lost in the middle of a multi-step equation?

Testers send feedback themselves with the game's **Give feedback** panel, which writes a message for them to send to the person who invited them; the site itself sends nothing. Progress is kept on the player's device under the stable id `lab-steps`, which stays the same if the game is promoted and renamed.

## How it plays

The Lab set is 14 puzzles, played in order, two of each of seven kinds:

1. **One step: add or take away** (`13 + x = 24`, `x − 8 = 4`).
2. **One step: times or divide** (`7x = 105`, `x ÷ 4 = 5`).
3. **Two steps** (`3x + 7 = 67`).
4. **Two steps with a minus** (`5x − 14 = 1`, `−7x + 1 = 22`).
5. **Brackets first** (`6(x + 7) = 114`).
6. **x on both sides** (`6x + 11 = 2x + 15`).
7. **Spot the slip:** a robot's worked solution has one wrong line; tap it, then pick the fix.

Each puzzle goes one move at a time. The equation sits on a balance, and the child picks the next move from three or four buttons. A wrong move is a named mistake (changing only one side, a sign slip, the wrong undo, undoing in the wrong order, multiplying out only the first term, moving a term across without changing its sign); the robot says which, the balance tips if the move would tip it, and the child tries again. After two misses the robot shows the move. The last step asks what x is, and the answer is checked in the first equation.

Every puzzle played earns a star (FablesCore's `effort: true`): no timers and no score shown to the child. Everything is a tap; nothing is typed. The browser's own voice can read everything aloud, and it starts on for a player set up as an Early reader. Several children can share a device with the Young Learners player profiles. After a puzzle, **More like this** opens Unlimited on that kind, which has 30 puzzles of each. [For grown-ups](https://collegeville.github.io/StepFables/grown-ups.html) explains each kind, its Common Core standard, and the mistakes.

## How the puzzles are made and checked

`node tools/build-bank.js` writes `puzzles/bank.js` and `review.html`, a page with every puzzle, its moves, the named mistakes and their explanations (spoilers; it stays in this repository and is not published). Every equation, move, answer and check is worked out by the builder with whole numbers, and then worked out again by `tools/check.js`, a separate checker with its own equation reader and exact fractions. The checker reads each move's label back into a move, applies it, and decides for itself which mistake a wrong move is; any disagreement stops the build. Prompts are at most 35 words.

`npm test` rebuilds the bank and confirms the committed file matches, plants mistakes to prove the checker catches them, and checks the promises above: tap only, read-aloud wording, separate progress per player, nothing loaded from other sites, the Lab page settings, and no email address or phone number anywhere.

## Working on it (GitHub Desktop)

1. In GitHub Desktop, **File > Clone Repository**, and choose **Collegeville/StepFables**.
2. Make changes, then **Commit to** a new branch and **Publish branch**; open a pull request from GitHub Desktop's **Create Pull Request** button.
3. Merging to main publishes the game with the repository's **Publish** workflow (Pages from GitHub Actions). FablesCore updates arrive as pull requests.

## License

Code is under the [MIT License](LICENSE). Puzzles, text and pictures are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); see [LICENSE-CONTENT](LICENSE-CONTENT). © 2026 Michael A. Heroux.

## Image policy

No photos or likenesses of any real person, living or dead. Icons and pictures are originals made with Claude, licensed CC BY 4.0.

## Privacy

Nothing leaves the device: no accounts, no forms, no analytics. The list of players (a picture, a color and an optional nickname) stays on the device and can be removed on the For grown-ups page. A feedback message leaves only when a tester shares it themselves.
