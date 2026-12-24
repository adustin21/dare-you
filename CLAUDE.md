# Dare You

A local-only, mobile-first app that bets against the user finishing their tasks. Plain HTML, CSS and JS: no build step, no dependencies, no server. Hosted on GitHub Pages from `main`, so **pushing to `main` is a release**.

## Every release
- Raise the number in `js/version.js`. The page shows it, and `sw.js` uses it to offer "Version N is ready". Without a new number, installed apps don't announce the update.
- Add new modules to `SHELL` in `sw.js`, or the app breaks offline, and as a `modulepreload` link in `index.html`, or every launch gets slower. A test compares both lists with the real imports.

## Tests
Modules don't load from `file://`, so everything needs a local server: `python3 -m http.server`, then open `/` or `/tests.html`. From the command line:

```
python3 -m http.server 8123 >/dev/null 2>&1 & sleep 1
google-chrome --headless=new --disable-gpu --user-data-dir="$(mktemp -d)" --virtual-time-budget=5000 --dump-dom http://localhost:8123/tests.html 2>/dev/null | grep -oE '<h1[^<]*|class="fail">[^<]*'
kill %1
```

- `tests.js` covers the logic; `tests-hierarchy.js` is the sentence-to-category corpus. When a suggestion is wrong, add the sentence there first.
- UI changes: also check in a browser at 360px wide, in light and dark.

## Structure
Native ES modules, named exports only. `js/main.js` is the only entry point. No import cycles.

**`js/logic/`** never touches the page and never imports from `js/ui/`. Import these as namespaces (`import * as Tree from '../logic/tree.js'`); a few helpers, such as `fmtDur` or `splitPath`, may be imported by name.
- `analyze.js` is where an LLM will plug in later: the UI only uses `analyze` / `finalize` and the draft shape.
- `parser.js` finds dates and estimates, `phrase.js` reads the sentence, `categorizer.js` ranks categories, `vocab.js` holds the verbs they share.
- `tree.js`: categories. `tasks.js`: steps, attempts, extending, splitting. `elo.js`: odds and stakes. `session.js`: sessions and expiry.
- `model.js`: the shape of new data. `store.js`: saving, migrations, export and import.

**`js/ui/`**
- `view-*.js` turn state into HTML strings, `html.js` has the shared pieces. Escape user text with `esc`.
- `composer.js`: typing, draft cards, placing bets. `*-actions.js`: what the buttons do. A button's `data-act` is the key in an action table. `main.js` handles clicks in the views, `watchComposer` those on draft cards, and each dialog its own.
- `state.js` holds the only copy of the state. Replace it with `setState`; after changing it, call `commit()` from `render.js`.
- `dialogs.js`: `dialog`, and `ask*` for questions that return a promise.

`js/version.js` is a plain script, because `sw.js` can't load a module with `importScripts`.

## Rules that are easy to break
- **User data** is in localStorage under `dareyou.v1`. When its shape changes, raise `version` in `store.js`, add a migration and a test. Never drop old data.
- **Two ratings:** `user.elo` is the visible score with penalties; `user.skill` is hidden, plain Elo, and the only one that sets the odds. Using one for both makes the odds spiral down.
- **Losing costs `k * max(p, 1 - p)`** on purpose: ignoring a warning must hurt. Bets store the stakes the user was shown.
- **Steps share a fixed pool** of the parent's stake, so splitting can't farm points. Change steps through `Tasks.editSteps`.
- **Relative times** ("in 25 min", a new session) count from the moment the bet is taken, not from typing.
- **Category names** are compared with `Tree.norm`, which ignores case and punctuation. After any rename, move, merge or delete, task paths and unplaced drafts must follow (`Tree.follow`, `draftsFollow`).

## Design
- Material Design 3. Use the tokens in `tokens.css`, never raw colours. Tap targets are at least 48px.
- Bet cards stay calm: one row of buttons, everything else in the ⋮ menu. Steps are rows, not nested cards.
- No browser pop-ups (`prompt`, `confirm`); use `js/ui/dialogs.js`.
- Placeholders and examples use generic words.
- The app starts with no categories; the setup wizard creates them.
