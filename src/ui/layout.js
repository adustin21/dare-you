/* Sizes that CSS can't work out: the dock above the on-screen keyboard, and the growing input. */
import { el } from './dom.js';

export function fitDock() {
  const vv = window.visualViewport,
    root = document.documentElement;
  if (vv) {
    const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    el.dock.style.bottom = offset + 'px';
    document.body.classList.toggle('kbd', offset > 80);
    root.style.setProperty('--vvh', vv.height + 'px');
  }
  root.style.setProperty('--dock-h', el.dock.offsetHeight + 'px');
}

export function autogrow() {
  el.input.style.height = 'auto';
  el.input.style.height = el.input.scrollHeight + 'px';
}

export function watchLayout() {
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fitDock);
    visualViewport.addEventListener('scroll', fitDock);
  }
  window.addEventListener('resize', fitDock);
  if ('ResizeObserver' in window) new ResizeObserver(fitDock).observe(el.dock);
}
