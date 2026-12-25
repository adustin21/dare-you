/* Small HTML builders shared by the views and the dialogs. Escape user text with esc(). */
import * as Elo from '../logic/elo.js';
import { icon } from './icons.js';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** A category path as an attribute value, and back. */
export const pathAttr = (p) => esc(encodeURIComponent(JSON.stringify(p)));
export const readPath = (s) => JSON.parse(decodeURIComponent(s));

export const pct = (p) => Math.round(p * 100) + '%';
/** Odds of the whole bet: an abstain bet has odds per part too. */
export const chance = (b) => (b.pAll == null ? b.p : b.pAll);
export const signed = (x) => (x >= 0 ? '+' : '−') + Math.abs(Math.round(x));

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
export const stakes = (b) => `win <b class="win">${signed(b.win)}</b> · lose <b class="loss">${signed(-b.lose)}</b>`;

export const short = (b) => `${pct(b.p)} · <b class="win">${signed(b.win)}</b>/<b class="loss">${signed(-b.lose)}</b>`;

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

/** The rating curve in the header, as an SVG path. */
export function sparkline(history) {
  const pts = history.slice(-30).map((h) => h.elo);
  if (pts.length < 2) return '';
  const min = Math.min(...pts),
    max = Math.max(...pts),
    span = max - min || 1;
  const x = (i) => ((i / (pts.length - 1)) * 62 + 1).toFixed(1);
  const y = (v) => (18 - ((v - min) / span) * 16).toFixed(1);
  return `<path d="${pts.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('')}"/>`;
}
