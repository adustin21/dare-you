/* Saving under the new key, and what happens to data from older versions. */
import { beforeEach, expect, test } from 'vitest';
import * as Model from '../src/logic/model.js';
import * as Store from '../src/logic/store.js';

let kept;
beforeEach(() => {
  kept = {};
  globalThis.localStorage = {
    getItem: (k) => (k in kept ? kept[k] : null),
    setItem: (k, v) => {
      kept[k] = String(v);
    },
  };
});
const version3 = (elo) => {
  const s = Model.fresh();
  s.version = 3;
  s.user.elo = elo;
  delete s.sparks;
  delete s.abstains;
  return JSON.stringify(s);
};

test('version 3 data is taken over and stays untouched as a backup', () => {
  const old = version3(1321);
  kept['dareyou.v1'] = old;
  const s = Store.load();
  expect([s.version, s.user.elo, s.sparks, s.abstains]).toEqual([4, 1321, [], []]);
  s.user.elo = 1400;
  Store.save(s);
  expect(kept['dareyou.v1']).toBe(old);
  expect(Store.load().user.elo).toBe(1400);
});

test('an old tab that saves later does not touch the new data', () => {
  const s = Model.fresh();
  s.user.elo = 1400;
  Store.save(s);
  kept['dareyou.v1'] = version3(900);
  expect(Store.load().user.elo).toBe(1400);
});

test('exports of version 3 can still be imported', () => {
  expect(Store.importJSON(version3(1111)).sparks).toEqual([]);
});
