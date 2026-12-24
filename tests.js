/* Logic tests. tests.html runs them. */
import * as Model from './js/logic/model.js';
import * as Store from './js/logic/store.js';
import * as Dates from './js/logic/dates.js';
import * as Phrase from './js/logic/phrase.js';
import * as Tree from './js/logic/tree.js';
import * as Elo from './js/logic/elo.js';
import * as Session from './js/logic/session.js';
import * as Tasks from './js/logic/tasks.js';
import * as Parser from './js/logic/parser.js';
import * as Cat from './js/logic/categorizer.js';
import * as Analyze from './js/logic/analyze.js';
import * as Hierarchy from './tests-hierarchy.js';

export const results = [];
const NOW = new Date(2026, 11, 22, 10, 0); // Tue 22 Dec 2026, 10:00
const at = (d, h, m) => Dates.at(d, h, m).getTime();
const plus = (days) => Dates.addDays(NOW, days);

function test(name, fn) {
  try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e.message }); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error((msg || '') + ` expected ${B}, got ${A}`);
}
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

const freshState = () => {
  const s = Model.fresh();
  ['Work/Coding', 'Work/Comms', 'Home/Chores', 'Learning/Study'].forEach((p) => Tree.ensurePath(s.tree, p.split('/')));
  return s;
};
const tagsOf = (s, p) => Object.keys(Tree.find(s.tree, p.split('/')).tags);
const parse = (text, tree, opts) => Parser.parseMany(text, NOW, tree || freshState().tree, opts || {});
const one = (text, tree) => { const r = parse(text, tree); eq(r.drafts.length, 1, `"${text}" drafts`); return r.drafts[0]; };
const dl = (d) => d.deadline && d.deadline.getTime();

// ---------- parser: single clause ----------
test('full quick-add line', () => {
  const d = one('Fix login bug tomorrow 5pm ~2h #work/coding');
  eq(d.title, 'Fix login bug'); eq(d.estimateMin, 120); eq(dl(d), at(plus(1), 17, 0));
  eq(d.explicit.status, 'exists'); eq(d.explicit.path, ['Work', 'Coding']);
});
test('weekday with connector', () => { const d = one('call mom by fri'); eq(d.title, 'Call mom'); eq(dl(d), at(plus(3), 23, 59)); });
test('estimate with "for"', () => { const d = one('read ch 3 for 45 min'); eq(d.title, 'Read ch 3'); eq(d.estimateMin, 45); eq(d.deadline, null); });
test('past time rolls to tomorrow', () => { const d = one('standup at 9am'); eq(dl(d), at(plus(1), 9, 0)); eq(d.title, 'Standup'); });
test('future time stays today', () => { eq(dl(one('ship it at 17:30')), at(NOW, 17, 30)); });
test('"at 5" means 17:00', () => { eq(dl(one('gym at 5')), at(NOW, 17, 0)); });
test('in N minutes = deadline', () => { const d = one('write a paragraph in 25 minutes'); eq(dl(d), NOW.getTime() + 25 * 60000); eq(d.estimateMin, null); });
test('bare duration = estimate', () => { const d = one('clean kitchen 30m'); eq(d.estimateMin, 30); eq(d.title, 'Clean kitchen'); });
test('1h30m', () => { eq(one('plan trip ~1h30m').estimateMin, 90); });
test('1.5h', () => { eq(one('plan trip 1.5h').estimateMin, 90); });
test('half an hour', () => { eq(one('tidy desk for half an hour').estimateMin, 30); });
test('an hour and a half stays one task', () => { const d = one('study for an hour and a half'); eq(d.estimateMin, 90); });
test('tonight', () => { eq(dl(one('pay rent tonight')), at(NOW, 21, 0)); });
test('eod', () => { eq(dl(one('send invoice eod')), at(NOW, 23, 59)); });
test('eow is Sunday', () => { eq(dl(one('update budget eow')), at(plus(5), 23, 59)); });
test('next mon', () => { eq(dl(one('dentist next mon')), at(plus(6), 23, 59)); });
test('dec 24 with time', () => { eq(dl(one('wrap gifts dec 24 at 6pm')), at(plus(2), 18, 0)); });
test('24.12', () => { eq(dl(one('wrap gifts 24.12')), at(plus(2), 23, 59)); });
test('12/24', () => { eq(dl(one('wrap gifts 12/24')), at(plus(2), 23, 59)); });
test('past date goes to next year', () => { eq(new Date(dl(one('taxes 10 jan'))).getFullYear(), 2027); });
test('in 3 days', () => { eq(dl(one('return parcel in 3 days')), at(plus(3), 23, 59)); });
test('sat needs a connector', () => { const d = one('sat with grandma'); eq(d.deadline, null); eq(d.title, 'Sat with grandma'); });
test('by sat', () => { eq(dl(one('mow lawn by sat')), at(plus(4), 23, 59)); });
test('filler removed', () => { eq(one("I'm going to finishing the report today").title, 'Finish the report'); });
test('-ing to base verb', () => { eq(one('writing the intro').title, 'Write the intro'); });
test('category: single segment', () => { const d = one('refactor parser #coding'); eq(d.explicit.path, ['Work', 'Coding']); eq(d.title, 'Refactor parser'); });
test('category: new under existing parent', () => { const d = one('look into lambdas #work/research'); eq(d.explicit, { status: 'create', path: ['Work', 'Research'] }); });
test('category: ambiguous', () => {
  const s = freshState(); Tree.ensurePath(s.tree, ['Work', 'Review']); Tree.ensurePath(s.tree, ['Learning', 'Review']);
  const d = one('weekly #review', s.tree); eq(d.explicit.status, 'ambiguous'); eq(d.explicit.options.length, 2);
});
test('ignored token stays in title', () => {
  const r = parse('pay rent tomorrow', null, { ignored: new Set(['date|tomorrow']) });
  eq(r.drafts[0].deadline, null); eq(r.drafts[0].title, 'Pay rent tomorrow'); ok(r.tokens.some((t) => t.ignored));
});
test('token positions are absolute', () => {
  const text = 'call mom and I will write a paragraph in 25 minutes';
  const r = parse(text);
  const t = r.tokens.find((x) => x.type === 'deadline');
  eq(text.slice(t.start, t.end), 'in 25 minutes');
});

