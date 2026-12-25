/* What you can do with a spark: set it up, start, stop, and go on with the next one. */
import * as Sparks from '../logic/sparks.js';
import * as Tasks from '../logic/tasks.js';
import { askConfirm, closeDialog, dialog, head } from './dialogs.js';
import { el, toast } from './dom.js';
import { button, choiceBar, field, odds } from './html.js';
import { lockIn, showOutcome } from './motion.js';
import { commit, setTab } from './render.js';
import { save, state } from './state.js';

const minutes = (name, act, list, current) =>
  choiceBar(
    name,
    list.map((v) => ({ label: `${v} min`, attrs: `data-act="${act}" data-v="${v}"`, on: v === current })),
  );

/** spec: { title?, taskId?, windowMin?, blockMin?, comeback? } */
export function newSpark(spec = {}) {
  if (Sparks.current(state)) {
    toast('Finish the spark you have first.');
    return setTab('sparks');
  }
  const s = { windowMin: 5, blockMin: 15, ...spec, title: spec.title || '' };
  const $d = (q) => el.dlg.querySelector(q);
  const draw = () => {
    $d('.sp-window').innerHTML = minutes('Start within', 'window', Sparks.WINDOWS, s.windowMin);
    if (!s.comeback) $d('.sp-block').innerHTML = minutes('Keep at it for', 'block', Sparks.BLOCKS, s.blockMin);
    $d('.rp-odds').innerHTML = odds(Sparks.offer(state, s.windowMin, s.blockMin, s.comeback));
    $d('[data-act=ok]').disabled = !s.title.trim();
  };
  const place = () => {
    let x;
    try {
      x = Sparks.create(state, s, Date.now());
    } catch (err) {
      return toast(err.message);
    }
    closeDialog();
    setTab('sparks');
    commit();
    window.scrollTo(0, 0);
    lockIn([x.id]);
  };
  const actions = {
    window(b) {
      s.windowMin = +b.dataset.v;
      draw();
    },
    block(b) {
      s.blockMin = +b.dataset.v;
      draw();
    },
    ok: place,
    submit: () => s.title.trim() && place(),
  };
  dialog(
    head(s.comeback ? `Try ${s.blockMin} minutes` : 'New spark') +
      `<form class="dlg-body">${field('What will you start?', 'name="v" enterkeyhint="done"', s.title, 'Write the first lines')}
        <div><div class="ask-h">I'll start within</div><div class="sp-window"></div></div>
        ${s.comeback ? '' : '<div><div class="ask-h">and keep at it for</div><div class="sp-block"></div></div>'}
        <div class="rp-odds" aria-live="polite"></div></form>
      <div class="actions">${button('text', 'data-act="close"', 'Cancel')}${button('filled big', 'data-act="ok"', 'Take the bet')}</div>`,
    {
      onAct: (act, b) => {
        if (actions[act]) actions[act](b);
      },
      onInput: (ev) => {
        if (ev.target.name !== 'v') return; // choice buttons send input events too
        s.title = ev.target.value;
        $d('[data-act=ok]').disabled = !s.title.trim();
      },
    },
  );
  draw();
  if (!s.title) $d('input').focus();
}

export const sparkTask = (t) => newSpark({ title: t.title, taskId: t.id });

const HEAD = { done: 'You started. That was the hard part.', late: 'You never started.', stopped: 'I called it.' };

/** Shows how it ended. Call before drawing. */
export function showSpark(x) {
  const note = x.status === 'won' ? `${x.blockMin} minutes done.` : 'A smaller one pays 50% more now.';
  return showOutcome(x, x.eloDelta, { head: HEAD[x.reason], note: x.comeback && x.status === 'lost' ? '' : note });
}

const run = (change) => (b) => {
  const x = Sparks.byId(state, b.dataset.ref);
  try {
    change(x, Date.now());
  } catch (err) {
    toast(err.message);
  }
  commit();
};

async function stop(b) {
  const x = Sparks.byId(state, b.dataset.ref);
  if (!(await askConfirm('Stop this spark?', 'Stop', `It costs you ${Math.round(x.bet.lose)} Elo.`))) return;
  if (x.status !== 'open') return; // the time ran out meanwhile
  Sparks.stop(state, x, Date.now());
  save();
  showSpark(x);
  commit();
}

function next(b) {
  const { title, taskId, windowMin, blockMin } = Sparks.byId(state, b.dataset.ref);
  newSpark({ title, taskId, windowMin, blockMin: Sparks.BLOCKS.includes(blockMin) ? blockMin : Sparks.BLOCKS[0] });
}

function comeback(b) {
  const { title, taskId } = Sparks.byId(state, b.dataset.ref);
  newSpark({ title, taskId, blockMin: Sparks.SMALL, comeback: true });
}

/** Keys are the data-act of the buttons; data-ref is the id. */
export const sparkActions = {
  'spark-new': () => newSpark(),
  'spark-task': (b) => sparkTask(Tasks.byId(state, b.dataset.ref)),
  'spark-start': run((x, now) => Sparks.start(state, x, now)),
  'spark-cancel': run((x, now) => Sparks.cancel(state, x, now)),
  'spark-stop': stop,
  'spark-next': next,
  'spark-comeback': comeback,
};
