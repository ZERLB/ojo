import { inflateSync } from 'node:zlib';

/** Read a PNG of the browser (8 bits, RGB or RGBA) into `{ width, height, channels, data }`. */
export function decode(png) {
  let [width, height, channels] = [0, 0, 0];
  const parts = [];
  for (let at = 8; at < png.length; ) {
    const size = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    if (type === 'IHDR') {
      [width, height] = [png.readUInt32BE(at + 8), png.readUInt32BE(at + 12)];
      channels = { 2: 3, 6: 4 }[png[at + 17]];
      if (png[at + 16] !== 8 || !channels || png[at + 20]) throw new Error('This PNG is of a kind that ojo does not read.');
    } else if (type === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const row = width * channels;
  const data = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1) + 1;
    const to = y * row;
    const filter = raw[from - 1];
    const above = to - row; // the row above. The first one has none, and reading there gives undefined: | 0 makes it a zero
    if (filter === 0) data.set(raw.subarray(from, from + row), to);
    else if (filter === 1) {
      for (let i = 0; i < channels; i++) data[to + i] = raw[from + i];
      for (let i = channels; i < row; i++) data[to + i] = raw[from + i] + data[to + i - channels];
    } else if (filter === 2) {
      for (let i = 0; i < row; i++) data[to + i] = raw[from + i] + (data[above + i] | 0);
    } else {
      for (let i = 0; i < row; i++) {
        const left = i >= channels ? data[to + i - channels] : 0;
        const up = data[above + i] | 0;
        const corner = i >= channels ? data[above + i - channels] | 0 : 0;
        let guess = (left + up) >> 1;
        if (filter === 4) {
          const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
          guess = a <= b && a <= c ? left : b <= c ? up : corner;
        }
        data[to + i] = raw[from + i] + guess;
      }
    }
  }
  return { width, height, channels, data };
}

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const luminance = ([r, g, b]) => 0.2126 * LINEAR[r] + 0.7152 * LINEAR[g] + 0.0722 * LINEAR[b];
const mix = (over, under, alpha) => over.map((c, i) => Math.round(c * alpha + under[i] * (1 - alpha)));
export const hex = (color) => `#${color.map((c) => c.toString(16).padStart(2, '0')).join('')}`;

/** The contrast between two colors, from 1 to 21, as WCAG defines it. */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * What changed from one photo to the next one of the same place: how many pixels, how many of them enough to be seen, and
 * the most that one of them changed. 3:1 with what was there is what WCAG asks of the mark of the keyboard.
 */
export function changed(before, after) {
  if (before.width !== after.width || before.height !== after.height) return { pixels: Infinity, clear: Infinity, ratio: 21 };
  const [one, other] = [before.data, after.data];
  let [pixels, clear, most] = [0, 0, 1];
  for (let i = before.width * before.height, a = 0, b = 0; i > 0; i--, a += before.channels, b += after.channels) {
    if (one[a] === other[b] && one[a + 1] === other[b + 1] && one[a + 2] === other[b + 2]) continue;
    const ratio = contrast([one[a], one[a + 1], one[a + 2]], [other[b], other[b + 1], other[b + 2]]);
    pixels++;
    if (ratio >= 3) clear++;
    if (ratio > most) most = ratio;
  }
  return { pixels, clear, ratio: Math.floor(most * 100) / 100 };
}

/** The closest color to `color` that can be read on `under`, or null when only another background would do. */
function readable(color, under, need) {
  const ends = [[0, 0, 0], [255, 255, 255]].sort((a, b) => contrast(b, under) - contrast(a, under));
  for (let t = 0.02; t <= 1; t += 0.02) {
    for (const end of ends) {
      const next = mix(end, color, t);
      if (contrast(next, under) >= need) return next;
    }
  }
  return null;
}

/**
 * Compare a line of text with the pixels that are behind it. `image` is the page without its letters.
 * A quarter of what is behind has to fall short: a photo always has some pixel that does.
 */
export function measure(image, { box, color, need }) {
  const [left, top] = [Math.max(0, Math.floor(box.left)), Math.max(0, Math.floor(box.top))];
  const [right, bottom] = [Math.min(image.width, Math.ceil(box.right)), Math.min(image.height, Math.ceil(box.bottom))];
  if (right - left < 2 || bottom - top < 2) return null;
  const step = Math.max(1, Math.floor(Math.sqrt(((right - left) * (bottom - top)) / 4000)));
  const colors = new Map();
  let total = 0;
  for (let y = top; y < bottom; y += step) {
    for (let x = left; x < right; x += step) {
      const at = (y * image.width + x) * image.channels;
      const key = (image.data[at] << 16) | (image.data[at + 1] << 8) | image.data[at + 2];
      colors.set(key, (colors.get(key) ?? 0) + 1);
      total++;
    }
  }
  const seen = [...colors].map(([key, times]) => {
    const under = [key >> 16, (key >> 8) & 255, key & 255];
    const text = mix(color.slice(0, 3), under, color[3]);
    return { under, text, times, ratio: contrast(text, under) };
  });
  seen.sort((a, b) => a.ratio - b.ratio);
  let count = 0;
  const worst = seen.find(({ times }) => (count += times) >= total / 4);
  if (worst.ratio >= need) return null;
  const better = readable(worst.text, worst.under, need);
  return { ratio: Math.floor(worst.ratio * 100) / 100, ink: hex(worst.text), under: hex(worst.under), better: better && hex(better), varied: colors.size > 40 };
}
