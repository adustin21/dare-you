/* Deadlines and durations picked from chips or typed. */
import { parseWhen } from '../logic/analyze.js';
import * as Dates from '../logic/dates.js';
import { durMin } from '../logic/parser.js';
import * as Session from '../logic/session.js';
import { askText } from './dialogs.js';
import { field } from './html.js';
import { state } from './state.js';

const CHOICES = [
  ['in 30m', 'in:30'],
  ['in 1h', 'in:60'],
  ['in 2h', 'in:120'],
  ['today', 'eod:0'],
  ['tomorrow', 'eod:1'],
  ['in a week', 'eod:7'],
];

/** picked: value of the chosen chip. session: offer the running session too. */
export function whenChips(picked, session) {
  const choices = session ? CHOICES.concat([['this session', 'session']]) : CHOICES;
  return choices
    .map(
      ([label, value]) =>
        `<button type="button" class="chip ${picked === value ? 'on' : ''}"` +
        ` data-act="when" data-v="${value}" aria-pressed="${picked === value}">${label}</button>`,
    )
    .join('');
}

/** Text field for a deadline the chips don't offer. */
export const whenField = () => field('Or type one', 'id="rp-text" autocapitalize="off"', '', 'fri 5pm, in 3 hours');

/** Resolve a picked or typed deadline at this moment. */
export function whenEnd(picked, typed, now) {
  if (typed) return parseWhen(typed, state, new Date(now));
  if (!picked) return null;
  if (picked === 'session') return Session.activeEnd(state, now);
  const [kind, n] = picked.split(':');
  return kind === 'in' ? now + n * Dates.MIN : endOfDay(now, +n);
}

/** Last minute of the day that is `days` from now. */
export const endOfDay = (now, days) => Dates.at(Dates.addDays(new Date(now), days), 23, 59).getTime();

/** "1.5h", "40m" or a bare number of minutes -> minutes, or null. */
export function parseDur(s) {
  if (!s) return null;
  if (/^\d+$/.test(s.trim())) return +s;
  return durMin(s);
}

/** Minutes as you would type them: "1h 30m". */
export function durText(m) {
  if (!m) return '';
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
}

export const askDuration = async (title, example) => parseDur(await askText(title, '', example, 'Duration'));
