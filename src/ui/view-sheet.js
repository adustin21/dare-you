/* What you are typing: highlights in the input and one card per task found. State in, HTML out. */
import * as Dates from '../logic/dates.js';
import * as Session from '../logic/session.js';
import * as Stakes from '../logic/stakes.js';
import * as Tasks from '../logic/tasks.js';
import * as Tree from '../logic/tree.js';
import { button, chance, choiceBar, coins, dots, esc, odds, pathAttr, pathHTML, pct, short, signed } from './html.js';
import { coinStack } from './graphics.js';
import { abstainStakes } from './view-abstains.js';
import { icon } from './icons.js';

const { fmtDur, fmtLeft, fmtWhen } = Dates;
const TOKEN_ICON = {
  abstain: 'block',
  category: 'sell',
  estimate: 'timer',
  deadline: 'event',
  date: 'event',
  time: 'schedule',
};

// ---------- input highlighting ----------
export function backdrop(text, analysis) {
  if (!analysis) return esc(text) + '\n';
  const tokens = analysis.tokens.map((t) => ({
    s: t.start,
    e: t.end,
    cls: 'tk-' + t.type + (t.ignored ? ' ign' : ''),
  }));
  const splits = analysis.splits.filter((s) => s.active).map((s) => ({ s: s.at, e: s.end, cls: 'tk-split' }));
  let out = '',
    pos = 0;
  for (const m of tokens.concat(splits).sort((a, b) => a.s - b.s)) {
    if (m.s < pos) continue;
    out += esc(text.slice(pos, m.s)) + `<mark class="${m.cls}">${esc(text.slice(m.s, m.e))}</mark>`;
    pos = m.e;
  }
  return out + esc(text.slice(pos)) + '\n';
}

// ---------- what was understood ----------
const tokenChip = (t) =>
  `<button type="button" class="chip tok ${t.ignored ? 'ign' : ''}" data-act="tok" data-key="${esc(t.key)}"
        title="${t.ignored ? 'Parse again' : 'Treat as plain text'}">` +
  `${icon(TOKEN_ICON[t.type])}${esc(t.text.trim())}${icon(t.ignored ? 'undo' : 'close')}</button>`;

function splitChip(text, s) {
  const before = text.slice(0, s.at).trim().split(/\s+/).pop() || '';
  const after = text.slice(s.end).trim().split(/\s+/)[0] || '';
  return (
    `<button type="button" class="chip tok ${s.active ? 'on' : ''}" data-act="split" data-at="${s.at}"
        title="${s.active ? 'Join into one task' : 'Split into two tasks'}">` +
    `${icon(s.active ? 'content_cut' : 'add')}…${esc(before)} ${esc(s.word)} ${esc(after)}…</button>`
  );
}

function recognized(text, analysis) {
  const chips = analysis.tokens.map(tokenChip).concat(analysis.splits.map((s) => splitChip(text, s)));
  if (!chips.length) return '';
  return (
    '<div class="recog"><div class="recog-h">What I understood. Tap to undo.</div>' +
    `<div class="chips">${chips.join('')}</div></div>`
  );
}

// ---------- parts of a draft card ----------
/** Button that belongs to draft i. attrs: extra attributes. label: HTML. */
const draftChip = (cls, act, i, label, attrs) =>
  `<button type="button" class="${cls}" data-act="${act}" data-i="${i}"${attrs ? ' ' + attrs : ''}>${label}</button>`;

/** Attribute for a button that may be off. */
const off = (disabled) => (disabled ? 'disabled' : '');

const askPanel = (title, chips) =>
  `<div class="ask"><div class="ask-h">${title}</div><div class="grid-chips">${chips}</div></div>`;

/** The chosen category, or nothing while it is still a question (see categoryQuestion). */
function categoryChip(e, i) {
  if (!['explicit', 'auto', 'chosen'].includes(e.catMode)) return '';
  const auto = e.catMode === 'auto' ? ' <small>auto</small>' : '';
  return draftChip('chip cat', 'pick-cat', i, `${icon('sell')}${esc(Tree.label(e.path))}${auto}`);
}

