/* Logic tests. */
import { expect, test } from 'vitest';
import * as Model from '../src/logic/model.js';
import * as Store from '../src/logic/store.js';
import * as Dates from '../src/logic/dates.js';
import * as Phrase from '../src/logic/phrase.js';
import * as Tree from '../src/logic/tree.js';
import * as Elo from '../src/logic/elo.js';
import * as Session from '../src/logic/session.js';
import * as Tasks from '../src/logic/tasks.js';
import * as Parser from '../src/logic/parser.js';
import * as Cat from '../src/logic/categorizer.js';
import * as Analyze from '../src/logic/analyze.js';

const NOW = new Date(2026, 11, 22, 10, 0); // Tue 22 Dec 2026, 10:00
const at = (d, h, m) => Dates.at(d, h, m).getTime();
const plus = (days) => Dates.addDays(NOW, days);

const freshState = () => {
  const s = Model.fresh();
  ['Work/Coding', 'Work/Comms', 'Home/Chores', 'Learning/Study'].forEach((p) => Tree.ensurePath(s.tree, p.split('/')));
  return s;
};
const tagsOf = (s, p) => Object.keys(Tree.find(s.tree, p.split('/')).tags);
const parse = (text, tree, opts) => Parser.parseMany(text, NOW, tree || freshState().tree, opts || {});
const one = (text, tree) => {
  const r = parse(text, tree);
  expect(r.drafts.length, `"${text}" drafts`).toEqual(1);
  return r.drafts[0];
};
const dl = (d) => d.deadline && d.deadline.getTime();

// ---------- parser: single clause ----------
test('full quick-add line', () => {
  const d = one('Fix login bug tomorrow 5pm ~2h #work/coding');
  expect(d.title).toEqual('Fix login bug');
  expect(d.estimateMin).toEqual(120);
  expect(dl(d)).toEqual(at(plus(1), 17, 0));
  expect(d.explicit.status).toEqual('exists');
  expect(d.explicit.path).toEqual(['Work', 'Coding']);
});
test('weekday with connector', () => {
  const d = one('call mom by fri');
  expect(d.title).toEqual('Call mom');
  expect(dl(d)).toEqual(at(plus(3), 23, 59));
});
test('estimate with "for"', () => {
  const d = one('read ch 3 for 45 min');
  expect(d.title).toEqual('Read ch 3');
  expect(d.estimateMin).toEqual(45);
  expect(d.deadline).toEqual(null);
});
test('past time rolls to tomorrow', () => {
  const d = one('standup at 9am');
  expect(dl(d)).toEqual(at(plus(1), 9, 0));
  expect(d.title).toEqual('Standup');
});
test('future time stays today', () => {
  expect(dl(one('ship it at 17:30'))).toEqual(at(NOW, 17, 30));
});
test('"at 5" means 17:00', () => {
  expect(dl(one('gym at 5'))).toEqual(at(NOW, 17, 0));
});
test('in N minutes = deadline', () => {
  const d = one('write a paragraph in 25 minutes');
  expect(dl(d)).toEqual(NOW.getTime() + 25 * 60000);
  expect(d.estimateMin).toEqual(null);
});
test('bare duration = estimate', () => {
  const d = one('clean kitchen 30m');
  expect(d.estimateMin).toEqual(30);
  expect(d.title).toEqual('Clean kitchen');
});
test('1h30m', () => {
  expect(one('plan trip ~1h30m').estimateMin).toEqual(90);
});
test('1.5h', () => {
  expect(one('plan trip 1.5h').estimateMin).toEqual(90);
});
test('half an hour', () => {
  expect(one('tidy desk for half an hour').estimateMin).toEqual(30);
});
test('an hour and a half stays one task', () => {
  const d = one('study for an hour and a half');
  expect(d.estimateMin).toEqual(90);
});
test('tonight', () => {
  expect(dl(one('pay rent tonight'))).toEqual(at(NOW, 21, 0));
});
test('eod', () => {
  expect(dl(one('send invoice eod'))).toEqual(at(NOW, 23, 59));
});
test('eow is Sunday', () => {
  expect(dl(one('update budget eow'))).toEqual(at(plus(5), 23, 59));
});
test('next mon', () => {
  expect(dl(one('dentist next mon'))).toEqual(at(plus(6), 23, 59));
});
test('dec 24 with time', () => {
  expect(dl(one('wrap gifts dec 24 at 6pm'))).toEqual(at(plus(2), 18, 0));
});
test('24.12', () => {
  expect(dl(one('wrap gifts 24.12'))).toEqual(at(plus(2), 23, 59));
});
test('12/24', () => {
  expect(dl(one('wrap gifts 12/24'))).toEqual(at(plus(2), 23, 59));
});
test('past date goes to next year', () => {
  expect(new Date(dl(one('taxes 10 jan'))).getFullYear()).toEqual(2027);
});
test('in 3 days', () => {
  expect(dl(one('return parcel in 3 days'))).toEqual(at(plus(3), 23, 59));
});
test('sat needs a connector', () => {
  const d = one('sat with grandma');
  expect(d.deadline).toEqual(null);
  expect(d.title).toEqual('Sat with grandma');
});
test('by sat', () => {
  expect(dl(one('mow lawn by sat'))).toEqual(at(plus(4), 23, 59));
});
test('filler removed', () => {
  expect(one("I'm going to finishing the report today").title).toEqual('Finish the report');
});
test('-ing to base verb', () => {
  expect(one('writing the intro').title).toEqual('Write the intro');
});
test('category: single segment', () => {
  const d = one('refactor parser #coding');
  expect(d.explicit.path).toEqual(['Work', 'Coding']);
  expect(d.title).toEqual('Refactor parser');
});
test('category: new under existing parent', () => {
  const d = one('look into lambdas #work/research');
  expect(d.explicit).toEqual({ status: 'create', path: ['Work', 'Research'] });
});
test('category: ambiguous', () => {
  const s = freshState();
  Tree.ensurePath(s.tree, ['Work', 'Review']);
  Tree.ensurePath(s.tree, ['Learning', 'Review']);
  const d = one('weekly #review', s.tree);
  expect(d.explicit.status).toEqual('ambiguous');
  expect(d.explicit.options.length).toEqual(2);
});
test('ignored token stays in title', () => {
  const r = parse('pay rent tomorrow', null, { ignored: new Set(['date|tomorrow']) });
  expect(r.drafts[0].deadline).toEqual(null);
  expect(r.drafts[0].title).toEqual('Pay rent tomorrow');
  expect(r.tokens.some((t) => t.ignored)).toBeTruthy();
});
test('token positions are absolute', () => {
  const text = 'call mom and I will write a paragraph in 25 minutes';
  const r = parse(text);
  const t = r.tokens.find((x) => x.type === 'deadline');
  expect(text.slice(t.start, t.end)).toEqual('in 25 minutes');
});

