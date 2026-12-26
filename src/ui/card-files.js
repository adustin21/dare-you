/* Fetches the sealed cards and opens them. Only ask for cards the player has, or for the back of a pack. */
import { unseal } from '../logic/seal.js';

const opened = new Map(); // file -> { url, name, about }
const loading = new Map(); // file -> promise

/** What is on a card, or undefined while it isn't loaded. */
export const card = (file) => opened.get(file);

async function open(file) {
  const r = await fetch(`packs/${file}`);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  const svg = await unseal(new Uint8Array(await r.arrayBuffer()));
  const text = (tag, doc) => doc.querySelector(`svg > ${tag}`)?.textContent.trim() || '';
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  // shown as an image, so a drawing can't run anything or clash with the page
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  opened.set(file, { url, name: text('title', doc), about: text('desc', doc) });
}

/** Resolves to what is on the card, or undefined when it can't be loaded; asking again tries again. */
export async function loadCard(file) {
  if (!opened.has(file)) {
    if (!loading.has(file)) loading.set(file, open(file));
    try {
      await loading.get(file);
    } catch (err) {
      console.warn('card', err);
    }
    loading.delete(file);
  }
  return opened.get(file);
}

/** Resolves to true when there is something new to show. */
export async function loadCards(files) {
  const missing = files.filter((f) => !opened.has(f));
  const got = await Promise.all(missing.map(loadCard));
  return got.some(Boolean);
}
