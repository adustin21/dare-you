/*
 * Plain-text task parser.
 *   parseMany(text, now, tree, opts) -> { drafts, splits, tokens }
 * Splits the input into clauses (one per task), then runs recognizers on each
 * clause in order: category -> explicit estimate -> deadline -> bare estimate -> title.
 * Every recognizer masks the span it consumed so later ones never see it again.
 * Token positions are absolute (into the full input) to drive highlighting.
 */
import * as Abstain from './abstain.js';
import * as Vocab from './vocab.js';
import * as Dates from './dates.js';
import * as Phrase from './phrase.js';
import * as Tree from './tree.js';

const MIN = 60000;

// ---------- vocab ----------
// Nouns that also look like verbs: never auto-split on these.
const NOT_SPLIT = new Set(['test', 'tests', 'notes', 'list', 'report', 'review', 'work']);

const FILLER =
  /^(?:i\s+am\s+going\s+to|i['’]m\s+going\s+to|im\s+going\s+to|going\s+to|i\s+will|i['’]ll|i\s+need\s+to|need\s+to|i\s+have\s+to|have\s+to|i\s+want\s+to|want\s+to|i\s+must|must|i\s+should|should|i\s+can|let\s+me|gonna|will|then|also|and|plus|so|i)\s+/i;
const INTENT =
  /^\s*(?:i\b|i['’]ll|i\s+will|i['’]m|im\b|will\b|then\b|gonna\b|need\s+to\b|have\s+to\b|must\b|let\s+me\b|also\b)/i;
const EDGE_JUNK = /^[\s:,;.\-–—]+|[\s:,;.\-–—]+$/g;
const TRAIL_CONN = /\s+(?:by|at|on|until|till|before|for|in|and|due|within|then)$/i;

const DUR_SRC =
  '(?:\\d+(?:[.,]\\d+)?\\s*(?:h|hrs?|hours?|m|mins?|minutes?)(?:\\s*\\d+\\s*(?:m|mins?|minutes?))?' +
  '|half\\s+an?\\s+hour|an?\\s+hour(?:\\s+and\\s+a\\s+half)?|(?:a\\s+)?couple\\s+(?:of\\s+)?hours)(?![\\p{L}\\d])';

export function durMin(s) {
  s = s.toLowerCase().replace(',', '.');
  if (/half\s+an?\s+hour/.test(s)) return 30;
  if (/couple/.test(s)) return 120;
  if (/an?\s+hour/.test(s)) return /half$/.test(s) ? 90 : 60;
  const m = s.match(/(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)(?:\s*(\d+)\s*(?:m|mins?|minutes?))?/);
  if (!m) return null;
  let min = m[2][0] === 'h' ? parseFloat(m[1]) * 60 : parseFloat(m[1]);
  if (m[3]) min += +m[3];
  min = Math.round(min);
  return min > 0 && min <= 7 * 24 * 60 ? min : null;
}

// ---------- scanning helpers ----------
const mask = (str, s, e) => str.slice(0, s) + ' '.repeat(e - s) + str.slice(e);
const CONN_BEFORE = /\b(?:due\s+by|due|by|until|till|til|before|at|on|for)\s+$/i;
const ignoreKey = (type, text) => type + '|' + text.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Try every [regex, fn] pattern; take the earliest non-ignored match.
 * fn(match) returns a value object or null (reject). value.noAbsorb skips connector absorption.
 */