// ---------- parser: splitting ----------
test('split: user example', () => {
  const r = parse('I finish the post today and I will write a paragraph in 25 minutes');
  eq(r.drafts.length, 2);
  eq(r.drafts[0].title, 'Finish the post'); eq(dl(r.drafts[0]), at(NOW, 23, 59));
  eq(r.drafts[1].title, 'Write a paragraph'); eq(dl(r.drafts[1]), NOW.getTime() + 25 * 60000);
});
test('split: noun list stays one', () => { const r = parse('fix bugs and tests today'); eq(r.drafts.length, 1); eq(r.drafts[0].title, 'Fix bugs and tests'); });
test('split: inherited deadline', () => {
  const r = parse('today: email Bob and call Ann'); eq(r.drafts.map((d) => d.title), ['Email Bob', 'Call Ann']);
  eq(dl(r.drafts[1]), at(NOW, 23, 59)); ok(r.drafts[1].inherited);
});
test('split: both sides timed', () => { eq(parse('groceries by 6pm and laundry 1h').drafts.length, 2); });
test('split: newline and semicolon', () => { eq(parse('a thing\nanother thing; third thing').drafts.length, 3); });
test('split: override joins', () => {
  const text = 'email Bob and call Ann';
  const at0 = parse(text).splits[0].at;
  eq(parse(text, null, { splitOverrides: { [at0]: false } }).drafts.length, 1);
});
test('split: override splits', () => {
  const text = 'buy milk and eggs';
  eq(parse(text).drafts.length, 1);
  const at0 = parse(text).splits[0].at;
  eq(parse(text, null, { splitOverrides: { [at0]: true } }).drafts.map((d) => d.title), ['Buy milk', 'Eggs']);
});
test('split: sentence period', () => { eq(parse('Finish the post today. Write a paragraph in 25 min.').drafts.length, 2); });

test('category: several new levels at once', () => {
  eq(one('look into tokens #coding/api/auth').explicit, { status: 'create', path: ['Work', 'Coding', 'Api', 'Auth'] });
  eq(one('intro #studies/df-posts/intro').explicit, { status: 'create', path: ['Studies', 'DF posts', 'Intro'] });
});

