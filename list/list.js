// The SawDust shopping list on a phone (chunk 228c). The list is in the page's own address, after the #,
// which a browser never sends; the marks are in this browser's own storage. Nothing is sent anywhere.
//
// Version 1 of the format is read for as long as any SawDust 8.x is in use. What it is, and what the code
// for SawDust is, is written down in SawDust's PhoneListPayload.cs and PhoneCode.cs; the two sides are held
// together by tests/Woodshop.Core.Tests/PhoneList/vectors.json.

const VERSION = 1;
const MARK_BITS = 19;
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MOST_BYTES = 1 << 20; // No list is near this; a link made to fill the phone is.

// --- The list ------------------------------------------------------------------------------------------

const KINDS = { S: 'sheetGoods', L: 'lumber', H: 'hardware', D: 'derived' };

/** The list in a packed text: its name and its lines. Throws when it is not one. */
export function readList(packed) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(inflate(bytesOf(packed)));
  if (!text.endsWith('\n')) throw new Error('not the whole of a list');

  const rows = text.slice(0, -1).split('\n');
  return { designName: rows[0], lines: rows.slice(1).map(readLine) };
}

function readLine(row) {
  const fields = row.split('\t');
  const field = (i) => fields[i] || '';
  const count = (text) => {
    if (!/^[0-9]{1,9}$/.test(text)) throw new Error('not a count');
    return Number(text);
  };
  if (!Object.prototype.hasOwnProperty.call(KINDS, field(0))) throw new Error('no such kind of line');

  return {
    kind: KINDS[field(0)],
    quantity: field(1) === '' ? null : count(field(1)),
    bought: field(2) === '' ? 0 : count(field(2)),
    description: field(3),
    detail: field(4),
    priceEach: field(5) === '' ? null : Number(field(5)),
  };
}

/** The list's own mark, which the code carries. */
export function markOf(packed) {
  let hash = 2166136261;
  for (let i = 0; i < packed.length; i++) hash = Math.imul(hash ^ packed.charCodeAt(i), 16777619);
  hash >>>= 0;

  return (hash >>> MARK_BITS) ^ (hash & ((1 << MARK_BITS) - 1));
}

/** What "all of it" is for a line. */
export const wholeOf = (line) => Math.max(1, line.quantity === null ? 1 : line.quantity);

function bytesOf(base64url) {
  if (!/^[A-Za-z0-9_-]+$/.test(base64url)) throw new Error('not base64url');
  const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes = [];
  let held = 0;
  let bits = 0;

  for (const character of base64url) {
    held = ((held << 6) | digits.indexOf(character)) & 0xffff;
    bits += 6;
    if (bits >= 8) bytes.push((held >> (bits -= 8)) & 255);
  }

  return Uint8Array.from(bytes);
}