function scan(ctx, type, patterns) {
  const cands = [];
  for (const [re, fn] of patterns) {
    const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = rx.exec(ctx.m))) {
      if (!m[0].length) {
        rx.lastIndex++;
        continue;
      }
      const lead = m[0].length - m[0].trimStart().length;
      const s = m.index + lead,
        e = m.index + m[0].length;
      if (!m[0].trim()) continue;
      const core = ctx.src.slice(s, e);
      if (ctx.ignored.has(ignoreKey(type, core))) {
        if (!ctx.tokens.some((t) => t.ignored && t.start === ctx.off + s)) {
          ctx.tokens.push({
            type,
            text: core,
            start: ctx.off + s,
            end: ctx.off + e,
            ignored: true,
            key: ignoreKey(type, core),
          });
        }
        continue;
      }
      const value = fn(m);
      if (value == null) continue;
      cands.push({ s, e, core, value });
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.s - b.s || b.e - b.s - (a.e - a.s));
  let { s, e, core, value } = cands[0];
  if (!value.noAbsorb) {
    const pre = ctx.m.slice(0, s).match(CONN_BEFORE);
    if (pre) s -= pre[0].length;
  }
  if (ctx.m[e] === ':' || ctx.m[e] === ',') e++;
  ctx.m = mask(ctx.m, s, e);
  const tok = {
    type,
    text: ctx.src.slice(s, e),
    start: ctx.off + s,
    end: ctx.off + e,
    value,
    key: ignoreKey(type, core),
  };
  ctx.tokens.push(tok);
  return tok;
}

// ---------- category ----------
export function resolveCategory(segs, tree) {
  if (!tree) return { status: 'create', path: segs.map(Phrase.pretty) };
  const all = Tree.allPaths(tree);
  const nsegs = segs.map(Tree.norm);
  const match = (p, from) => nsegs.every((s, i) => Tree.norm(p[from + i]) === s);
  const full = all.filter((x) => x.path.length === segs.length && match(x.path, 0));
  if (full.length) return { status: 'exists', path: full[0].path };
  // suffix match: "#coding/bugfix" finds Work › Coding › Bugfix
  const suffix = all.filter((x) => x.path.length > segs.length && match(x.path, x.path.length - segs.length));
  if (suffix.length === 1) return { status: 'exists', path: suffix[0].path };
  if (suffix.length > 1) return { status: 'ambiguous', options: suffix.map((x) => x.path), path: segs };
  // longest known beginning, the rest is new at any depth: "#coding/api/auth" -> Work › Coding › API › Auth
  for (let n = segs.length - 1; n > 0; n--) {
    const known = resolveCategory(segs.slice(0, n), tree);
    if (known.status === 'exists')
      return { status: 'create', path: known.path.concat(segs.slice(n).map(Phrase.pretty)) };
  }
  return { status: 'create', path: segs.map(Phrase.pretty) };
}

// ---------- date / time patterns ----------
function datePatterns(now) {
  const W = Dates.WD,
    M = Dates.MON;
  const monSrc =
    'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
  const ymd = (y, mo, d) => {
    const x = new Date(y, mo, d);
    return x.getMonth() === mo && x.getDate() === d ? x : null;
  };
  const future = (mo, d, y) => {
    if (y != null) {
      if (y < 100) y += 2000;
      return ymd(y, mo, d);
    }
    let x = ymd(now.getFullYear(), mo, d);
    if (x && x < Dates.sod(now)) x = ymd(now.getFullYear() + 1, mo, d);
    return x;
  };
  const tod = { morning: [12, 0], afternoon: [17, 0], evening: [21, 0] };
  const wd = (name, next) => ({ date: Dates.nextWeekday(now, W[name.toLowerCase()], !!next) });
  return [
    [/\bday\s+after\s+tomorrow\b/i, () => ({ date: Dates.addDays(now, 2) })],
    [/\b(?:today|tdy)\b/i, () => ({ date: now })],
    [/\btonight\b/i, () => ({ date: now, defTime: [21, 0] })],
    [/\bthis\s+(morning|afternoon|evening)\b/i, (m) => ({ date: now, defTime: tod[m[1].toLowerCase()] })],
    [/\b(?:tomorrow|tmrw?|tomorow|tmw)\b/i, () => ({ date: Dates.addDays(now, 1) })],
    [
      /\b(next\s+|this\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|thurs?|thu|fri|weds)\b/i,
      (m) => wd(m[2], m[1] && /next/i.test(m[1])),
    ],
    // short forms that are also English words need a connector
    [/\b(?:by|on|until|till|before|next|this)\s+(sat|sun|wed)\b/i, (m) => ({ ...wd(m[1]), noAbsorb: true })],
    [
      /\bin\s+(\d+|an?|one|two|three|a\s+couple\s+of)\s+(days?|weeks?)\b/i,
      (m) => {
        const words = { a: 1, an: 1, one: 1, two: 2, three: 3 };
        const n = /couple/i.test(m[1]) ? 2 : words[m[1].toLowerCase()] || +m[1];
        return { date: Dates.addDays(now, /week/i.test(m[2]) ? n * 7 : n), noAbsorb: true };
      },
    ],
    [/\b(?:eod|end\s+of\s+(?:the\s+)?day)\b/i, () => ({ date: now, defTime: [23, 59] })],
    [/\b(?:eow|end\s+of\s+(?:the\s+)?week)\b/i, () => ({ date: Dates.nextWeekday(now, 0, false) })],
    [/\b(?:eom|end\s+of\s+(?:the\s+)?month)\b/i, () => ({ date: new Date(now.getFullYear(), now.getMonth() + 1, 0) })],
    [
      new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monSrc})\\b`, 'i'),
      (m) => {
        const d = future(M[m[2].toLowerCase()], +m[1]);
        return d && { date: d };
      },
    ],
    [
      new RegExp(`\\b(${monSrc})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'),
      (m) => {
        const d = future(M[m[1].toLowerCase()], +m[2]);
        return d && { date: d };
      },
    ],
    [
      /\b(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?![\d.]|\s*(?:h|hrs?|hours?|m|mins?|minutes?)\b)/i,
      (m) => {
        const d = future(+m[2] - 1, +m[1], m[3] ? +m[3] : null);
        return d && { date: d };
      },
    ],
    [
      /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
      (m) => {
        const d = future(+m[1] - 1, +m[2], m[3] ? +m[3] : null);
        return d && { date: d };
      },
    ],
  ];
}

