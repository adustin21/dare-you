import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

const publicFiles = () =>
  readdirSync('public', { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative('public', join(f.parentPath, f.name)));

/** Puts the list of built files into sw.js, so offline use can't miss one. */
const serviceWorkerFiles = () => ({
  name: 'service-worker-files',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const built = Object.keys(bundle).filter((f) => f !== 'sw.js' && !f.endsWith('.map'));
    const files = ['./', ...built, ...publicFiles()];
    const sw = bundle['sw.js'];
    if (!sw.code.includes('__SHELL__')) this.error('sw.js has no __SHELL__ to fill in');
    sw.code = sw.code.replace('__SHELL__', () => JSON.stringify(files));
  },
});

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(pkg.version) },
  plugins: [serviceWorkerFiles()],
  build: {
    rolldownOptions: {
      input: { index: 'index.html', sw: 'src/sw.js' },
      output: { entryFileNames: (c) => (c.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
  test: { include: ['tests/**/*.test.js'] },
});
