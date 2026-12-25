/* New versions: look for one now and whenever the app comes back to the front; offer a reload, never force one. */
import { MIN } from '../logic/dates.js';
import { el } from './dom.js';

function offer(version) {
  const bar = el.update;
  if (bar.hidden)
    bar.innerHTML = '<span></span><m3e-button class="btn text" variant="text" size="small">Reload</m3e-button>';
  bar.firstChild.textContent = `Version ${version} is ready.`;
  bar.lastChild.onclick = () => location.reload();
  bar.hidden = false;
}

export async function watchForUpdates() {
  if (!import.meta.env.PROD) return; // no service worker in development
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  const sw = navigator.serviceWorker;
  sw.addEventListener('message', (ev) => {
    const version = ev.data && ev.data.version;
    if (version && version !== __VERSION__) offer(version);
  });
  sw.startMessages();
  try {
    const reg = await sw.register('sw.js', { updateViaCache: 'none' });
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      reg.update().catch(() => {}); // offline: try again next time
      if (sw.controller) sw.controller.postMessage('version?');
    };
    document.addEventListener('visibilitychange', check);
    setInterval(check, 60 * MIN);
    check();
  } catch {
    /* no service worker: the app still works, only without updates and offline use */
  }
}
