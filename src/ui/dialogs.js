/* One dialog at a time, and the questions asked in it. */
import { el } from './dom.js';
import { esc, field } from './html.js';
import { icon } from './icons.js';

let onDismissed = null; // runs when the dialog is closed without choosing (Esc, backdrop, ✕)

/**
 * onAct(act, element): a [data-act] button was tapped, or act is 'submit' and element is the form.
 * onInput(event): something was typed. onDismiss(): closed without choosing.
 * basic: a small centred dialog; otherwise a bottom sheet.
 */
export function dialog(html, { onAct, onInput, onDismiss, basic }) {
  onDismissed = onDismiss || null;
  el.dlg.className = basic ? '' : 'sheet-dlg';
  el.dlg.innerHTML = `<div class="dlg">${html}</div>`;
  el.dlg.onclick = (ev) => {
    if (ev.target === el.dlg) return dismiss();
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'close') return dismiss();
    if (onAct) onAct(b.dataset.act, b);
  };
  el.dlg.oninput = onInput || null;
  el.dlg.onsubmit = (ev) => {
    ev.preventDefault();
    if (onAct) onAct('submit', ev.target);
  };
  if (!el.dlg.open) el.dlg.showModal();
}

export function closeDialog() {
  onDismissed = null;
  if (el.dlg.open) el.dlg.close();
  el.dlg.innerHTML = '';
}

function dismiss() {
  const after = onDismissed;
  closeDialog();
  if (after) after();
}

el.dlg.addEventListener('cancel', (ev) => {
  ev.preventDefault();
  dismiss();
});

/** Promise for an answer. open(finish) shows the dialog; the first finish(value) closes it and wins. */
export function ask(open) {
  return new Promise((resolve) => {
    let done = false;
    open((value) => {
      if (done) return;
      done = true;
      closeDialog();
      resolve(value);
    });
  });
}

export const head = (title) =>
  `<div class="dlg-h"><span>${esc(title)}</span>` +
  `<button type="button" class="icon-btn" data-act="close" aria-label="Close">${icon('close')}</button></div>`;
const plainHead = (title) => `<div class="dlg-h">${esc(title)}</div>`;
const muted = (text) => (text ? `<div class="muted">${esc(text)}</div>` : '');

/** options: { label, value, primary? }. Resolves to a value, or null. */
export function askChoice(title, options, note) {
  const chip = (o, i) =>
    `<button type="button" class="chip ${o.primary ? 'on' : ''}" data-act="opt" data-i="${i}">${esc(o.label)}</button>`;
  return ask((finish) =>
    dialog(`${head(title)}${muted(note)}<div class="grid-chips">${options.map(chip).join('')}</div>`, {
      onAct: (act, b) => {
        if (act === 'opt') finish(options[+b.dataset.i].value);
      },
      onDismiss: () => finish(null),
    }),
  );
}

/** items: [value, label, note]. Resolves to a value, or null. */
export function askMenu(title, items) {
  const row = ([value, label, note]) =>
    '<div class="prow">' +
    `<button type="button" class="pick" data-act="item" data-v="${value}">${esc(label)}<small>${esc(note)}</small></button></div>`;
  return ask((finish) =>
    dialog(`${head(title)}<div class="dlg-body menu">${items.map(row).join('')}</div>`, {
      onAct: (act, b) => {
        if (act === 'item') finish(b.dataset.v);
      },
      onDismiss: () => finish(null),
    }),
  );
}

/** Resolves to the trimmed text, or null when it is empty or cancelled. */
export function askText(title, value, example, label) {
  const html =
    plainHead(title) +
    `<form class="stack">${field(label || 'Name', 'name="v" enterkeyhint="done"', value, example)}
        <div class="dlg-actions"><m3e-button class="btn text" variant="text" size="small" data-act="close">Cancel</m3e-button><m3e-button class="btn text" variant="text" size="small" type="submit">OK</m3e-button></div></form>`;
  return ask((finish) => {
    dialog(html, {
      basic: true,
      onAct: (act, form) => {
        if (act === 'submit') finish(form.v.value.trim() || null);
      },
      onDismiss: () => finish(null),
    });
    setTimeout(() => {
      const input = el.dlg.querySelector('input');
      input.focus();
      input.select();
    }, 30);
  });
}

/** title: the question; body: what will happen. Resolves to true or false. */
export function askConfirm(title, okLabel, body) {
  const html = `${plainHead(title)}${muted(body)}<div class="dlg-actions"><m3e-button class="btn text" variant="text" size="small" data-act="close">Cancel</m3e-button>
          <m3e-button class="btn text" variant="text" size="small" data-act="ok">${esc(okLabel)}</m3e-button></div>`;
  return ask((finish) =>
    dialog(html, {
      basic: true,
      onAct: (act) => {
        if (act === 'ok') finish(true);
      },
      onDismiss: () => finish(false),
    }),
  );
}
