/* Keeps the phone's screen on. Not every browser can, and a low battery may forbid it: then the screen turns off as usual. */
let wanted = false;
let lock = null;

async function request() {
  if (!wanted || lock || !navigator.wakeLock || document.hidden) return;
  try {
    const got = await navigator.wakeLock.request('screen');
    if (!wanted || lock) return void got.release(); // closed, or asked twice, while waiting
    lock = got;
    got.addEventListener('release', () => {
      if (lock === got) lock = null;
    });
  } catch {
    // not allowed now
  }
}

/** The browser lets go when the page is hidden, so ask again when it is back. */
export function keepAwake() {
  wanted = true;
  document.addEventListener('visibilitychange', request);
  request();
}

export function letSleep() {
  wanted = false;
  document.removeEventListener('visibilitychange', request);
  if (lock) lock.release();
  lock = null;
}