// ---------- parser: splitting ----------
test('split: user example', () => {
  const r = parse('I finish the post today and I will write a paragraph in 25 minutes');
  expect(r.drafts.length).toEqual(2);
  expect(r.drafts[0].title).toEqual('Finish the post');
  expect(dl(r.drafts[0])).toEqual(at(NOW, 23, 59));
  expect(r.drafts[1].title).toEqual('Write a paragraph');
  expect(dl(r.drafts[1])).toEqual(NOW.getTime() + 25 * 60000);
});
test('split: noun list stays one', () => {
  const r = parse('fix bugs and tests today');
  expect(r.drafts.length).toEqual(1);
  expect(r.drafts[0].title).toEqual('Fix bugs and tests');
});
test('split: inherited deadline', () => {
  const r = parse('today: email Bob and call Ann');
  expect(r.drafts.map((d) => d.title)).toEqual(['Email Bob', 'Call Ann']);
  expect(dl(r.drafts[1])).toEqual(at(NOW, 23, 59));
  expect(r.drafts[1].inherited).toBeTruthy();
});
test('split: both sides timed', () => {
  expect(parse('groceries by 6pm and laundry 1h').drafts.length).toEqual(2);
});
test('split: newline and semicolon', () => {
  expect(parse('a thing\nanother thing; third thing').drafts.length).toEqual(3);
});
test('split: override joins', () => {
  const text = 'email Bob and call Ann';
  const at0 = parse(text).splits[0].at;
  expect(parse(text, null, { splitOverrides: { [at0]: false } }).drafts.length).toEqual(1);
});
test('split: override splits', () => {
  const text = 'buy milk and eggs';
  expect(parse(text).drafts.length).toEqual(1);
  const at0 = parse(text).splits[0].at;
  expect(parse(text, null, { splitOverrides: { [at0]: true } }).drafts.map((d) => d.title)).toEqual([
    'Buy milk',
    'Eggs',
  ]);
});
test('split: sentence period', () => {
  expect(parse('Finish the post today. Write a paragraph in 25 min.').drafts.length).toEqual(2);
});

test('category: several new levels at once', () => {
  expect(one('look into tokens #coding/api/auth').explicit).toEqual({
    status: 'create',
    path: ['Work', 'Coding', 'Api', 'Auth'],
  });
  expect(one('intro #studies/df-posts/intro').explicit).toEqual({
    status: 'create',
    path: ['Studies', 'DF posts', 'Intro'],
  });
});

