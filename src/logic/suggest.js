/*
 * Bets suggested by Claude: a block of JSON pasted from the clipboard, priced here with the app's own odds, and
 * placed only when you confirm. Every bet taken this way gets source: 'claude'. Nothing changes until `place`.
 *
 * Block, version 1 (times without an offset are the phone's local time; `in` counts minutes from confirming):
 *   { "dareyou": "bets/1", "bets": [
 *     { "kind": "spark", "title": "Open the draft", "min": 5, "starts": 2, "why": "..." },
 *     { "kind": "do", "title": "Write the intro", "category": "Work › Writing", "estimate": 45,
 *       "by": "2027-01-03T12:00", "why": "..." },
 *     { "kind": "abstain", "title": "No social media", "from": "2027-01-03T09:00", "until": "2027-01-03T13:00" } ] }
 * The first bet is the one spark. starts: the position (from 1) of the do bet the spark gets going.
 * do: by or in, estimate optional. abstain: until or in, from optional.
 */
import * as Abstain from './abstain.js';
import * as Cat from './categorizer.js';
import * as Elo from './elo.js';
import { resolveCategory } from './parser.js';
import { splitPath } from './phrase.js';
import * as Sparks from './sparks.js';
import * as Stakes from './stakes.js';
import * as Tasks from './tasks.js';
import * as Tree from './tree.js';

const MIN = 60000;
export const FORMAT = 'bets';
export const VERSION = 1;
export const SOURCE = 'claude';
const MAX_BETS = 8,
  MAX_TITLE = 120,
  MAX_WHY = 200,
  MAX_MIN = 7 * 24 * 60;
const KINDS = ['spark', 'do', 'abstain'];

// ---------- reading the block ----------
/** The JSON object in pasted text: fences, words around it and curly quotes are fine. */
function jsonIn(text) {
  const s = String(text || '').replace(/[“”]/g, '"');
  const from = s.indexOf('{'),
    to = s.lastIndexOf('}');
  if (from < 0 || to < from) return null;
  try {
    return JSON.parse(s.slice(from, to + 1));
  } catch {
    return null;
  }
}

const isText = (x) => typeof x === 'string' && x.trim().length > 0;
const isMinutes = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= MAX_MIN;

/** A time as written in the block, in ms, or NaN. "2027-01-03T12:00" is local time. */
function when(x) {
  if (!isText(x) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(x.trim())) return NaN;
  return new Date(x.trim()).getTime();
}

function readTime(b, fields, err) {
  const [at, rel] = fields;
  if (b[at] != null) {
    const t = when(b[at]);
    if (Number.isNaN(t)) err(`"${at}" must be a date and time like 2027-01-03T12:00`);
    return { at: t };
  }
  if (b[rel] != null) {
    if (!isMinutes(b[rel])) err(`"${rel}" must be a number of minutes`);
    return { in: b[rel] };
  }
  err(`needs "${at}" or "${rel}"`);
}

function readBet(b, i, count) {
  const err = (msg) => {
    throw new Error(`Bet ${i + 1}: ${msg}.`);
  };
  if (!b || typeof b !== 'object') err('is not a bet');
  if (!KINDS.includes(b.kind)) err(`kind must be spark, do or abstain`);
  if (!isText(b.title)) err('has no title');
  if (b.title.trim().length > MAX_TITLE) err('the title is too long');
  if (b.why != null && typeof b.why !== 'string') err('"why" must be text');
  const out = { kind: b.kind, title: b.title.trim(), why: (b.why || '').trim().slice(0, MAX_WHY) };
  if (b.kind === 'spark') {
    if (typeof b.min !== 'number' || !Sparks.validWindow(b.min)) err(`"min" must be ${Sparks.RANGE}, in minutes`);
    out.min = b.min;
    if (b.starts != null) {
      if (!Number.isInteger(b.starts) || b.starts < 2 || b.starts > count) err('"starts" must be the number of a bet');
      out.starts = b.starts - 1;
    }
  } else if (b.kind === 'do') {
    if (b.category != null && typeof b.category !== 'string') err('"category" must be text');
    if (b.estimate != null && !isMinutes(b.estimate)) err('"estimate" must be a number of minutes');
    Object.assign(out, {
      category: (b.category || '').trim(),
      estimate: b.estimate || null,
      end: readTime(b, ['by', 'in'], err),
    });
  } else {
    let from = null;
    if (b.from != null) {
      from = when(b.from);
      if (Number.isNaN(from)) err('"from" must be a date and time like 2027-01-03T09:00');
    }
    Object.assign(out, { from, end: readTime(b, ['until', 'in'], err) });
  }
  return out;
}

