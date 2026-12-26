/* Saving under this version's own key. */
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

test('what is saved is loaded again', () => {
  const s = Model.fresh();
  s.user.coins = 1400;
  Store.save(s);
  expect(Object.keys(kept)).toEqual(['dareyou.v5']);
  expect(Store.load().user.coins).toBe(1400);
});

test('older data is neither read nor touched', () => {
  const old = JSON.stringify({ ...Model.fresh(), version: 4 });
  kept['dareyou.v4'] = old;
  const s = Store.load();
  expect(s.user.coins).toBe(Model.fresh().user.coins);
  Store.save(s);
  expect(kept['dareyou.v4']).toBe(old);
});

test('an import must come from this version', () => {
  const s = Model.fresh();
  expect(Store.importJSON(Store.exportJSON(s))).toEqual(s);
  expect(() => Store.importJSON(JSON.stringify({ ...s, version: 4 }))).toThrow('another version');
  expect(() => Store.importJSON('{}')).toThrow('Not a Dare You export');
});
