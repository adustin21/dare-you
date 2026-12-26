/* Coins: stakes, payouts, debt, metals, and the star cards they buy. */
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as Abstain from '../src/logic/abstain.js';
import * as Cards from '../src/logic/cards.js';
import * as Elo from '../src/logic/elo.js';
import { unseal } from '../src/logic/seal.js';
import * as Sparks from '../src/logic/sparks.js';
import * as Stakes from '../src/logic/stakes.js';
import * as Tasks from '../src/logic/tasks.js';
import { player } from './player.js';

const H = 3600000;
const T0 = new Date(2026, 11, 22, 10, 0).getTime();
let n = 0; // different every time, for the ids, but never a surprise
beforeEach(() => vi.spyOn(Math, 'random').mockImplementation(() => 0.5 + (n++ % 1000) / 2500));
afterEach(() => vi.restoreAllMocks());

const rich = (coins, more) => {
  const s = player();
  Object.assign(s.user, { coins, best: Math.max(coins, 1200) }, more);
  return s;
};
/** A bet at fixed odds. */
const place = (s, { p = 0.8, stake, ...more } = {}) => {
  const range = Stakes.limits(s, p);
  const bet = { p, k: 80, weight: 1, ...Stakes.price(s, p, Stakes.pick(range, stake), range.house) };
  return Tasks.create(s, { title: 'x', path: ['Work'], deadline: T0 + H, bet, ...more }, T0);
};

// ---------- payout ----------
test.each([
  [0.95, 1.5, 45],
  [0.99, 1.5, 45],
  [0.76, 1.94, 58],
  [0.5, 2.54, 76],
  [0.3, 3, 90],
  [0.05, 3, 90],
])('at %d a win returns %d times the stake: 30 becomes %i', (p, times, back) => {
  const s = player();
  expect(Stakes.multiplier(s, p)).toBeCloseTo(times, 2);
  const b = Stakes.price(s, p, 30);
  expect(b.stake + b.win).toBe(back);
});

test('taking a bet locks coins, a win gives them back with winnings, a loss keeps them', () => {
  const s = player(),
    t = place(s);
  expect([t.bet.stake, Stakes.locked(s), Stakes.balance(s)]).toEqual([36, 36, 1164]);
  Elo.resolve(s, t, 1, null, T0);
  expect([Stakes.locked(s), Stakes.balance(s), t.delta]).toEqual([0, 1200 + t.bet.win, t.bet.win]);
  const u = place(s),
    free = Stakes.balance(s);
  Elo.resolve(s, u, 0, null, T0);
  expect([Stakes.balance(s), u.delta]).toEqual([free, -u.bet.stake]);
});

test('coins never touch the odds', () => {
  const a = player(),
    b = rich(50000, { tier: 1 });
  const load = { path: ['Work'], estimateMin: 30, end: T0 + H };
  expect(Elo.computeBet(a, load, T0).p).toBe(Elo.computeBet(b, load, T0).p);
});

// ---------- choosing ----------
test('3% is suggested, up to 5%, and up to 10% on a harder task', () => {
  const s = player();
  expect(Stakes.limits(s, 0.8)).toEqual({ min: 10, max: 60, suggested: 36, house: false });
  expect(Stakes.limits(s, 0.59).max).toBe(120);
  expect(Stakes.limits(s, 0.6).max).toBe(60);
  expect(Stakes.pick(Stakes.limits(s, 0.8), 500)).toBe(60);
  place(s);
  expect(Stakes.limits(s, 0.8).max).toBe(60); // locked coins are still yours
});

test('a stake never takes more than the coins you have, steps included', () => {
  const s = rich(1200);
  expect(Stakes.limits(s, 0.4, { pledged: 1100 }).max).toBe(100);
  expect(Stakes.limits(s, 0.4, { pledged: 1080, spread: 1.5 }).max).toBe(80);
});

test('five open bets; steps, a spark and the bet after a slip are extra', () => {
  const s = rich(5000),
    t = place(s);
  Tasks.split(s, t, [{ title: 'a' }, { title: 'b' }], T0);
  for (let i = 0; i < 3; i++) place(s);
  Sparks.create(s, { title: 'x', windowMin: 5 }, T0);
  expect(Stakes.freeSlots(s)).toBe(1);
  const a = Abstain.create(s, { title: 'No x', habit: 'x', start: T0, end: T0 + 2 * H }, T0);
  Abstain.slip(s, a, T0 + 1000);
  Abstain.comeback(s, a, T0 + 2000);
  expect(Stakes.freeSlots(s)).toBe(0);
  expect(() => Abstain.create(s, { title: 'No y', habit: 'y', start: T0, end: T0 + H }, T0)).toThrow('limit');
});

