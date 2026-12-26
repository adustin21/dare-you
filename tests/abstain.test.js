/* Abstain bets: "I won't do X until...", checked in segments. */
import { expect, test } from 'vitest';
import * as Abstain from '../src/logic/abstain.js';
import * as Analyze from '../src/logic/analyze.js';
import * as Dates from '../src/logic/dates.js';
import * as Model from '../src/logic/model.js';
import * as Parser from '../src/logic/parser.js';
import * as Stakes from '../src/logic/stakes.js';

const H = 3600000;
const NOW = new Date(2026, 11, 22, 10, 0); // Tuesday
const T0 = NOW.getTime();
const at = (days, h, m) => Dates.at(Dates.addDays(NOW, days), h, m).getTime();
const read = (text, opts) => Parser.parseMany(text, NOW, Model.fresh().tree, opts || {}).drafts[0];
const place = (s, hours, title = "Don't smoke", now = T0) =>
  Abstain.create(s, { title, habit: Abstain.habit('smoke'), start: now, end: now + hours * H }, now);

// ---------- reading ----------
test.each([
  ["I won't smoke until 9pm", "Don't smoke", at(0, 21, 0)],
  ['I won’t smoke until 9pm', "Don't smoke", at(0, 21, 0)],
  ['I will not smoke today', "Don't smoke", at(0, 23, 59)],
  ["I'm not going to open Instagram for 2 hours", "Don't open Instagram", T0 + 2 * H],
  ['no sugar for 3 days', 'No sugar', T0 + 72 * H],
  ['no phone for a week', 'No phone', T0 + 168 * H],
  ['avoid coffee tonight', 'Avoid coffee', at(0, 23, 59)],
  ['stop smoking until friday', 'Stop smoking', at(3, 23, 59)],
  ['stay off Reddit until 18:00', 'Stay off Reddit', at(0, 18, 0)],
  ['without sweets today', 'No sweets', at(0, 23, 59)],
  ["don't check email for 45 min", "Don't check email", T0 + 0.75 * H],
])('%s', (text, title, end) => {
  const d = read(text);
  expect(d.abstain).toBeTruthy();
  expect(d.title).toBe(title);
  expect(d.deadline.getTime()).toBe(end);
});

test('a later day on its own is the whole day, "until" a day starts now', () => {
  expect(read("I won't smoke tomorrow").abstain.from.getTime()).toBe(at(1, 0, 0));
  expect(read("I won't smoke until tomorrow").abstain.from).toBe(null);
});

// a start: "after", "from"
const finalize = (text, now = NOW, choices = {}) => {
  const s = Model.fresh();
  return Analyze.finalize(Analyze.analyzeLocal(text, s, { now }).drafts[0], choices, s, now);
};
const clockAt = (h, m = 0) => Dates.at(NOW, h, m);

test.each([
  // no end given: it depends on the part of the day
  ["I won't smoke after 11:00", at(0, 11, 0), at(0, 18, 0)],
  ['no coffee after 2pm tomorrow', at(1, 14, 0), at(1, 18, 0)],
  ['no coffee tomorrow after 2pm', at(1, 14, 0), at(1, 18, 0)],
  ['no coffee after 14:59', at(0, 14, 59), at(0, 18, 0)],
  ['no coffee after 3pm', at(0, 15, 0), at(0, 23, 59)],
  ['no coffee from 18:59', at(0, 18, 59), at(0, 23, 59)],
  ['no coffee after 7pm', at(0, 19, 0), at(1, 6, 0)],
  ["I won't eat after 9pm", at(0, 21, 0), at(1, 6, 0)],
  ['no food starting at 9pm', at(0, 21, 0), at(1, 6, 0)],
  ['no phone tonight after 10pm', at(0, 22, 0), at(1, 6, 0)],
  ['no phone after 30 min', T0 + 0.5 * H, at(0, 18, 0)],
  // with an end
  ['no phone after 10pm until 7am', at(0, 22, 0), at(1, 7, 0)],
  ['no phone until 7am after 10pm', at(0, 22, 0), at(1, 7, 0)],
  ['no phone from 13:00 to 17:00', at(0, 13, 0), at(0, 17, 0)],
  ['no phone after 9pm for 2 hours', at(0, 21, 0), at(0, 23, 0)],
  ['no sugar after 9pm until friday', at(0, 21, 0), at(3, 23, 59)],
  ['no sugar from friday for 3 days', at(3, 0, 0), at(6, 0, 0)],
  ['no games from monday to friday', at(6, 0, 0), at(10, 23, 59)],
  ['no phone from tomorrow until friday', at(1, 0, 0), at(3, 23, 59)],
  // over for today: the next one
  ['no phone after 1am', at(1, 1, 0), at(1, 6, 0)],
  ['no coffee after 8am until 9am', at(1, 8, 0), at(1, 9, 0)],
])('%s', (text, start, end) => {
  const e = finalize(text);
  expect([new Date(e.start), new Date(e.end)]).toEqual([new Date(start), new Date(end)]);
  expect(e.ready).toBe(true);
  expect(e.title).not.toMatch(/after|from|starting|until|\bto$/i);
});

