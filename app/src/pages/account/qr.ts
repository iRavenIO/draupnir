// A small QR encoder (ISO/IEC 18004): byte mode, error correction level M, versions 1 to 40. It
// draws the address of an authenticator app in the page, so that the secret goes nowhere else.

// Per version from 1: error correction codewords of each block, and the number of blocks.
const ECC = [
  10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28,
  28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
];
const BLOCKS = [
  1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26,
  28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
];

const bit = (value: number, at: number) => ((value >>> at) & 1) === 1;

/** The product of two elements of GF(256) with the polynomial 0x11D. */
function times(a: number, b: number): number {
  let result = 0;
  for (let at = 7; at >= 0; at -= 1) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((b >>> at) & 1) * a;
  }
  return result;
}

/** The Reed-Solomon codewords of `data`. */
export function correction(data: number[], length: number): number[] {
  let divisor = [1];
  let root = 1;
  for (let i = 0; i < length; i += 1) {
    const next = [...divisor, 0];
    divisor.forEach((one, at) => (next[at + 1]! ^= times(one, root)));
    divisor = next;
    root = times(root, 2);
  }
  const rest = new Array<number>(length).fill(0);
  for (const one of data) {
    const factor = one ^ rest.shift()!;
    rest.push(0);
    rest.forEach((_, at) => (rest[at]! ^= times(divisor[at + 1]!, factor)));
  }
  return rest;
}

/** The 15 bits that say the level (M) and the mask, with their own correction. */
export function formatBits(mask: number): number {
  let rest = mask;
  for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  return ((mask << 10) | rest) ^ 0x5412;
}

/** The 18 bits that say the version, from version 7 on. */
export function versionBits(version: number): number {
  let rest = version;
  for (let i = 0; i < 12; i += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
  return (version << 12) | rest;
}

/** The codewords a version holds, data and correction together. */
function room(version: number): number {
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const across = Math.floor(version / 7) + 2;
    modules -= (25 * across - 10) * across - 55;
    if (version >= 7) modules -= 36;
  }
  return Math.floor(modules / 8);
}

const dataRoom = (version: number) => room(version) - ECC[version - 1]! * BLOCKS[version - 1]!;

function codewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let at = length - 1; at >= 0; at -= 1) bits.push((value >>> at) & 1);
  };
  push(4, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  const size = dataRoom(version) * 8;
  push(0, Math.min(4, size - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < size; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = Array.from({ length: size / 8 }, (_, i) =>
    bits.slice(i * 8, i * 8 + 8).reduce((sum, one) => (sum << 1) | one, 0),
  );

  // The blocks are not all of one length; the longer ones come last.
  const count = BLOCKS[version - 1]!;
  const short = Math.floor(data.length / count);
  const shorts = count - (data.length % count);
  let from = 0;
  const blocks = Array.from({ length: count }, (_, i) => {
    const block = data.slice(from, (from += short + (i < shorts ? 0 : 1)));
    return { block, check: correction(block, ECC[version - 1]!) };
  });
  const result: number[] = [];
  for (let at = 0; at <= short; at += 1) {
    for (const { block } of blocks) if (at < block.length) result.push(block[at]!);
  }
  for (let at = 0; at < ECC[version - 1]!; at += 1) {
    for (const { check } of blocks) result.push(check[at]!);
  }
  return result;
}

function alignments(version: number, size: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let at = size - 7; result.length < count; at -= step) result.splice(1, 0, at);
  return result;
}

const MASKS: ((x: number, y: number) => number)[] = [
  (x, y) => (x + y) % 2,
  (_, y) => y % 2,
  (x) => x % 3,
  (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
  (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

/** How hard a drawing is to read: long runs, blocks of one colour, and too much of one colour. */
function penalty(grid: boolean[][]): number {
  const size = grid.length;
  let result = 0;
  let dark = 0;
  for (let a = 0; a < size; a += 1) {
    let row = 1;
    let column = 1;
    for (let b = 0; b < size; b += 1) {
      if (grid[a]![b]) dark += 1;
      if (b === 0) continue;
      row = grid[a]![b] === grid[a]![b - 1] ? row + 1 : 1;
      column = grid[b]![a] === grid[b - 1]![a] ? column + 1 : 1;
      for (const run of [row, column]) result += run === 5 ? 3 : run > 5 ? 1 : 0;
      if (a === 0) continue;
      const one = grid[a]![b];
      if (one === grid[a]![b - 1] && one === grid[a - 1]![b] && one === grid[a - 1]![b - 1]) {
        result += 3;
      }
    }
  }
  return result + Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
}

/** The modules of the code for `text`: rows of dark (true) and light. Throws when it is too long. */
export function qr(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= 40 && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataRoom(version) * 8) {
    version += 1;
  }
  if (version > 40) throw new Error('Too long for a QR code.');
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => {
    grid[y]![x] = dark;
    fixed[y]![x] = true;
  };

  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        const far = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, far !== 2 && far !== 4);
      }
    }
  }
  const spots = alignments(version, size);
  const last = spots.length - 1;
  spots.forEach((cx, i) =>
    spots.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }),
  );
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit(bits, i));
      set(b, a, bit(bits, i));
    }
  }
  const format = (mask: number) => {
    const bits = formatBits(mask);
    for (let i = 0; i <= 5; i += 1) set(8, i, bit(bits, i));
    set(8, 7, bit(bits, 6));
    set(8, 8, bit(bits, 7));
    set(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(bits, i));
    set(8, size - 8, true);
  };
  // Takes the places of the format bits before the data is laid.
  format(0);

  const data = codewords(bytes, version);
  let at = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (fixed[y]![x] || at >= data.length * 8) continue;
        grid[y]![x] = bit(data[at >>> 3]!, 7 - (at & 7));
        at += 1;
      }
    }
  }

  const flip = (mask: number) => {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (!fixed[y]![x] && MASKS[mask]!(x, y) === 0) grid[y]![x] = !grid[y]![x];
      }
    }
  };
  let best = { mask: 0, score: Infinity };
  for (let mask = 0; mask < MASKS.length; mask += 1) {
    flip(mask);
    format(mask);
    const score = penalty(grid);
    if (score < best.score) best = { mask, score };
    flip(mask);
  }
  flip(best.mask);
  format(best.mask);
  return grid;
}
