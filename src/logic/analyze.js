/*
 * The pipeline seam. The UI only talks to analyze / finalize and only
 * depends on the Draft shape, so an LLM provider can replace analyzeLocal later:
 *   analyze = async (text, state, opts) => (await llm(text)) ?? analyzeLocal(text, state, opts)
 */
import * as Tree from './tree.js';
import * as Session from './session.js';
import * as Parser from './parser.js';
import * as Cat from './categorizer.js';

const MIN = 60000;

export function analyzeLocal(text, state, opts) {
  opts = opts || {};
  const now = opts.now || new Date();
  const res = Parser.parseMany(text, now, state.tree, {
    ignored: opts.ignored,
    splitOverrides: opts.splitOverrides,
    verbs: Parser.verbSet(state.starters),
  });
  for (const d of res.drafts) {
    if (d.abstain) {
      Object.assign(d, { suggestions: [], path: null, catMode: 'none', estMode: null });
      continue;
    }
    d.suggestions = Cat.suggest(d, state, now);
    d.path = null;
    if (d.explicit) {
      d.catMode = d.explicit.status; // exists | create | ambiguous
      if (d.explicit.status === 'exists') {
        d.path = d.explicit.path;
        d.catMode = 'explicit';
      }
    } else if (Cat.isAuto(d.suggestions)) {
      d.path = d.suggestions[0].path;
      d.catMode = 'auto';
    } else {
      d.catMode = 'ask';
    }
    d.estMode = d.estimateMin != null ? 'explicit' : null;
  }
  return res;
}

/** One step per line; each line may carry its own deadline, estimate and #category. */
export function parseSteps(text, state, now) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const clean = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    if (!clean) continue;
    for (const d of Parser.parseMany(clean, now, state.tree, { verbs: Parser.verbSet(state.starters) }).drafts) {
      if (!d.title) continue;
      out.push({
        title: d.title,
        estimateMin: d.estimateMin || null,
        end: d.deadline ? d.deadline.getTime() : null,
        path: d.explicit && d.explicit.status !== 'ambiguous' ? d.explicit.path : null,
      });
    }
  }
  return out;
}

/** A deadline typed on its own: "fri 5pm", "in 2 hours", "tomorrow". */
export function parseWhen(text, state, now) {
  const v = String(text || '').trim();
  if (!v) return null;
  const d = Parser.parseMany(
    'finish it ' + (/^(in|by|at|on|before|until|till|within|today|tonight|tomorrow|tmr)\b/i.test(v) ? '' : 'by ') + v,
    now,
    state.tree,
    {},
  ).drafts[0];
  return d && d.deadline ? d.deadline.getTime() : null;
}

/** Abstain bets only need a period: no category, no estimate, no session. */
function finalizeAbstain(e, now) {
  e.end = e.deadline ? e.deadline.getTime() : null;
  e.start = Math.max(now.getTime(), e.abstain.from ? e.abstain.from.getTime() : 0);
  e.missing = !e.end ? ['period'] : e.end <= e.start ? ['future'] : [];
  e.ready = !e.missing.length;
  return e;
}

/** Apply the user's per-card choices and work out what is still missing. */
export function finalize(d, ov, state, now) {
  ov = ov || {};
  const e = Object.assign({}, d);
  if (ov.path) {
    e.path = ov.path;
    e.catMode = 'chosen';
  }
  // { in: minutes } stays relative until the bet is taken
  if (ov.deadline !== undefined) {
    const dl = ov.deadline;
    const start = Math.max(now.getTime(), e.abstain && e.abstain.from ? e.abstain.from.getTime() : 0);
    e.deadline = !dl ? null : new Date(dl.in ? start + dl.in * MIN : dl);
    e.inherited = false;
  }
  if (e.abstain) return finalizeAbstain(e, now);
  if (ov.estimateMin) {
    e.estimateMin = ov.estimateMin;
    e.estMode = 'chosen';
  } else if (e.estMode !== 'explicit') {
    // optional: fall back to your usual time, or to nothing
    e.estimateMin = null;
    e.usualMin = e.path ? Tree.shrunk(state.tree, e.path).medianMin : null;
    e.estMode = 'none';
  }
  const live = Session.activeEnd(state, now.getTime());
  e.newSessionMin = !e.deadline && !live && ov.sessionMin ? ov.sessionMin : null; // starts when the bet is taken
  e.end = e.deadline ? e.deadline.getTime() : live || (e.newSessionMin ? now.getTime() + e.newSessionMin * MIN : null);
  e.missing = [];
  if (!e.path) e.missing.push('category');
  if (!e.end) e.missing.push('deadline');
  else if (e.end <= now.getTime()) e.missing.push('future');
  e.ready = !e.missing.length;
  return e;
}

/** The one function to replace when an LLM reads the sentence. */
export const analyze = async (text, state, opts) => analyzeLocal(text, state, opts);