// ---------- categorizer ----------
const FIRST = 'Finish the paragraph of DF post for DC';
test('app starts with no categories', () => { const s = Model.fresh(); eq(s.tree.children, []); eq(s.onboarded, false); });
test('each level learns only its own words', () => {
  const s = freshState(); Cat.learn(s, FIRST, ['Studies', 'DF posts', 'Paragraph finish']);
  eq(tagsOf(s, 'Studies'), ['dc']); eq(tagsOf(s, 'Studies/DF posts').sort(), ['df', 'post']);
  ok(!tagsOf(s, 'Studies/DF posts/Paragraph finish').includes('dc'));
});
test('unlearn reverses learn', () => {
  const s = freshState(); const before = JSON.stringify(Tree.allPaths(s.tree).map((x) => x.node.tags));
  const r = Cat.learn(s, 'Fix zorblax in parser', ['Work', 'Coding']);
  ok(JSON.stringify(Tree.allPaths(s.tree).map((x) => x.node.tags)) !== before);
  Cat.unlearn(s, r); eq(JSON.stringify(Tree.allPaths(s.tree).map((x) => x.node.tags)), before);
});
test('a correction teaches: parser is part of Coding', () => {
  const s = freshState(); eq(Analyze.analyzeLocal('fix parser', s, { now: NOW }).drafts[0].catMode, 'ask');
  Cat.learn(s, 'Fix parser', ['Work', 'Coding']);
  const d = Analyze.analyzeLocal('fix parser', s, { now: NOW }).drafts[0]; eq(d.catMode, 'auto'); eq(d.path, ['Work', 'Coding']);
});
test('removing a tag stops the match', () => {
  const s = freshState(); Cat.addTags(s, ['Learning'], ['DC']);
  eq(Cat.suggest({ title: 'Write summary for DC' }, s, NOW)[0].path[0], 'Learning');
  Cat.removeTag(s, ['Learning'], 'dc'); eq(Cat.suggest({ title: 'Write summary for DC' }, s, NOW).unknown, 'DC');
});
test('typed path', () => { eq(Phrase.splitPath(' studies/df posts > intro '), ['Studies', 'DF posts', 'Intro']); });
test('upgrade from v1 keeps used categories and drops untouched starters', () => {
  const n = (name, children) => ({ id: name, name, children: children || [], rating: 1200, n: 0, wins: 0, ratios: [], durs: [] });
  const v1 = { version: 1, user: { elo: 1234, games: 1, history: [] }, tree: n('All', [n('Work', [n('Coding'), n('Comms')]), n('Home', [n('Chores')]), n('Mine')]),
    vocab: { bug: { 'work/coding': 2.25 }, call: { 'work/comms': 0.25 } }, pathCounts: {}, starters: {}, sessions: [], settings: { k: 32 },
    tasks: [{ id: 'a', title: 'Fix bug', path: ['Work', 'Coding'], status: 'won' }] };
  const s = Store.importJSON(JSON.stringify(v1));
  eq(Tree.allPaths(s.tree).map((x) => x.path.join('/')), ['Work', 'Work/Coding', 'Mine']);
  eq(tagsOf(s, 'Work/Coding'), ['bug']); eq(s.user.elo, 1234); eq(s.onboarded, true); eq(s.version, 3); eq(s.user.skill, 1234);
});
test('type-ahead', () => { eq(Cat.matchPaths(freshState().tree, 'cod')[0], ['Work', 'Coding']); });

