/* Abstain bets on the Bets and History tabs. State in, HTML out. */
import * as Abstain from '../logic/abstain.js';
import { fmtLeft, fmtWhen } from '../logic/dates.js';
import * as Stakes from '../logic/stakes.js';
import { button, dots, esc, pct, side, signed } from './html.js';
import { icon } from './icons.js';

const act = (cls, name, a, label) => button(cls, `data-act="${name}" data-ref="${a.id}"`, label);

/** b: a bet from Abstain.offer. */
export const abstainStakes = (b) =>
  `clean to the end <b class="win">${signed(b.most)}</b> · ${b.n > 1 ? 'each' : 'a'} slip <b class="loss">${signed(-b.lose)}</b>`;

function card(a, now) {
  const waiting = Abstain.due(a, now),
    next = a.segs.find((s) => s.status === 'open' && s.end > now),
    started = a.start <= now,
    done = Abstain.cleanCount(a);
  const bonus = a.bet.bonus >= 0.5 && a.segs.every((s) => s.status === 'open' || s.status === 'clean');
  const facts = dots([
    started ? `until ${esc(fmtWhen(a.end, now))}` : `starts ${esc(fmtWhen(a.start, now))}`,
    a.segs.length > 1 && `${done} of ${a.segs.length} clean`,
    a.run > 1 && `${a.run} in a row`,
    a.segs.length > 1 && bonus && `${signed(a.bet.bonus)} bonus without a slip`,
  ]);
  const check =
    next && started
      ? `<div class="meta">${a.segs.at(-1) === next ? 'Ends' : 'Next check'} ${esc(fmtWhen(next.end, now))} ·
          <span data-left data-end="${next.end}">${fmtLeft(next.end - now)} left</span></div>`
      : '';
  const s = waiting[0];
  const status = s
    ? `<div class="due-h">Still clean?</div>
       <div class="meta">${esc(fmtWhen(s.start, now))} to ${esc(fmtWhen(s.end, now))}. No answer within a day counts as a slip.</div>`
    : `<m3e-linear-progress-indicator class="bar" variant="flat" value="${((done / a.segs.length) * 100).toFixed(1)}"
         aria-label="${done} of ${a.segs.length} parts clean"></m3e-linear-progress-indicator>${check}`;
  const many = waiting.length > 1;
  const buttons = s
    ? act('outlined end', 'abs-slip', a, 'Slipped') +
      (many ? act('text', 'abs-clean', a, 'Clean') : '') +
      act('filled', many ? 'abs-all' : 'abs-clean', a, many ? `All ${waiting.length} clean` : 'Still clean')
    : Abstain.slippable(a, now)
      ? act('outlined end', 'abs-slip', a, 'I slipped')
      : started
        ? '<span class="meta">This part is lost. The next one counts again.</span>'
        : '';
  return `<article class="card ${s ? 'due' : ''}" data-id="${a.id}">
      <div class="card-h"><span class="title">${esc(a.title)}</span>
        <button type="button" class="icon-btn" data-act="abs-menu" data-ref="${a.id}" aria-label="More for ${esc(a.title)}">${icon('more_vert')}</button></div>
      <div class="meta">${facts}</div>
      <div class="stake"><span class="p-badge ${side(a.bet.pAll)}" title="My odds for the whole time">${pct(a.bet.pAll)}</span>
        <span>${a.segs.length > 1 ? `clean <b class="win">${signed(a.bet.win * Stakes.runFactor(a.run))}</b> · slip <b class="loss">${signed(-a.bet.lose)}</b>` : abstainStakes(a.bet)}</span></div>
      ${status}
      ${buttons ? `<div class="act-row">${buttons}</div>` : ''}</article>`;
}

/** Open ones, those that wait for an answer first. */
export function abstainCards(state, now) {
  const at = (a) => (a.segs.find((s) => s.status === 'open') || a).end;
  const open = Abstain.open(state).sort((x, y) => at(x) - at(y));
  if (!open.length) return '';
  return `<h2>Holding out <span class="count">${open.length}</span></h2>` + open.map((a) => card(a, now)).join('');
}

/** For the history: { at, html } for each finished one. */
export const settledAbstains = (state, now) =>
  state.abstains
    .filter((a) => a.status === 'won' || a.status === 'lost')
    .map((a) => ({
      at: a.resolvedAt,
      html: `<article class="card"><div class="row"><span class="title">${esc(a.title)}</span>
          <span class="${a.eloDelta >= 0 ? 'win' : 'loss'}">${signed(a.eloDelta)}</span></div>
        <div class="meta">${dots([
          a.reason === 'gave up' && 'Gave up',
          `${Abstain.cleanCount(a)} of ${a.segs.length} clean`,
          `I gave you ${pct(a.bet.pAll)}`,
          esc(fmtWhen(a.resolvedAt, now)),
        ])}</div></article>`,
    }));