function categoryQuestion(e, i) {
  if (e.path) return '';
  if (e.catMode === 'create') {
    return `<div class="ask"><div class="ask-h">New category <b>${esc(Tree.label(e.explicit.path))}</b>?</div>
        <div class="grid-chips">${draftChip('chip on', 'set-cat', i, 'Create it', `data-path="${pathAttr(e.explicit.path)}"`)}
        ${draftChip('chip', 'pick-cat', i, 'Pick another…')}</div></div>`;
  }
  const ambiguous = e.catMode === 'ambiguous',
    unknown = e.suggestions.unknown;
  const options = ambiguous
    ? e.explicit.options.map((path) => ({ path, reasons: ['matches #' + e.explicit.path.join('/')] }))
    : e.suggestions;
  const title = ambiguous
    ? 'Which one did you mean?'
    : unknown
      ? `Where does “${esc(unknown)}” belong?`
      : 'Where does this belong?';
  return `<div class="ask"><div class="ask-h">${title}</div><div class="sugs">${options.map((s) => suggestion(s, i)).join('')}
      ${draftChip('sug', 'pick-cat', i, `<span>Edit or pick another…</span>${icon('chevron_right')}`)}</div></div>`;
}

function suggestion(s, i) {
  const path = pathHTML(s.path, s.newFrom == null ? s.path.length : s.newFrom);
  const why = esc((s.reasons || []).join(' · '));
  return draftChip(
    'sug',
    'set-cat',
    i,
    `
        <span>${path}<span class="why">${why}</span></span>`,
    `data-path="${pathAttr(s.path)}"`,
  );
}

function estimate(e, i, open) {
  const bar = choiceBar(
    'Estimate',
    [15, 30, 60, 120, 240].map((m) => ({
      label: fmtDur(m),
      attrs: `data-act="set-est" data-i="${i}" data-min="${m}"`,
      on: e.estimateMin === m,
    })),
  );
  const label = e.estimateMin ? fmtDur(e.estimateMin) : e.usualMin ? `usually ~${fmtDur(e.usualMin)}` : 'Add estimate';
  return {
    chip: draftChip(`chip est ${e.estimateMin ? '' : 'dashed'}`, 'toggle-est', i, `${icon('timer')}${label}`),
    panel: open ? askPanel('Estimate (optional)', bar + draftChip('chip', 'custom-est', i, 'Custom…')) : '',
  };
}

function deadlineOptions(e, i, session) {
  const option = (label, attrs) => ({ label, attrs: `data-act="set-dl" data-i="${i}" ${attrs}` });
  const none = e.deadline || e.newSessionMin;
  return (
    choiceBar('Deadline soon', [
      option('in 30m', 'data-in="30"'),
      option('in 1h', 'data-in="60"'),
      option('in 2h', 'data-in="120"'),
    ]) +
    choiceBar('Deadline by day', [option('today', 'data-eod="0"'), option('tomorrow', 'data-eod="1"')]) +
    (none ? draftChip('chip', 'set-dl', i, session ? 'this session' : 'no deadline', 'data-none="1"') : '')
  );
}

function deadline(e, i, open, state, now) {
  const session = Session.active(state, now.getTime());
  const options = deadlineOptions(e, i, session);
  const chip = (label, cls) => draftChip(cls || 'chip dl', 'toggle-dl', i, label);
  const panel = askPanel('Deadline', options);
  if (e.deadline) {
    const left = e.deadline - now,
      passed = left <= 0;
    const note = (passed ? 'passed' : fmtLeft(left) + ' left') + (e.inherited ? ' · same as previous' : '');
    return {
      chip: chip(
        `${icon('event')}${esc(fmtWhen(e.deadline, now))}
          <small>${note}</small>`,
        `chip dl ${passed ? 'warn' : ''}`,
      ),
      panel: open || passed ? panel : '',
    };
  }
  if (session) {
    return {
      chip: chip(`${icon('hourglass_top')}this session <small>${fmtLeft(e.end - now)} left</small>`),
      panel: open ? panel : '',
    };
  }
  if (e.newSessionMin) {
    return {
      chip: chip(`${icon('hourglass_top')}${fmtDur(e.newSessionMin)} session <small>starts with the bet</small>`),
      panel: open ? panel : '',
    };
  }
  const sessions = choiceBar(
    'Session that starts with the bet',
    [60, 120, 240].map((m) => ({ label: fmtDur(m), attrs: `data-act="set-session" data-i="${i}" data-min="${m}"` })),
  );
  return {
    chip: '',
    panel: `<div class="ask"><div class="ask-h">By when? Pick a deadline…</div><div class="grid-chips">${options}</div>
      <div class="ask-h" style="margin-top:16px">…or a session that starts with the bet</div><div class="grid-chips">${sessions}</div></div>`,
  };
}