// ---------- categorizer ----------
const FIRST = 'Finish the paragraph of DF post for DC';
test('app starts with no categories', () => {
  const s = Model.fresh();
  expect(s.tree.children).toEqual([]);
  expect(s.onboarded).toEqual(false);
});
test('each level learns only its own words', () => {
  const s = freshState();
  Cat.learn(s, FIRST, ['Studies', 'DF posts', 'Paragraph finish']);
  expect(tagsOf(s, 'Studies')).toEqual(['dc']);
  expect(tagsOf(s, 'Studies/DF posts').sort()).toEqual(['df', 'post']);
  expect(tagsOf(s, 'Studies/DF posts/Paragraph finish').includes('dc')).toBeFalsy();
});
test('unlearn reverses learn', () => {
  const s = freshState();
  const before = JSON.stringify(Tree.allPaths(s.tree).map((x) => x.node.tags));
  const r = Cat.learn(s, 'Fix zorblax in parser', ['Work', 'Coding']);
  expect(JSON.stringify(Tree.allPaths(s.tree).map((x) => x.node.tags)) !== before).toBeTruthy();
  Cat.unlearn(s, r);
  expect(JSON.stringify(Tree.allPaths(s.tree).map((x) => x.node.tags))).toEqual(before);
});
test('a correction teaches: parser is part of Coding', () => {
  const s = freshState();
  expect(Analyze.analyzeLocal('fix parser', s, { now: NOW }).drafts[0].catMode).toEqual('ask');
  Cat.learn(s, 'Fix parser', ['Work', 'Coding']);
  const d = Analyze.analyzeLocal('fix parser', s, { now: NOW }).drafts[0];
  expect(d.catMode).toEqual('auto');
  expect(d.path).toEqual(['Work', 'Coding']);
});
test('removing a tag stops the match', () => {
  const s = freshState();
  Cat.addTags(s, ['Learning'], ['DC']);
  expect(Cat.suggest({ title: 'Write summary for DC' }, s, NOW)[0].path[0]).toEqual('Learning');
  Cat.removeTag(s, ['Learning'], 'dc');
  expect(Cat.suggest({ title: 'Write summary for DC' }, s, NOW).unknown).toEqual('DC');
});
test('typed path', () => {
  expect(Phrase.splitPath(' studies/df posts > intro ')).toEqual(['Studies', 'DF posts', 'Intro']);
});
test('upgrade from v1 keeps used categories and drops untouched starters', () => {
  const n = (name, children) => ({
    id: name,
    name,
    children: children || [],
    rating: 1200,
    n: 0,
    wins: 0,
    ratios: [],
    durs: [],
  });
  const v1 = {
    version: 1,
    user: { elo: 1234, games: 1, history: [] },
    tree: n('All', [n('Work', [n('Coding'), n('Comms')]), n('Home', [n('Chores')]), n('Mine')]),
    vocab: { bug: { 'work/coding': 2.25 }, call: { 'work/comms': 0.25 } },
    pathCounts: {},
    starters: {},
    sessions: [],
    settings: { k: 32 },
    tasks: [{ id: 'a', title: 'Fix bug', path: ['Work', 'Coding'], status: 'won' }],
  };
  const s = Store.importJSON(JSON.stringify(v1));
  expect(Tree.allPaths(s.tree).map((x) => x.path.join('/'))).toEqual(['Work', 'Work/Coding', 'Mine']);
  expect(tagsOf(s, 'Work/Coding')).toEqual(['bug']);
  expect(s.user.elo).toEqual(1234);
  expect(s.onboarded).toEqual(true);
  expect(s.version).toEqual(4);
  expect(s.user.skill).toEqual(1234);
});
test('type-ahead', () => {
  expect(Cat.matchPaths(freshState().tree, 'cod')[0]).toEqual(['Work', 'Coding']);
});