const TIME_PATTERNS = [
  [
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i,
    (m) => {
      let h = +m[1];
      const mi = m[2] ? +m[2] : 0;
      if (h < 1 || h > 12 || mi > 59) return null;
      const pm = /^p/i.test(m[3]);
      if (h === 12) h = pm ? 12 : 0;
      else if (pm) h += 12;
      return { h, m: mi };
    },
  ],
  [/\b([01]?\d|2[0-3]):([0-5]\d)\b/, (m) => ({ h: +m[1], m: +m[2] })],
  [
    /\bat\s+(\d{1,2})\b(?![:.\d]|\s*(?:h|hrs?|hours?|m|mins?|minutes?|%|am|pm)\b)/i,
    (m) => {
      let h = +m[1];
      if (h > 23) return null;
      if (h >= 1 && h < 8) h += 12; // "at 5" almost always means 17:00
      return { h, m: 0, noAbsorb: true };
    },
  ],
  [/\b(?:noon|midday)\b/i, () => ({ h: 12, m: 0 })],
  [/\bmidnight\b/i, () => ({ h: 23, m: 59 })],
  [
    /\b(?:in\s+the\s+)?(morning|afternoon|evening)\b/i,
    (m) => ({ h: { morning: 12, afternoon: 17, evening: 21 }[m[1].toLowerCase()], m: 0 }),
  ],
];

