/*
 * Category suggestions without an LLM.
 * Every category owns a private tag cloud (node.tags: stem -> {n, label}); its own name counts as two tags.
 * suggest():
 *   1. phrase.js reads the sentence as containers (outer -> inner) + head (the action)
 *   2. each chunk is matched against the clouds along every existing path
 *   3. the best existing path is kept and the chunks that found no home become new levels under it
 * learn(): each chunk's words go to the cloud of the level they describe, so "DC" teaches Studies, not the leaf.
 */
import * as Phrase from './phrase.js';
import * as Tree from './tree.js';
import * as Parser from './parser.js';

const NAME_W = 2; // a name is worth two confirmations
const MATCH = 0.58; // share of a chunk a category must explain
const AUTO_MARGIN = 0.15;
const MAX = 4;

// ---------- tag clouds ----------
function bump(node, tok, label, w) {
  const tags = node.tags || (node.tags = {});
  const cur = tags[tok] || { n: 0, label: isUpper(label) ? label : label.toLowerCase() };
  cur.n += w;
  if (cur.n > 0) tags[tok] = cur;
  else delete tags[tok];
}
const isUpper = (s) => s === s.toUpperCase();

export function addTags(state, path, words, w) {
  const node = Tree.ensurePath(state.tree, path);
  for (const { t, label } of words.flatMap((x) => Phrase.tokens(x))) {
    bump(node, t, label, w || 3);
    if (node.tags[t]) node.tags[t].label = label; // typed by you: your spelling wins
  }
}
export function removeTag(state, path, tok) {
  const node = Tree.find(state.tree, path);
  if (node && node.tags) delete node.tags[tok];
}
const nameToks = (node) => Phrase.tokens(node.name).map((x) => x.t);
function weight(node, names, t) {
  const c = node.tags && node.tags[t];
  return (names.includes(t) ? NAME_W : 0) + (c ? c.n : 0);
}

// ---------- matching ----------
function matcher() {
  const names = new Map();
  const namesOf = (n) => {
    if (!names.has(n)) names.set(n, nameToks(n));
    return names.get(n);
  };
  return (chunk, node) => {
    const nm = namesOf(node);
    let got = 0,
      all = 0;
    for (const k of chunk.toks) {
      const w = weight(node, nm, k.t);
      all += k.w;
      got += k.w * (w / (w + 0.4));
    }
    const has = new Set(chunk.toks.map((k) => k.t));
    return { cover: all ? got / all : 0, named: nm.length > 0 && nm.every((t) => has.has(t)), nm };
  };
}

const bucket = (d) => {
  const h = new Date(d).getHours();
  return h < 12 ? 'm' : h < 18 ? 'a' : 'e';
};