// --- Raw deflate (RFC 1951), so that an older phone needs nothing newer -----------------------------------

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BACK_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const BACK_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const LENGTHS_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export function inflate(source) {
  const out = [];
  let at = 0; // In bits.

  const bits = (count) => {
    let value = 0;
    for (let i = 0; i < count; i++, at++) {
      if (at >> 3 >= source.length) throw new Error('cut short');
      value |= ((source[at >> 3] >> (at & 7)) & 1) << i;
    }
    return value;
  };

  const put = (byte) => {
    if (out.length >= MOST_BYTES) throw new Error('too large');
    out.push(byte);
  };

  // A code is read a bit at a time: how many codes there are of each length is all that takes.
  const tree = (lengths) => {
    const counts = new Array(16).fill(0);
    for (const length of lengths) counts[length]++;
    counts[0] = 0;
    const starts = [0];
    for (let i = 1; i < 16; i++) starts[i] = starts[i - 1] + counts[i - 1];
    const symbols = [];
    lengths.forEach((length, symbol) => { if (length) symbols[starts[length]++] = symbol; });
    return { counts, symbols };
  };

  const symbol = ({ counts, symbols }) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length < 16; length++) {
      code |= bits(1);
      if (code - first < counts[length]) return symbols[index + code - first];
      index += counts[length];
      first = (first + counts[length]) << 1;
      code <<= 1;
    }
    throw new Error('no such code');
  };

  for (let last = 0; !last;) {
    last = bits(1);
    const kind = bits(2);

    if (kind === 0) {
      at = (at + 7) & ~7;
      const length = bits(16);
      if (bits(16) !== (length ^ 0xffff)) throw new Error('bad stored block');
      for (let i = 0; i < length; i++) put(bits(8));
      continue;
    }

    let words;
    let backs;

    if (kind === 1) {
      words = tree(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
      backs = tree(new Array(30).fill(5));
    } else if (kind === 2) {
      const wordCount = bits(5) + 257;
      const backCount = bits(5) + 1;
      const lengthCount = bits(4) + 4;
      const small = new Array(19).fill(0);
      for (let i = 0; i < lengthCount; i++) small[LENGTHS_ORDER[i]] = bits(3);
      const lengthTree = tree(small);
      const lengths = [];
      while (lengths.length < wordCount + backCount) {
        const next = symbol(lengthTree);
        if (next < 16) { lengths.push(next); continue; }
        if (next === 16 && lengths.length === 0) throw new Error('nothing to repeat');
        const value = next === 16 ? lengths[lengths.length - 1] : 0;
        const times = next === 16 ? 3 + bits(2) : next === 17 ? 3 + bits(3) : 11 + bits(7);
        for (let i = 0; i < times; i++) lengths.push(value);
      }
      if (lengths.length !== wordCount + backCount) throw new Error('too many lengths');
      words = tree(lengths.slice(0, wordCount));
      backs = tree(lengths.slice(wordCount));
    } else {
      throw new Error('no such block');
    }

    for (let next = symbol(words); next !== 256; next = symbol(words)) {
      if (next < 256) { put(next); continue; }
      if (next > 285) throw new Error('no such length');
      const length = LENGTH_BASE[next - 257] + bits(LENGTH_BITS[next - 257]);
      const far = symbol(backs);
      if (far > 29) throw new Error('no such distance');
      const back = BACK_BASE[far] + bits(BACK_BITS[far]);
      if (back > out.length) throw new Error('before the start');
      for (let i = 0; i < length; i++) put(out[out.length - back]);
    }
  }

  return Uint8Array.from(out);
}

// --- The code for SawDust --------------------------------------------------------------------------------

/** The code for these counts, in groups of four. PhoneCode.cs says what each bit is. */
export function codeFor(mark, lines, counts) {
  const bits = [];
  const write = (value, count) => { for (let i = count - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  const isWhole = (i) => counts[i] >= wholeOf(lines[i]);

  write(mark, MARK_BITS);
  lines.forEach((_, i) => write(isWhole(i) ? 1 : 0, 1));

  const inPart = lines.map((_, i) => i).filter((i) => wholeOf(lines[i]) > 1 && !isWhole(i));
  inPart.forEach((line, place) => {
    if (counts[line] <= 0) return;
    write(1, 1);
    write(place, bitsFor(inPart.length));
    write(counts[line] - 1, bitsFor(wholeOf(lines[line]) - 1));
  });
  write(0, 1);

  const symbols = [VERSION];
  for (let i = 0; i < bits.length; i += 5) {
    symbols.push([0, 1, 2, 3, 4].reduce((value, j) => (value << 1) | (bits[i + j] || 0), 0));
  }

  return symbols.concat(checkOf(symbols)).map((s) => ALPHABET[s]).join('').match(/.{1,4}/g).join(' ');
}

const bitsFor = (choices) => (choices <= 1 ? 0 : 32 - Math.clz32(choices - 1));

function checkOf(symbols) {
  const divisor = [14, 29, 10];
  let check = [0, 0, 0];
  for (const symbol of symbols) {
    const lead = symbol ^ check[0];
    check = divisor.map((d, i) => (check[i + 1] || 0) ^ multiply(lead, d));
  }
  return check;
}

function multiply(a, b) {
  let product = 0;
  for (let bit = 4; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >> 4) * 0b100101);
    if ((b >> bit) & 1) product ^= a;
  }
  return product;
}

// --- What this phone keeps ---------------------------------------------------------------------------------

const KEPT = 5;
const STORE = 'sawdust-shopping-lists';

/** The lists kept in `storage`, the last opened first. What cannot be read is as good as not there. */
export function keptLists(storage) {
  try {
    const kept = JSON.parse(storage.getItem(STORE));
    return Array.isArray(kept) ? kept.filter((k) => k && typeof k.packed === 'string' && Array.isArray(k.counts)) : [];
  } catch (error) {
    return [];
  }
}