/** Pasted text -> { bets }. Throws with a message for you when it isn't a block this version can read. */
export function parse(text) {
  const o = jsonIn(text);
  if (!o || typeof o.dareyou !== 'string') throw new Error("That isn't a block of Claude's bets.");
  const [format, version] = o.dareyou.split('/');
  if (format !== FORMAT) throw new Error("That isn't a block of Claude's bets.");
  if (+version !== VERSION)
    throw new Error(`This block is version ${version}, and this app reads version ${VERSION}. Update the app.`);
  if (!Array.isArray(o.bets) || !o.bets.length) throw new Error('The block has no bets.');
  if (o.bets.length > MAX_BETS) throw new Error(`The block has ${o.bets.length} bets; ${MAX_BETS} is the most.`);
  const bets = o.bets.map((b, i) => readBet(b, i, o.bets.length));
  if (bets[0].kind !== 'spark') throw new Error('The first bet must be a spark.');
  if (bets.filter((b) => b.kind === 'spark').length > 1) throw new Error('A block has one spark, the first bet.');
  const starts = bets[0].starts;
  if (starts != null && bets[starts].kind !== 'do') throw new Error('Bet 1: "starts" must point to a do bet.');
  return { bets };
}

// ---------- categories ----------
/**
 * Where a do bet goes: the category it names if you have it, else one of yours that the app picks for its title,
 * else the named one as new, else the app's new one. how: known | guessed | new | none.
 */
export function placeOf(state, b, now) {
  const segs = splitPath(b.category);
  const named = segs.length ? resolveCategory(segs, state.tree) : null;
  if (named && named.status === 'exists') return { path: named.path, how: 'known' };
  const sug = Cat.suggest({ title: b.title }, state, new Date(now))[0];
  if (sug && Tree.find(state.tree, sug.path)) return { path: sug.path, how: 'guessed' };
  if (named) return { path: named.path, how: 'new' };
  return sug ? { path: sug.path, how: 'new' } : { path: null, how: 'none' };
}

/** Your categories for Claude: one line each, with what the app knows about them. */
export function exportCategories(state) {
  const categories = Tree.allPaths(state.tree).map(({ path, node }) => {
    const sh = Tree.shrunk(state.tree, path);
    return {
      path: Tree.label(path),
      bets: node.n,
      won: node.n ? Math.round((node.wins / node.n) * 100) / 100 : null,
      usualMin: sh.medianMin == null ? null : Math.round(sh.medianMin),
    };
  });
  return JSON.stringify({ dareyou: 'categories/1', categories });
}

// ---------- pricing ----------
const endOf = (t, start) => (t.at != null ? t.at : start + t.in * MIN);

/**
 * Every bet of the block priced now. choice[i]: { take, stake, path }. Bets above that you take lock coins and
 * slots first, like drafts in the composer. Row: { b, take, bet, range, p, back, times, problem, path?, how?, start, end }.
 */