export function suggest(draft, state, now) {
  now = now || new Date();
  const verbs = Parser.verbSet(state.starters);
  const phrase = Phrase.parse(draft.title, { verbs });
  const match = matcher();
  const nodes = Tree.allPaths(state.tree);
  let { containers, head } = phrase;

  // "call mom" with a Mom category: the person is a place in the tree, not just a detail
  if (head && head.perItem && head.item.length) {
    const item = {
      name: Phrase.pretty(head.item.join(' ')),
      key: true,
      toks: head.toks.filter((k) => k.role === 'part'),
    };
    if (nodes.some(({ node }) => match(item, node).named)) {
      containers = containers.concat(item);
      head = { ...head, toks: head.toks.filter((k) => k.role !== 'part') };
    }
  }

  // "finish DC" when DC is a known tag: the object is the place, the verb is the action
  if (head && head.alone) {
    const item = { name: Phrase.pretty(head.alone.word), key: true, toks: head.toks.filter((k) => k.role === 'noun') };
    if (nodes.some(({ node }) => match(item, node).cover >= MATCH)) {
      containers = containers.concat(item);
      head = { name: head.alone.act, verb: head.verb, toks: head.toks.filter((k) => k.role === 'verb') };
    }
  }

  const recent = new Set(state.tasks.slice(-10).map((t) => Tree.key(t.path)));
  const b = bucket(now);
  const sameTime = new Set(
    state.tasks
      .slice(-40)
      .filter((t) => bucket(t.createdAt) === b)
      .map((t) => Tree.key(t.path)),
  );
  const nudge = (path) => (recent.has(Tree.key(path)) ? 0.04 : 0) + (sameTime.has(Tree.key(path)) ? 0.03 : 0);
  const tail = (from, withHead) =>
    containers
      .slice(from)
      .map((c) => c.name)
      .concat(withHead && head ? [head.name] : []);
  /** Name of a chunk placed under a category that already says part of it: Shop app + "shop app header" -> Header. */
  const without = (chunk, nm) => {
    const left = (chunk.words || []).filter((w) => !nm.includes(Phrase.stem(w)));
    return left.length ? Phrase.pretty(left.slice(-3).join(' ')) : chunk.name;
  };
  const cands = [];
  const push = (path, score, reasons, extra) => {
    path = path.filter((s, i) => i === 0 || Tree.norm(s) !== Tree.norm(path[i - 1]));
    if (path.length) cands.push({ path, score, reasons, ...extra });
  };

  for (const { path, node } of nodes) {
    const line = Tree.chain(state.tree, path).slice(1);
    const best = (chunk) => {
      let hit = null;
      line.forEach((n, depth) => {
        const r = match(chunk, n);
        // a bare verb ("finish") is not the same action as "Paragraph finish"
        if (chunk === head && !head.noun && !head.perItem && !r.named && r.nm.includes(Phrase.stem(head.verb))) return;
        if (r.cover >= MATCH && (!hit || r.cover > hit.cover)) hit = { ...r, depth, n };
      });
      return hit;
    };
    let score = 0,
      deepest = -1,
      lastC = -1,
      missed = 0,
      missedAbove = 0,
      seen = false,
      broken = false;
    const reasons = [];
    containers.forEach((c, i) => {
      if (broken) return;
      const h = best(c);
      if (h) {
        score += 1.5 * h.cover;
        deepest = Math.max(deepest, h.depth);
        lastC = i;
        seen = true;
        missedAbove = missed;
        reasons.push(h.named || c.toks.every((k) => h.nm.includes(k.t)) ? h.n.name : `“${c.name}” → ${h.n.name}`);
      } else if (seen && c.key)
        broken = true; // "JS post" under Studies is a different place than "DF posts"
      else {
        missed++;
        score -= c.key ? 0.8 : head && head.perItem ? 0.15 : 0.4;
      } // "email Bob about X": X is a detail
    });
    let h = head && !broken ? best(head) : null,
      weak = false;
    if (head && !broken && !h && !head.perItem && head.noun) {
      // "wash the dishes" with a Dishes category: the object alone is enough to propose it
      const own = match(head, node);
      if (own.named && own.nm.includes(head.noun)) {
        h = { ...own, cover: 0.65, depth: line.length - 1, n: node };
        weak = true;
      }
    }
    if (h) {
      score += h.cover;
      deepest = Math.max(deepest, h.depth);
      reasons.push(weak ? h.n.name : `“${head.name}”`);
    }

    if (deepest === line.length - 1) {
      // containers skipped after the last match only become levels if the action has no home yet
      const rest = h ? [] : tail(lastC + 1, true);
      const unexplained = h ? missed : missedAbove;
      const verbKnown = !h || !head.verb || weight(h.n, h.nm, Phrase.stem(head.verb)) > 0;
      const itemKnown =
        !h ||
        !head.perItem ||
        head.toks.filter((k) => k.role === 'part').every((k) => weight(h.n, h.nm, k.t)) ||
        weight(h.n, [], Phrase.stem(head.verb)) >= 3;
      const s = score + (h ? 0 : 0.4 * (containers.length - 1 - lastC)) - 0.01 * path.length + nudge(path);
      push(path.concat(rest), s, reasons, {
        sure: !rest.length && !unexplained && !weak && verbKnown && itemKnown,
        anchor: path,
      });
      // "study for math exam" under Studies: the verb names the area, the exam is the new level
      if (h && !head.noun && !head.perItem && missed && lastC < 0)
        push(path.concat(tail(0, false)), s + 0.1, reasons, { anchor: path });
      // known action, unknown place: "design logo for Foo" next to Acme / Logo design
      if (h && missed && containers.length && path.length > 1 && h.depth === path.length - 1 && lastC < 0) {
        push(
          path.slice(0, -2).concat(tail(0, true)),
          containers.some((c) => c.key) ? 0.35 : 0.2,
          [`like ${Tree.label(path.slice(-2))}`],
          { anchor: path.slice(0, -2) },
        );
      }
    }

    // near misses
    containers.forEach((c, i) => {
      const r = match(c, node);
      if (r.cover >= MATCH || r.cover < 0.2) return;
      if (r.named)
        push(path.concat(without(c, r.nm), tail(i + 1, true)), 0.5 + r.cover / 10, [node.name], { anchor: path });
      else
        push(path.slice(0, -1).concat(tail(i, true)), 0.3 + r.cover / 10, [`like ${node.name}`], {
          anchor: path.slice(0, -1),
        });
    });
    if (head && !h) {
      const r = match(head, node);
      if (r.named)
        push(path.concat(tail(0, false), without(head, r.nm)), 0.45 + r.cover / 10, [node.name], { anchor: path });
      else if (r.cover >= 0.4 && r.cover < MATCH)
        push(path.slice(0, -1).concat(head.name), 0.25 + r.cover / 10 - missed * 0.2, [`like ${node.name}`], {
          anchor: path.slice(0, -1),
        });
    }
  }

  cands.sort((x, y) => y.score - x.score);
  const out = [];
  const add = (c) => {
    if (c.path.length && !out.some((o) => Tree.key(o.path) === Tree.key(c.path))) out.push(c);
  };
  cands.forEach(add);
  const top = out[0];
  if (top) {
    const rival = out.find((o) => o !== top && Tree.find(state.tree, o.path));
    top.auto = !!top.sure && !(rival && top.score - rival.score < AUTO_MARGIN);
    if (top.anchor.length && top.anchor.length < top.path.length) {
      // one tap to stay shallow instead of growing the tree
      const flat = { path: top.anchor, score: top.score, reasons: ['no new level'] };
      const at = out.findIndex((o) => Tree.key(o.path) === Tree.key(top.anchor));
      if (at > 0) out.splice(at, 1);
      out.splice(1, 0, flat);
    }
  }

  // nothing in the tree explains the sentence: offer its structure under each area
  const lost = !top || top.score < 0.3;
  if (lost) {
    const own = tail(0, true);
    const alias = containers.length > 1 && containers[0].bare; // "... for DC": probably another word for an area
    const areas = state.tree.children.slice().sort((x, y) => y.n - x.n || nudge([y.name]) - nudge([x.name]));
    if (own.length) {
      areas.slice(0, 4).forEach((a) =>
        add({
          path: [a.name].concat(alias ? tail(1, true) : own),
          score: 0,
          reasons: [alias ? `“${containers[0].name}” means ${a.name}` : `in ${a.name}`],
        }),
      );
      add({ path: own, score: 0, reasons: ['new top level'] });
    }
  }
  const list = out.slice(0, lost ? 6 : MAX).map((c) => ({
    path: c.path,
    newFrom: Tree.chain(state.tree, c.path).length - 1,
    auto: !!c.auto,
    score: c.score,
    reasons: [...new Set(c.reasons)].slice(0, 3),
  }));
  list.unknown = lost && state.tree.children.length && containers.length ? containers[0].name : null;
  return list;
}