/** Keeps a list's counts, as the last opened. Answers whether the browser took them. */
export function keep(storage, packed, counts) {
  try {
    const kept = keptLists(storage).filter((k) => k.packed !== packed);
    storage.setItem(STORE, JSON.stringify([{ mark: markOf(packed), packed, counts }, ...kept].slice(0, KEPT)));
    return true;
  } catch (error) {
    return false;
  }
}

/** The counts to start from: this phone's own, or, with none that fit, those the list was sent with. */
export function countsFor(storage, packed, lines) {
  const kept = keptLists(storage).find((k) => k.packed === packed);
  const fits = kept && kept.counts.length === lines.length
    && kept.counts.every((c, i) => Number.isInteger(c) && c >= 0 && c <= wholeOf(lines[i]));

  return fits ? kept.counts.slice() : lines.map((line) => Math.min(line.bought, wholeOf(line)));
}

/** What an address holds: 'none', 'newer', 'broken', or 'list' with the packed text and the list. */
export function readAddress(hash) {
  if (hash === '' || hash === '#') return { state: 'none' };
  const match = /^#([0-9]+)\.(.*)$/.exec(hash);
  if (!match) return { state: 'broken' };
  if (Number(match[1]) > VERSION) return { state: 'newer' };
  if (Number(match[1]) !== VERSION) return { state: 'broken' };

  try {
    return { state: 'list', packed: match[2], list: readList(match[2]) };
  } catch (error) {
    return { state: 'broken' };
  }
}

/** "$6.25", and "$0.045" for a screw priced by the thousand. */
export function money(amount) {
  const exact = String(Number(amount.toFixed(10)));
  const decimals = (exact.split('.')[1] || '').length;
  return '$' + (exact.includes('e') || decimals < 2 ? amount.toFixed(2) : exact);
}

// --- The page --------------------------------------------------------------------------------------------

const HEADINGS = { sheetGoods: 'Sheet goods', lumber: 'Lumber', hardware: 'Hardware' };

const MESSAGES = {
  none: ['There is no list on this phone yet.',
    'In SawDust Design Tool, open a design’s shopping list and click Send to Phone…. Then point this phone’s camera at the code on the screen.'],
  newer: ['This list was made by a newer SawDust. Reload this page where you have signal.'],
  broken: ['This link does not hold a whole shopping list.',
    'Point the camera at the code in SawDust again, or copy the whole link again.'],
};