// ---------- elo & tree ----------
test('p = 0.5 at equal ratings', () => {
  expect(Elo.prob(1200, 1200)).toEqual(0.5);
});
test('symmetry', () => {
  expect(Math.abs(Elo.prob(1300, 1200) + Elo.prob(1200, 1300) - 1)).toBeLessThan(1e-12);
});
test('tightness adjustment', () => {
  expect(Elo.tightAdj(0.5)).toEqual(0);
  expect(Math.round(Elo.tightAdj(1))).toEqual(200);
  expect(Elo.tightAdj(100)).toEqual(500);
  expect(Elo.tightAdj(0.01)).toEqual(-200);
});
test('new leaf inherits parent rating', () => {
  const s = freshState();
  const work = Tree.find(s.tree, ['Work']);
  work.rating = 1400;
  work.n = 10;
  Tree.ensurePath(s.tree, ['Work', 'New']);
  const parentR = Tree.shrunk(s.tree, ['Work']).rating;
  expect(Math.abs(Tree.shrunk(s.tree, ['Work', 'New']).rating - parentR)).toBeLessThan(1e-9);
});
test('leaf with many samples dominates', () => {
  const s = freshState();
  const leaf = Tree.find(s.tree, ['Work', 'Coding']);
  leaf.rating = 1600;
  leaf.n = 200;
  expect(Tree.shrunk(s.tree, ['Work', 'Coding']).rating).toBeGreaterThan(1580);
});
test('resolve moves user and nodes oppositely', () => {
  const s = freshState();
  const t = { path: ['Work', 'Coding'], estimateMin: 30, bet: { p: 0.4, k: 40 }, timer: { spentMs: 0, since: null } };
  const d = Elo.resolve(s, t, 1, 30, NOW.getTime());
  expect(Math.abs(d - 24)).toBeLessThan(1e-9);
  expect(s.user.elo).toBeGreaterThan(1200);
  expect(Tree.find(s.tree, ['Work', 'Coding']).rating).toBeLessThan(1200);
  expect(Tree.find(s.tree, ['Work']).n).toEqual(1);
  expect(s.tree.n).toEqual(1);
});
test('tighter window -> lower p; parallel load lowers p', () => {
  const s = freshState();
  const end = NOW.getTime();
  const loose = Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 120 * 60000 }, end);
  const tight = Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 35 * 60000 }, end);
  expect(loose.p, 'tight').toBeGreaterThan(tight.p);
  const busy = Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 120 * 60000 }, end, [
    { title: 'other', path: ['Work'], estimateMin: 120, end: end + 100 * 60000 },
  ]);
  expect(busy.p, 'parallel').toBeLessThan(loose.p);
  expect(busy.basis.competing).toEqual(['other']);
});
test('delete node moves children up and rekeys', () => {
  const s = freshState();
  Tree.ensurePath(s.tree, ['Work', 'Coding', 'Bugfix']);
  Cat.learn(s, 'segfault', ['Work', 'Coding', 'Bugfix']);
  Tree.remove(s, ['Work', 'Coding']);
  expect(tagsOf(s, 'Work/Bugfix').includes('segfault')).toBeTruthy();
});
test('rename keeps tags and the old name', () => {
  const s = freshState();
  Cat.learn(s, 'segfault', ['Work', 'Coding']);
  Tree.rename(s, ['Work', 'Coding'], 'Dev');
  expect(tagsOf(s, 'Work/Dev').sort()).toEqual(['cod', 'segfault']);
});
const renamed = (path, name) => {
  const s = freshState();
  Tree.ensurePath(s.tree, ['Work', 'df posts', 'Intro']);
  Tree.find(s.tree, ['Work', 'df posts']).n = 4;
  Cat.learn(s, 'segfault', ['Work', 'df posts']);
  s.tasks = [{ path: ['Work', 'df posts', 'Intro'] }, { path: ['Work', 'df posts'] }, { path: ['Home', 'Chores'] }];
  const before = Tree.allPaths(s.tree).length;
  Tree.rename(s, path, name);
  expect(Tree.allPaths(s.tree).length, 'nodes').toEqual(before);
  return s;
};
test('rename: capitals and punctuation only, at every level', () => {
  let s = renamed(['Work', 'df posts'], 'DF posts');
  expect(s.tasks.map((t) => t.path.join('/'))).toEqual(['Work/DF posts/Intro', 'Work/DF posts', 'Home/Chores']);
  const n = Tree.find(s.tree, ['Work', 'DF posts']);
  expect([n.name, n.n, n.children.length]).toEqual(['DF posts', 4, 1]);
  expect(n.tags.segfault).toBeTruthy();
  s = renamed(['Work', 'df posts'], 'df-posts');
  expect(s.tasks[0].path).toEqual(['Work', 'df-posts', 'Intro']);
  s = renamed(['Work'], 'WORK');
  expect(s.tasks.map((t) => t.path[0])).toEqual(['WORK', 'WORK', 'Home']);
  s = renamed(['Work', 'df posts', 'Intro'], 'iNTRO');
  expect(s.tasks[0].path[2]).toEqual('iNTRO');
});
test('rename keeps position and refuses unusable names', () => {
  const s = renamed(['Work'], 'work');
  expect(s.tree.children.map((c) => c.name)).toEqual(['work', 'Home', 'Learning']);
  for (const bad of ['!!!', ' ', 'A / B', 'A > B']) {
    let e = null;
    try {
      Tree.rename(s, ['Home'], bad);
    } catch (x) {
      e = x;
    }
    expect(e, bad).toBeTruthy();
  }
  expect(s.tree.children[1].name).toEqual('Home');
});
test('delete: a child with the same name survives', () => {
  const s = freshState();
  ['Work/Work/Sub', 'Work/Other', 'Other/Deep'].forEach((p) => Tree.ensurePath(s.tree, p.split('/')));
  Tree.find(s.tree, ['Work', 'Work']).n = 3;
  s.tasks = ['Work', 'Work/Work', 'Work/Work/Sub', 'Work/Other'].map((p) => ({ path: p.split('/') }));
  Tree.remove(s, ['Work']);
  expect(s.tasks.map((t) => t.path.join('/'))).toEqual(['', 'Work', 'Work/Sub', 'Other']);
  expect(Tree.find(s.tree, ['Work']).n).toEqual(3);
  expect(Tree.find(s.tree, ['Work', 'Sub'])).toBeTruthy();
  expect(Tree.find(s.tree, ['Other', 'Deep'])).toBeTruthy();
});
test('merge uses the spelling that stays', () => {
  const s = freshState();
  ['A/x', 'a b/X'].forEach((p) => Tree.ensurePath(s.tree, p.split('/')));
  s.tasks = [{ path: ['A', 'x'] }];
  Tree.rename(s, ['A'], 'a B');
  expect(s.tasks[0].path).toEqual(['a b', 'X']);
});
test('joining words keeps the old ones as tags', () => {
  const s = freshState();
  Tree.ensurePath(s.tree, ['Side project']);
  Tree.rename(s, ['Side project'], 'Sideproject');
  expect(tagsOf(s, 'Sideproject').length).toEqual(2);
  expect(Cat.suggest(one('plan side project tomorrow', s.tree), s, NOW)[0].path[0]).toEqual('Sideproject');
  expect(tagsOf(renamed(['Work'], 'WORK'), 'WORK').includes('work')).toEqual(false);
});
test('clash: only another category counts', () => {
  const s = freshState();
  expect(Tree.clash(s, ['Work', 'Coding'], ['Work', 'CODING'])).toEqual(null);
  expect(Tree.clash(s, ['Work', 'Coding'], ['Work', 'comms']).name).toEqual('Comms');
  expect(Tree.clash(s, ['Work', 'Coding'], ['Work', 'New'])).toEqual(null);
  expect(Tree.clash(s, ['Work'], ['Work', 'Work'])).toEqual(null);
});
test('moving inside itself is still refused', () => {
  const s = freshState();
  let e = null;
  try {
    Tree.relocate(s, ['Work'], ['Work', 'Coding', 'Work']);
  } catch (x) {
    e = x;
  }
  expect(e).toBeTruthy();
});
test('typed tag spelling wins, learned one does not', () => {
  const s = freshState();
  const label = () => Tree.find(s.tree, ['Work']).tags.dc.label;
  Cat.addTags(s, ['Work'], ['dc']);
  Cat.addTags(s, ['Work'], ['DC']);
  expect(label()).toEqual('DC');
  expect(tagsOf(s, 'Work')).toEqual(['dc']);
});
test('capital keeps iOS', () => {
  expect(['iOS fix', 'macOS', 'write', ' a b'].map(Phrase.capital)).toEqual(['iOS fix', 'macOS', 'Write', 'A b']);
  expect(one('iOS fix tomorrow').title).toEqual('iOS fix');
});
test('example sentences read as intended', () => {
  const a = parse('Finish one thing today and start another in 25 minutes').drafts;
  expect(a.map((d) => d.title)).toEqual(['Finish one thing', 'Start another']);
  expect(dl(a[1])).toEqual(NOW.getTime() + 25 * 60000);
  const b = one('Finish a task by Friday');
  expect(b.title).toEqual('Finish a task');
  expect(dl(b)).toEqual(at(plus(3), 23, 59));
  const c = one('Do something tomorrow 5pm ~2h #work');
  expect([c.title, c.estimateMin, c.explicit.path]).toEqual(['Do something', 120, ['Work']]);
  expect(dl(c)).toEqual(at(plus(1), 17, 0));
});
test('merging DC into Studies makes DC a Studies word', () => {
  const s = freshState();
  Tree.ensurePath(s.tree, ['DC', 'Notes']);
  Tree.ensurePath(s.tree, ['Studies']);
  Tree.relocate(s, ['DC'], ['Studies']);
  expect(tagsOf(s, 'Studies')).toEqual(['dc']);
  expect(Tree.find(s.tree, ['Studies', 'Notes'])).toBeTruthy();
});
test('an estimate is optional', () => {
  const s = freshState();
  const r = Analyze.analyzeLocal('write a paragraph in 25 minutes', s, { now: NOW });
  const e = Analyze.finalize(r.drafts[0], { path: ['Learning', 'Study'] }, s, NOW);
  expect(e.estMode).toEqual('none');
  expect(e.estimateMin).toEqual(null);
  expect(e.ready).toBeTruthy();
  expect(Elo.computeBet(s, e, NOW.getTime()).basis.adj).toEqual(0);
});