/** How much you stake. On the house there is nothing to choose. */
const stakeChip = (e, i) =>
  e.bet && e.bet.stake
    ? draftChip('chip', 'stake', i, `${coinStack}${coins(e.bet.stake)} at stake${icon('edit')}`)
    : '';

// ---------- my bet on a draft ----------
function timeText(x) {
  if (x.need == null) return "I don't know how long this takes, so time isn't part of my odds.";
  if (x.capped) return "You gave no estimate, so I don't hold the deadline against you.";
  const pace = x.usual ? 'Going by your usual time' : `You usually take ×${x.overrun.toFixed(2)} your estimate`;
  const load = x.load ? `, minus ${fmtDur(x.load)} for ${x.competing.map(esc).join(', ')} running in parallel` : '';
  return `${pace}, about ${fmtDur(x.need)} of work is left and you have ${fmtDur(x.available)}
        (${fmtDur(x.raw)} window${load}).
        Time pressure ${x.adj >= 0 ? '+' : ''}${Math.round(x.adj)}.`;
}

function whyText(b, { estimateMin, habit }) {
  const x = b.basis;
  const record = x.n ? `${x.n} past bets, ${pct(x.winRate)} won` : 'no history yet, so I use its parent';
  const past = [
    x.progress ? `${pct(x.progress)} done already makes it easier.` : '',
    x.stuck ? 'Trying again without progress makes it harder.' : '',
  ].join(' ');
  const warning =
    b.p < 0.5 ? 'It pays more because I expect you to lose it, and there is no surprise bonus below 50%.' : '';
  const bonus = estimateMin
    ? `Track your time and land within 25% of the estimate: ${signed(b.win * 1.25)} instead of ${signed(b.win)} on top of your stake.`
    : 'Add an estimate and hit it with the timer to win 25% more.';
  return (
    `<div class="whytext">Based on <b>${esc(Tree.label(x.nodePath))}</b>: ${record}` +
    ` · difficulty ${Math.round(x.rating)} vs your form ${Math.round(b.rUser)}.<br>
      ${timeText(x)} ${past}<br>${warning}
      ${bonus}${habit ? '<br>You bet on this often, so the stakes are smaller.' : ''}</div>`
  );
}

const NEEDS = {
  category: 'a category',
  deadline: 'a deadline or session',
  period: 'a time to hold out',
  clash: "a time that doesn't overlap your other bet on this",
  future: 'a deadline in the future',
  steps: "steps that fit into the task's time",
  slot: `a free place, ${Stakes.MAX_OPEN} open bets is the limit`,
  coins: 'enough coins, so finish an open bet first',
};

function betBox(e, i, whyOpen) {
  if (!e.ready) {
    return `<div class="betbox pending">I'll place my bet once I have ${e.missing.map((m) => NEEDS[m]).join(', ')}.</div>`;
  }
  const b = e.bet;
  const why = ` · ${draftChip('link', 'why', i, whyOpen ? 'hide' : 'why?')}`;
  const unlikely = b.p < 0.5,
    long = (e.estimateMin || e.usualMin || 0) > Tasks.LONG_MIN;
  const fix =
    (unlikely || long) && !e.steps
      ? `<div class="fix"><span>${long ? 'That is long. Try steps of 30 to 60 minutes:' : 'Improve the plan:'}</span>
      ${unlikely ? draftChip('chip', 'toggle-dl', i, 'Later deadline') : ''}
      ${draftChip('chip', 'split-draft', i, 'Split into steps')}</div>`
      : '';
  return odds(b, why, (whyOpen ? whyText(b, e) : '') + fix);
}

/** Steps with their odds, before they are placed. */
function stepList(steps) {
  const row = (s) => `<li><span class="nm">${esc(s.title)}</span>
      <span class="sub">${dots([s.estimateMin && fmtDur(s.estimateMin), s.bet ? short(s.bet) : 'needs a deadline'])}</span></li>`;
  return `<div class="ask"><div class="ask-h">Steps</div><ul class="steplist">${steps.map(row).join('')}</ul></div>`;
}