test('typed after the start: it begins now', () => {
  const e = finalize("I won't eat after 9pm", clockAt(22));
  expect([e.start, e.end]).toEqual([at(0, 22, 0), at(1, 6, 0)]);
  const late = finalize('no coffee after 2pm', clockAt(20)); // its end has passed
  expect([late.start, late.end]).toEqual([at(1, 14, 0), at(1, 18, 0)]);
});

test('a start without a clock time needs an end, and picking one keeps the start', () => {
  const e = finalize('no sweets after friday');
  expect([e.title, e.start, e.missing]).toEqual(['No sweets', at(4, 0, 0), ['period']]);
  expect(finalize('no sweets from friday').start).toBe(at(3, 0, 0));
  const picked = finalize('no sweets after friday', NOW, { deadline: { in: 180 } });
  expect([picked.start, picked.end]).toEqual([at(4, 0, 0), at(4, 3, 0)]);
  const longer = finalize("I won't eat after 9pm", NOW, { deadline: at(0, 23, 59) });
  expect([longer.start, longer.end]).toEqual([at(0, 21, 0), at(0, 23, 59)]);
});

test('"after" and "from" without a time stay in the title', () => {
  const e = finalize("I won't smoke after lunch");
  expect([e.title, e.missing]).toEqual(["Don't smoke after lunch", ['period']]);
  expect(finalize('no food from the canteen today').title).toBe('No food from the canteen');
});

test('the chip of a start turns it back into text', () => {
  const token = read("I won't eat after 9pm").tokens.find((t) => t.type === 'time');
  expect(token.text).toBe('after 9pm');
  const back = read("I won't eat after 9pm", { ignored: new Set([token.key]) });
  expect([back.title, back.deadline]).toEqual(["Don't eat after 9pm", null]);
});

test.each([
  "don't forget to call mom today",
  'stop by the shop at 5pm',
  'stop the subscription by friday',
  'finish the report without errors by friday',
  'read chapter no 3 today',
  'notes for the meeting today',
])('stays a normal task: %s', (text) => expect(read(text).abstain).toBeFalsy());

test('the chip turns it back into a normal task', () => {
  const d = read("I won't smoke today");
  const key = d.tokens.find((t) => t.type === 'abstain').key;
  const back = read("I won't smoke today", { ignored: new Set([key]) });
  expect(back.abstain).toBeFalsy();
  expect(back.tokens.some((t) => t.type === 'abstain' && t.ignored)).toBe(true);
});

test('needs a period, not a category or a session', () => {
  const s = Model.fresh();
  s.sessions.push({ id: 's', start: T0, plannedMin: 60, end: null });
  const [d] = Analyze.analyzeLocal("I won't smoke", s, { now: NOW }).drafts;
  expect(Analyze.finalize(d, {}, s, NOW).missing).toEqual(['period']);
  expect(Analyze.finalize(d, { deadline: { in: 120 } }, s, NOW).ready).toBe(true);
});

test('the same habit in other words', () => {
  expect(Abstain.habit('smoke')).toBe(Abstain.habit('Smoking'));
});

// ---------- segments and odds ----------
test.each([
  [0.5, 1],
  [2, 2],
  [6, 6],
  [24, 2],
  [72, 6],
  [168, 7],
])('%d hours have %d segments', (hours, n) => {
  const segs = Abstain.segments(T0, T0 + hours * H);
  expect(segs.length).toBe(n);
  expect(segs.at(-1).end).toBe(T0 + hours * H);
});

test('odds follow the slips of this habit', () => {
  const s = Model.fresh();
  const b = Abstain.offer(s, { habit: 'smok', start: T0, end: T0 + 2 * H });
  expect(b.p).toBeCloseTo(Math.exp(-1 / 24));
  expect(b.pAll).toBeCloseTo(Math.exp(-2 / 24));
  const a = place(s, 2);
  Abstain.slip(s, a, T0 + H / 2);
  const worse = Abstain.offer(s, { habit: a.habit, start: T0, end: T0 + 2 * H });
  expect(worse.p).toBeCloseTo(Math.exp(-2 / 24));
  expect(Abstain.offer(s, { habit: 'other', start: T0, end: T0 + 2 * H }).p).toBeCloseTo(b.p);
});

// ---------- settling ----------
test('clean segments pay more in a row, and a clean period adds a bonus', () => {
  const s = Model.fresh(),
    a = place(s, 3);
  const base = a.bet.win;
  Abstain.clean(s, a, T0 + H);
  expect(a.segs[0].delta).toBeCloseTo(base);
  Abstain.clean(s, a, T0 + 2 * H);
  expect(a.segs[1].delta).toBeCloseTo(base * 1.25);
  Abstain.clean(s, a, T0 + 3 * H);
  expect(a.status).toBe('won');
  expect(a.eloDelta).toBeCloseTo(base * (1 + 1.25 + 1.5) + a.bet.bonus);
  expect(s.user.elo).toBeCloseTo(1200 + a.eloDelta);
  expect(s.user.games).toBeCloseTo(1);
});

