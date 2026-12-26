/* Someone with 1,200 coins, enough for stakes that aren't cut to the smallest one. */
import * as Model from '../src/logic/model.js';

export function player() {
  const s = Model.fresh();
  s.user.coins = s.user.best = 1200;
  return s;
}