export function offers(state, bets, choice, now) {
  const open = Tasks.others(state, now);
  let slots = Stakes.freeSlots(state),
    pledged = 0;
  const rows = bets.map((b, i) => ({ b, take: (choice[i] || {}).take !== false, problem: '' }));
  // times and places first: the do bets compete for the same hours
  rows.forEach((r, i) => {
    const { b } = r;
    if (b.kind === 'do') {
      const chosen = (choice[i] || {}).path;
      Object.assign(r, chosen ? { path: chosen, how: 'chosen' } : placeOf(state, b, now));
      r.end = endOf(b.end, now);
    }
    if (b.kind === 'abstain') {
      r.start = Math.max(now, b.from || 0);
      r.end = endOf(b.end, r.start);
    }
  });
  const load = (r) => ({ title: r.b.title, path: r.path || [], estimateMin: r.b.estimate, end: r.end });
  rows.forEach((r, i) => {
    const { b } = r,
      stake = (choice[i] || {}).stake;
    const refuse = (why) => {
      r.problem = why;
      r.take = false;
    };
    if (b.kind === 'spark') {
      Object.assign(r, Sparks.offer(state, b.min, { stake }));
      if (Sparks.current(state)) refuse('Finish the spark you have first.');
    } else if (r.end <= now) {
      refuse('Its time has passed.');
    } else if (b.kind === 'abstain') {
      const spec = { habit: Abstain.habit(b.title), start: r.start, end: r.end };
      Object.assign(r, Abstain.offer(state, { ...spec, stake, pledged }));
      if (Abstain.clash(state, spec)) refuse('You already have a bet on this.');
    } else {
      if (!r.path) refuse('Pick a category.');
      const batch = rows.filter((x, j) => j !== i && x.take && x.b.kind === 'do' && x.end > now).map(load);
      const odds = Elo.computeBet(state, load(r), now, open.concat(batch));
      r.range = Stakes.limits(state, odds.p, { pledged, habit: Tasks.isHabit(state, b.title, now) });
      if (r.range) r.bet = { ...odds, ...Stakes.price(state, odds.p, Stakes.pick(r.range, stake), r.range.house) };
    }
    if (!r.bet && !r.problem) refuse(Tasks.NO_COINS);
    if (r.bet) {
      r.p = r.bet.pAll == null ? r.bet.p : r.bet.pAll;
      r.back = r.bet.stake + (r.bet.most == null ? r.bet.win : r.bet.most); // an abstain bet's win is per part
      r.times = r.bet.stake ? r.back / r.bet.stake : null;
    }
    if (!r.take) return;
    if (b.kind !== 'spark') {
      if (slots < 1) return refuse(`${Stakes.MAX_OPEN} open bets is the limit.`);
      slots--;
    }
    pledged += r.bet.size; // the spark takes no slot, but its coins are locked first
  });
  return rows;
}

// ---------- taking them ----------
/** Place the bets you kept, priced again now. Returns { placed: [{ kind, id }], skipped: [{ title, problem }] }. */
export function place(state, bets, choice, now) {
  const rows = offers(state, bets, choice, now),
    ids = [],
    placed = [],
    skipped = [];
  const tag = (x, b) => Object.assign(x, { source: SOURCE, why: b.why });
  const make = {
    // the spark first, as it was priced; its countdown runs from now
    spark: (b, r) => Sparks.create(state, { title: b.title, windowMin: b.min, stake: r.bet.size }, now),
    do(b, r) {
      const path = Tree.canonical(state.tree, r.path);
      Tree.ensurePath(state.tree, path);
      const learned = Cat.learn(state, b.title, path);
      const spec = { raw: b.title, title: b.title, path, estimateMin: b.estimate, deadline: r.end, bet: r.bet };
      return Tasks.create(state, { ...spec, learned: Cat.receipt(learned) }, now);
    },
    abstain: (b, r) =>
      Abstain.create(
        state,
        { raw: b.title, title: b.title, habit: Abstain.habit(b.title), start: r.start, end: r.end, stake: r.bet.size },
        now,
      ),
  };
  rows.forEach((r, i) => {
    const { b } = r;
    if (!r.take) {
      if (r.problem && (choice[i] || {}).take !== false) skipped.push({ title: b.title, problem: r.problem });
      return;
    }
    try {
      const x = tag(make[b.kind](b, r), b);
      ids[i] = x.id;
      placed.push({ kind: b.kind, id: x.id });
    } catch (err) {
      skipped.push({ title: b.title, problem: err.message });
    }
  });
  const spark = ids[0] && Sparks.byId(state, ids[0]);
  if (spark && bets[0].starts != null) spark.taskId = ids[bets[0].starts] || null;
  (state.suggestions ||= []).push({ at: now, offered: bets.length, taken: placed.length });
  return { placed, skipped };
}

// ---------- your record with them ----------
const settled = (x) => x.status === 'won' || x.status === 'lost';
/** Claude's bets and yours: how many you took, and how many of the settled ones you won. */
export function record(state) {
  const all = [...state.tasks.filter((t) => !t.parentId && !t.prevId), ...state.sparks, ...state.abstains].filter(
    (x) => !x.comeback,
  );
  const sum = (list) => ({
    taken: list.filter((x) => x.status !== 'cancelled').length,
    settled: list.filter(settled).length,
    won: list.filter((x) => x.status === 'won').length,
  });
  const sets = state.suggestions || [];
  return {
    claude: {
      ...sum(all.filter((x) => x.source === SOURCE)),
      offered: sets.reduce((n, s) => n + s.offered, 0),
    },
    yours: sum(all.filter((x) => x.source !== SOURCE)),
  };
}
