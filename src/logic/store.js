/* Persistence: one localStorage key, versioned schema. */
import * as Model from './model.js';
import * as Phrase from './phrase.js';
import * as Tree from './tree.js';

export const KEY = 'dareyou.v1';

// Categories that version 1 created by itself. Dropped on upgrade unless they were used.
const V1_SEEDS = [
  'work/coding',
  'work/comms',
  'home/chores',
  'health/exercise',
  'learning/study',
  'admin/errands',
  'work',
  'home',
  'health',
  'learning',
  'admin',
];

/** v1 kept one global vocab; v2 gives every category its own tag cloud; v3 adds steps, attempts and the hidden rating. */
function migrate(s) {
  s.settings = s.settings || {};
  if (s.version === 1) {
    const byKey = new Map(Tree.allPaths(s.tree).map(({ path, node }) => [Tree.key(path), node]));
    for (const node of byKey.values()) node.tags = {};
    for (const [tok, row] of Object.entries(s.vocab || {})) {
      for (const [k, n] of Object.entries(row)) {
        const node = byKey.get(k);
        if (node && n >= 1) node.tags[Phrase.stem(tok)] = { n: Math.floor(n), label: tok };
      }
    }
    for (const k of V1_SEEDS) {
      const path = k.split('/'),
        node = byKey.get(k);
      const used =
        node &&
        (node.n ||
          node.children.length ||
          Object.keys(node.tags).length ||
          s.tasks.some((t) => t.path && Tree.startsWith(t.path, path)));
      if (node && !used) {
        const par = Tree.find(s.tree, path.slice(0, -1));
        par.children = par.children.filter((c) => c !== node);
      }
    }
    s.tree.tags = {};
    s.starters = {};
    delete s.vocab;
    delete s.pathCounts;
    s.onboarded = s.tree.children.length > 0;
    s.version = 2;
  }
  if (s.version === 2) {
    s.user.skill = s.user.elo;
    for (const t of s.tasks) {
      Object.assign(t, { parentId: null, prevId: null, carriedMin: 0, base: null, stuck: 0, paid: 0, extensions: [] });
      if (!t.bet) continue;
      t.bet.weight = 1;
      t.bet.win = t.bet.k * (1 - t.bet.p);
      t.bet.lose = t.bet.k * t.bet.p; // bets already taken keep the stakes they were shown
    }
    for (const x of s.sessions) x.source = 'manual';
    s.version = 3;
  }
  return s;
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && s.version < 3) localStorage.setItem(KEY + '.backup-v' + s.version, raw);
      if (s && [1, 2, 3].includes(s.version)) return migrate(s);
    }
  } catch (e) {
    console.warn('load failed', e);
  }
  return Model.fresh();
}

export function save(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (e) {
    console.warn('save failed', e);
  }
}

export function exportJSON(s) {
  return JSON.stringify(s, null, 2);
}

export function importJSON(str) {
  const s = JSON.parse(str);
  if (!s || ![1, 2, 3].includes(s.version) || !s.tree || !Array.isArray(s.tasks))
    throw new Error('Not a Dare You export');
  return migrate(s);
}