// ---------- a draft of an abstain bet ----------
function abstainCard(e, i, ui, now) {
  const option = (label, attrs) => ({ label, attrs: `data-act="set-dl" data-i="${i}" ${attrs}` });
  const later = e.start > now.getTime(),
    today = Dates.sameDay(new Date(e.start), now);
  const options =
    choiceBar('For some hours', [
      option('1h', 'data-in="60"'),
      option('3h', 'data-in="180"'),
      option('6h', 'data-in="360"'),
    ]) +
    choiceBar('For some days', [
      ...(today ? [option('today', 'data-eod="0"')] : []),
      option('3 days', 'data-in="4320"'),
      option('a week', 'data-in="10080"'),
    ]);
  const end =
    e.end &&
    (later && Dates.sameDay(new Date(e.start), new Date(e.end)) ? Dates.hm(new Date(e.end)) : fmtWhen(e.end, now));
  const period = [later && `from ${fmtWhen(e.start, now)}`, end && `until ${end}`].filter(Boolean).join(' ');
  const chip = period
    ? draftChip(`chip dl ${e.ready ? '' : 'warn'}`, 'toggle-dl', i, `${icon('event')}${esc(period)}`)
    : '';
  const b = e.bet;
  const parts =
    b && b.n > 1 ? `I'll check in ${b.n} times, about every ${fmtDur((e.end - e.start) / 60000 / b.n)}. ` : '';
  const box = b
    ? odds(
        b,
        '',
        `<div class="whytext">${parts}${b.n > 1 ? 'After a slip the bet goes on.' : ''}</div>`,
        abstainStakes(b),
      )
    : betBox(e, i);
  return `<article class="draft ${e.ready ? '' : 'needs'}">
        <div class="row"><span class="title">${esc(e.title)}</span>
          <button type="button" class="icon-btn" data-act="dismiss" data-i="${i}" aria-label="Remove">${icon('close')}</button></div>
        <div class="chips">${chip}${stakeChip(e, i)}</div>
        ${!e.ready || ui.dlOpen[i] ? askPanel('For how long?', options) : ''}
        ${box}
        <div class="actions">${button('filled big', `data-act="place" data-i="${i}" ${off(!e.ready)}`, 'Take the bet')}</div>
      </article>`;
}

// ---------- the sheet ----------
function draftCard(e, i, state, ui, now) {
  const est = estimate(e, i, ui.estOpen[i]);
  const dl = deadline(e, i, ui.dlOpen[i], state, now);
  const take = e.steps ? `Take ${e.steps.length + 1} bets` : 'Take the bet';
  return `<article class="draft ${e.ready ? '' : 'needs'}">
        <div class="row"><span class="title">${esc(e.title)}</span>
          <button type="button" class="icon-btn" data-act="dismiss" data-i="${i}" aria-label="Remove">${icon('close')}</button></div>
        <div class="chips">${categoryChip(e, i)}${est.chip}${dl.chip}${stakeChip(e, i)}</div>
        ${categoryQuestion(e, i)}${est.panel}${dl.panel}
        ${e.steps ? stepList(e.steps) : ''}
        ${betBox(e, i, ui.why[i])}
        <div class="actions">${button('text big', `data-act="split-draft" data-i="${i}" ${off(!e.path || !e.end)}`, e.steps ? 'Edit steps' : 'Split')}
          ${button('filled big', `data-act="place" data-i="${i}" ${off(!e.ready)}`, take)}</div>
      </article>`;
}

/** One button for all the drafts that are ready. */
function takeAll(drafts) {
  if (drafts.length < 2) return '';
  const ready = drafts.filter((e) => e.ready),
    n = ready.length;
  const label = !n
    ? 'Answer the questions above'
    : `Take ${n === drafts.length ? 'all ' : ''}${n} bet${n === 1 ? '' : 's'}`;
  const all = ready.reduce((p, e) => p * chance(e.bet), 1);
  return `<div class="multi"><m3e-button class="btn filled big" variant="filled" size="medium" data-act="place-all" ${n ? '' : 'disabled'}>${label}</m3e-button>
        ${n > 1 ? `<small>All ${n} done: ${pct(all)}</small>` : ''}</div>`;
}

export function sheet(state, ui, now) {
  if (!ui.analysis) return '';
  const cards = ui.eff
    .map((e, i) => ({ e, i }))
    .sort((x, y) => x.e.ready - y.e.ready || x.i - y.i) // open questions first
    .map(({ e, i }) => (e.abstain ? abstainCard(e, i, ui, now) : draftCard(e, i, state, ui, now)));
  return recognized(ui.text, ui.analysis) + cards.join('') + takeAll(ui.eff);
}
