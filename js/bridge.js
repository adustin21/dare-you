/* Temporary: puts the logic modules on the old global, until app.js is a module too. */
import * as Model from './logic/model.js';
import * as Store from './logic/store.js';
import * as Dates from './logic/dates.js';
import * as Phrase from './logic/phrase.js';
import * as Tree from './logic/tree.js';
import * as Elo from './logic/elo.js';
import * as Session from './logic/session.js';
import * as Tasks from './logic/tasks.js';
import * as Parser from './logic/parser.js';
import * as Cat from './logic/categorizer.js';
import * as Analyze from './logic/analyze.js';
import * as Html from './ui/html.js';
import { icon } from './ui/icons.js';
import { backdrop, sheet } from './ui/view-sheet.js';
import { betsView } from './ui/view-bets.js';
import { historyView } from './ui/view-history.js';
import { treeView } from './ui/view-tree.js';

window.DY = { ...Analyze, store: { ...Model, ...Store }, dates: Dates, phrase: Phrase, tree: Tree, elo: Elo, session: Session,
  tasks: { ...Tasks, total: Elo.total }, parser: Parser, cat: Cat,
  icon, ui: { ...Html, backdrop, sheet, betsView, historyView, treeView } };
const script = document.createElement('script');
script.src = 'js/app.js';
document.body.append(script);