// ---------- stakes ----------
const M = 60000,
  H = 60 * M,
  t0 = NOW.getTime();
const near = (a, b, d) => expect(Math.abs(a - b), `expected ${b}, got ${a}`).toBeLessThanOrEqual(d || 1e-6);
const bet = (s, title, end, est, more) =>
  Tasks.create(
    s,
    Object.assign(
      {
        title,
        path: ['Work', 'Coding'],
        estimateMin: est || null,
        deadline: end,
        bet: Elo.computeBet(s, { title, path: ['Work', 'Coding'], estimateMin: est || null, end }, t0, []),
      },
      more,
    ),
    t0,
  );

test('ignoring a warning is expensive', () => {
  const s = freshState();
  const t = bet(s, 'Rewrite everything', t0 + 30 * M, 300);
  expect(t.bet.p).toBeLessThan(0.1);
  near(t.bet.lose, 80 * (1 - t.bet.p));
  expect(t.bet.lose).toBeGreaterThan(70);
  near(Elo.resolve(s, t, 0, null, t0), -t.bet.lose);
  near(s.user.elo, 1200 - t.bet.lose);
  expect(s.user.skill, 'odds rating uses plain Elo').toBeGreaterThan(1190);
});
test('a safe bet loses as in plain Elo, below 50% never pays on average', () => {
  for (let p = 0.02; p < 1; p += 0.02) {
    const avg = p * (1 - p) - (1 - p) * Elo.lossOf({ k: 1, p });
    if (p >= 0.5) near(avg, 0);
    else expect(avg).toBeLessThan(0);
  }
});
test('stakes start high and settle', () => {
  const k = (games) => Math.round(Elo.kFor({ user: { games } }));
  expect([0, 5, 20, 200].map(k)).toEqual([80, 57, 31, 24]);
});
test('accurate tracked estimate pays 25% more, self-reported does not', () => {
  const run = (ms) => {
    const s = freshState();
    const t = bet(s, 'x', t0 + 5 * H, 60);
    t.timer.spentMs = ms;
    return Elo.resolve(s, t, 1, 60, t0) / t.bet.win;
  };
  near(run(60 * M), 1.25);
  near(run(46 * M), 1.25);
  near(run(30 * M), 1);
  near(run(0), 1);
});
test('rating never drops below 100', () => {
  const s = freshState();
  s.user.elo = 120;
  const t = bet(s, 'x', t0 + 30 * M, 300);
  near(Elo.resolve(s, t, 0, null, t0), -20);
  expect(s.user.elo).toEqual(100);
});
test('odds stay honest for someone who really wins half', () => {
  const s = freshState();
  let x = 7,
    sum = 0;
  const N = 600;
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const p = Elo.prob(s.user.skill, 1200);
    if (i >= 100) sum += p;
    Elo.resolve(s, { path: [], bet: { p, k: Elo.kFor(s) } }, rnd() < 0.5 ? 1 : 0, null, t0);
  }
  near(sum / (N - 100), 0.5, 0.05);
  expect(s.user.elo).toBeLessThan(s.user.skill);
});

