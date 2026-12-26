/*
 * Card packs. The plain cards are in packs/<pack id>/, which git ignores:
 *   pack.json          { "name": "Star cards", "price": 500 }, the price in bronze
 *   back.svg           the back of its cards
 *   01-name.svg ...    one card each; <title> is its name and <desc> the text under it. The number is its id: never reuse one.
 * All drawings are 240 x 336, with their own colours and no links to other files.
 *
 * npm run packs         seal them into public/packs and list them in src/logic/packs.json; commit both
 * npm run packs open    write the plain cards of every sealed pack back into packs/
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { seal, unseal } from '../src/logic/seal.js';

const PLAIN = 'packs',
  SEALED = 'public/packs',
  LIST = 'src/logic/packs.json';
const list = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : [];

const tag = (svg, name) => svg.match(new RegExp(`<${name}>([^<]+)</${name}>`))?.[1].trim();

function check(path, svg, isCard) {
  const wrong =
    (!/<svg[^>]*viewBox="0 0 240 336"/.test(svg) && 'needs viewBox="0 0 240 336"') ||
    (!/<svg[^>]*xmlns=/.test(svg) && 'needs the xmlns of an SVG file') ||
    (/<script|<foreignObject|(href|src)\s*=\s*["'](?!#)|url\(["']?(?!#)/i.test(svg) &&
      'must not load or run anything') ||
    (isCard && !(tag(svg, 'title') && tag(svg, 'desc')) && 'needs a <title> and a <desc>');
  if (wrong) throw new Error(`${path} ${wrong}`);
}

/** Seals one drawing. The file name comes from what is in it and says nothing about the card. */
async function sealFile(path, isCard) {
  const svg = readFileSync(path, 'utf8');
  check(path, svg, isCard);
  const bytes = await seal(svg),
    file = createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.bin';
  writeFileSync(`${SEALED}/${file}`, bytes);
  return file;
}

async function sealPack(id) {
  const dir = `${PLAIN}/${id}`,
    { name, price } = JSON.parse(readFileSync(`${dir}/pack.json`, 'utf8'));
  if (!name || !(price > 0)) throw new Error(`${dir}/pack.json needs a name and a price`);
  const cards = [];
  for (const f of readdirSync(dir).sort()) {
    const no = f.match(/^(\d+)-.*\.svg$/)?.[1];
    if (no) cards.push({ id: `${id}-${no}`, file: await sealFile(`${dir}/${f}`, true) });
  }
  const ids = new Set(cards.map((c) => c.id));
  if (!cards.length || ids.size < cards.length) throw new Error(`${dir} needs cards, each with its own number`);
  const gone = list.find((p) => p.id === id)?.cards.filter((c) => !ids.has(c.id)) || [];
  if (gone.length) throw new Error(`${dir} has lost ${gone.map((c) => c.id).join(', ')}, which people may own`);
  return { id, name, price, back: await sealFile(`${dir}/back.svg`), cards };
}

/** Packs without a folder here stay as they are; new ones go to the end. */
async function sealAll() {
  mkdirSync(SEALED, { recursive: true });
  const folders = existsSync(PLAIN) ? readdirSync(PLAIN).filter((d) => existsSync(`${PLAIN}/${d}/pack.json`)) : [];
  for (const id of folders) {
    const pack = await sealPack(id),
      at = list.findIndex((p) => p.id === id);
    if (at < 0) list.push(pack);
    else list[at] = pack;
    console.log(`${pack.name}: ${pack.cards.length} cards`);
  }
  writeFileSync(LIST, JSON.stringify(list, null, 2) + '\n');
  const used = new Set(list.flatMap((p) => [p.back, ...p.cards.map((c) => c.file)]));
  for (const f of readdirSync(SEALED)) if (f.endsWith('.bin') && !used.has(f)) unlinkSync(`${SEALED}/${f}`);
}

async function openAll() {
  for (const { id, name, price, back, cards } of list) {
    const dir = `${PLAIN}/${id}`;
    if (existsSync(dir)) {
      console.log(`${dir} is already there, left alone`);
      continue;
    }
    mkdirSync(dir, { recursive: true });
    const plain = (file) => unseal(new Uint8Array(readFileSync(`${SEALED}/${file}`)));
    writeFileSync(`${dir}/pack.json`, JSON.stringify({ name, price }, null, 2) + '\n');
    writeFileSync(`${dir}/back.svg`, await plain(back));
    for (const c of cards) {
      const svg = await plain(c.file),
        slug = tag(svg, 'title')
          .normalize('NFD')
          .replace(/[^\w ]/g, '')
          .trim()
          .toLowerCase()
          .replace(/ +/g, '-');
      writeFileSync(`${dir}/${c.id.slice(id.length + 1)}-${slug || 'card'}.svg`, svg);
    }
    console.log(`${dir}: ${cards.length} cards`);
  }
}

await (process.argv[2] === 'open' ? openAll() : sealAll());
