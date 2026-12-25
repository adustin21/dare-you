/*
 * What a bet is worth, and paying it out. The only place that knows the visible score is Elo:
 * when it becomes coins, change `offer` and `adjust` here. Nothing in this file touches the odds.
 */
export const FLOOR = 100;
export const SPARK = 0.5; // a spark stakes half of a normal bet
export const COMEBACK = 1.5; // winnings of the small bet offered right after a loss
const RUN_STEP = 0.25, // each clean segment in a row pays this much more
  RUN_MAX = 3;
const CLEAN_BONUS = 2, // times a whole bet's winnings, for a period without a slip
  CLEAN_MAX = 0.75; // but at most this share of k

/** Big swings while I'm still finding your level: 80 at first, 57 after 5 bets, 31 after 20, settling at 24. */
export const kFor = (state) => 24 + 56 * Math.pow(0.9, state.user.games);

/** Stakes at odds p. Losing a bet I warned you about costs more than plain Elo would charge. */
export const offer = (k, p) => ({ k, win: k * (1 - p), lose: k * Math.max(p, 1 - p) });

export const winOf = (bet) => (bet.win != null ? bet.win : bet.k * (1 - bet.p));
export const lossOf = (bet) => (bet.lose != null ? bet.lose : bet.k * Math.max(bet.p, 1 - bet.p));

/** run: clean segments in a row before this one. */
export const runFactor = (run) => Math.min(1 + RUN_STEP * run, RUN_MAX);
/** Follows the odds, so a promise that is no effort still earns next to nothing. */
export const cleanBonus = (k, pAll) => k * Math.min((1 - pAll) * CLEAN_BONUS, CLEAN_MAX);

/** Change the visible rating, respecting the floor. Returns the change that was really applied. */
export function adjust(state, delta, now) {
  const before = state.user.elo;
  state.user.elo = Math.max(Math.min(FLOOR, before), before + delta);
  state.user.history.push({ t: now, elo: state.user.elo });
  if (state.user.history.length > 500) state.user.history.shift();
  return state.user.elo - before;
}