test('trying again needs a free place, continuing does not', () => {
  const s = rich(5000),
    old = place(s);
  Elo.resolve(s, old, 0, null, T0);
  const list = Array.from({ length: 5 }, () => place(s));
  expect(() => Tasks.retry(s, old, 0, T0 + 5 * H, T0)).toThrow('limit');
  expect(Tasks.retryProblem(s, list[0])).toBe('');
  Elo.resolve(s, list[0], 0, null, T0);
  expect(Tasks.retry(s, old, 0, T0 + 5 * H, T0, { stake: 40 }).bet.stake).toBe(40);
});

// ---------- debt ----------
test('the balance can go below zero with small bets, down to a tenth of the best', () => {
  const s = rich(5, { best: 300 }); // limit: -30
  for (const left of [-5, -15, -25]) {
    expect(Stakes.limits(s, 0.4)).toMatchObject({ min: 10, max: 10 });
    place(s);
    expect(Stakes.balance(s)).toBe(left);
  }
  expect(Stakes.limits(s, 0.4)).toBe(null); // something is open: finish it first
});

test('at the debt limit one bet at a time is on the house', () => {
  const s = rich(-120);
  const t = place(s);
  expect([t.bet.stake, t.bet.win]).toEqual([0, 8]);
  expect(Stakes.limits(s, 0.8)).toBe(null);
  const [step] = Tasks.split(s, t, [{ title: 'a' }], T0);
  expect(step.bet.stake).toBe(0);
  Elo.resolve(s, step, 0, null, T0);
  Elo.resolve(s, t, 0, null, T0);
  expect(s.user.coins).toBe(-120);
  const again = Tasks.retry(s, t, 0, T0 + 5 * H, T0);
  Elo.resolve(s, again, 1, null, T0);
  expect(s.user.coins).toBeGreaterThan(-120);
});

test('steps that lock more than there is are refused, a rename is not', () => {
  const s = rich(20, { best: 50 }), // limit: -5
    a = place(s),
    b = place(s);
  const [step] = Tasks.split(s, a, [{ title: 'a' }], T0); // 5 more
  expect(() => Tasks.split(s, b, [{ title: 'b' }], T0)).toThrow('Not enough coins');
  Tasks.editSteps(s, a, [{ id: step.id, title: 'new' }], T0);
  expect(step.title).toBe('new');
});

test('steps of a step that is worth nothing are worth nothing, not NaN', () => {
  const s = player(),
    t = place(s, { deadline: T0 + 9 * H });
  const [first] = Tasks.split(s, t, [{ title: 'a' }], T0);
  Elo.resolve(s, first, 1, null, T0); // used up the whole pool
  Tasks.editSteps(s, t, [{ title: 'b' }], T0);
  const late = s.tasks.find((x) => x.title === 'b');
  const [sub] = Tasks.split(s, late, [{ title: 'c' }], T0);
  expect([late.bet.stake, sub.bet.stake, sub.bet.win]).toEqual([0, 0, 0]);
  const before = s.user.coins;
  Elo.resolve(s, sub, 1, null, T0);
  expect(s.user.coins).toBe(before);
});

test('continuing keeps the bet that was offered, although the loss changes the odds', () => {
  const s = player(),
    t = place(s);
  const { bet } = Tasks.replanBet(s, t, 0, T0 + 5 * H, T0, {});
  Elo.resolve(s, t, 0, null, T0);
  expect(Tasks.replanBet(s, t, 0, T0 + 5 * H, T0, {}).bet.p).not.toBe(bet.p);
  expect(Tasks.retry(s, t, 0, T0 + 5 * H, T0, { offered: bet }).bet).toMatchObject({ p: bet.p, win: bet.win });
});

test('a rounding error does not keep you from a card', () => {
  const s = player();
  s.user.coins = 499.9999999999999;
  expect(Stakes.canBuyCard(s, Cards.packs[0])).toBe(true);
});

// ---------- a lost bet with steps ----------
const LATER = T0 + 6 * 60000; // steps can't be taken back any more
const withSteps = (n) => {
  const s = player(),
    t = place(s, { stake: 60, deadline: T0 + 9 * H });
  const list = Tasks.split(
    s,
    t,
    Array.from({ length: n }, (_, i) => ({ title: `s${i}` })),
    T0,
  );
  const lose = (...bets) => bets.forEach((x) => Elo.resolve(s, x, 0, null, LATER));
  return { s, t, list, lose };
};

