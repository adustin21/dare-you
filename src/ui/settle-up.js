/* Settle up: when time runs out, one sheet asks about every bet that is due and shows how each one ended. */
import * as Elo from '../logic/elo.js';
import * as Tasks from '../logic/tasks.js';
import { onBetAction } from './bet-actions.js';
import { ask, dialog, head } from './dialogs.js';
import { el } from './dom.js';
import { badge } from './graphics.js';
import { esc, pct, stakes, taskButton } from './html.js';
import { resultOpen } from './motion.js';
import { state, ui } from './state.js';

const isOpen = (t) => t.status === 'open';

function row(t) {
  if (!isOpen(t)) {
    const won = t.status === 'won';
    const note = won ? 'You made it.' : t.reason === 'expired' ? 'No answer, so I win.' : 'I called it.';
    return `<div class="settle"><div class="settle-t"><span class="title">${esc(t.title)}</span>
        <div class="meta">${note} I gave you ${pct(t.bet.p)}.</div></div>${badge(won, t.eloDelta)}</div>`;
  }
  const bet = { win: Elo.winOf(t.bet), lose: Elo.lossOf(t.bet) };
  return `<div class="settle"><div class="settle-t"><span class="title">${esc(t.title)}</span>
      <div class="meta">I gave you ${pct(t.bet.p)} · ${stakes(bet)}</div>
      <div class="act-row">${taskButton('failed', t, 'Failed', 'outlined')}${taskButton('continue', t, 'Continue')}
        ${taskButton('done', t, 'I made it', 'filled end')}</div></div></div>`;
}

/** Resolves to { act, id }, or null when closed. Closing is fine: the cards keep asking. */
const askNext = (tasks) =>
  ask((finish) =>
    dialog(
      head(tasks.some(isOpen) ? "Time's up. Did you make it?" : 'Settled') +
        `<div class="dlg-body">${tasks.map(row).join('')}</div>` +
        (tasks.some(isOpen)
          ? ''
          : '<div class="actions"><m3e-button class="btn filled big" variant="filled" size="medium" data-act="close">OK</m3e-button></div>'),
      { onAct: (act, b) => finish({ act, id: b.dataset.id }), onDismiss: () => finish(null) },
    ),
  );

/** Don't take the screen away from someone who is typing or answering something else. */
export const canSettleUp = () => !el.dlg.open && !ui.text && !resultOpen();

export async function settleUp(tasks) {
  const list = () => tasks.map((t) => Tasks.byId(state, t.id)).filter((t) => t && t.status !== 'cancelled');
  while (list().length && !el.dlg.open) {
    const answer = await askNext(list());
    if (!answer) return;
    await onBetAction(answer.act, answer.id);
    if (answer.act === 'continue') return; // it opened its own sheet
  }
}