// ---------- elo & tree ----------
test('p = 0.5 at equal ratings', () => { eq(Elo.prob(1200, 1200), 0.5); });
test('symmetry', () => { ok(Math.abs(Elo.prob(1300, 1200) + Elo.prob(1200, 1300) - 1) < 1e-12); });
test('tightness adjustment', () => { eq(Elo.tightAdj(0.5), 0); eq(Math.round(Elo.tightAdj(1)), 200); eq(Elo.tightAdj(100), 500); eq(Elo.tightAdj(0.01), -200); });
test('new leaf inherits parent rating', () => {
  const s = freshState(); const work = Tree.find(s.tree, ['Work']); work.rating = 1400; work.n = 10;
  Tree.ensurePath(s.tree, ['Work', 'New']);
  const parentR = Tree.shrunk(s.tree, ['Work']).rating;
  ok(Math.abs(Tree.shrunk(s.tree, ['Work', 'New']).rating - parentR) < 1e-9);
});
test('leaf with many samples dominates', () => {
  const s = freshState(); const leaf = Tree.find(s.tree, ['Work', 'Coding']); leaf.rating = 1600; leaf.n = 200;
  ok(Tree.shrunk(s.tree, ['Work', 'Coding']).rating > 1580);
});
test('resolve moves user and nodes oppositely', () => {
  const s = freshState(); const t = { path: ['Work', 'Coding'], estimateMin: 30, bet: { p: 0.4, k: 40 }, timer: { spentMs: 0, since: null } };
  const d = Elo.resolve(s, t, 1, 30, NOW.getTime());
  ok(Math.abs(d - 24) < 1e-9); ok(s.user.elo > 1200); ok(Tree.find(s.tree, ['Work', 'Coding']).rating < 1200);
  eq(Tree.find(s.tree, ['Work']).n, 1); eq(s.tree.n, 1);
});
test('tighter window -> lower p; parallel load lowers p', () => {
  const s = freshState(); const end = NOW.getTime();
  const loose = Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 120 * 60000 }, end);
  const tight = Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 35 * 60000 }, end);
  ok(loose.p > tight.p, 'tight');
  const busy = Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 120 * 60000 }, end,
    [{ title: 'other', path: ['Work'], estimateMin: 120, end: end + 100 * 60000 }]);
  ok(busy.p < loose.p, 'parallel'); eq(busy.basis.competing, ['other']);
});
test('delete node moves children up and rekeys', () => {
  const s = freshState(); Tree.ensurePath(s.tree, ['Work', 'Coding', 'Bugfix']);
  Cat.learn(s, 'segfault', ['Work', 'Coding', 'Bugfix']);
  Tree.remove(s, ['Work', 'Coding']);
  ok(tagsOf(s, 'Work/Bugfix').includes('segfault'));
});
test('rename keeps tags and the old name', () => {
  const s = freshState(); Cat.learn(s, 'segfault', ['Work', 'Coding']); Tree.rename(s, ['Work', 'Coding'], 'Dev');
  eq(tagsOf(s, 'Work/Dev').sort(), ['cod', 'segfault']);
});
const renamed = (path, name) => {
  const s = freshState(); Tree.ensurePath(s.tree, ['Work', 'df posts', 'Intro']); Tree.find(s.tree, ['Work', 'df posts']).n = 4; Cat.learn(s, 'segfault', ['Work', 'df posts']);
  s.tasks = [{ path: ['Work', 'df posts', 'Intro'] }, { path: ['Work', 'df posts'] }, { path: ['Home', 'Chores'] }];
  const before = Tree.allPaths(s.tree).length; Tree.rename(s, path, name); eq(Tree.allPaths(s.tree).length, before, 'nodes'); return s;
};
test('rename: capitals and punctuation only, at every level', () => {
  let s = renamed(['Work', 'df posts'], 'DF posts'); eq(s.tasks.map((t) => t.path.join('/')), ['Work/DF posts/Intro', 'Work/DF posts', 'Home/Chores']);
  const n = Tree.find(s.tree, ['Work', 'DF posts']); eq([n.name, n.n, n.children.length], ['DF posts', 4, 1]); ok(n.tags.segfault);
  s = renamed(['Work', 'df posts'], 'df-posts'); eq(s.tasks[0].path, ['Work', 'df-posts', 'Intro']);
  s = renamed(['Work'], 'WORK'); eq(s.tasks.map((t) => t.path[0]), ['WORK', 'WORK', 'Home']); s = renamed(['Work', 'df posts', 'Intro'], 'iNTRO'); eq(s.tasks[0].path[2], 'iNTRO');
});
test('rename keeps position and refuses unusable names', () => {
  const s = renamed(['Work'], 'work'); eq(s.tree.children.map((c) => c.name), ['work', 'Home', 'Learning']);
  for (const bad of ['!!!', ' ', 'A / B', 'A > B']) { let e = null; try { Tree.rename(s, ['Home'], bad); } catch (x) { e = x; } ok(e, bad); } eq(s.tree.children[1].name, 'Home');
});
test('delete: a child with the same name survives', () => {
  const s = freshState(); ['Work/Work/Sub', 'Work/Other', 'Other/Deep'].forEach((p) => Tree.ensurePath(s.tree, p.split('/'))); Tree.find(s.tree, ['Work', 'Work']).n = 3;
  s.tasks = ['Work', 'Work/Work', 'Work/Work/Sub', 'Work/Other'].map((p) => ({ path: p.split('/') })); Tree.remove(s, ['Work']);
  eq(s.tasks.map((t) => t.path.join('/')), ['', 'Work', 'Work/Sub', 'Other']); eq(Tree.find(s.tree, ['Work']).n, 3); ok(Tree.find(s.tree, ['Work', 'Sub'])); ok(Tree.find(s.tree, ['Other', 'Deep']));
});
test('merge uses the spelling that stays', () => {
  const s = freshState(); ['A/x', 'a b/X'].forEach((p) => Tree.ensurePath(s.tree, p.split('/'))); s.tasks = [{ path: ['A', 'x'] }];
  Tree.rename(s, ['A'], 'a B'); eq(s.tasks[0].path, ['a b', 'X']);
});
test('joining words keeps the old ones as tags', () => {
  const s = freshState(); Tree.ensurePath(s.tree, ['Side project']); Tree.rename(s, ['Side project'], 'Sideproject'); eq(tagsOf(s, 'Sideproject').length, 2);
  eq(Cat.suggest(one('plan side project tomorrow', s.tree), s, NOW)[0].path[0], 'Sideproject'); eq(tagsOf(renamed(['Work'], 'WORK'), 'WORK').includes('work'), false);
});
test('clash: only another category counts', () => {
  const s = freshState(); eq(Tree.clash(s, ['Work', 'Coding'], ['Work', 'CODING']), null); eq(Tree.clash(s, ['Work', 'Coding'], ['Work', 'comms']).name, 'Comms'); eq(Tree.clash(s, ['Work', 'Coding'], ['Work', 'New']), null);
  eq(Tree.clash(s, ['Work'], ['Work', 'Work']), null);
});
test('moving inside itself is still refused', () => { const s = freshState(); let e = null; try { Tree.relocate(s, ['Work'], ['Work', 'Coding', 'Work']); } catch (x) { e = x; } ok(e); });
test('typed tag spelling wins, learned one does not', () => {
  const s = freshState(); const label = () => Tree.find(s.tree, ['Work']).tags.dc.label;
  Cat.addTags(s, ['Work'], ['dc']); Cat.addTags(s, ['Work'], ['DC']); eq(label(), 'DC'); eq(tagsOf(s, 'Work'), ['dc']);
});
test('capital keeps iOS', () => { eq(['iOS fix', 'macOS', 'write', ' a b'].map(Phrase.capital), ['iOS fix', 'macOS', 'Write', 'A b']); eq(one('iOS fix tomorrow').title, 'iOS fix'); });
test('example sentences read as intended', () => {
  const a = parse('Finish one thing today and start another in 25 minutes').drafts; eq(a.map((d) => d.title), ['Finish one thing', 'Start another']); eq(dl(a[1]), NOW.getTime() + 25 * 60000);
  const b = one('Finish a task by Friday'); eq(b.title, 'Finish a task'); eq(dl(b), at(plus(3), 23, 59));
  const c = one('Do something tomorrow 5pm ~2h #work'); eq([c.title, c.estimateMin, c.explicit.path], ['Do something', 120, ['Work']]); eq(dl(c), at(plus(1), 17, 0));
});
test('merging DC into Studies makes DC a Studies word', () => {
  const s = freshState(); Tree.ensurePath(s.tree, ['DC', 'Notes']); Tree.ensurePath(s.tree, ['Studies']);
  Tree.relocate(s, ['DC'], ['Studies']); eq(tagsOf(s, 'Studies'), ['dc']); ok(Tree.find(s.tree, ['Studies', 'Notes']));
});
test('an estimate is optional', () => {
  const s = freshState(); const r = Analyze.analyzeLocal('write a paragraph in 25 minutes', s, { now: NOW });
  const e = Analyze.finalize(r.drafts[0], { path: ['Learning', 'Study'] }, s, NOW);
  eq(e.estMode, 'none'); eq(e.estimateMin, null); ok(e.ready);
  eq(Elo.computeBet(s, e, NOW.getTime()).basis.adj, 0);
});

