/*
 * Scrambles the card files, so nobody sees a card by browsing the site or the repository before drawing it.
 * It is a curtain, not a safe: the app has to open the files itself, so the key ships with it.
 * scripts/packs.mjs seals, the app opens. Changing the key means sealing every pack again.
 */
const PHRASE = 'dare-you: no peeking at the cards';
const IV = 12; // bytes in front of the data

const digest = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const key = async () =>
  crypto.subtle.importKey('raw', await digest(new TextEncoder().encode(PHRASE)), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);

/** The same text always gives the same bytes, so sealing again changes only the files of changed cards. */
export async function seal(text) {
  const data = new TextEncoder().encode(text),
    iv = (await digest(data)).slice(0, IV);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), data));
  const out = new Uint8Array(IV + sealed.length);
  out.set(iv);
  out.set(sealed, IV);
  return out;
}

/** bytes: a Uint8Array. Throws when they are damaged. */
export async function unseal(bytes) {
  const iv = bytes.slice(0, IV);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(), bytes.slice(IV)));
}
