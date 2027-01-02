# Dare You

A local-only, mobile-first app that bets against the user finishing their tasks. Plain HTML, CSS and JS with no server and no framework. One UI library, `@m3e/web` (M3 Expressive web components, with its peer `lit`), bundled by Vite so the app works offline; never load anything from a CDN. GitHub Actions checks, builds and deploys `main` to GitHub Pages (`.github/workflows/deploy.yml`), so **pushing to `main` is a release**.

## Every release
- Raise `version` in `package.json` (`npm version <number> --no-git-tag-version` also updates the lockfile). The page shows it, and `src/sw.js` uses it to offer "Version N is ready". Without a new number, installed apps don't announce the update.
- Run `npm run check` before every push: lint, formatting, tests and build. The build fills in the list of files that `sw.js` keeps for offline use.

## Tests
Node 22.13 or newer (`.nvmrc`); run `npm ci` once.

- `npm run dev`: the app with live reload, without a service worker. A plain file server (`python3 -m http.server`) no longer works: the source needs Vite.
- `npm test`: all tests, in Node.
- `npm run build`, then `npm run preview`: the built app, with the service worker. Check offline use and updates here.
- `npm run format`: Prettier. If `npm run format:check` still complains, run it again.

- `tests/logic.test.js` covers the logic, with `sparks`, `abstain` and `store` in their own files; `tests/hierarchy.test.js` is the sentence-to-category corpus. When a suggestion is wrong, add the sentence there first.
- UI changes: also check in a browser at 360px wide, in light and dark.

## Adding a card pack
1. Make `packs/<id>/` with `pack.json` (`{ "name": "...", "price": 500 }`, in bronze), `back.svg` and one `NN-name.svg` per card: 240 x 336, own colours, nothing loaded from elsewhere, the name in `<title>` and the text in `<desc>`. The number is the card's id: never change or reuse it.
2. `npm run packs` checks and seals them; commit `public/packs/` and `src/logic/packs.json`. The tab, draws, trades and the perk (1%, 2%, 3% for a quarter, half and all of a pack) need no code.

`npm run packs open` restores the plain cards of every pack that has no folder in `packs/`.

## Structure
Native ES modules, named exports only. `src/main.js` is the page's only entry point; `src/sw.js` is built separately, as a plain script without imports or exports. Files in `public/` are copied as they are. No import cycles.

**`src/logic/`** never touches the page and never imports from `src/ui/` (ESLint checks both). Import these as namespaces (`import * as Tree from '../logic/tree.js'`); a few helpers, such as `fmtDur` or `splitPath`, may be imported by name.
- `analyze.js` is where an LLM will plug in later: the UI only uses `analyze` / `finalize` and the draft shape.
- `parser.js` finds dates and estimates, `phrase.js` reads the sentence, `categorizer.js` ranks categories, `vocab.js` holds the verbs they share.
- `tree.js`: categories. `tasks.js`: steps, attempts, extending, splitting. `elo.js`: odds. `stakes.js`: coins: how much you can stake, what a bet pays, debt, metals; the only place that changes them. `cards.js`: card packs, listed in `packs.json` (generated). `seal.js`: scrambling and opening the card files. `session.js`: sessions and expiry.
- `sparks.js`: short bets on starting, won by pressing "I started" before the countdown ends. `abstain.js`: "I won't do X until...", cut into segments that share the stake and are settled one by one. Both have their own lists in the state, not `state.tasks`.
- `suggest.js`: Claude's bets. Reads a pasted block (`{ "dareyou": "bets/1", "bets": [...] }`, a spark first), prices every bet with the app's own odds, places the ones you keep with `source: 'claude'`, and writes the categories export (`categories/1`) Claude reads. A new block version gets a new number; never read one you don't know.
- `model.js`: the shape of new data. `store.js`: saving, export and import.

**`src/ui/`**
- `view-*.js` turn state into HTML strings, `html.js` has the shared pieces. Escape user text with `esc`.
- `composer.js`: typing, draft cards, placing bets. `*-actions.js`: what the buttons do. A button's `data-act` is the key in an action table; `data-id` is a bet in `state.tasks`, `data-ref` anything else. `main.js` handles clicks in the views, `watchComposer` those on draft cards, and each dialog its own.
- `state.js` holds the only copy of the state. Replace it with `setState`; after changing it, call `commit()` from `render.js`.
- `motion.js`: a bet locking in, the full-screen result when one is settled (`showOutcome`; it closes on a timer, and `afterResult` holds redraws until then), and the balance counting up or down.
- `graphics.js`: the badges and the pictures on empty screens, as inline SVG coloured by CSS. `settle-up.js`: the sheet when time is up.
- `keypad.js`: the number pad, and choosing a stake on it. `card-files.js` fetches and opens sealed cards, `card-reveal.js` is the full-screen draw. `metal-screen.js`: the screen for reaching silver or gold, opened by `showCoins`. Both play through `big-moment.js`, with the timing in `cards.css`.
- `wake-lock.js`: keeps the screen on while the full-screen countdown of a spark is open.
- `dialogs.js`: `dialog`, and `ask*` for questions that return a promise.
- `suggest-actions.js`: "Claude's bets", the paste icon in the empty new-bet field (reads the clipboard, or a paste box), the list with odds, a stake slider per bet and one button to take them, and "Export categories" in the settings.