// ---------- stakes ----------
const M = 60000, H = 60 * M, t0 = NOW.getTime();
const near = (a, b, d) => ok(Math.abs(a - b) <= (d || 1e-6), `expected ${b}, got ${a}`);
const bet = (s, title, end, est, more) => Tasks.create(s, Object.assign({ title, path: ['Work', 'Coding'], estimateMin: est || null, deadline: end,
  bet: Elo.computeBet(s, { title, path: ['Work', 'Coding'], estimateMin: est || null, end }, t0, []) }, more), t0);

test('ignoring a warning is expensive', () => {
  const s = freshState(); const t = bet(s, 'Rewrite everything', t0 + 30 * M, 300);
  ok(t.bet.p < 0.1); near(t.bet.lose, 80 * (1 - t.bet.p)); ok(t.bet.lose > 70);
  near(Elo.resolve(s, t, 0, null, t0), -t.bet.lose); near(s.user.elo, 1200 - t.bet.lose);
  ok(s.user.skill > 1190, 'odds rating uses plain Elo');
});
test('a safe bet loses as in plain Elo, below 50% never pays on average', () => {
  for (let p = 0.02; p < 1; p += 0.02) {
    const avg = p * (1 - p) - (1 - p) * Elo.lossOf({ k: 1, p });
    if (p >= 0.5) near(avg, 0); else ok(avg < 0);
  }
});
test('stakes start high and settle', () => {
  const k = (games) => Math.round(Elo.kFor({ user: { games } })); eq([0, 5, 20, 200].map(k), [80, 57, 31, 24]);
});
test('accurate tracked estimate pays 25% more, self-reported does not', () => {
  const run = (ms) => { const s = freshState(); const t = bet(s, 'x', t0 + 5 * H, 60); t.timer.spentMs = ms; return Elo.resolve(s, t, 1, 60, t0) / t.bet.win; };
  near(run(60 * M), 1.25); near(run(46 * M), 1.25); near(run(30 * M), 1); near(run(0), 1);
});
test('rating never drops below 100', () => {
  const s = freshState(); s.user.elo = 120; const t = bet(s, 'x', t0 + 30 * M, 300);
  near(Elo.resolve(s, t, 0, null, t0), -20); eq(s.user.elo, 100);
});
test('odds stay honest for someone who really wins half', () => {
  const s = freshState(); let x = 7, sum = 0; const N = 600; const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const p = Elo.prob(s.user.skill, 1200); if (i >= 100) sum += p;
    Elo.resolve(s, { path: [], bet: { p, k: Elo.kFor(s) } }, rnd() < 0.5 ? 1 : 0, null, t0);
  }
  near(sum / (N - 100), 0.5, 0.05); ok(s.user.elo < s.user.skill);
});