test('losing everything costs the stake once, in any order', () => {
  for (const order of [(t, l) => [t, ...l], (t, l) => [...l, t]]) {
    const { s, t, list, lose } = withSteps(3);
    lose(...order(t, list));
    expect(s.user.coins).toBeCloseTo(1200 - 60);
    expect(Stakes.locked(s)).toBe(0);
  }
});

test('steps of steps are not charged twice either', () => {
  const { s, t, list, lose } = withSteps(2);
  const subs = Tasks.split(s, list[0], [{ title: 'a' }, { title: 'b' }], T0);
  lose(...subs, ...list, t);
  expect(s.user.coins).toBeCloseTo(1200 - 60);
});

test('a lost parent pays for the part that is not done', () => {
  const { s, t, list, lose } = withSteps(4);
  list.slice(0, 3).forEach((x) => Elo.resolve(s, x, 1, null, LATER));
  const before = s.user.coins;
  lose(list[3], t);
  expect(before - s.user.coins).toBeCloseTo(60 / 4);
});

test('a loss is never free, and steps added late do not make it cheaper', () => {
  const { s, t, list } = withSteps(1);
  Elo.resolve(s, list[0], 1, null, LATER);
  expect(Stakes.lossOf(s, t, LATER)).toBe(30);
  const b = withSteps(1);
  b.lose(b.list[0]);
  for (const x of Tasks.split(b.s, b.t, [{ title: 'a' }, { title: 'b' }], LATER)) Elo.resolve(b.s, x, 1, null, LATER);
  b.lose(b.t);
  expect(b.s.user.coins).toBeCloseTo(1200 - 60);
  const c = withSteps(1);
  expect(Stakes.lossOf(c.s, c.t, T0)).toBe(60); // the step could still be taken back
});

test('a new attempt pays in full: steps done before it do not count', () => {
  const { s, t, list, lose } = withSteps(2);
  Elo.resolve(s, list[0], 1, null, LATER);
  lose(list[1], t);
  const again = Tasks.retry(s, t, 0.5, T0 + 9 * H, LATER + 1);
  expect(Stakes.lossOf(s, again, LATER + 1)).toBe(again.bet.stake);
});

// ---------- habits ----------
test('the same bet on two earlier days is a habit, with smaller stakes', () => {
  const s = player(),
    day = 24 * H;
  const add = (at, more) => Tasks.create(s, { title: 'Get up', path: ['Work'], bet: place(s).bet, ...more }, at);
  add(T0 - 2 * day);
  add(T0 - 2 * day + H);
  add(T0 - day, { status: 'cancelled' });
  expect(Tasks.isHabit(s, 'get up', T0)).toBe(false);
  add(T0 - day);
  expect(Tasks.isHabit(s, 'get up', T0)).toBe(true);
  expect(Tasks.isHabit(s, 'get up', T0 + 40 * day)).toBe(false);
  expect(Stakes.limits(player(), 0.4, { habit: true })).toMatchObject({ max: 36, suggested: 18 });
});

// ---------- metals ----------
test('10,000 bronze become silver for good, with tighter multipliers', () => {
  const s = rich(9990);
  Stakes.adjust(s, 20, T0);
  expect(Stakes.tier(s)).toMatchObject({ name: 'silver', per: 10 });
  expect([Stakes.multiplier(s, 0.95), Stakes.multiplier(s, 0.3)]).toEqual([1.4, 2.8]);
  expect(Stakes.limits(s, 0.8)).toMatchObject({ min: 100, suggested: 300, max: 500 });
  Stakes.adjust(s, -5000, T0);
  expect(Stakes.tier(s).name).toBe('silver');
});

test('gold pays more for wins in a row, up to 25%', () => {
  const win = (streak) => Stakes.price(rich(200000, { tier: 2, streak }), 0.95, 10000).win;
  expect([0, 1, 5, 20].map(win)).toEqual([4000, 4200, 5000, 5000]);
  const s = player();
  for (const S of [1, 1]) Elo.resolve(s, place(s), S, null, T0);
  expect(s.user.streak).toBe(2);
  Elo.resolve(s, place(s), 0, null, T0);
  expect(s.user.streak).toBe(0);
});