function start() {
  const by = (id) => document.getElementById(id);
  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text; // Words from a link are only ever text.
    return element;
  };

  // Asking for the storage can itself be refused.
  let storage = null;
  try { storage = window.localStorage; } catch (error) { storage = null; }

  let packed = '';
  let lines = [];
  let counts = [];
  let rows = [];

  const open = () => {
    let found = readAddress(location.hash);

    if (found.state === 'none') {
      const last = keptLists(storage)[0];
      if (last) {
        // The address is made whole again, so that the list is in it if the storage is ever cleared.
        history.replaceState(null, '', '#' + VERSION + '.' + last.packed);
        found = readAddress(location.hash);
      }
    }

    const isList = found.state === 'list';
    by('list').hidden = !isList;
    by('message').hidden = isList;
    by('message').replaceChildren(...(MESSAGES[found.state] || []).map((words) => make('p', '', words)));
    by('title').textContent = (isList && found.list.designName) || 'Shopping list';
    if (found.state === 'newer') lookForNewerPage();
    if (!isList) return;

    packed = found.packed;
    lines = found.list.lines;
    counts = countsFor(storage, packed, lines);
    document.title = (found.list.designName || 'Shopping list') + ' — SawDust Design Tool';
    build();
    show();
  };

  const build = () => {
    const sections = by('sections');
    sections.replaceChildren();
    rows = lines.map(row);

    for (const kind of Object.keys(HEADINGS)) {
      const mine = rows.filter((r) => r.line.kind === kind);
      const derived = kind === 'hardware' ? rows.filter((r) => r.line.kind === 'derived') : [];
      if (mine.length + derived.length === 0) continue;

      const section = make('section');
      section.append(make('h2', '', HEADINGS[kind]));
      const add = (some) => {
        if (some.length === 0) return;
        const list = make('ul');
        list.setAttribute('role', 'list');
        list.append(...some.map((r) => r.element));
        section.append(list);
      };
      add(mine);
      if (derived.length > 0) section.append(make('h3', '', 'Counted from the design’s joints and hinges'));
      add(derived);
      sections.append(section);
    }
  };

  const row = (line, i) => {
    const whole = wholeOf(line);
    const element = make('li');
    const label = make('label');
    const box = make('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => set(i, box.checked ? whole : 0));

    const words = make('span', 'words');
    words.append(make('span', 'name', (line.quantity === null ? '' : line.quantity + ' × ') + line.description));
    if (line.detail) words.append(make('small', '', line.detail));
    if (line.priceEach !== null) words.append(make('small', '', money(line.priceEach) + (whole > 1 ? ' each' : '')));
    label.append(box, words);
    element.append(label);

    let steps = null;
    if (whole > 1) {
      const group = make('div', 'steps');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'How many bought, ' + line.description);
      const step = (text, name, by) => {
        const button = make('button', '', text);
        button.type = 'button';
        button.setAttribute('aria-label', name + ', ' + line.description);
        button.addEventListener('click', () => set(i, counts[i] + by));
        return button;
      };
      steps = { fewer: step('−', 'One fewer', -1), count: make('output'), more: step('+', 'One more', 1) };
      group.append(steps.fewer, steps.count, steps.more);
      element.append(group);
    }

    return { line, whole, element, box, steps };
  };

  const set = (i, count) => {
    counts[i] = Math.min(Math.max(0, count), rows[i].whole);
    show();
  };

  const show = () => {
    const neededOnly = by('needed').checked;

    rows.forEach((r, i) => {
      const isWhole = counts[i] >= r.whole;
      r.box.checked = isWhole;
      r.box.indeterminate = counts[i] > 0 && !isWhole;
      r.element.classList.toggle('bought', isWhole);
      r.element.hidden = neededOnly && isWhole;
      if (!r.steps) return;
      r.steps.count.textContent = counts[i] + ' of ' + r.whole;
      r.steps.fewer.disabled = counts[i] === 0;
      r.steps.more.disabled = isWhole;
    });

    // A heading with nothing under it goes with its lines.
    for (const list of document.querySelectorAll('#sections ul')) {
      list.hidden = Array.from(list.children).every((c) => c.hidden);
      if (list.previousElementSibling.tagName === 'H3') list.previousElementSibling.hidden = list.hidden;
    }
    for (const section of document.querySelectorAll('#sections section')) {
      section.hidden = Array.from(section.querySelectorAll('ul')).every((l) => l.hidden);
    }

    const left = rows.filter((r, i) => counts[i] < r.whole).length;
    by('done').textContent = left === 0 ? 'Everything on this list is bought.'
      : (rows.length - left) + ' of ' + rows.length + ' lines bought.';
    by('code').replaceChildren(...codeFor(markOf(packed), lines, counts).split(' ').flatMap((group, i) =>
      (i === 0 ? [make('span', '', group)] : [document.createTextNode(' '), make('span', '', group)])));
    by('copied').textContent = '';
    by('unkept').hidden = keep(storage, packed, counts);
  };

  const code = () => codeFor(markOf(packed), lines, counts);

  by('needed').addEventListener('change', show);

  by('copy').addEventListener('click', () => {
    const say = (words) => { by('copied').textContent = words; };
    const byHand = () => {
      // An older browser, or one that refused: select it and ask for a copy the old way.
      getSelection().selectAllChildren(by('code'));
      say(document.execCommand('copy') ? 'Copied.' : 'Select the code to copy it.');
    };
    if (navigator.clipboard) navigator.clipboard.writeText(code()).then(() => say('Copied.'), byHand);
    else byHand();
  });

  by('share').hidden = !navigator.share;
  by('share').addEventListener('click', () => {
    navigator.share({ text: code() }).catch(() => {}); // Closing the sheet is a refusal, and no error.
  });

  window.addEventListener('hashchange', open);

  // Keeps the page's own files, so that it opens with no signal.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

  open();
}

/** Asks the browser to look again for the page's own files, and starts over once it has newer ones. */
function lookForNewerPage() {
  if (!('serviceWorker' in navigator)) return;
  const hadOne = navigator.serviceWorker.controller !== null;
  if (hadOne) navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  navigator.serviceWorker.getRegistration('./').then((r) => (r ? r.update() : undefined)).catch(() => {});
}

if (typeof document !== 'undefined') start();
