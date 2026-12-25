/* The shape of the saved data: a new state, a new category, a new id. */
export function uid() {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function node(name) {
  return { id: uid(), name, children: [], rating: 1200, n: 0, wins: 0, ratios: [], durs: [], tags: {} };
}

export function fresh() {
  const tree = node('All');
  tree.id = 'root';
  const s = {
    version: 4,
    onboarded: false, // category wizard finished or skipped
    user: { elo: 1200, skill: 1200, games: 0, history: [{ t: Date.now(), elo: 1200 }] },
    tree,
    starters: {}, // verb -> count, learned from confirmed titles
    tasks: [],
    sparks: [], // short bets on starting, see sparks.js
    abstains: [], // bets on not doing something, see abstain.js
    sessions: [],
    settings: {},
  };
  return s;
}