// ---------- time and sessions ----------
test('usual time replaces a missing estimate', () => {
  const s = freshState();
  Tree.find(s.tree, ['Work', 'Coding']).durs = [60, 60, 60];
  const b = Elo.computeBet(s, { path: ['Work', 'Coding'], estimateMin: null, end: t0 + H }, t0);
  expect(b.basis.need).toEqual(60);
  near(b.basis.adj, 200);
});
test('a chosen session starts with the bet, not before', () => {
  const s = freshState();
  const d = Analyze.analyzeLocal('write the report', s, { now: NOW }).drafts[0],
    o = { path: ['Work'], sessionMin: 60 };
  expect(Analyze.finalize(d, o, s, NOW).end).toEqual(t0 + H);
  expect(s.sessions.length).toEqual(0);
  expect(Analyze.finalize(d, o, s, new Date(t0 + 4 * M)).end).toEqual(t0 + 64 * M);
});
test('"in 1h" is counted from the bet; a passed deadline is not ready', () => {
  const s = freshState();
  const d = Analyze.analyzeLocal('write the report', s, { now: NOW }).drafts[0],
    later = new Date(t0 + 4 * M);
  expect(Analyze.finalize(d, { path: ['Work'], deadline: { in: 60 } }, s, later).end).toEqual(t0 + 64 * M);
  const e = Analyze.finalize(d, { path: ['Work'], deadline: t0 }, s, later);
  expect(e.ready).toBeFalsy();
  expect(e.missing).toEqual(['future']);
});
test('typed deadlines', () => {
  const s = freshState();
  expect(Analyze.parseWhen('fri 5pm', s, NOW)).toEqual(at(plus(3), 17, 0));
  expect(Analyze.parseWhen('in 2 hours', s, NOW)).toEqual(t0 + 2 * H);
  expect(Analyze.parseWhen('by tomorrow', s, NOW)).toEqual(at(plus(1), 23, 59));
  expect(Analyze.parseWhen('whenever', s, NOW)).toEqual(null);
});
test('time is up: wait for an answer, lose after a day', () => {
  const s = freshState();
  const t = bet(s, 'x', t0 + H);
  t.timer.since = t0;
  let r = Session.tick(s, t0 + 2 * H);
  expect([r.due.length, r.lost.length, t.status]).toEqual([1, 0, 'open']);
  expect(t.timer.spentMs).toEqual(H);
  expect(Tasks.isDue(s, t, t0 + 2 * H)).toBeTruthy();
  r = Session.tick(s, t0 + 3 * H);
  expect([r.due.length, r.changed]).toEqual([0, false]);
  r = Session.tick(s, t0 + 25 * H);
  expect([r.lost.length, t.status, t.reason]).toEqual([1, 'lost', 'expired']);
});
test('ending a session early asks about its bets', () => {
  const s = freshState();
  const x = Session.start(s, 60, t0);
  expect(x.source).toEqual('manual');
  const t = bet(s, 'x', null, null, { sessionId: x.id });
  Session.stop(s, t0 + M);
  expect(Session.tick(s, t0 + M).due.length).toEqual(1);
  expect(t.status).toEqual('open');
});

