/* What you can do with an abstain bet: check in, admit a slip, end it early. */
import * as Abstain from '../logic/abstain.js';
import { askConfirm, askMenu } from './dialogs.js';
import * as Tasks from '../logic/tasks.js';
import { toast } from './dom.js';
import { coins, signed } from './html.js';
import { lockIn, showOutcome } from './motion.js';
import { commit } from './render.js';
import { save, state } from './state.js';

const of = (b) => Abstain.byId(state, b.dataset.ref);
/** The stake of the clean parts. */
const freed = (a) => a.bet.lose * Abstain.cleanCount(a);
const score = (a) => `${Abstain.cleanCount(a)} of ${a.segs.length} clean.`;

/** Do it, or say why not. */
function attempt(change) {
  try {
    change(Date.now());
    return true;
  } catch (err) {
    toast(err.message);
    commit();
    return false;
  }
}

function clean(a, all) {
  const before = state.user.coins;
  if (!attempt((now) => Abstain.clean(state, a, now, all))) return;
  save();
  if (a.status === 'open') toast(`${signed(state.user.coins - before)}. Keep going.`);
  else
    showOutcome(a, a.delta, {
      back: freed(a),
      head: a.segs.every((s) => s.status === 'clean') ? 'You held out.' : score(a),
    });
  commit();
}

async function slip(b) {
  const a = of(b);
  let s;
  if (!attempt((now) => (s = Abstain.slip(state, a, now)))) return;
  save();
  const shown = showOutcome({ id: a.id, title: a.title, status: 'lost' }, s.delta, {
    head: 'I called it.',
    note: a.status === 'open' ? 'Only this part is lost. The bet goes on.' : score(a),
  });
  commit();
  await shown;
  if (a.comeback || Abstain.open(state).some((x) => x.comeback && x.habit === a.habit)) return;
  if (!(await askConfirm('Clean for the next 30 minutes?', 'Take the bet', 'A small bet that pays 50% more.'))) return;
  const c = Abstain.comeback(state, a, Date.now());
  if (!c) return toast(Tasks.NO_COINS);
  commit();
  lockIn([c.id]);
}

async function menu(b) {
  const a = of(b),
    now = Date.now();
  const act = await askMenu(
    a.title,
    [
      Abstain.isFree(a, now) && ['cancel', 'Cancel bet', 'free in the first 5 minutes'],
      ['end', 'End it now', Abstain.slippable(a, now) || now < a.start ? `costs ${coins(a.bet.lose)} coins` : 'free'],
    ].filter(Boolean),
  );
  if (!act || a.status !== 'open') return;
  if (act === 'cancel') {
    if (attempt((t) => Abstain.cancel(state, a, t))) toast('Bet cancelled.');
    return commit();
  }
  if (!(await askConfirm('End this bet?', 'End it', `“${a.title}” stops here. ${score(a)}`))) return;
  if (a.status !== 'open') return;
  Abstain.end(state, a, Date.now());
  save();
  showOutcome(a, a.delta, { back: freed(a), head: a.status === 'won' ? score(a) : 'I called it.' });
  commit();
}

/** Keys are the data-act of the buttons; data-ref is the id. */
export const abstainActions = {
  'abs-clean': (b) => clean(of(b)),
  'abs-all': (b) => clean(of(b), true),
  'abs-slip': slip,
  'abs-menu': menu,
};
