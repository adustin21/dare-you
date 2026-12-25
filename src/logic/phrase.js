/*
 * Reads the hierarchy hidden in a sentence (no LLM, English word order).
 *   "Finish the paragraph of DF post for DC"
 *     containers (outer -> inner): DC, DF posts      <- "of / for / in / on ..." phrases, reversed
 *     head: Paragraph finish                          <- object + verb
 * Token weights say how much each word identifies its chunk: names and acronyms most, loose adjectives least.
 */
import * as Vocab from './vocab.js';

const set = (s) => new Set(s.split(' '));
const DET = set('a an the my your our his her their its this that these those some any another each every all both');
const LOOSE = set(
  'new old next last first second third final other more few several couple rest quick small big short long ' +
    'one two three four five six seven eight nine ten remaining entire whole main',
);
const CONTAIN = set('of for in on from at about into inside within under regarding re');
const JOIN = set('to with via by without before after until using');
const CONJ = set('and or &');
const PARTICLE = set('up out off down over through back away');
const LIGHT = set('do go have get take attend hit work look think focus');
const PER_ITEM = set('call email text message phone ping dm mail meet contact buy order'); // the object is an instance, not a category
const SERIES = set('post article essay video lesson lecture episode paper assignment newsletter tutorial story');
const GENERIC = set('bug issue ticket page test error task section paragraph chapter crash');
const PEOPLE = set(
  'mom mum dad mother father wife husband son daughter grandma grandpa boss friend friends brother sister kids family me us',
);
const VERBS =
  'solve practise practice memorize memorise grade edit polish proofread outline summarize summarise ' +
  'implement investigate migrate upgrade optimize install explore present rehearse apply collect paint sew knit water feed ' +
  'finalize finalise complete continue finish make start begin choose compare calculate analyze analyse format rewrite redo repeat ' +
  'reach wrap assemble measure transcribe upload finish write design draft test review report list book file record ship deploy';
const NOT_ACR = set('my by gym dry try fly sky cry why shy spy fry pry sly mr mrs dr vs hmm');
const ADVERB = set('finally really actually quickly maybe probably just please hopefully definitely properly');
// "code review", "book report": looks like a verb, is a noun
const NOUNISH = [set('code book test design workout'), set('review report run plan list')];
const STOP = set(
  [
    ...DET,
    ...CONTAIN,
    ...JOIN,
    ...CONJ,
    'i',
    'it',
    'is',
    'am',
    'are',
    'be',
    'me',
    'we',
    'you',
    'will',
    'then',
    'also',
    'please',
    'just',
  ].join(' '),
);

const isAcr = (w) =>
  (/^[A-Z0-9]*[A-Z][A-Z0-9]*s?$/.test(w) && w.length > 1 && w.length <= 7) ||
  /[a-z][A-Z]/.test(w) ||
  (/^[a-z]{2,5}$/.test(w) && !/[aeiouy]/.test(w) && !NOT_ACR.has(w));
const isProper = (w) => /^\p{Lu}/u.test(w);