// ---------- time and sessions ----------
test('usual time replaces a missing estimate', () => {
  const s = freshState(); Tree.find(s.tree, ['Work', 'Coding']).durs = [60, 60, 60];
  const b = Elo.computeBet(s, { path: ['Work', 'Coding'], estimateMin: null, end: t0 + H }, t0); eq(b.basis.need, 60); near(b.basis.adj, 200);
});
test('a chosen session starts with the bet, not before', () => {
  const s = freshState(); const d = Analyze.analyzeLocal('write the report', s, { now: NOW }).drafts[0], o = { path: ['Work'], sessionMin: 60 };
  eq(Analyze.finalize(d, o, s, NOW).end, t0 + H); eq(s.sessions.length, 0);
  eq(Analyze.finalize(d, o, s, new Date(t0 + 4 * M)).end, t0 + 64 * M);
});
test('"in 1h" is counted from the bet; a passed deadline is not ready', () => {
  const s = freshState(); const d = Analyze.analyzeLocal('write the report', s, { now: NOW }).drafts[0], later = new Date(t0 + 4 * M);
  eq(Analyze.finalize(d, { path: ['Work'], deadline: { in: 60 } }, s, later).end, t0 + 64 * M);
  const e = Analyze.finalize(d, { path: ['Work'], deadline: t0 }, s, later); ok(!e.ready); eq(e.missing, ['future']);
});
test('typed deadlines', () => {
  const s = freshState(); eq(Analyze.parseWhen('fri 5pm', s, NOW), at(plus(3), 17, 0)); eq(Analyze.parseWhen('in 2 hours', s, NOW), t0 + 2 * H);
  eq(Analyze.parseWhen('by tomorrow', s, NOW), at(plus(1), 23, 59)); eq(Analyze.parseWhen('whenever', s, NOW), null);
});
test('time is up: wait for an answer, lose after a day', () => {
  const s = freshState(); const t = bet(s, 'x', t0 + H); t.timer.since = t0;
  let r = Session.tick(s, t0 + 2 * H); eq([r.due.length, r.lost.length, t.status], [1, 0, 'open']); eq(t.timer.spentMs, H); ok(Tasks.isDue(s, t, t0 + 2 * H));
  r = Session.tick(s, t0 + 3 * H); eq([r.due.length, r.changed], [0, false]);
  r = Session.tick(s, t0 + 25 * H); eq([r.lost.length, t.status, t.reason], [1, 'lost', 'expired']);
});
test('ending a session early asks about its bets', () => {
  const s = freshState(); const x = Session.start(s, 60, t0); eq(x.source, 'manual'); const t = bet(s, 'x', null, null, { sessionId: x.id });
  Session.stop(s, t0 + M); eq(Session.tick(s, t0 + M).due.length, 1); eq(t.status, 'open');
});

// ---------- extend and repeat ----------
test('extending costs half the loss and sets new odds', () => {
  const s = freshState(); const t = bet(s, 'x', t0 + H, 60), lose = t.bet.lose, p = t.bet.p;
  const paid = Tasks.extend(s, t, 0.5, t0 + 5 * H, t0 + 30 * M); near(paid, lose / 2); near(s.user.elo, 1200 - lose / 2);
  ok(t.bet.p > p); eq(t.status, 'open'); eq(t.deadline, t0 + 5 * H); near(Tree.find(s.tree, ['Work', 'Coding']).n, 0);
  const d = Elo.resolve(s, t, 1, null, t0 + H); near(t.eloDelta, d - paid);
});
test('extending needs a later deadline and time left', () => {
  const s = freshState(); const t = bet(s, 'x', t0 + H); let n = 0;
  try { Tasks.extend(s, t, 0, t0 + H, t0); } catch (e) { n++; } try { Tasks.extend(s, t, 0, t0 + 5 * H, t0 + 2 * H); } catch (e) { n++; } eq(n, 2); eq(s.user.elo, 1200);
});
test('new attempt: progress helps, standing still hurts', () => {
  const go = (prog) => { const s = freshState(); const t = bet(s, 'x', t0 + H, 60); t.timer.spentMs = 40 * M; Elo.resolve(s, t, 0, 40, t0 + H);
    const base = Elo.computeBet(s, { path: t.path, estimateMin: 60, end: t0 + 2 * H }, t0 + H).p; return { s, t, base, n: Tasks.retry(s, t, prog, t0 + 2 * H, t0 + H) }; };
  const none = go(0), half = go(0.5), most = go(0.75);
  ok(none.n.bet.p < none.base, 'stuck'); ok(half.n.bet.p > half.base); ok(most.n.bet.p > half.n.bet.p); ok(most.n.bet.win < none.n.bet.win);
  eq(half.n.prevId, half.t.id); near(half.n.carriedMin, 40); near(Elo.total(half.n, t0 + H), 40); eq(Tasks.attempts(half.s, half.t).length, 2);
  let threw = false; try { Tasks.retry(half.s, half.t, 0, t0 + 3 * H, t0 + H); } catch (e) { threw = true; } ok(threw, 'one successor');
});

