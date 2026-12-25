/* First setup: pick the big areas, then what goes inside them. */
import * as Cat from '../logic/categorizer.js';
import { byComma, splitPath } from '../logic/phrase.js';
import * as Tree from '../logic/tree.js';
import { reanalyze } from './composer.js';
import { closeDialog, dialog, head } from './dialogs.js';
import { el, toast } from './dom.js';
import { esc, field } from './html.js';
import { commit } from './render.js';
import { state } from './state.js';

const AREAS = ['Work', 'Studies', 'Home', 'Health', 'Family', 'Money', 'Creative', 'Side project'];

export function wizard() {
  const chosen = new Set(state.tree.children.map((c) => c.name));
  const offered = [...chosen];
  const detail = {}; // area -> { subs, words }, as typed
  const same = (a) => offered.find((x) => Tree.norm(x) === Tree.norm(a)); // "work" is the "Work" already listed
  const detailOf = (area) => detail[area] || (detail[area] = {});
  AREAS.forEach((a) => {
    if (!same(a)) offered.push(a);
  });

  const skip = () => {
    state.onboarded = true;
    commit();
  };

  // ---------- step 1: areas ----------
  const areaChip = (a) =>
    `<button type="button" class="chip ${chosen.has(a) ? 'on' : ''}" data-act="area"` +
    ` data-v="${esc(a)}" aria-pressed="${chosen.has(a)}">${esc(a)}</button>`;

  const toggleArea = (b) => {
    const area = b.dataset.v;
    if (!chosen.delete(area)) chosen.add(area);
    b.classList.toggle('on');
    b.setAttribute('aria-pressed', chosen.has(area));
  };

  /** Take over the typed areas. "Work / Coding" also fills in what goes inside. */
  const addTyped = () => {
    for (const [name, ...inside] of byComma(el.dlg.querySelector('input').value).map(splitPath)) {
      if (!name) continue;
      if (!same(name)) offered.push(name);
      const area = same(name),
        d = detailOf(area);
      chosen.add(area);
      if (inside.length) d.subs = byComma(d.subs).concat(inside.join(' / ')).join(', ');
    }
  };

  const askAreas = () =>
    dialog(
      head('What do you bet on?') +
        `<div class="muted">Pick the big areas of your life. Two or three is plenty, you can change everything later.</div>
        <div class="dlg-body"><div class="grid-chips">${offered.map(areaChip).join('')}</div>
        <form>${field('Add your own', 'name="v" enterkeyhint="done"', '', 'One area, Another area')}</form></div>
        <div class="actions"><m3e-button class="btn text" variant="text" size="small" data-act="close">Skip</m3e-button>
          <m3e-button class="btn filled big" variant="filled" size="medium" data-act="next">Next</m3e-button></div>`,
      {
        onAct: (act, b) => {
          if (act === 'area') return toggleArea(b);
          addTyped();
          if (act === 'submit') askAreas();
          else if (chosen.size) askDetails();
          else toast('Pick at least one area, or skip.');
        },
        onDismiss: skip,
      },
    );

  // ---------- step 2: what goes inside ----------
  const areaFields = (a) => {
    const input = (label, name, example) =>
      field(label, `data-area="${esc(a)}" data-field="${name}"`, (detail[a] || {})[name], example);
    return `<div class="ask"><div class="ask-h">${esc(a)}</div>
          ${input('Subcategories', 'subs', 'Topic, Project / Part')}
          ${input('Also known as', 'words', 'Short name, Nickname')}</div>`;
  };

  const remember = () =>
    el.dlg.querySelectorAll('[data-area]').forEach((n) => {
      detailOf(n.dataset.area)[n.dataset.field] = n.value;
    });

  const create = () => {
    for (const area of chosen) {
      const { subs, words } = detailOf(area);
      Tree.ensurePath(state.tree, [area]);
      byComma(subs).forEach((x) => Tree.ensurePath(state.tree, [area, ...splitPath(x)]));
      Cat.addTags(state, [area], byComma(words));
    }
    state.onboarded = true;
    closeDialog();
    commit();
    reanalyze();
    toast("All set. Now tell me what you'll get done.");
    el.input.focus();
  };

  const askDetails = () =>
    dialog(
      head('What goes inside?') +
        `<div class="muted">All optional. Commas separate, / goes deeper. “Also known as” is how you refer to it in a sentence.</div>
        <div class="dlg-body">${[...chosen].map(areaFields).join('')}</div>
        <div class="actions"><m3e-button class="btn text" variant="text" size="small" data-act="back">Back</m3e-button>
          <m3e-button class="btn filled big" variant="filled" size="medium" data-act="finish">Done</m3e-button></div>`,
      {
        onAct: (act) => {
          remember();
          if (act === 'back') askAreas();
          else if (act === 'finish') create();
        },
        onDismiss: skip,
      },
    );

  askAreas();
}