`src/css/`: `tokens.css`, `style.css` and `cards.css`.

`__VERSION__` (from `package.json`) and `__SHELL__` (the built files, only in `sw.js`) are filled in by `vite.config.js`.

## Rules that are easy to break
- **User data** is in localStorage under `dareyou.v5`. Every data version gets its own key and the older ones are never written: a tab still running an old version would overwrite newer data. When its shape changes, raise `version` in `model.js` and the key in `store.js`, add a migration and a test. Never drop old data. (Version 5, coins, has no migration because of the next rule: it starts empty and leaves `dareyou.v4` where it is.)
- **TEMPORARY, remove before anyone else uses the app: no backward compatibility needed.** The app runs only on the owner's phone, so don't write migrations or keep support for old versions and data shapes; this overrides "User data" above. Still warn the owner when a change makes saved data or an installed version stop working, before it ships, and remind them at every release that this rule is still here and must go later.
- **Coins never touch the odds:** `user.skill` is hidden, plain Elo, and the only one that sets them. Using coins for both makes the odds spiral down.
- **`user.coins` includes locked coins**, in bronze. What is locked is read from the open bets, so never subtract a stake when a bet is taken: `Stakes.balance` does. Show amounts with `coins` or `signed` from `html.js`, which convert to the current metal.
- **Bets store the stake and winnings the user was shown.** A loss never costs more than the stake. No surprise bonus below 50% odds: it would make ignoring my warnings pay.
- **There must always be a way back from debt:** at the limit, with nothing open, one bet is on the house (stake 0).
- **Steps share half of the parent's stake on top**, or the whole stake once the parent is lost, so splitting can't farm coins. Change steps through `Tasks.editSteps`.
- **What a loss costs comes from `Stakes.lossOf`, not `bet.stake`:** a lost bet pays for the part that isn't done, less what its steps pay themselves, so losing everything costs the stake once.
- **Without an estimate, time never lowers the odds:** the usual time is a guess, and a wrong one made short dares pay the maximum.
- **A bet that comes back on other days is a habit** (`Tasks.isHabit`) and gets smaller stakes.
- **Cards:** show the chance before a draw, never sell draws for money, no "almost", never on debt. The gold or silver star in the draw tells the truth: new or spare.
- **Cards stay hidden until drawn:** never fetch, name, describe or even show a place for a card the player doesn't have. The repository is public, so plain cards are never committed: git ignores `packs/`. The encryption only stops peeking, because the key ships with the app.
- **`user.history` is about bets only** (what they won and lost together): spending must not go through `Stakes.adjust`.
- **Relative times** ("in 25 min", a new session) count from the moment the bet is taken, not from typing.
- **Category names** are compared with `Tree.norm`, which ignores case and punctuation. After any rename, move, merge or delete, task paths and unplaced drafts must follow (`Tree.follow`, `draftsFollow`).

## Design
- Material 3 Expressive. Buttons, button groups and progress bars are `@m3e/web` components: write them with `button` and `choiceBar` from `html.js`, import each component in `main.js` (never `/all`), and style them through their `--m3e-*` variables. The rest is our own CSS. No standard `m3e-button-group` around action buttons: it moves the pressed button and loses taps near its edge. Use the tokens in `src/css/tokens.css`, never raw colours. Tap targets are at least 48px.
- Motion: `spatial` springs for position, size and shape, `effects` for colour and opacity. The views are redrawn often, so one-time animations are classes that `motion.js` adds after drawing, never part of the HTML. Big motion is for wins and losses only.
- The dark page colour is also in `index.html` (`theme-color`) and `public/manifest-dark.json`.
- Bet cards stay calm: one row of buttons, no graphics, everything else in the ⋮ menu. Graphics belong to the moments when a bet changes state. Steps are rows, not nested cards.
- No browser pop-ups (`prompt`, `confirm`); use `src/ui/dialogs.js`.
- Placeholders and examples use generic words.
- The app starts with no categories; the setup wizard creates them.
