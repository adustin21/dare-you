/* Logic tests. Runs in tests.html or in node (see tests.html for the runner). */
(function (DY) {
  const results = [];
  const NOW = new Date(2026, 11, 22, 10, 0); // Tue 22 Dec 2026, 10:00
  const at = (d, h, m) => DY.dates.at(d, h, m).getTime();
  const plus = (days) => DY.dates.addDays(NOW, days);

  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e.message }); }
  }
  function eq(a, b, msg) {
    const A = JSON.stringify(a), B = JSON.stringify(b);
    if (A !== B) throw new Error((msg || '') + ` expected ${B}, got ${A}`);
  }
  function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

  const freshState = () => {
    const s = DY.store.fresh();
    ['Work/Coding', 'Work/Comms', 'Home/Chores', 'Learning/Study'].forEach((p) => DY.tree.ensurePath(s.tree, p.split('/')));
    return s;
  };
  const tagsOf = (s, p) => Object.keys(DY.tree.find(s.tree, p.split('/')).tags);
  const parse = (text, tree, opts) => DY.parser.parseMany(text, NOW, tree || freshState().tree, opts || {});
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
    const s = freshState(); DY.tree.ensurePath(s.tree, ['Work', 'Review']); DY.tree.ensurePath(s.tree, ['Learning', 'Review']);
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
  test('app starts with no categories', () => { const s = DY.store.fresh(); eq(s.tree.children, []); eq(s.onboarded, false); });
  test('each level learns only its own words', () => {
    const s = freshState(); DY.cat.learn(s, FIRST, ['Studies', 'DF posts', 'Paragraph finish']);
    eq(tagsOf(s, 'Studies'), ['dc']); eq(tagsOf(s, 'Studies/DF posts').sort(), ['df', 'post']);
    ok(!tagsOf(s, 'Studies/DF posts/Paragraph finish').includes('dc'));
  });
  test('unlearn reverses learn', () => {
    const s = freshState(); const before = JSON.stringify(DY.tree.allPaths(s.tree).map((x) => x.node.tags));
    const r = DY.cat.learn(s, 'Fix zorblax in parser', ['Work', 'Coding']);
    ok(JSON.stringify(DY.tree.allPaths(s.tree).map((x) => x.node.tags)) !== before);
    DY.cat.unlearn(s, r); eq(JSON.stringify(DY.tree.allPaths(s.tree).map((x) => x.node.tags)), before);
  });
  test('a correction teaches: parser is part of Coding', () => {
    const s = freshState(); eq(DY.analyzeLocal('fix parser', s, { now: NOW }).drafts[0].catMode, 'ask');
    DY.cat.learn(s, 'Fix parser', ['Work', 'Coding']);
    const d = DY.analyzeLocal('fix parser', s, { now: NOW }).drafts[0]; eq(d.catMode, 'auto'); eq(d.path, ['Work', 'Coding']);
  });
  test('removing a tag stops the match', () => {
    const s = freshState(); DY.cat.addTags(s, ['Learning'], ['DC']);
    eq(DY.cat.suggest({ title: 'Write summary for DC' }, s, NOW)[0].path[0], 'Learning');
    DY.cat.removeTag(s, ['Learning'], 'dc'); eq(DY.cat.suggest({ title: 'Write summary for DC' }, s, NOW).unknown, 'DC');
  });
  test('typed path', () => { eq(DY.phrase.splitPath(' studies/df posts > intro '), ['Studies', 'DF posts', 'Intro']); });
  test('upgrade from v1 keeps used categories and drops untouched starters', () => {
    const n = (name, children) => ({ id: name, name, children: children || [], rating: 1200, n: 0, wins: 0, ratios: [], durs: [] });
    const v1 = { version: 1, user: { elo: 1234, games: 1, history: [] }, tree: n('All', [n('Work', [n('Coding'), n('Comms')]), n('Home', [n('Chores')]), n('Mine')]),
      vocab: { bug: { 'work/coding': 2.25 }, call: { 'work/comms': 0.25 } }, pathCounts: {}, starters: {}, sessions: [], settings: { k: 32 },
      tasks: [{ id: 'a', title: 'Fix bug', path: ['Work', 'Coding'], status: 'won' }] };
    const s = DY.store.importJSON(JSON.stringify(v1));
    eq(DY.tree.allPaths(s.tree).map((x) => x.path.join('/')), ['Work', 'Work/Coding', 'Mine']);
    eq(tagsOf(s, 'Work/Coding'), ['bug']); eq(s.user.elo, 1234); eq(s.onboarded, true); eq(s.version, 2);
  });
  test('type-ahead', () => { eq(DY.cat.matchPaths(freshState().tree, 'cod')[0], ['Work', 'Coding']); });

  // ---------- elo & tree ----------
  test('p = 0.5 at equal ratings', () => { eq(DY.elo.prob(1200, 1200), 0.5); });
  test('symmetry', () => { ok(Math.abs(DY.elo.prob(1300, 1200) + DY.elo.prob(1200, 1300) - 1) < 1e-12); });
  test('tightness adjustment', () => { eq(DY.elo.tightAdj(0.5), 0); eq(Math.round(DY.elo.tightAdj(1)), 200); eq(DY.elo.tightAdj(100), 500); eq(DY.elo.tightAdj(0.01), -200); });
  test('new leaf inherits parent rating', () => {
    const s = freshState(); const work = DY.tree.find(s.tree, ['Work']); work.rating = 1400; work.n = 10;
    DY.tree.ensurePath(s.tree, ['Work', 'New']);
    const parentR = DY.tree.shrunk(s.tree, ['Work']).rating;
    ok(Math.abs(DY.tree.shrunk(s.tree, ['Work', 'New']).rating - parentR) < 1e-9);
  });
  test('leaf with many samples dominates', () => {
    const s = freshState(); const leaf = DY.tree.find(s.tree, ['Work', 'Coding']); leaf.rating = 1600; leaf.n = 200;
    ok(DY.tree.shrunk(s.tree, ['Work', 'Coding']).rating > 1580);
  });
  test('resolve moves user and nodes oppositely', () => {
    const s = freshState(); const t = { path: ['Work', 'Coding'], estimateMin: 30, bet: { p: 0.4, k: 40 }, timer: { spentMs: 0, since: null } };
    const d = DY.elo.resolve(s, t, 1, 30, NOW.getTime());
    ok(Math.abs(d - 24) < 1e-9); ok(s.user.elo > 1200); ok(DY.tree.find(s.tree, ['Work', 'Coding']).rating < 1200);
    eq(DY.tree.find(s.tree, ['Work']).n, 1); eq(s.tree.n, 1);
  });
  test('tighter window -> lower p; parallel load lowers p', () => {
    const s = freshState(); const end = NOW.getTime();
    const loose = DY.elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 120 * 60000 }, end);
    const tight = DY.elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 35 * 60000 }, end);
    ok(loose.p > tight.p, 'tight');
    const busy = DY.elo.computeBet(s, { path: ['Work'], estimateMin: 30, end: end + 120 * 60000 }, end,
      [{ title: 'other', path: ['Work'], estimateMin: 120, end: end + 100 * 60000 }]);
    ok(busy.p < loose.p, 'parallel'); eq(busy.basis.competing, ['other']);
  });
  test('delete node moves children up and rekeys', () => {
    const s = freshState(); DY.tree.ensurePath(s.tree, ['Work', 'Coding', 'Bugfix']);
    DY.cat.learn(s, 'segfault', ['Work', 'Coding', 'Bugfix']);
    DY.tree.remove(s, ['Work', 'Coding']);
    ok(tagsOf(s, 'Work/Bugfix').includes('segfault'));
  });
  test('rename keeps tags and the old name', () => {
    const s = freshState(); DY.cat.learn(s, 'segfault', ['Work', 'Coding']); DY.tree.rename(s, ['Work', 'Coding'], 'Dev');
    eq(tagsOf(s, 'Work/Dev').sort(), ['cod', 'segfault']);
  });
  test('merging DC into Studies makes DC a Studies word', () => {
    const s = freshState(); DY.tree.ensurePath(s.tree, ['DC', 'Notes']); DY.tree.ensurePath(s.tree, ['Studies']);
    DY.tree.relocate(s, ['DC'], ['Studies']); eq(tagsOf(s, 'Studies'), ['dc']); ok(DY.tree.find(s.tree, ['Studies', 'Notes']));
  });
  test('finalize prefills estimate for short window', () => {
    const s = freshState(); const r = DY.analyzeLocal('write a paragraph in 25 minutes', s, { now: NOW });
    const e = DY.finalize(r.drafts[0], { path: ['Learning', 'Study'] }, s, NOW);
    eq(e.estMode, 'suggested'); eq(e.estimateMin, 15); ok(e.ready);
  });

  if (DY.hierarchy) results.push(...DY.hierarchy.run(DY.hierarchy.dev), ...DY.hierarchy.run(DY.hierarchy.heldout));
  DY.testResults = results;
})(window.DY);