export const isAuto = (sugs) => !!(sugs[0] && sugs[0].auto);

// ---------- learning ----------
/** Which level of the path each chunk talks about. */
function align(title, path, state) {
  const { containers, head } = Phrase.parse(title, { verbs: Parser.verbSet(state.starters) });
  const line = Tree.chain(state.tree, path).slice(1);
  const match = matcher();
  const out = [];
  let next = line.length - 1;
  if (head) out.push({ node: line[next], toks: head.toks });
  let limit = head ? next - 1 : next;
  for (const c of containers.slice().reverse()) {
    let at = -1,
      best = 0.3;
    line.forEach((n, i) => {
      const r = match(c, n);
      if (i <= next && r.cover > best) {
        best = r.cover;
        at = i;
      }
    });
    if (at < 0) at = Math.max(0, limit);
    out.push({ node: line[at], toks: c.toks });
    next = at;
    limit = at - 1;
  }
  return out;
}

/** Teach the clouds along the path. Returns a receipt [{id, t, label, name, fresh}] that unlearn() can undo. */
export function learn(state, title, path, w) {
  Tree.ensurePath(state.tree, path);
  const receipt = [];
  for (const { node, toks } of align(title, path, state)) {
    const nm = nameToks(node);
    for (const k of toks) {
      const fresh = !(node.tags && node.tags[k.t]) && !nm.includes(k.t);
      bump(node, k.t, k.label, w || 1);
      receipt.push({ id: node.id, t: k.t, label: k.label, name: node.name, fresh });
    }
  }
  const { head } = Phrase.parse(title, { verbs: Parser.verbSet(state.starters) });
  if (head && head.verb) state.starters[head.verb] = (state.starters[head.verb] || 0) + 1;
  return receipt;
}

/** What a bet keeps of learn()'s result, so unlearn() can take it back. */
export const receipt = (learned) => learned.map(({ id, t, label }) => ({ id, t, label }));

export function unlearn(state, receipt) {
  const byId = new Map(Tree.allPaths(state.tree).map(({ node }) => [node.id, node]));
  for (const r of receipt || []) {
    const n = byId.get(r.id);
    if (n && n.tags && n.tags[r.t]) bump(n, r.t, r.label, -1);
  }
}

/** Tag cloud for display, heaviest first. */
export const cloud = (node) =>
  Object.entries(node.tags || {})
    .map(([t, x]) => ({ t, ...x }))
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));

/** Fuzzy type-ahead over all paths, names and tags ("cod" -> Work › Coding, "dc" -> Studies). */
export function matchPaths(tree, q) {
  const segsQ = q
    .split(/[/>›]+/)
    .map(Tree.norm)
    .filter(Boolean);
  if (!segsQ.length) return [];
  const last = segsQ[segsQ.length - 1],
    flat = segsQ.join('');
  const out = [];
  for (const { path, node } of Tree.allPaths(tree)) {
    const segs = path.map(Tree.norm),
      own = segs[segs.length - 1],
      all = segs.join('');
    let score = 0;
    if (own === flat || all === flat) score = 100;
    else if (segsQ.length === 1 && Object.values(node.tags || {}).some((x) => Tree.norm(x.label) === last)) score = 90;
    else if (own.startsWith(last) && segsQ.slice(0, -1).every((s) => segs.some((x) => x.startsWith(s)))) score = 80;
    else if (all.includes(flat)) score = 40;
    else {
      let i = 0;
      for (const ch of all) if (ch === flat[i]) i++;
      if (i === flat.length) score = 20;
    }
    if (score) out.push({ path, score: score - path.length });
  }
  return out
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.path);
}
