/* Experience tree: categories with Elo-style difficulty + duration history. */
(function (DY) {
  const SHRINK_M = 3;          // pseudo-samples pulling a child toward its parent
  const ROOT_OVERRUN = 1.3;    // planning-fallacy default
  const CAP = 50;

  const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const key = (path) => (path || []).map((p) => p.toLowerCase()).join('/');
  const label = (path) => (path && path.length ? path.join(' › ') : 'Uncategorized');

  function child(node, name) {
    const n = norm(name);
    return node.children.find((c) => norm(c.name) === n) || null;
  }

  /** Nodes from root to the deepest existing node along path. */
  function chain(tree, path) {
    const out = [tree];
    let cur = tree;
    for (const seg of path || []) {
      const c = child(cur, seg);
      if (!c) break;
      out.push(c); cur = c;
    }
    return out;
  }

  function find(tree, path) {
    const ch = chain(tree, path);
    return ch.length === (path || []).length + 1 ? ch[ch.length - 1] : null;
  }

  function ensurePath(tree, path) {
    let cur = tree;
    for (const seg of path) {
      let c = child(cur, seg);
      if (!c) { c = DY.store.node(seg.trim()); cur.children.push(c); }
      cur = c;
    }
    return cur;
  }

  /** Canonical (stored-case) path for a path typed in any case. */
  function canonical(tree, path) {
    const ch = chain(tree, path);
    return ch.slice(1).map((n) => n.name).concat((path || []).slice(ch.length - 1));
  }

  function allPaths(tree) {
    const out = [];
    (function walk(n, path) {
      for (const c of n.children) {
        const p = path.concat(c.name);
        out.push({ path: p, node: c });
        walk(c, p);
      }
    })(tree, []);
    return out;
  }

  function findByName(tree, name) {
    const n = norm(name);
    return allPaths(tree).filter((x) => norm(x.node.name) === n).map((x) => x.path);
  }

  function median(arr) {
    if (!arr || !arr.length) return null;
    const a = arr.slice().sort((x, y) => x - y), m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }

  /**
   * Hierarchical shrinkage: walk root -> leaf, each child's own evidence
   * is blended with the parent's estimate, weighted by sample size.
   */
  function shrunk(tree, path) {
    const ch = chain(tree, path);
    const root = ch[0];
    const rMed = median(root.ratios);
    let rating = root.rating;
    let overrun = rMed == null ? ROOT_OVERRUN
      : (root.ratios.length * rMed + SHRINK_M * ROOT_OVERRUN) / (root.ratios.length + SHRINK_M);
    for (const n of ch.slice(1)) {
      rating = (n.n * n.rating + SHRINK_M * rating) / (n.n + SHRINK_M);
      const med = median(n.ratios);
      if (med != null) overrun = (n.ratios.length * med + SHRINK_M * overrun) / (n.ratios.length + SHRINK_M);
    }
    const leaf = ch[ch.length - 1];
    let medianMin = null;
    for (let i = ch.length - 1; i >= 1 && medianMin == null; i--) medianMin = median(ch[i].durs);
    return {
      rating, overrun, medianMin,
      node: leaf, nodePath: ch.slice(1).map((n) => n.name),
      n: leaf.n, winRate: leaf.n ? leaf.wins / leaf.n : null,
    };
  }

  /** Apply a resolved game to every node on the path. */
  function record(tree, path, S, nodeDelta, ratio, actualMin) {
    for (const n of chain(tree, path)) {
      n.rating -= nodeDelta;
      n.n += 1;
      n.wins += S;
      if (ratio != null && isFinite(ratio)) { n.ratios.push(+ratio.toFixed(3)); if (n.ratios.length > CAP) n.ratios.shift(); }
      if (actualMin != null && S === 1) { n.durs.push(Math.round(actualMin)); if (n.durs.length > CAP) n.durs.shift(); }
    }
  }

  function parentOf(tree, path) { return find(tree, path.slice(0, -1)); }

  function mergeTags(target, src) {
    target.tags = target.tags || {};
    for (const [t, x] of Object.entries(src.tags || {})) {
      if (target.tags[t]) target.tags[t].n += x.n; else target.tags[t] = { ...x };
    }
  }

  /** Old names stay searchable: merging "DC" into "Studies" makes DC a Studies tag. */
  function keepName(node, oldName) {
    if (norm(oldName) === norm(node.name)) return;
    const tags = {};
    for (const { t, label } of DY.phrase.tokens(oldName)) tags[t] = { n: 3, label };
    mergeTags(node, { tags });
  }

  function mergeInto(target, src) {
    if (src.n) {
      target.rating = target.n ? (target.rating * target.n + src.rating * src.n) / (target.n + src.n) : src.rating;
    }
    target.n += src.n; target.wins += src.wins;
    target.ratios = target.ratios.concat(src.ratios).slice(-CAP);
    target.durs = target.durs.concat(src.durs).slice(-CAP);
    mergeTags(target, src);
    for (const sc of src.children) {
      const ex = child(target, sc.name);
      if (ex) mergeInto(ex, sc); else target.children.push(sc);
    }
  }

  const startsWith = (p, pre) => pre.length <= p.length && pre.every((s, i) => norm(s) === norm(p[i]));

  /** Where `path` points after the category at `from` went to `to`, in the spelling the tree uses now. */
  const follow = (tree, path, from, to) => (startsWith(path, from) ? canonical(tree, to.concat(path.slice(from.length))) : path);

  /** Rewrite task paths after moving a subtree. Tag clouds live on the nodes, so they move by themselves. */
  function rekey(state, from, to) {
    for (const t of state.tasks) {
      if (t.path && startsWith(t.path, from)) t.path = follow(state.tree, t.path, from, to);
    }
  }

  /** Same category, new spelling ("df posts" -> "DF-posts"): lookups ignore the difference, so nothing moves. */
  function respell(state, path, name) {
    const node = find(state.tree, path);
    if (!node) return;
    const now = new Set(DY.phrase.tokens(name).map((x) => x.t)), tags = {};
    for (const { t, label } of DY.phrase.tokens(node.name)) if (!now.has(t)) tags[t] = { n: 3, label };   // "Side project" -> "Sideproject"
    mergeTags(node, { tags });
    node.name = name;
    for (const t of state.tasks) if (t.path && startsWith(t.path, path)) t.path = canonical(state.tree, t.path);
  }

  /** Move (and merge) the subtree at `from` so it lives at `to`. Used for rename + merge. */
  function relocate(state, from, to) {
    if (from.length === to.length && startsWith(to, from)) return respell(state, from, to[to.length - 1]);
    if (startsWith(to, from)) throw new Error("Can't move a category inside itself");
    const src = find(state.tree, from);
    if (!src) return;
    const parent = parentOf(state.tree, from);
    parent.children = parent.children.filter((c) => c !== src);
    const existing = find(state.tree, to);
    if (existing) {
      mergeInto(existing, src);
      keepName(existing, src.name);
    } else {
      const newParent = ensurePath(state.tree, to.slice(0, -1));
      const oldName = src.name;
      src.name = to[to.length - 1];
      keepName(src, oldName);
      newParent.children.push(src);
    }
    rekey(state, from, canonical(state.tree, to));
  }

  /** The name as it will be stored. Throws if lookups or typed paths couldn't handle it. */
  function checkName(name) {
    const n = String(name || '').trim().replace(/\s+/g, ' ');
    if (!norm(n)) throw new Error('Use at least one letter or number in the name');
    if (/[\/>›]/.test(n)) throw new Error("A name can't contain / or >. Use “Move under…” to change its place");
    return n;
  }

  /** The other category already living at `to`, if moving `from` there would merge the two. */
  function clash(state, from, to) {
    if (to.length > from.length && startsWith(to, from)) return null;   // refused by relocate
    const other = find(state.tree, to);
    return other && other !== find(state.tree, from) ? other : null;
  }

  function rename(state, path, name) {
    relocate(state, path, path.slice(0, -1).concat(checkName(name)));
  }

  /** Delete a node: children move up to the parent, tasks fall back to the parent. */
  function remove(state, path) {
    const node = find(state.tree, path);
    if (!node) return;
    const parentPath = path.slice(0, -1);
    const parent = parentOf(state.tree, path);
    parent.children = parent.children.filter((c) => c !== node);   // first, or a child with the same name would merge into it
    for (const c of node.children) {
      const ex = child(parent, c.name);
      if (ex) mergeInto(ex, c); else parent.children.push(c);
    }
    if (parentPath.length) mergeTags(parent, node);
    rekey(state, path, parentPath);
  }

  DY.tree = { norm, key, label, chain, find, ensurePath, canonical, allPaths, findByName, median, shrunk, record,
    relocate, rename, checkName, clash, follow, remove, startsWith, ROOT_OVERRUN };
})(window.DY);
