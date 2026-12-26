/* Small HTML builders shared by the views and the dialogs. Escape user text with esc(). */
import * as Elo from '../logic/elo.js';
import * as Stakes from '../logic/stakes.js';
import { icon } from './icons.js';
import { state } from './state.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** A category path as an attribute value, and back. */
export const pathAttr = (p) => esc(encodeURIComponent(JSON.stringify(p)));
export const readPath = (s) => JSON.parse(decodeURIComponent(s));

export const pct = (p) => Math.round(p * 100) + '%';
/** Odds of the whole bet: an abstain bet has odds per part too. */
export const chance = (b) => (b.pAll == null ? b.p : b.pAll);

/** An amount in a metal, by default the one you have now. The state counts everything in bronze. */
const amount = (x, metal = Stakes.tier(state)) => Math.sign(x) * Math.round(Math.abs(x) / metal.per);
const digits = (n) => Math.abs(n).toLocaleString('en-US');
export const coins = (x, metal) => (amount(x, metal) < 0 ? '−' : '') + digits(amount(x, metal));
export const signed = (x, metal) => (amount(x, metal) > 0 ? '+' : '') + coins(x, metal);

/** Join the parts that aren't empty. */
export const dots = (parts) => parts.filter(Boolean).join(' · ');

/** Path label with the levels that don't exist yet marked. */
export const pathHTML = (path, newFrom) =>
  path.map((s, i) => (i >= newFrom ? `<b class="new">+ ${esc(s)}</b>` : esc(s))).join(' › ');

/** M3 filled text field with a floating label. attrs: raw attributes for the input. */
export const field = (label, attrs, value, example) =>
  `<label class="tf"><input type="text" autocomplete="off" ${attrs} value="${esc(value)}"` +
  ` placeholder="${esc(example || ' ')}"><span>${esc(label)}</span></label>`;

// ---------- odds and stakes ----------
/** placed: the coins are already locked. Without a stake the bet is on the house. */
export function stakes(b, placed) {
  if (!b.stake) return `on the house · win <b class="win">${signed(b.win)}</b>`;
  const back = `<b class="win">${coins(b.stake + b.win)}</b> back`;
  return placed ? `<b>${coins(b.stake)}</b> locked · ${back}` : `Lock <b>${coins(b.stake)}</b>, get ${back}`;
}

export const short = (b) =>
  `${pct(b.p)} · ` +
  (b.stake
    ? `${coins(b.stake)} → <b class="win">${coins(b.stake + b.win)}</b>`
    : `<b class="win">${signed(b.win)}</b>`);

/** Smallest, suggested and largest stake. level: the chosen one. */
export const LEVELS = { min: 'least', suggested: 'normal', max: 'most' };
export const stakeBar = (range, chosen) =>
  choiceBar(
    'Stake',
    Object.keys(LEVELS)
      .filter((level, i, all) => all.findIndex((x) => range[x] === range[level]) === i)
      .map((level) => ({
        label: `${coins(range[level])} ${LEVELS[level]}`,
        attrs: `data-act="stake" data-v="${level}"`,
        on: range[level] === chosen,
      })),
  );

/** Class for odds above or below even. */
export const side = (p) => (p < 0.5 ? 'against' : 'for');

/** Odds + stakes. line: other words for the stakes. tail: extra HTML after the stakes. below: extra HTML under them. */
export function odds(b, tail, below, line) {
  const p = chance(b);
  const verdict = Elo.verdict(p).replace(/^\d+%\.\s*/, '');
  return `<div class="betbox ${side(p)}">
      <div class="pct">${pct(p)}</div>
      <div class="verdict">${esc(verdict)}</div>
      <div class="stakes">${line || stakes(b)}${tail || ''}</div>${below || ''}</div>`;
}

// ---------- buttons (M3E components, registered in main.js) ----------
const VARIANTS = ['filled', 'outlined', 'text'];

/**
 * cls: a variant (filled, outlined, text; otherwise tonal), "big" for the main action of a sheet, and classes for the layout.
 * attrs: raw attributes. label: HTML. iconName: an icon in front.
 */
export function button(cls, attrs, label, iconName) {
  const words = cls.split(' '),
    variant = VARIANTS.find((v) => words.includes(v)) || 'tonal';
  return (
    `<m3e-button class="btn ${cls}" variant="${variant}" size="${words.includes('big') ? 'medium' : 'small'}" ${attrs}>` +
    `${iconName ? icon(iconName, 'icon') : ''}${label}</m3e-button>`
  );
}

/** One choice out of a few short ones, as one connected bar. name: for screen readers. options: { label, attrs, on }. */
export const choiceBar = (name, options) =>
  `<m3e-button-group class="choice" variant="connected" aria-label="${name}">` +
  options
    .map((o) => `<m3e-button variant="tonal" toggle ${o.on ? 'selected' : ''} ${o.attrs}>${o.label}</m3e-button>`)
    .join('') +
  '</m3e-button-group>';

/** Button for one bet. label: HTML. */
export const taskButton = (act, t, label, cls) => button(cls || 'text', `data-act="${act}" data-id="${t.id}"`, label);