// ---------- steps ----------
test('steps share an extra half stake, the parent keeps its own', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 10 * H, 120), k = t.bet.k;
  const st = Tasks.split(s, t, Analyze.parseSteps('- outline ~30m\n2. draft in 2 hours\n\nedit', s, NOW), t0);
  eq(st.map((x) => x.title), ['Outline', 'Draft', 'Edit']); eq(st.map((x) => x.path.join('/')), Array(3).fill('Work/Coding')); near(t.bet.k, k);
  near(st.reduce((a, x) => a + x.bet.k, 0), k / 2); eq(st[1].deadline, t0 + 2 * H); eq(st[2].deadline, t.deadline); eq(st[0].estimateMin, 30);
  Elo.resolve(s, st[0], 1, null, t0); eq(Tasks.progress(s, t), { done: 1, total: 3, open: 2 }); near(s.user.games, 1 / 6);
  Tasks.split(s, t, [{ title: 'Publish' }], t0); near(Tasks.steps(s, t.id).reduce((a, x) => a + x.bet.weight, 0), 0.5);
});
test('steps can be split again and cannot outlast the parent', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 5 * H);
  const [a] = Tasks.split(s, t, [{ title: 'A', end: t0 + 50 * H }], t0); eq(a.deadline, t0 + 5 * H);
  const subs = Tasks.split(s, a, [{ title: 'A1' }, { title: 'A2' }], t0); near(subs[0].bet.weight, 0.125); eq(Tasks.kin(s, a.id).size, 4);
});
test('a parent is not counted twice as competing work', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 3 * H, 60);
  const load = () => Elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: t0 + 5 * H }, t0, Tasks.others(s, t0)).basis.load;
  const before = load(); const st = Tasks.split(s, t, [{ title: 'A', estimateMin: 30 }, { title: 'B', estimateMin: 30 }], t0);
  near(load(), before); ok(!st[0].bet.basis.competing.includes('Post')); eq(st[0].bet.basis.competing, ['B']);
});
test('steps of a lost bet carry the whole stake and follow a new attempt', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + H); Elo.resolve(s, t, 0, null, t0 + H);
  const st = Tasks.split(s, t, [{ title: 'A' }, { title: 'B' }], t0 + H, t0 + 4 * H); near(st[0].bet.weight, 0.5); eq(st[0].deadline, t0 + 4 * H);
  const n = Tasks.retry(s, t, 0.25, t0 + 5 * H, t0 + H); eq(Tasks.steps(s, n.id).length, 2); eq(Tasks.steps(s, t.id).length, 0);
});
const fails = (fn) => { try { fn(); } catch (e) { return e.message; } return null; };
const rowsOf = (list) => list.map((x) => ({ id: x.id, title: x.title, estimateMin: x.estimateMin }));
test('steps cannot take longer than the task', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 50 * H, 60);
  ok(fails(() => Tasks.split(s, t, [{ title: 'A', estimateMin: 40 }, { title: 'B', estimateMin: 21 }], t0))); eq(s.tasks.length, 1);
  const [a] = Tasks.split(s, t, [{ title: 'A', estimateMin: 40 }], t0); Elo.resolve(s, a, 1, null, t0);
  ok(fails(() => Tasks.split(s, t, [{ title: 'B', estimateMin: 21 }], t0)), 'finished steps count'); eq(Tasks.split(s, t, [{ title: 'B', estimateMin: 20 }], t0).length, 1);
  const u = bet(s, 'No estimate', t0 + 2 * H); ok(fails(() => Tasks.split(s, u, [{ title: 'A', estimateMin: 121 }], t0))); eq(Tasks.split(s, u, [{ title: 'A', estimateMin: 120 }], t0).length, 1);
});
test('time limit does not block a rename when time has run short', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 3 * H); const st = Tasks.split(s, t, [{ title: 'A', estimateMin: 150 }], t0);
  const rows = rowsOf(st); rows[0].title = 'Outline'; Tasks.editSteps(s, t, rows, t0 + 2 * H); eq(st[0].title, 'Outline');
});
test('step time: new odds while fresh, fixed after the timer or 5 minutes', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 4 * H, 240); const [a] = Tasks.split(s, t, [{ title: 'A', estimateMin: 30 }], t0), p = a.bet.p;
  const to = (m, now) => Tasks.editSteps(s, t, [{ id: a.id, title: 'A', estimateMin: m }], now);
  to(200, t0 + M); eq(a.estimateMin, 200); ok(a.bet.p < p);
  ok(fails(() => to(100, t0 + 5 * M))); a.timer.spentMs = 1000; ok(fails(() => to(100, t0 + 2 * M))); eq(a.estimateMin, 200);
});
test('a step cannot shrink below its own steps', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 9 * H, 240); const [a] = Tasks.split(s, t, [{ title: 'A', estimateMin: 60 }], t0); Tasks.split(s, a, [{ title: 'A1', estimateMin: 50 }], t0);
  ok(fails(() => Tasks.editSteps(s, t, [{ id: a.id, title: 'A', estimateMin: 40 }], t0)));
});
test('removing a step: free while fresh, then it is a loss', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 9 * H); const [a, b, c] = Tasks.split(s, t, [{ title: 'A' }, { title: 'B' }, { title: 'C' }], t0);
  eq(Tasks.editSteps(s, t, rowsOf([b, c]), t0 + M).cost, 0); eq(a.status, 'cancelled'); eq(s.user.elo, 1200); near(b.bet.weight, 0.25); near(b.bet.k, t.bet.k / 4);
  const cost = Tasks.removalCost(s, [b], t0 + H), r = Tasks.editSteps(s, t, rowsOf([c]), t0 + H); near(r.cost, cost); eq(b.status, 'lost'); near(s.user.elo, 1200 - cost); near(c.bet.weight, 0.25);
});
test('a refused edit changes nothing', () => {
  const s = freshState(); const t = bet(s, 'Post', t0 + 9 * H); const st = Tasks.split(s, t, [{ title: 'A' }, { title: 'B' }], t0), before = JSON.stringify(s.tasks);
  ok(fails(() => Tasks.editSteps(s, t, [{ id: st[0].id, title: ' ' }, { title: 'New' }], t0 + H))); eq(JSON.stringify(s.tasks), before); eq(s.user.elo, 1200);
});
test('upgrade from v2 keeps the stakes of open bets', () => {
  const s = freshState(); s.version = 2; delete s.user.skill; s.user.elo = 1150;
  s.tasks = [{ id: 'a', title: 'x', path: ['Work'], estimateMin: 30, deadline: t0 + H, sessionId: null, createdAt: t0, status: 'open', timer: { spentMs: 0, since: null }, bet: { p: 0.2, k: 40, rTask: 1, rUser: 1, basis: {} } }];
  const u = Store.importJSON(JSON.stringify(s)); eq([u.version, u.user.elo, u.user.skill], [3, 1150, 1150]); near(Elo.lossOf(u.tasks[0].bet), 8);
  near(Elo.resolve(u, u.tasks[0], 0, null, t0), -8);
});