test('a slip costs one segment and halves the row', () => {
  const s = Model.fresh(),
    a = place(s, 6);
  for (const i of [1, 2, 3]) Abstain.clean(s, a, T0 + i * H);
  expect(a.run).toBe(3);
  const before = s.user.elo;
  Abstain.slip(s, a, T0 + 3.5 * H);
  expect(s.user.elo).toBeCloseTo(before - a.bet.lose);
  expect([a.run, a.status]).toEqual([1, 'open']);
  expect(() => Abstain.slip(s, a, T0 + 3.6 * H)).toThrow(); // this hour is already lost
});

test('several segments can be answered at once, but not before they end', () => {
  const s = Model.fresh(),
    a = place(s, 4);
  expect(() => Abstain.clean(s, a, T0 + H / 2)).toThrow();
  expect(Abstain.due(a, T0 + 3 * H).length).toBe(3);
  Abstain.clean(s, a, T0 + 3 * H, true);
  expect(a.segs.map((x) => x.status)).toEqual(['clean', 'clean', 'clean', 'open']);
});

test('a waiting segment is answered before the running one', () => {
  const s = Model.fresh(),
    a = place(s, 3);
  Abstain.slip(s, a, T0 + 1.5 * H);
  expect(a.segs.map((x) => x.status)).toEqual(['slip', 'open', 'open']);
});

test('no answer for a day is a slip, but teaches nothing about the habit', () => {
  const s = Model.fresh(),
    a = place(s, 2);
  const p = a.bet.p;
  expect(Abstain.tick(s, T0 + H).due).toEqual([a]);
  expect(Abstain.tick(s, T0 + H).changed).toBe(false);
  Abstain.tick(s, T0 + 25 * H);
  expect(a.segs.map((x) => x.reason)).toEqual(['no answer', undefined]);
  const { ended } = Abstain.tick(s, T0 + 60 * H);
  expect(ended).toEqual([a]);
  expect(a.status).toBe('lost');
  expect(Abstain.offer(s, { habit: a.habit, start: T0, end: T0 + 2 * H }).p).toBeCloseTo(p);
});

test('giving up costs one segment, cancelling is free at first', () => {
  const s = Model.fresh(),
    a = place(s, 4);
  Abstain.end(s, a, T0 + 6 * 60000);
  expect([a.status, a.segs.map((x) => x.status)]).toEqual(['lost', ['slip', 'void', 'void', 'void']]);
  expect(s.user.elo).toBeCloseTo(1200 - a.bet.lose);
  const b = place(s, 4);
  Abstain.cancel(s, b, T0 + 60000);
  expect(b.status).toBe('cancelled');
  expect(() => Abstain.cancel(s, place(s, 4), T0 + 6 * 60000)).toThrow();
});

test('a promise that takes no effort earns almost nothing', () => {
  const s = Model.fresh();
  for (let i = 0; i < 30; i++) {
    const now = T0 + i * 168 * H,
      a = place(s, 168, "Don't skydive", now);
    Abstain.clean(s, a, now + 168 * H, true);
  }
  const a = place(s, 168, "Don't skydive", T0 + 9000 * H);
  Abstain.clean(s, a, T0 + 9168 * H, true);
  expect(a.eloDelta).toBeLessThan(3); // for a whole week
});

test('the bonus for a clean period follows the odds', () => {
  expect(Stakes.cleanBonus(60, 0.92)).toBeCloseTo(9.6);
  expect(Stakes.cleanBonus(60, 0.7)).toBeCloseTo(36);
  expect(Stakes.cleanBonus(60, 0.1)).toBeCloseTo(45); // capped
  expect(Stakes.cleanBonus(60, 0.999)).toBeLessThan(0.2);
});

test('one slip loses the bonus', () => {
  const s = Model.fresh(),
    a = place(s, 2);
  Abstain.slip(s, a, T0 + 1000);
  Abstain.clean(s, a, T0 + 2 * H);
  expect(a.eloDelta).toBeCloseTo(a.bet.win - a.bet.lose);
});

test('the same habit cannot be bet on twice at the same time', () => {
  const s = Model.fresh(),
    a = place(s, 2);
  expect(() => place(s, 1)).toThrow();
  Abstain.slip(s, a, T0 + 1000);
  expect(Abstain.comeback(s, a, T0 + 2000).status).toBe('open');
  expect(place(s, 1, 'Later', T0 + 2 * H).status).toBe('open');
});

test('a comeback pays more and leaves the record of the habit alone', () => {
  const s = Model.fresh(),
    a = place(s, 2);
  Abstain.slip(s, a, T0 + 1000);
  const p = Abstain.offer(s, { habit: a.habit, start: T0, end: T0 + H }).p;
  const c = Abstain.comeback(s, a, T0 + 2000);
  expect(c.end - c.start).toBe(H / 2);
  Abstain.clean(s, c, c.end);
  expect(c.status).toBe('won');
  expect(Abstain.offer(s, { habit: a.habit, start: T0, end: T0 + H }).p).toBeCloseTo(p);
});
