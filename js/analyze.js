/*
 * The pipeline seam. The UI only talks to DY.analyze / DY.finalize and only
 * depends on the Draft shape, so an LLM provider can replace analyzeLocal later:
 *   DY.analyze = async (text, state, opts) => (await llm(text)) ?? analyzeLocal(text, state, opts)
 */
(function (DY) {
  const MIN = 60000;
  const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);

  function analyzeLocal(text, state, opts) {
    opts = opts || {};
    const now = opts.now || new Date();
    const res = DY.parser.parseMany(text, now, state.tree, {
      ignored: opts.ignored, splitOverrides: opts.splitOverrides, verbs: DY.parser.verbSet(state.starters),
    });
    for (const d of res.drafts) {
      d.suggestions = DY.cat.suggest(d, state, now);
      d.path = null;
      if (d.explicit) {
        d.catMode = d.explicit.status;              // exists | create | ambiguous
        if (d.explicit.status === 'exists') { d.path = d.explicit.path; d.catMode = 'explicit'; }
      } else if (DY.cat.isAuto(d.suggestions)) {
        d.path = d.suggestions[0].path; d.catMode = 'auto';
      } else {
        d.catMode = 'ask';
      }
      d.estMode = d.estimateMin != null ? 'explicit' : null;
    }
    return res;
  }

  /** Estimate guess: short windows -> min(window, typical), else the category's median duration. */
  function suggestEstimate(e, state, now) {
    const med = e.path ? DY.tree.shrunk(state.tree, e.path).medianMin : null;
    const window = e.deadline ? (e.deadline - now) / MIN : null;
    if (window != null && window > 0 && window < 180) return round5(Math.min(window, med != null ? med : window * 0.6));
    return med != null ? round5(med) : null;
  }

  /** Apply the user's per-card choices and work out what is still missing. */
  function finalize(d, ov, state, now) {
    ov = ov || {};
    const e = Object.assign({}, d);
    if (ov.path) { e.path = ov.path; e.catMode = 'chosen'; }
    if (ov.deadline !== undefined) { e.deadline = ov.deadline ? new Date(ov.deadline) : null; e.inherited = false; }
    if (ov.estimateMin) { e.estimateMin = ov.estimateMin; e.estMode = 'chosen'; }
    else if (e.estMode !== 'explicit') {
      e.estimateMin = suggestEstimate(e, state, now);
      e.estMode = e.estimateMin ? 'suggested' : 'ask';
    }
    e.end = e.deadline ? e.deadline.getTime() : DY.session.activeEnd(state, now.getTime());
    e.missing = [];
    if (!e.path) e.missing.push('category');
    if (!e.estimateMin) e.missing.push('estimate');
    if (!e.end) e.missing.push('deadline');
    else if (e.end <= now.getTime()) e.missing.push('future');
    e.ready = !e.missing.length;
    return e;
  }

  DY.analyzeLocal = analyzeLocal;
  DY.analyze = async (text, state, opts) => analyzeLocal(text, state, opts);
  DY.finalize = finalize;
  DY.suggestEstimate = suggestEstimate;
})(window.DY);