// ---------- extend and repeat ----------
test('extending costs half the loss and sets new odds', () => {
  const s = freshState();
  const t = bet(s, 'x', t0 + H, 60),
    lose = t.bet.lose,
    p = t.bet.p;
  const paid = Tasks.extend(s, t, 0.5, t0 + 5 * H, t0 + 30 * M);
  near(paid, lose / 2);
  near(s.user.elo, 1200 - lose / 2);
  expect(t.bet.p).toBeGreaterThan(p);
  expect(t.status).toEqual('open');
  expect(t.deadline).toEqual(t0 + 5 * H);
  near(Tree.find(s.tree, ['Work', 'Coding']).n, 0);
  const d = Elo.resolve(s, t, 1, null, t0 + H);
  near(t.eloDelta, d - paid);
});
test('extending needs a later deadline and time left', () => {
  const s = freshState();
  const t = bet(s, 'x', t0 + H);
  let n = 0;
  try {
    Tasks.extend(s, t, 0, t0 + H, t0);
  } catch {
    n++;
  }
  try {
    Tasks.extend(s, t, 0, t0 + 5 * H, t0 + 2 * H);
  } catch {
    n++;
  }
  expect(n).toEqual(2);
  expect(s.user.elo).toEqual(1200);
});
test('new attempt: progress helps, standing still hurts', () => {
  const go = (prog) => {
    const s = freshState();
    const t = bet(s, 'x', t0 + H, 60);
    t.timer.spentMs = 40 * M;
    Elo.resolve(s, t, 0, 40, t0 + H);
    const base = Elo.computeBet(s, { path: t.path, estimateMin: 60, end: t0 + 2 * H }, t0 + H).p;
    return { s, t, base, n: Tasks.retry(s, t, prog, t0 + 2 * H, t0 + H) };
  };
  const none = go(0),
    half = go(0.5),
    most = go(0.75);
  expect(none.n.bet.p, 'stuck').toBeLessThan(none.base);
  expect(half.n.bet.p).toBeGreaterThan(half.base);
  expect(most.n.bet.p).toBeGreaterThan(half.n.bet.p);
  expect(most.n.bet.win).toBeLessThan(none.n.bet.win);
  expect(half.n.prevId).toEqual(half.t.id);
  near(half.n.carriedMin, 40);
  near(Elo.total(half.n, t0 + H), 40);
  expect(Tasks.attempts(half.s, half.t).length).toEqual(2);
  let threw = false;
  try {
    Tasks.retry(half.s, half.t, 0, t0 + 3 * H, t0 + H);
  } catch {
    threw = true;
  }
  expect(threw, 'one successor').toBeTruthy();
});

