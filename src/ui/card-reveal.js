/*
 * The big moment of a draw: a star falls, hits, and changes shape until it is your card.
 * Gold stands for a card you didn't have, silver for a spare one. It is always true: no hint of something you didn't get.
 */
import { between, footer, impact, many, playMoment, stars } from './big-moment.js';
import { loadCard } from './card-files.js';
import { esc } from './html.js';
import { picture } from './view-cards.js';

const STREAKS = 26;

/** The sky rushing past while the star falls. */
const streak = () =>
  `<i style="--x:${between(0, 100).toFixed(1)}%;--long:${between(40, 160).toFixed(0)}px;--for:${between(450, 1000).toFixed(0)}ms;--at:${between(0, 900).toFixed(0)}ms"></i>`;

const drawScreen = (c, { label, note }) => `
  <div class="pull-sky" aria-hidden="true">${stars()}${many(STREAKS, streak)}</div>
  <div class="pull-wash" aria-hidden="true"></div>
  <div class="pull-stage" aria-hidden="true">${impact()}
    <div class="pull-fall"><i class="pull-tail"></i><i class="pull-star"></i></div>
    <div class="pull-lift"><div class="pull-card"><div class="pull-face">${picture(c.file)}<i class="pull-shine"></i></div>
      <div class="pull-back">${picture(c.pack.back)}</div></div><i class="pull-morph"></i></div>
  </div>
  <div class="pull-text" role="status"><span class="pull-tag">${esc(label)}</span><h2 id="pull-h"></h2><p></p>${note ? `<p>${esc(note)}</p>` : ''}</div>
  ${footer}`;

/** Fills in what is on the card, as soon as it is there. */
async function fill(screen, c) {
  const show = async (img, file) => {
    const got = await loadCard(file);
    if (got) img.src = got.url;
    return got;
  };
  const [got] = await Promise.all([
    show(screen.querySelector('.pull-face img'), c.file),
    show(screen.querySelector('.pull-back img'), c.pack.back),
  ]);
  screen.querySelector('h2').textContent = got ? got.name : `No. ${c.no}`;
  screen.querySelector('p').textContent = got
    ? got.about
    : "The card is yours, but its picture couldn't be loaded. Try again when you are online.";
}

/**
 * c: the card. from: the box it opens from. about: { fresh: you didn't have it, label, note: what to say about it }.
 * Resolves when it is closed.
 */
export function showDraw(c, from, about) {
  const { screen, closed } = playMoment(about.fresh ? 'fresh' : '', from, drawScreen(c, about));
  fill(screen, c);
  return closed;
}