// ---------- abstain bets ----------
// Only at the start of a sentence. "Don't forget to...", "stop by..." and "stop the ..." are things to do.
const ABSTAIN = [
  [
    /^\s*(?:i\s+)?(?:won['’]?t|will\s+not|do\s+not|don['’]?t|(?:am\s+)?not\s+going\s+to|i['’]?m\s+not\s+going\s+to|i['’]ll\s+not)\s+(?!forget|miss|be\s+late)(?=\S)/i,
    () => ({ lead: "Don't", noAbsorb: true }),
  ],
  [/^\s*(?:no|without)\s+(?=\S)/i, () => ({ lead: 'No', noAbsorb: true })],
  [/^\s*(?:i['’]?ll\s+|i\s+will\s+)?avoid\s+(?=\S)/i, () => ({ lead: 'Avoid', noAbsorb: true })],
  [/^\s*(?:i['’]?ll\s+|i\s+will\s+)?stay\s+off\s+(?=\S)/i, () => ({ lead: 'Stay off', noAbsorb: true })],
  [/^\s*(?:i['’]?ll\s+|i\s+will\s+)?stop\s+(?=\p{L}{2,}ing\b)/iu, () => ({ lead: 'Stop', noAbsorb: true })],
];
const DAYS = [
  [
    /\b(?:for\s+)?(?:the\s+next\s+)?(\d+|an?|one|two|three|a\s+couple\s+of)\s+(days?|weeks?)\b/i,
    (m) => {
      const words = { a: 1, an: 1, one: 1, two: 2, three: 3 };
      const n = /couple/i.test(m[1]) ? 2 : words[m[1].toLowerCase()] || +m[1];
      return n ? { min: n * (/week/i.test(m[2]) ? 7 : 1) * 1440, noAbsorb: true } : null;
    },
  ],
];
const UNTIL = /^(?:until|till|til|by|before|to)\b/i;

// "after 9pm", "from friday": up to where the end begins
const BEGIN = /(?<!\b(?:until|till|til)\s+)\b(after|from|starting(?:\s+(?:at|from|on|in))?)\s+/gi;
const TO_TIME = /^to\s+(?:\d|(?:next\s+)?(?:mon|tue|wed|thu|fri|sat|sun)|today|tomorrow|noon|midnight)/i;
const END = /\b(?:until|till|til|to|before|for)\b/i;

/** Where an abstain bet starts: { after, date, time, rel }, or null when no time follows ("after lunch"). */
function scanBegin(ctx, now) {
  const whole = ctx.m;
  for (const m of whole.matchAll(BEGIN)) {
    const from = m.index + m[0].length,
      stop = whole.slice(from).search(END),
      to = stop < 0 ? whole.length : from + stop;
    const had = ctx.tokens.length;
    ctx.m = mask(mask(whole, 0, from), to, whole.length);
    const rel = scan(ctx, 'time', [
      [new RegExp(`^\\s*(${DUR_SRC})`, 'iu'), (x) => ({ min: durMin(x[1]), noAbsorb: true })],
    ]);
    const date = rel ? null : scan(ctx, 'date', datePatterns(now)),
      time = rel ? null : scan(ctx, 'time', TIME_PATTERNS);
    const found = [rel, date, time].filter(Boolean).sort((a, b) => a.start - b.start);
    ctx.m = whole;
    // the time must follow directly: "from the canteen today" is no start
    if (found.length && !whole.slice(from, found[0].start - ctx.off).trim()) {
      found[0].start = ctx.off + m.index;
      found[0].text = ctx.src.slice(m.index, found[0].end - ctx.off);
      for (const t of found) ctx.m = mask(ctx.m, t.start - ctx.off, t.end - ctx.off);
      // "from 13:00 to 17:00": this "to" is an "until"; "by" is as long and belongs to the time that follows
      if (TO_TIME.test(whole.slice(to))) ctx.m = ctx.m.slice(0, to) + 'by' + ctx.m.slice(to + 2);
      return { after: /^after/i.test(m[1]), date, time, rel };
    }
    ctx.tokens.splice(had, ctx.tokens.length, ...ctx.tokens.slice(had).filter((t) => t.ignored));
  }
  return null;
}

/** Start and end of an abstain bet that has a start. date, time and d.estimateMin: what the rest of the sentence says. */
function periodFrom(begin, d, date, time, now) {
  const endDay = date && UNTIL.test(date.text.trim()) ? date.value.date : null, // "until friday"; otherwise it is the day of the start
    day = begin.date || (endDay ? null : date);
  const clock = begin.time ? [begin.time.value.h, begin.time.value.m] : day && day.value.defTime;
  let from, end;
  if (begin.rel) from = new Date(now.getTime() + begin.rel.value.min * MIN);
  else if (clock) from = Dates.at(day ? day.value.date : now, ...clock);
  else from = Dates.sod(Dates.addDays(day.value.date, begin.after ? 1 : 0));

  if (endDay) {
    end = Dates.at(endDay, ...(time ? [time.value.h, time.value.m] : [23, 59]));
    if (end <= from && /mon|tue|wed|thu|fri|sat|sun/i.test(date.text)) end = Dates.addDays(end, 7); // the friday after that monday
  } else if (time) {
    end = Dates.at(from, time.value.h, time.value.m);
    if (end <= from) end = Dates.addDays(end, 1);
  } else if (d.estimateMin != null) end = new Date(from.getTime() + d.estimateMin * MIN);
  else end = clock || begin.rel ? Abstain.usualEnd(from) : null;

  if (end && end <= now && !day && !endDay) [from, end] = [Dates.addDays(from, 1), Dates.addDays(end, 1)]; // over for today
  return { from, end };
}

/** Title and period of an abstain bet. "Tomorrow" is that whole day; "until tomorrow" starts now. */
function finishAbstain(d, ctx, { lead }, { date, time, begin }, now) {
  const period = begin && periodFrom(begin, d, date, time, now);
  if (period) d.deadline = period.end;
  else if (d.estimateMin != null && !d.deadline) d.deadline = new Date(now.getTime() + d.estimateMin * MIN);
  d.estimateMin = null;
  let from = period ? period.from : null;
  if (!period && date && !time) {
    if (/tonight|evening/i.test(date.text)) d.deadline = Dates.at(date.value.date, 23, 59);
    const day = Dates.sod(date.value.date);
    if (day > now && !UNTIL.test(date.text.trim())) from = day;
  }
  d.hasTime = !!(d.deadline || period);
  const rest = cleanTitle(ctx.m, new Set()),
    typed = ctx.src.includes(rest) ? rest : rest.charAt(0).toLowerCase() + rest.slice(1);
  d.title = rest && `${lead} ${typed}`;
  d.abstain = { from, habit: Abstain.habit(rest) };
}

/**
 * The habit a written "I won't" title is about, worked out as for a typed one, so both share a key:
 * "Don't open social media" and "I won't open social media" -> the habit of "open social media".
 */
export function habitOf(title, now = new Date()) {
  const d = parseClause(String(title), 0, now, null, {});
  return d.abstain && d.abstain.habit ? d.abstain.habit : Abstain.habit(title);
}

// ---------- title cleanup ----------
function baseVerb(w, verbs) {
  const lw = w.toLowerCase();
  if (lw.length < 6 || !lw.endsWith('ing')) return w;
  const b = lw.slice(0, -3);
  const cands = [b, b + 'e', b.length > 2 && b[b.length - 1] === b[b.length - 2] ? b.slice(0, -1) : null];
  const hit = cands.find((c) => c && verbs.has(c));
  return hit || w;
}

export function cleanTitle(t, verbs) {
  t = t.replace(/\s+/g, ' ');
  let prev;
  do {
    prev = t;
    t = t.replace(EDGE_JUNK, '').replace(FILLER, '').replace(TRAIL_CONN, '');
  } while (t !== prev);
  if (!t) return '';
  const words = t.split(' ');
  words[0] = baseVerb(words[0], verbs);
  t = words.join(' ');
  return Phrase.capital(t);
}

// ---------- sparks ----------
const START_LEAD = /^\s*(?:i['’]?ll|i\s+will|i['’]?m\s+going\s+to)\s+start\s+(?:to\s+)?/i;
const SEC_SRC = '(\\d+)\\s*(?:s|secs?|seconds?)(?![\\p{L}\\d])';
const START_IN = new RegExp(
  `\\b(?:with)?in\\s+(?:about\\s+|~\\s*|the\\s+next\\s+)?(?:${SEC_SRC}|(an?\\s+min(?:ute)?\\b)|(${DUR_SRC})(?:\\s*(?:and\\s+)?${SEC_SRC})?)`,
  'iu',
);

/** Like durMin, but "1.5 min" stays 1.5: a spark counts in seconds. */
const exactMin = (s) => (/^\d+[.,]\d+\s*m/i.test(s) ? parseFloat(s.replace(',', '.')) : durMin(s));

/** "I'll start writing the intro within 5 min" -> { title: 'Write the intro', min: 5 }. min is null without a time. */
export function parseStart(text) {
  const m = START_IN.exec(text);
  const min = m && (m[1] ? +m[1] / 60 : m[2] ? 1 : exactMin(m[3]) + (+m[4] || 0) / 60);
  const rest = (min ? mask(text, m.index, m.index + m[0].length) : text)
    .replace(START_LEAD, '')
    .replace(FILLER, '')
    .replace(EDGE_JUNK, '')
    .replace(/\s+/g, ' ');
  const [first, ...others] = rest.split(' ');
  return { title: Phrase.capital([baseVerb(first, Vocab.VERBS), ...others].join(' ')), min };
}

// ---------- one clause ----------
export function parseClause(src, off, now, tree, opts) {
  opts = opts || {};
  const verbs = opts.verbs || Vocab.VERBS;
  const ctx = { src, m: src, off, tokens: [], ignored: opts.ignored || new Set() };
  const d = {
    raw: src,
    start: off,
    end: off + src.length,
    title: '',
    estimateMin: null,
    deadline: null,
    explicit: null,
    tokens: ctx.tokens,
    hasTime: false,
  };

  // 1. explicit category
  const cat = scan(ctx, 'category', [
    [
      /(?:^|\s)#([\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*)/u,
      (m) => ({
        segs: m[1]
          .split('/')
          .map((x) => x.replace(/[-_]+/g, ' ').trim())
          .filter(Boolean),
        noAbsorb: true,
      }),
    ],
  ]);
  if (cat) d.explicit = resolveCategory(cat.value.segs, tree);

  const abstain = scan(ctx, 'abstain', ABSTAIN),
    begin = abstain && scanBegin(ctx, now);

  // 2. explicit estimate: "~2h", "for 45 min", "takes 1h"
  const est = scan(ctx, 'estimate', [
    [
      new RegExp(`(?:~\\s*|\\b(?:for|takes?|est\\.?)\\s+)(${DUR_SRC})`, 'iu'),
      (m) => {
        const v = durMin(m[1]);
        return v ? { min: v, noAbsorb: true } : null;
      },
    ],
  ]);
  if (est) d.estimateMin = est.value.min;
  const days =
    abstain && !est && !/\bin\s+(?:\d+|an?|one|two|three)\s+(?:day|week)/i.test(ctx.m) && scan(ctx, 'estimate', DAYS);
  if (days) d.estimateMin = days.value.min;

  // 3. deadline: relative datetime first ("in 25 minutes"), else date + time
  const rel = scan(ctx, 'deadline', [
    [
      new RegExp(`\\b(?:in|within)\\s+(?:about\\s+|~\\s*)?(${DUR_SRC})`, 'iu'),
      (m) => {
        const v = durMin(m[1]);
        return v ? { min: v, noAbsorb: true } : null;
      },
    ],
  ]);
  let date = null,
    time = null;
  if (rel) {
    d.deadline = new Date(now.getTime() + rel.value.min * MIN);
  } else {
    date = scan(ctx, 'date', datePatterns(now));
    time = scan(ctx, 'time', TIME_PATTERNS);
    if (date || time) {
      const base = date ? date.value.date : now;
      let h = 23,
        mi = 59;
      if (time) {
        h = time.value.h;
        mi = time.value.m;
      } else if (date.value.defTime) [h, mi] = date.value.defTime;
      let dl = Dates.at(base, h, mi);
      if (!date && dl <= now) dl = Dates.addDays(dl, 1); // "at 9am" when it's 10am -> tomorrow
      d.deadline = dl;
    }
  }
  d.hasTime = !!(rel || date || time);

  // 4. bare estimate: "2h", "45m"
  if (d.estimateMin == null) {
    const bare = scan(ctx, 'estimate', [
      [
        new RegExp(`(?<![\\p{L}\\d])(${DUR_SRC})`, 'iu'),
        (m) => {
          const v = durMin(m[1]);
          return v ? { min: v, noAbsorb: true } : null;
        },
      ],
    ]);
    if (bare) d.estimateMin = bare.value.min;
  }

  // 5. title = whatever is left
  if (abstain) finishAbstain(d, ctx, abstain.value, { date, time, begin }, now);
  else d.title = cleanTitle(ctx.m, verbs);
  d.tokens.sort((a, b) => a.start - b.start);
  return d;
}

// ---------- clause splitting ----------
const HARD = /\n|;|,\s*then\b|(?<!\b(?:est|approx|ch|vs|no|e\.g|i\.e))\.\s+(?=\S)/gi;
const SOFT = /(?:,\s*)?\b(and\s+then|and|also|plus|as\s+well\s+as)\b/gi;

function startsWithVerb(s, verbs) {
  const w = (s.trim().split(/\s+/)[0] || '').toLowerCase().replace(/[^a-z']/g, '');
  return !!w && !NOT_SPLIT.has(w) && verbs.has(w);
}

function hasTimeToken(piece, now) {
  const d = parseClause(piece, 0, now, null, {});
  return d.hasTime || d.estimateMin != null;
}

/** -> { clauses:[{text,start,soft}], splits:[{at,end,word,active,auto}] } */
export function splitClauses(text, now, opts) {
  const verbs = opts.verbs || Vocab.VERBS;
  const overrides = opts.splitOverrides || {};
  const segs = [];
  let last = 0,
    m;
  HARD.lastIndex = 0;
  while ((m = HARD.exec(text))) {
    segs.push([last, m.index]);
    last = m.index + m[0].length;
  }
  segs.push([last, text.length]);

  const clauses = [],
    splits = [];
  for (const [a, b] of segs) {
    const seg = text.slice(a, b);
    const cands = [];
    SOFT.lastIndex = 0;
    while ((m = SOFT.exec(seg))) {
      if (/^\s+a\s+half\b/i.test(seg.slice(m.index + m[0].length))) continue; // "an hour and a half"
      cands.push({ s: m.index, e: m.index + m[0].length, word: m[1].toLowerCase().replace(/\s+/g, ' ') });
    }
    const bounds = [0].concat(cands.map((c) => c.e));
    const ends = cands.map((c) => c.s).concat(seg.length);
    let clauseStart = 0,
      first = true;
    cands.forEach((c, i) => {
      const left = seg.slice(bounds[i], ends[i]);
      const right = seg.slice(bounds[i + 1], ends[i + 1]);
      const auto =
        c.word === 'and then' ||
        INTENT.test(right) ||
        startsWithVerb(right, verbs) ||
        (hasTimeToken(left, now) && hasTimeToken(right, now));
      const at = a + c.s;
      const active = overrides[at] != null ? !!overrides[at] : auto;
      splits.push({ at, end: a + c.e, word: c.word, active, auto });
      if (active && right.trim() && seg.slice(clauseStart, c.s).trim()) {
        clauses.push({ text: seg.slice(clauseStart, c.s), start: a + clauseStart, soft: !first });
        clauseStart = c.e;
        first = false;
      }
    });
    clauses.push({ text: seg.slice(clauseStart), start: a + clauseStart, soft: !first });
  }
  return { clauses, splits };
}

// ---------- public ----------
export function verbSet(starters) {
  if (!starters) return Vocab.VERBS;
  const s = new Set(Vocab.VERBS);
  for (const [w, c] of Object.entries(starters)) if (c >= 2) s.add(w);
  return s;
}

export function parseMany(text, now, tree, opts) {
  opts = opts || {};
  now = now || new Date();
  const { clauses, splits } = splitClauses(text, now, opts);
  const drafts = [],
    tokens = [];
  let prev = null;
  for (const c of clauses) {
    const d = parseClause(c.text, c.start, now, tree, opts);
    tokens.push(...d.tokens);
    if (!d.title) continue;
    // "today: email Bob and call Ann" -> Ann inherits "today"
    if (c.soft && prev && !d.hasTime && prev.deadline) {
      d.deadline = prev.deadline;
      d.inherited = true;
    }
    drafts.push(d);
    prev = d;
  }
  return { drafts, splits, tokens };
}