export function stem(w) {
  w = w.toLowerCase();
  const n = w.length;
  if (n > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (n > 4 && /(?:ss|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (n > 2 && /[^sui]s$/.test(w) && !/ics$/.test(w)) w = w.slice(0, -1);
  const cut = (suf) => {
    const b = w.slice(0, -suf);
    return b.length > 2 && /[aeiouy]/.test(b) ? b.replace(/([^aeiouylsz])\1$/, '$1') : w;
  };
  if (w.length > 5 && w.endsWith('ing')) w = cut(3);
  else if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) w = cut(2);
  return w.length > 3 && w.endsWith('e') ? w.slice(0, -1) : w;
}

function singular(w) {
  if (w.length < 4 || isAcr(w)) return w;
  if (/ies$/i.test(w)) return w.slice(0, -3) + 'y';
  if (/(?:ss|x|z|ch|sh)es$/i.test(w)) return w.slice(0, -2);
  return /[^sui]s$/i.test(w) && !/ics$/i.test(w) ? w.slice(0, -1) : w;
}
const plural = (w) =>
  /s$/i.test(w) ? w : /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : /(?:x|z|ch|sh)$/i.test(w) ? w + 'es' : w + 's';

/** First letter up, but keep names like "iOS" and "macOS". */
export function capital(s) {
  s = String(s).trim();
  return /^[a-z]+[A-Z]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

/** Category name as we'd write it: "df posts" -> "DF posts". */
export function pretty(name) {
  const ws = String(name)
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => (/^[a-z]+$/.test(w) && isAcr(w) ? w.toUpperCase() : w));
  return capital(ws.join(' '));
}

/** Names are compared like this: case, spaces and punctuation don't count. */
export const norm = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
/** Typed path: "studies / df posts > paragraph" -> ["Studies", "DF posts", "Paragraph"] */
export const splitPath = (s) =>
  String(s || '')
    .split(/[/>›]+/)
    .map((x) => x.trim())
    .filter((x) => norm(x))
    .map(pretty);

/** "A, B / C" -> ["A", "B / C"] */
export const byComma = (s) =>
  String(s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const words = (s) =>
  String(s)
    .split(/\s+/)
    .map((w) => w.replace(/['’]s$/i, '').replace(/^[^\p{L}\p{N}&]+|[^\p{L}\p{N}]+$/gu, (m) => (m === '&' ? m : '')))
    .filter(Boolean);
export const tokens = (s) =>
  String(s || '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w.toLowerCase()))
    .map((w) => ({ t: stem(w), label: w }));

/** Noun phrase -> { words, key(modifier is a name), toks } */
function nounPhrase(ws, firstIsTitleStart) {
  // "bugs and tests" -> bugs (tests is a detail), but "War and Peace" is one name
  const cut = ws.findIndex(
    (w, i) => i > 0 && CONJ.has(w.toLowerCase()) && !(isProper(ws[i - 1]) && ws[i + 1] && isProper(ws[i + 1])),
  );
  const extra = cut > 0 ? ws.slice(cut + 1) : [];
  const main = (cut > 0 ? ws.slice(0, cut) : ws).filter(
    (w) => !DET.has(w.toLowerCase()) && !LOOSE.has(w.toLowerCase()) && !/^\d+(?:st|nd|rd|th)?$/.test(w),
  );
  const named = (w, i) => isAcr(w) || (isProper(w) && !(firstIsTitleStart && w === ws[0] && i === 0));
  return { main, extra: extra.filter((w) => !STOP.has(w.toLowerCase())), named: main.map(named) };
}
const tok = (w, weight, role) => ({ t: stem(w), label: w, w: weight, role });

function container(np) {
  if (!np.main.length) return null;
  const last = np.main.length - 1;
  const ws = np.main.slice();
  const key = np.named.some(Boolean);
  if (last > 0 && np.named.slice(0, last).some(Boolean) && SERIES.has(singular(ws[last]).toLowerCase()))
    ws[last] = plural(ws[last]);
  return {
    name: pretty(ws.slice(-3).join(' ')),
    words: ws,
    key,
    bare: ws.length === 1 && key,
    toks: np.main.map((w, i) => tok(w, np.named[i] ? 2 : 1)).filter((k) => !STOP.has(k.label.toLowerCase())),
  };
}

export function parse(title, opts) {
  const verbs = (opts && opts.verbs) || new Set();
  let s = String(title || '').trim();
  if (s.length > 7 && s === s.toUpperCase()) s = s.toLowerCase();
  const outer = [];

  // "DC: ...", "[DC] ...", "Studies > DF posts: ...", "For DC, ..."
  let m =
    s.match(/^\[([^\]]+)\]\s*(\S.*)$/) ||
    s.match(/^([^:]{1,60}):\s+(\S.*)$/) ||
    s.match(/^(?:for|in|on|at)\s+([^,]{1,40}),\s+(\S.*)$/i);
  let atStart = true;
  if (m) {
    for (const seg of m[1].split(/[/>›]+/)) {
      const c = container(nounPhrase(words(seg), false));
      if (c) outer.push(c);
    }
    s = m[2];
    atStart = false;
  }

  let ws = words(s);
  while (ws.length > 1 && ADVERB.has(ws[0].toLowerCase())) ws.shift();
  if (!ws.length) return { containers: outer, head: null };

  // --- verb ---
  const low = ws.map((w) => w.toLowerCase());
  let verb = null,
    light = false,
    particle = '';
  if (
    ws.length > 1 &&
    !(NOUNISH[0].has(low[0]) && NOUNISH[1].has(low[1])) &&
    !(CONTAIN.has(low[0]) || DET.has(low[0]))
  ) {
    if (LIGHT.has(low[0])) light = true;
    else if (KNOWN.has(low[0]) || verbs.has(low[0]) || DET.has(low[1])) verb = low[0];
  }
  if (verb || light) {
    ws = ws.slice(1);
    if (ws.length > 1 && PARTICLE.has(ws[0].toLowerCase())) {
      particle = ' ' + ws[0].toLowerCase();
      ws = ws.slice(1);
    }
    atStart = false;
  }

  // --- object + prepositional phrases ---
  const parts = [{ prep: null, ws: [] }];
  ws.forEach((w) => {
    const l = w.toLowerCase();
    if ((CONTAIN.has(l) || JOIN.has(l)) && w !== w.toUpperCase()) parts.push({ prep: l, ws: [] });
    else parts[parts.length - 1].ws.push(w);
  });
  let object = parts.shift().ws;
  const people = [];
  const inner = []; // nearest preposition first = innermost first
  for (const p of parts) {
    if (!p.ws.length) continue;
    if (light && !object.length) {
      object = p.ws;
      continue;
    } // "go to the gym", "work on thesis"
    const np = nounPhrase(p.ws, false);
    const series = np.main.length > 1 && np.named[0] && SERIES.has(singular(np.main[np.main.length - 1]).toLowerCase());
    if (
      (JOIN.has(p.prep) && !(p.prep === 'to' && object.length && series)) ||
      np.main.every((w) => PEOPLE.has(w.toLowerCase()))
    )
      people.push(...np.main);
    else {
      const c = container(np);
      if (c) inner.push(c);
    }
  }

  // --- head ---
  let head = null;
  const act = verb ? verb + particle : '';
  const np = nounPhrase(object, atStart);
  const noun = np.main[np.main.length - 1];
  const part = (list) => list.map((w) => tok(w, 0.4, 'part'));
  if (verb && (PER_ITEM.has(verb) || !np.main.length)) {
    head = {
      name: pretty(act),
      verb,
      perItem: PER_ITEM.has(verb),
      item: np.main,
      toks: [tok(verb, 1, 'verb'), ...part(np.main)],
    };
  } else if (noun) {
    const mods = np.main.slice(0, -1);
    const keyed = mods.filter((_, i) => np.named[i]);
    let own = mods;
    if (keyed.length && SERIES.has(singular(noun).toLowerCase())) {
      inner.unshift(container(np)); // "publish DF post" -> DF posts / Publish
      if (verb) head = { name: pretty(act), verb, toks: [tok(verb, 1, 'verb')] };
    } else {
      if (keyed.length) {
        // "do DC homework" -> DC / Homework
        const series = mods.length > keyed.length && SERIES.has(singular(mods[mods.length - 1]).toLowerCase());
        const c = series ? mods : keyed; // "DF post paragraph" -> DF posts / Paragraph
        inner.unshift(container({ main: c, named: c.map((w) => keyed.includes(w)) }));
        own = mods.filter((w) => !c.includes(w));
      }
      const dropMods = verb && GENERIC.has(singular(noun).toLowerCase());
      const shown = dropMods ? [] : own.slice(-2);
      const nameWords = [...shown, verb ? singular(noun) : noun, ...(verb ? [act] : [])];
      head = {
        name: pretty(nameWords.join(' ')),
        words: nameWords,
        verb,
        noun: stem(noun),
        alone: verb && np.main.length === 1 && np.named[0] ? { act: pretty(act), word: noun } : null,
        toks: [
          ...(verb ? [tok(verb, 1, 'verb')] : []),
          tok(noun, 1.5, 'noun'),
          ...own.map((w) => (shown.includes(w) ? tok(w, 1, 'mod') : tok(w, 0.3, 'loose'))),
        ],
      };
    }
  }
  if (head) head.toks.push(...np.extra.map((w) => tok(w, 0.3, 'loose')), ...part(people));
  return { containers: [...outer, ...inner.reverse()], head };
}

export const KNOWN = new Set([...VERBS.split(' '), ...Vocab.VERBS]);