results.push(...Hierarchy.run(Hierarchy.dev), ...Hierarchy.run(Hierarchy.heldout));

// ---------- release ----------
/** Every file the app loads, found by following the imports from the entry point. */
async function appFiles() {
  const found = new Set(), queue = ['js/version.js', 'js/main.js'];
  while (queue.length) {
    const file = queue.pop();
    if (found.has(file)) continue;
    found.add(file);
    const source = await (await fetch(file)).text(), base = new URL(file, 'http://x/');
    for (const [, path] of source.matchAll(/^(?:import|export)\b[^;]*?from '(\.[^']+)';/gm)) queue.push(new URL(path, base).pathname.slice(1));
  }
  return [...found].sort();
}

const textOf = async (file) => (await fetch(file)).text();
const files = await appFiles(), sw = await textOf('sw.js'), page = await textOf('index.html');
test('sw.js lists every script, or the app breaks offline', () => {
  const shell = [...sw.matchAll(/'(js\/[^']+)'/g)].map((m) => m[1]).filter((f, i, all) => all.indexOf(f) === i).sort();
  ok(files.length > 20, 'imports were not followed'); eq(shell, files);
});
test('index.html preloads every module, or launches get slower', () => {
  const links = [...page.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]).sort();
  eq(links, files.filter((f) => f !== 'js/version.js'));
});
