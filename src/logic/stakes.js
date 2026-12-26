/*
 * Coins: what a bet locks, what it pays, and paying it out. Nothing in this file touches the odds.
 * user.coins is everything you own, locked coins included, counted in bronze. What is locked is read from the open bets,
 * so the balance (coins - locked) can never disagree with them: taking or cancelling a bet moves nothing.
 * A bet has { size, stake, win }: stake is locked and lost with the bet, win comes on top of it.
 * size is what win is worked out from: the stake, or MIN for a bet on the house (stake 0).
 */
import * as Cards from './cards.js';

export const START = 250;
const MIN = 10; // smallest stake, in the coins you see
const SUGGEST = 0.03,
  NORMAL = 0.05, // shares of all your coins
  HARD = 0.1;
export const HARD_P = 0.6; // odds below this are a harder task
export const SPARK = 0.5; // a spark suggests half of a normal stake
const DEBT = 0.1; // how far below zero the balance may go, as a share of the most coins you ever had
export const MAX_OPEN = 5;
const HABIT = 0.03; // most you can stake on something you bet on again and again
export const FREE_MS = 5 * 60000; // a bet can be taken back or re-estimated this long
export const COMEBACK = 1.5; // winnings of the small bet offered right after a loss

const SAFE = 0.95, // odds with the lowest and the highest multiplier
  RISKY = 0.3;
const SURPRISE_P = 0.5; // below this a surprise would make ignoring my warnings pay
const SURPRISES = [
  { times: 4, chance: 0.05 },
  { times: 2, chance: 0.15 },
];

/** from: all your coins, in bronze. per: bronze for one coin. streak: extra winnings for each win in a row. change: what to tell. */
const TIERS = [
  { name: 'bronze', from: 0, per: 1, low: 1.5, high: 3, streak: 0 },
  {
    name: 'silver',
    from: 10000,
    per: 10,
    low: 1.4,
    high: 2.8,
    streak: 0,
    change: 'From now on a win returns 1.4 to 2.8 times your stake, a little less than before.',
  },
  {
    name: 'gold',
    from: 100000,
    per: 100,
    low: 1.4,
    high: 2.8,
    streak: 0.05,
    change: 'From now on every win in a row adds 5% to your winnings, up to 25%.',
  },
];
const STREAK_MAX = 0.25;

/** Moves the hidden skill, not the coins: 80 at first, 57 after 5 bets, 31 after 20, settling at 24. */
export const kFor = (state) => 24 + 56 * Math.pow(0.9, state.user.games);

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const isOpen = (x) => x.status === 'open';

// ---------- what you have ----------
export const tier = (state) => TIERS[state.user.tier];
/** An open abstain bet locks the parts that are still to come. */
const abstainLock = (a) => a.bet.lose * a.segs.filter(isOpen).length;
export const locked = (state) =>
  [...state.tasks, ...state.sparks].filter(isOpen).reduce((sum, x) => sum + x.bet.stake, 0) +
  state.abstains.filter(isOpen).reduce((sum, a) => sum + abstainLock(a), 0);
export const balance = (state) => state.user.coins - locked(state);
/** What can still be locked before the balance reaches the debt limit. */
export const room = (state) => balance(state) + state.user.best * DEBT;

/** A bet was won or lost: change what you own. Returns the change. */
export function adjust(state, delta, now) {
  const u = state.user;
  u.coins += delta;
  u.best = Math.max(u.best, u.coins);
  while (TIERS[u.tier + 1] && u.coins >= TIERS[u.tier + 1].from) u.tier++; // never back
  u.history.push({ t: now, net: u.history.at(-1).net + delta });
  if (u.history.length > 500) u.history.shift();
  return delta;
}

// ---------- what a loss costs ----------
/** Steps of t that were running during this bet: a new attempt takes over the steps of the one before. */
const stepsOf = (state, t) =>
  state.tasks.filter(
    (s) => s.parentId === t.id && s.status !== 'cancelled' && (isOpen(s) || s.resolvedAt >= t.createdAt),
  );

/**
 * The part of t that isn't done, 0..1. By count and by weight, whichever says less is done: steps added late weigh
 * nothing, so they can't make a loss cheaper. A lost bet is never all done, even with every step finished.
 */
function unfinished(state, t) {
  const list = stepsOf(state, t).filter((s) => !state.tasks.some((x) => x.prevId === s.id && x.status !== 'cancelled'));
  if (!list.length) return 1;
  const won = list.filter((s) => s.status === 'won'),
    weigh = (some) => some.reduce((sum, s) => sum + s.bet.weight, 0),
    all = weigh(list);
  const done = Math.min(won.length / list.length, all ? weigh(won) / all : 0);
  return Math.max(1 - done, 1 / (list.length + 1));
}