// ---------- steps ----------
test('steps share an extra half stake, the parent keeps its own', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 10 * H, 120),
    k = t.bet.k;
  const st = Tasks.split(s, t, Analyze.parseSteps('- outline ~30m\n2. draft in 2 hours\n\nedit', s, NOW), t0);
  expect(st.map((x) => x.title)).toEqual(['Outline', 'Draft', 'Edit']);
  expect(st.map((x) => x.path.join('/'))).toEqual(Array(3).fill('Work/Coding'));
  near(t.bet.k, k);
  near(
    st.reduce((a, x) => a + x.bet.k, 0),
    k / 2,
  );
  expect(st[1].deadline).toEqual(t0 + 2 * H);
  expect(st[2].deadline).toEqual(t.deadline);
  expect(st[0].estimateMin).toEqual(30);
  Elo.resolve(s, st[0], 1, null, t0);
  expect(Tasks.progress(s, t)).toEqual({ done: 1, total: 3, open: 2 });
  near(s.user.games, 1 / 6);
  Tasks.split(s, t, [{ title: 'Publish' }], t0);
  near(
    Tasks.steps(s, t.id).reduce((a, x) => a + x.bet.weight, 0),
    0.5,
  );
});
test('steps can be split again and cannot outlast the parent', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 5 * H);
  const [a] = Tasks.split(s, t, [{ title: 'A', end: t0 + 50 * H }], t0);
  expect(a.deadline).toEqual(t0 + 5 * H);
  const subs = Tasks.split(s, a, [{ title: 'A1' }, { title: 'A2' }], t0);
  near(subs[0].bet.weight, 0.125);
  expect(Tasks.kin(s, a.id).size).toEqual(4);
});
test('a parent is not counted twice as competing work', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 3 * H, 60);
  const load = () =>
    Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: t0 + 5 * H }, t0, Tasks.others(s, t0)).basis.load;
  const before = load();
  const st = Tasks.split(
    s,
    t,
    [
      { title: 'A', estimateMin: 30 },
      { title: 'B', estimateMin: 30 },
    ],
    t0,
  );
  near(load(), before);
  expect(st[0].bet.basis.competing.includes('Post')).toBeFalsy();
  expect(st[0].bet.basis.competing).toEqual(['B']);
});
test('steps of a lost bet carry the whole stake and follow a new attempt', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + H);
  Elo.resolve(s, t, 0, null, t0 + H);
  const st = Tasks.split(s, t, [{ title: 'A' }, { title: 'B' }], t0 + H, t0 + 4 * H);
  near(st[0].bet.weight, 0.5);
  expect(st[0].deadline).toEqual(t0 + 4 * H);
  const n = Tasks.retry(s, t, 0.25, t0 + 5 * H, t0 + H);
  expect(Tasks.steps(s, n.id).length).toEqual(2);
  expect(Tasks.steps(s, t.id).length).toEqual(0);
});
const fails = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.message;
  }
  return null;
};
const rowsOf = (list) => list.map((x) => ({ id: x.id, title: x.title, estimateMin: x.estimateMin }));
test('steps cannot take longer than the task', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 50 * H, 60);
  expect(
    fails(() =>
      Tasks.split(
        s,
        t,
        [
          { title: 'A', estimateMin: 40 },
          { title: 'B', estimateMin: 21 },
        ],
        t0,
      ),
    ),
  ).toBeTruthy();
  expect(s.tasks.length).toEqual(1);
  const [a] = Tasks.split(s, t, [{ title: 'A', estimateMin: 40 }], t0);
  Elo.resolve(s, a, 1, null, t0);
  expect(
    fails(() => Tasks.split(s, t, [{ title: 'B', estimateMin: 21 }], t0)),
    'finished steps count',
  ).toBeTruthy();
  expect(Tasks.split(s, t, [{ title: 'B', estimateMin: 20 }], t0).length).toEqual(1);
  const u = bet(s, 'No estimate', t0 + 2 * H);
  expect(fails(() => Tasks.split(s, u, [{ title: 'A', estimateMin: 121 }], t0))).toBeTruthy();
  expect(Tasks.split(s, u, [{ title: 'A', estimateMin: 120 }], t0).length).toEqual(1);
});
test('time limit does not block a rename when time has run short', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 3 * H);
  const st = Tasks.split(s, t, [{ title: 'A', estimateMin: 150 }], t0);
  const rows = rowsOf(st);
  rows[0].title = 'Outline';
  Tasks.editSteps(s, t, rows, t0 + 2 * H);
  expect(st[0].title).toEqual('Outline');
});
test('step time: new odds while fresh, fixed after the timer or 5 minutes', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 4 * H, 240);
  const [a] = Tasks.split(s, t, [{ title: 'A', estimateMin: 30 }], t0),
    p = a.bet.p;
  const to = (m, now) => Tasks.editSteps(s, t, [{ id: a.id, title: 'A', estimateMin: m }], now);
  to(200, t0 + M);
  expect(a.estimateMin).toEqual(200);
  expect(a.bet.p).toBeLessThan(p);
  expect(fails(() => to(100, t0 + 5 * M))).toBeTruthy();
  a.timer.spentMs = 1000;
  expect(fails(() => to(100, t0 + 2 * M))).toBeTruthy();
  expect(a.estimateMin).toEqual(200);
});
test('a step cannot shrink below its own steps', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 9 * H, 240);
  const [a] = Tasks.split(s, t, [{ title: 'A', estimateMin: 60 }], t0);
  Tasks.split(s, a, [{ title: 'A1', estimateMin: 50 }], t0);
  expect(fails(() => Tasks.editSteps(s, t, [{ id: a.id, title: 'A', estimateMin: 40 }], t0))).toBeTruthy();
});
test('removing a step: free while fresh, then it is a loss', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 9 * H);
  const [a, b, c] = Tasks.split(s, t, [{ title: 'A' }, { title: 'B' }, { title: 'C' }], t0);
  expect(Tasks.editSteps(s, t, rowsOf([b, c]), t0 + M).cost).toEqual(0);
  expect(a.status).toEqual('cancelled');
  expect(s.user.elo).toEqual(1200);
  near(b.bet.weight, 0.25);
  near(b.bet.k, t.bet.k / 4);
  const cost = Tasks.removalCost(s, [b], t0 + H),
    r = Tasks.editSteps(s, t, rowsOf([c]), t0 + H);
  near(r.cost, cost);
  expect(b.status).toEqual('lost');
  near(s.user.elo, 1200 - cost);
  near(c.bet.weight, 0.25);
});
test('a refused edit changes nothing', () => {
  const s = freshState();
  const t = bet(s, 'Post', t0 + 9 * H);
  const st = Tasks.split(s, t, [{ title: 'A' }, { title: 'B' }], t0),
    before = JSON.stringify(s.tasks);
  expect(fails(() => Tasks.editSteps(s, t, [{ id: st[0].id, title: ' ' }, { title: 'New' }], t0 + H))).toBeTruthy();
  expect(JSON.stringify(s.tasks)).toEqual(before);
  expect(s.user.elo).toEqual(1200);
});
test('upgrade from v2 keeps the stakes of open bets', () => {
  const s = freshState();
  s.version = 2;
  delete s.user.skill;
  s.user.elo = 1150;
  s.tasks = [
    {
      id: 'a',
      title: 'x',
      path: ['Work'],
      estimateMin: 30,
      deadline: t0 + H,
      sessionId: null,
      createdAt: t0,
      status: 'open',
      timer: { spentMs: 0, since: null },
      bet: { p: 0.2, k: 40, rTask: 1, rUser: 1, basis: {} },
    },
  ];
  const u = Store.importJSON(JSON.stringify(s));
  expect([u.version, u.user.elo, u.user.skill]).toEqual([4, 1150, 1150]);
  near(Elo.lossOf(u.tasks[0].bet), 8);
  near(Elo.resolve(u, u.tasks[0], 0, null, t0), -8);
});