// ---------- surprise ----------
test('a surprise multiplies the winnings, never the stake', () => {
  Math.random.mockReturnValue(0.1);
  const s = player(),
    t = place(s);
  Elo.resolve(s, t, 1, null, T0);
  expect([t.surprise, s.user.coins]).toEqual([2, 1200 + 2 * t.bet.win]);
  const lost = place(s),
    before = s.user.coins;
  Elo.resolve(s, lost, 0, null, T0);
  expect([lost.surprise, s.user.coins]).toEqual([1, before - lost.bet.stake]);
});

test('chances: 5% four times, 15% twice; none below 50% or when switched off', () => {
  const s = player();
  const at = (roll, p = 0.8) => {
    Math.random.mockReturnValue(roll);
    return Stakes.surprise(s, p);
  };
  expect([0, 0.049, 0.051, 0.199, 0.201, 0.99].map((x) => at(x))).toEqual([4, 4, 2, 2, 1, 1]);
  expect([at(0, 0.5), at(0, 0.49)]).toEqual([4, 1]);
  s.settings.noSurprise = true;
  expect(at(0)).toBe(1);
});

// ---------- cards ----------
const [stars] = Cards.packs;
const ids = stars.cards.map((c) => c.id);

test('with 250 coins you can bet 10 of them', () => {
  const s = player();
  s.user.coins = s.user.best = 250;
  expect(Stakes.limits(s, 0.8)).toEqual({ min: 10, max: 12, suggested: 10, house: false });
  expect(Stakes.canBuyCard(s, stars)).toBe(false);
});

test('a draw costs 500 and gives one of 20 cards, never on debt', () => {
  const s = player();
  Math.random.mockReturnValue(0);
  expect(Stakes.buyCard(s, stars).id).toBe(ids[0]);
  expect([s.user.coins, s.user.best, Cards.owned(s, stars)]).toEqual([700, 1200, 1]);
  Math.random.mockReturnValue(0.9999);
  expect(Stakes.buyCard(s, stars).id).toBe(ids[19]);
  expect(() => Stakes.buyCard(s, stars)).toThrow('Not enough');
  const locked = rich(510);
  place(locked);
  expect(Stakes.canBuyCard(locked, stars)).toBe(false);
});

test('the history counts what bets won and lost, not cards', () => {
  const s = player(),
    t = place(s),
    u = place(s);
  Elo.resolve(s, t, 1, null, T0);
  Stakes.buyCard(s, stars);
  Elo.resolve(s, u, 0, null, T0);
  expect(s.user.history.map((h) => h.net)).toEqual([0, t.delta, t.delta + u.delta]);
});

test('three spare cards trade for a random one you do not have', () => {
  const s = player();
  s.cards = { [ids[0]]: 3, [ids[1]]: 2 };
  expect(Cards.spares(s, stars)).toBe(3);
  Math.random.mockReturnValue(0);
  expect(Cards.trade(s, stars).id).toBe(ids[2]);
  expect(s.cards).toEqual({ [ids[0]]: 1, [ids[1]]: 1, [ids[2]]: 1 });
  expect(() => Cards.trade(s, stars)).toThrow('spare');
  s.cards = Object.fromEntries(ids.map((id) => [id, 2]));
  expect(Cards.canTrade(s, stars)).toBe(false); // nothing left to get
});

test('a quarter, half and all of a pack add 1%, 2% and 3% to the winnings', () => {
  const s = player();
  const have = (n) => {
    s.cards = Object.fromEntries(ids.slice(0, n).map((id) => [id, 1]));
    return Cards.perk(s);
  };
  expect([4, 5, 9, 10, 19, 20].map(have)).toEqual([0, 0.01, 0.01, 0.02, 0.02, 0.03]);
  expect(Stakes.price(s, 0.95, 1000).win).toBe(515);
  expect(Cards.nextPerk(s, stars)).toBe(null);
  have(4);
  expect(Cards.nextPerk(s, stars)).toEqual({ cards: 5, more: 0.01 });
});

test('every listed card is sealed, opens to an SVG with a name and a text, and nothing else is published', async () => {
  const all = Cards.packs.flatMap((p) => p.cards),
    files = [...all.map((c) => c.file), ...Cards.packs.map((p) => p.back)];
  expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
  expect(readdirSync('public/packs').sort()).toEqual([...new Set(files)].sort());
  for (const file of files) {
    const bytes = new Uint8Array(readFileSync(`public/packs/${file}`));
    expect(new TextDecoder().decode(bytes)).not.toContain('<svg');
    const svg = await unseal(bytes);
    expect(svg).toMatch(/^<svg[^>]*viewBox="0 0 240 336"/);
    expect(svg).toMatch(/<title>[^<]+<\/title>/);
  }
});
