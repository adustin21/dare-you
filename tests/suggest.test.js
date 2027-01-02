/* Claude's bets: reading a pasted block, pricing it with the app's odds, and taking it. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as Abstain from '../src/logic/abstain.js';
import * as Parser from '../src/logic/parser.js';
import * as Sparks from '../src/logic/sparks.js';
import * as Stakes from '../src/logic/stakes.js';
import * as Suggest from '../src/logic/suggest.js';
import * as Tree from '../src/logic/tree.js';
import { player } from './player.js';

let n = 0; // different every time, for the ids, but never a surprise
beforeEach(() => vi.spyOn(Math, 'random').mockImplementation(() => 0.5 + (n++ % 1000) / 2500));
afterEach(() => vi.restoreAllMocks());

const MIN = 60000;
const T0 = new Date(2027, 0, 3, 9, 0).getTime();

const SPARK = { kind: 'spark', title: 'Open the draft', min: 5, starts: 2, why: 'Easy first step' };
const DO = {
  kind: 'do',
  title: 'Write the intro',
  category: 'Work › Writing',
  estimate: 45,
  by: '2027-01-03T12:00',
  why: 'Free until noon',
};
const HOLD = { kind: 'abstain', title: 'No social media', until: '2027-01-03T13:00' };
const block = (bets = [SPARK, DO, HOLD], version = 'bets/1') => JSON.stringify({ dareyou: version, bets });

function me() {
  const s = player();
  Tree.ensurePath(s.tree, ['Work', 'Writing']);
  Tree.ensurePath(s.tree, ['Home', 'Cleaning']);
  return s;
}

test('reads a block inside a message, with a code fence and words around it', () => {
  const { bets } = Suggest.parse('Here are today’s bets:\n```json\n' + block() + '\n```\nGood luck!');
  expect(bets.map((b) => b.kind)).toEqual(['spark', 'do', 'abstain']);
  expect(bets[0]).toMatchObject({ min: 5, starts: 1, why: 'Easy first step' });
  expect(bets[1].end.at).toBe(new Date(2027, 0, 3, 12, 0).getTime()); // local time
  expect(Suggest.parse(block([SPARK, { ...DO, by: undefined, in: 90 }])).bets[1].end).toEqual({ in: 90 });
});

test('refuses what it cannot read, and says why', () => {
  const no = (text) => expect(() => Suggest.parse(text));
  no('hello').toThrow("isn't a block");
  no(JSON.stringify({ dareyou: 'categories/1' })).toThrow("isn't a block");
  no(block(undefined, 'bets/2')).toThrow('version 2');
  no(block([DO, SPARK])).toThrow('first bet must be a spark');
  no(block([SPARK, { ...SPARK, starts: undefined }])).toThrow('one spark');
  no(block([{ ...SPARK, min: 90 }])).toThrow('Bet 1: "min"');
  no(block([SPARK, { ...DO, by: 'noon' }])).toThrow('Bet 2: "by"');
  no(block([SPARK, { ...DO, by: undefined }])).toThrow('Bet 2: needs "by" or "in"');
  no(block([{ ...SPARK, starts: 2 }, HOLD])).toThrow('do bet');
  no(block([SPARK, { ...DO, kind: 'maybe' }])).toThrow('kind');
  no(block([SPARK, ...Array(8).fill(DO)])).toThrow('8 is the most');
});

test('a category I have is used; one I do not falls back to my own pick or becomes new', () => {
  const s = me(),
    place = (category, title = DO.title) => Suggest.placeOf(s, { title, category }, T0);
  expect(place('work / writing')).toEqual({ path: ['Work', 'Writing'], how: 'known' });
  expect(place('Writing')).toEqual({ path: ['Work', 'Writing'], how: 'known' });
  const other = place('Chores › Kitchen', 'Clean the kitchen');
  expect(['guessed', 'new']).toContain(other.how);
  expect(Suggest.placeOf(player(), { title: 'Something', category: 'Chores' }, T0)).toEqual({
    path: ['Chores'],
    how: 'new',
  });
});

test('every bet gets my odds, a stake range and what a win returns', () => {
  const s = me(),
    { bets } = Suggest.parse(block());
  const rows = Suggest.offers(s, bets, [], T0);
  for (const r of rows) {
    expect(r.problem).toBe('');
    expect(r.take).toBe(true);
    expect(r.range.min).toBeLessThanOrEqual(r.bet.size);
    expect(r.bet.size).toBeLessThanOrEqual(r.range.max);
    expect(r.times).toBeGreaterThan(1);
    expect(r.p).toBeGreaterThan(0);
  }
  expect(rows[0].p).toBeCloseTo(Sparks.offer(s, 5).p);
  // a chosen stake is kept within the limits
  const big = Suggest.offers(s, bets, [{}, { stake: 1e9 }], T0)[1];
  expect(big.bet.size).toBe(big.range.max);
});

test('bets you take lock coins for the ones below; skipped ones do not', () => {
  const s = me(),
    { bets } = Suggest.parse(block());
  const all = Suggest.offers(s, bets, [], T0);
  const alone = Suggest.offers(s, bets, [{ take: false }, { take: false }], T0);
  expect(alone[0].take).toBe(false);
  expect(alone[2].range.max).toBeGreaterThanOrEqual(all[2].range.max);
});

test('a bet whose time has passed, a second spark and a full list are refused', () => {
  const s = me(),
    { bets } = Suggest.parse(block());
  const late = Suggest.offers(s, bets, [], new Date(2027, 0, 3, 12, 30).getTime());
  expect(late[1]).toMatchObject({ take: false, problem: 'Its time has passed.' });
  Sparks.create(s, { title: 'Something else', windowMin: 10 }, T0);
  expect(Suggest.offers(s, bets, [], T0)[0].problem).toBe('Finish the spark you have first.');
  const many = Suggest.parse(
    block([
      SPARK,
      ...Array(6)
        .fill(0)
        .map((_, i) => ({ ...DO, title: 'Task ' + i })),
    ]),
  );
  const rows = Suggest.offers(me(), many.bets, [], T0);
  expect(rows.every((r) => r.take && !r.problem)).toBe(true); // no limit on open bets
});

test('taking the bets places them as Claude’s, the spark first and pointing at its bet', () => {
  const s = me(),
    { bets } = Suggest.parse(block());
  const shown = Suggest.offers(s, bets, [{}, { stake: 40 }], T0);
  const { placed, skipped } = Suggest.place(s, bets, [{}, { stake: 40 }], T0);
  expect(skipped).toEqual([]);
  expect(placed.map((x) => x.kind)).toEqual(['spark', 'do', 'abstain']);
  const [spark, task, hold] = [s.sparks[0], s.tasks[0], s.abstains[0]];
  for (const x of [spark, task, hold]) expect(x.source).toBe('claude');
  expect(spark.taskId).toBe(task.id);
  expect(spark.createdAt).toBe(T0); // the countdown runs from taking it
  expect(task).toMatchObject({ path: ['Work', 'Writing'], estimateMin: 45, why: 'Free until noon' });
  expect(task.bet.stake).toBe(40);
  expect(task.bet.p).toBeCloseTo(shown[1].bet.p);
  expect(hold.end).toBe(new Date(2027, 0, 3, 13, 0).getTime());
  expect(Stakes.balance(s)).toBe(1200 - spark.bet.stake - 40 - hold.bet.stake);
  expect(s.suggestions).toEqual([{ at: T0, offered: 3, taken: 3 }]);
});

test('a pasted "I won\u2019t" bet is the same habit as a typed one', () => {
  const typed = Parser.parseMany("I won't open social media until 1pm", new Date(T0), null, {}).drafts[0];
  const s = me(),
    { bets } = Suggest.parse(block([SPARK, DO, { ...HOLD, title: "Don't open social media" }]));
  Suggest.place(s, bets, [], T0);
  expect(s.abstains[0].habit).toBe(typed.abstain.habit);
  expect(Parser.habitOf('No social media')).toBe(Parser.habitOf('social media'));
  // so a typed bet on it now overlaps the pasted one
  const spec = { habit: typed.abstain.habit, start: T0, end: T0 + 60 * MIN };
  expect(Abstain.clash(s, spec)).toBeTruthy();
});

test('only the bets you keep are taken, and a category you pick wins', () => {
  const s = me(),
    { bets } = Suggest.parse(block());
  const { placed } = Suggest.place(s, bets, [{ take: false }, { path: ['Home', 'Cleaning'] }, { take: false }], T0);
  expect(placed.map((x) => x.kind)).toEqual(['do']);
  expect(s.sparks).toEqual([]);
  expect(s.tasks[0].path).toEqual(['Home', 'Cleaning']);
});

test('a new category named in the block is made when the bet is taken', () => {
  const s = player(),
    { bets } = Suggest.parse(block([SPARK, { ...DO, category: 'Studies › Thesis' }]));
  Suggest.place(s, bets, [], T0);
  expect(Tree.find(s.tree, ['Studies', 'Thesis'])).not.toBeNull();
});

test('the categories export lists every path for Claude', () => {
  const out = JSON.parse(Suggest.exportCategories(me()));
  expect(out.dareyou).toBe('categories/1');
  expect(out.categories.map((c) => c.path)).toEqual(['Work', 'Work › Writing', 'Home', 'Home › Cleaning']);
  expect(out.categories[0]).toMatchObject({ bets: 0, won: null });
});

test('the record compares Claude’s bets with mine', () => {
  const s = me(),
    { bets } = Suggest.parse(block());
  Suggest.place(s, bets, [{}, {}, { take: false }], T0);
  Sparks.start(s, s.sparks[0], T0 + MIN);
  const { claude, yours } = Suggest.record(s);
  expect(claude).toEqual({ taken: 2, settled: 1, won: 1, offered: 3 });
  expect(yours).toEqual({ taken: 0, settled: 0, won: 0 });
});
