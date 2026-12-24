/* Temporary: puts the logic modules on the old global, until ui.js and app.js are modules too. */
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

window.DY = { ...Analyze, store: { ...Model, ...Store }, dates: Dates, phrase: Phrase, tree: Tree, elo: Elo, session: Session,
  tasks: { ...Tasks, total: Elo.total }, parser: Parser, cat: Cat };
for (const src of ['js/icons.js', 'js/ui.js', 'js/app.js']) {
  const s = document.createElement('script');
  s.src = src;
  s.async = false;   // keep the order
  document.body.append(s);
}
