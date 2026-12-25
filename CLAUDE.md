# Dare You

A local-only, mobile-first app that bets against the user finishing their tasks. Plain HTML, CSS and JS with no server and no runtime dependencies: Vite, Vitest, ESLint and Prettier are dev tools only. GitHub Actions checks, builds and deploys `main` to GitHub Pages (`.github/workflows/deploy.yml`), so **pushing to `main` is a release**.

## Every release
- Raise `version` in `package.json` (`npm version <number> --no-git-tag-version` also updates the lockfile). The page shows it, and `src/sw.js` uses it to offer "Version N is ready". Without a new number, installed apps don't announce the update.
- Run `npm run check` before every push: lint, formatting, tests and build. The build fills in the list of files that `sw.js` keeps for offline use.

## Tests
Node 22.13 or newer (`.nvmrc`); run `npm ci` once.

- `npm run dev`: the app with live reload, without a service worker.
- `npm test`: all tests, in Node.
- `npm run build`, then `npm run preview`: the built app, with the service worker. Check offline use and updates here.
- `npm run format`: Prettier. If `npm run format:check` still complains, run it again.

- `tests/logic.test.js` covers the logic; `tests/hierarchy.test.js` is the sentence-to-category corpus. When a suggestion is wrong, add the sentence there first.
- UI changes: also check in a browser at 360px wide, in light and dark.

## Structure
Native ES modules, named exports only. `src/main.js` is the page's only entry point; `src/sw.js` is built separately, as a plain script without imports or exports. Files in `public/` are copied as they are. No import cycles.

**`src/logic/`** never touches the page and never imports from `src/ui/` (ESLint checks both). Import these as namespaces (`import * as Tree from '../logic/tree.js'`); a few helpers, such as `fmtDur` or `splitPath`, may be imported by name.
- `analyze.js` is where an LLM will plug in later: the UI only uses `analyze` / `finalize` and the draft shape.
- `parser.js` finds dates and estimates, `phrase.js` reads the sentence, `categorizer.js` ranks categories, `vocab.js` holds the verbs they share.
- `tree.js`: categories. `tasks.js`: steps, attempts, extending, splitting. `elo.js`: odds and stakes. `session.js`: sessions and expiry.
- `model.js`: the shape of new data. `store.js`: saving, migrations, export and import.

**`src/ui/`**
- `view-*.js` turn state into HTML strings, `html.js` has the shared pieces. Escape user text with `esc`.
- `composer.js`: typing, draft cards, placing bets. `*-actions.js`: what the buttons do. A button's `data-act` is the key in an action table. `main.js` handles clicks in the views, `watchComposer` those on draft cards, and each dialog its own.
- `state.js` holds the only copy of the state. Replace it with `setState`; after changing it, call `commit()` from `render.js`.
- `motion.js`: a bet locking in, the badge when one is settled, and the rating counting up or down.
- `graphics.js`: the badges and the pictures on empty screens, as inline SVG coloured by CSS. `settle-up.js`: the sheet when time is up.
- `dialogs.js`: `dialog`, and `ask*` for questions that return a promise.

`src/css/`: `tokens.css` and `style.css`.

`__VERSION__` (from `package.json`) and `__SHELL__` (the built files, only in `sw.js`) are filled in by `vite.config.js`.

## Rules that are easy to break
- **User data** is in localStorage under `dareyou.v1`. When its shape changes, raise `version` in `store.js`, add a migration and a test. Never drop old data.
- **Two ratings:** `user.elo` is the visible score with penalties; `user.skill` is hidden, plain Elo, and the only one that sets the odds. Using one for both makes the odds spiral down.
- **Losing costs `k * max(p, 1 - p)`** on purpose: ignoring a warning must hurt. Bets store the stakes the user was shown.
- **Steps share a fixed pool** of the parent's stake, so splitting can't farm points. Change steps through `Tasks.editSteps`.
- **Relative times** ("in 25 min", a new session) count from the moment the bet is taken, not from typing.
- **Category names** are compared with `Tree.norm`, which ignores case and punctuation. After any rename, move, merge or delete, task paths and unplaced drafts must follow (`Tree.follow`, `draftsFollow`).

## Design
- Material 3 Expressive, in plain CSS. Use the tokens in `src/css/tokens.css`, never raw colours. Tap targets are at least 48px.
- Motion: `spatial` springs for position, size and shape, `effects` for colour and opacity. The views are redrawn often, so one-time animations are classes that `motion.js` adds after drawing, never part of the HTML.
- The dark page colour is also in `index.html` (`theme-color`) and `public/manifest-dark.json`.
- Bet cards stay calm: one row of buttons, no graphics, everything else in the ⋮ menu. Graphics belong to the moments when a bet changes state. Steps are rows, not nested cards.
- No browser pop-ups (`prompt`, `confirm`); use `src/ui/dialogs.js`.
- Placeholders and examples use generic words.
- The app starts with no categories; the setup wizard creates them.