/** What the steps of t have cost, or will if they are lost too. Open ones that can still be taken back don't count. */
const stepsCost = (state, t, now) =>
  stepsOf(state, t).reduce((sum, s) => {
    const below = stepsCost(state, s, now);
    if (s.status === 'lost') return sum + below - s.delta - (s.paid || 0);
    if (s.status === 'won') return sum + below;
    return sum + (now - s.createdAt < FREE_MS ? 0 : Math.max(below, s.bet.stake * unfinished(state, s)));
  }, 0);

/** Coins that losing t costs now: its stake for the part that isn't done, less what its steps pay themselves. */
export const lossOf = (state, t, now) => Math.max(0, t.bet.stake * unfinished(state, t) - stepsCost(state, t, now));

// ---------- open bets ----------
/** Tasks count once with all their steps. The small bet after a slip is free, and so is the one spark. */
function openBets(state) {
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const out = new Set(state.abstains.filter((a) => isOpen(a) && !a.comeback).map((a) => a.id));
  for (let t of state.tasks.filter(isOpen)) {
    while (byId.has(t.parentId)) t = byId.get(t.parentId);
    out.add(t.id);
  }
  return out;
}
export const freeSlots = (state) => MAX_OPEN - openBets(state).size;

// ---------- choosing a stake ----------
/**
 * The stakes you can choose at odds p: { min, max, suggested, house }, or null when you must finish something first.
 * pledged: coins that other drafts will lock. losing: an open bet that is about to be lost. half: for a spark.
 * spread: what is locked in all, as a multiple of the stake (steps lock half of it again). habit: smaller stakes.
 */
export function limits(state, p, { pledged = 0, losing = null, half = false, spread = 1, habit = false } = {}) {
  const { per } = tier(state),
    whole = (x) => Math.floor(x / per + 1e-9) * per;
  const min = MIN * per,
    all = state.user.coins - (losing ? losing.bet.stake : 0),
    cash = balance(state) - pledged;
  if (room(state) - pledged < min * spread) {
    // the way back is always a finished task: one bet on the house, when nothing else is running
    const idle =
      !pledged && ![...state.tasks, ...state.sparks, ...state.abstains].some((x) => isOpen(x) && x !== losing);
    return idle ? { min, max: min, suggested: min, house: true } : null;
  }
  const most = habit ? HABIT : p < HARD_P ? HARD : NORMAL;
  const max = Math.max(min, whole(Math.min(all * most, cash / spread)));
  const suggested = clamp(Math.round((all * SUGGEST * (half || habit ? SPARK : 1)) / per) * per, min, max);
  return { min, max, suggested, house: false };
}

/** The chosen stake as far as the limits allow, or the suggested one. */
export const pick = (range, chosen) => (chosen ? clamp(chosen, range.min, range.max) : range.suggested);

// ---------- what a bet pays ----------
/** What a win returns for each coin staked. */
export function multiplier(state, p) {
  const { low, high } = tier(state);
  return clamp(low + ((high - low) * (SAFE - p)) / (SAFE - RISKY), low, high);
}
/** Extra winnings, as a factor: your packs of cards, and in gold the wins in a row. */
const boost = (state) => 1 + Cards.perk(state) + Math.min(STREAK_MAX, tier(state).streak * state.user.streak);

export const price = (state, p, size, house) => ({
  size,
  stake: house ? 0 : size,
  win: Math.round(size * (multiplier(state, p) - 1) * boost(state)),
});

/** How often the winnings count, revealed once after a win: 1, 2 or 4 times. */
export function surprise(state, p) {
  if (state.settings.noSurprise || p < SURPRISE_P) return 1;
  let roll = Math.random();
  for (const { times, chance } of SURPRISES) {
    if (roll < chance) return times;
    roll -= chance;
  }
  return 1;
}

/** Wins in a row. Steps and sparks are part of something bigger, so they don't count. */
export function countStreak(state, won, weight = 1) {
  if (weight >= 1) state.user.streak = won ? state.user.streak + 1 : 0;
}

// ---------- spending ----------
/** Cards are bought with coins you have, never with debt. */
export const canBuyCard = (state, pack) => balance(state) >= pack.price - 1e-6; // shares of an abstain stake are fractions
export function buyCard(state, pack) {
  if (!canBuyCard(state, pack)) throw new Error('Not enough coins for a card');
  state.user.coins -= pack.price; // not through adjust: the history is about bets
  return Cards.reveal(state, pack);
}
