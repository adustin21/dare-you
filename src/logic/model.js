/* The shape of the saved data: a new state, a new category, a new id. */
import { START } from './stakes.js';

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
    version: 5,
    onboarded: false, // category wizard finished or skipped
    // coins and best (the most you ever had) count locked coins too, in bronze: see stakes.js
    // history: what all bets so far won and lost together, after each one; buying cards is not in it
    user: {
      coins: START,
      best: START,
      tier: 0,
      streak: 0,
      skill: 1200,
      games: 0,
      history: [{ t: Date.now(), net: 0 }],
    },
    tree,
    starters: {}, // verb -> count, learned from confirmed titles
    tasks: [],
    sparks: [], // short bets on starting, see sparks.js
    abstains: [], // bets on not doing something, see abstain.js
    cards: {}, // card id -> how many, see cards.js
    sessions: [],
    suggestions: [], // blocks of Claude's bets you looked at: { at, offered, taken }, see suggest.js
    settings: {}, // noSurprise
  };
  return s;
}
