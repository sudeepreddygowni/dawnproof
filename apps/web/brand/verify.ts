import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import sharp from 'sharp';

const dir = new URL('../public/brand/', import.meta.url);
const load = (file: string) => readFile(new URL(file, dir));
const expected: Record<string, [number, number]> = {
  'logo.svg': [192, 32],
  'logo-light.svg': [192, 32],
  'logo-dark.svg': [192, 32],
  'wordmark.svg': [152, 32],
  'wordmark-light.svg': [152, 32],
  'wordmark-dark.svg': [152, 32],
  'symbol.svg': [32, 32],
  'symbol-monochrome.svg': [32, 32],
  'favicon.svg': [32, 32],
  'favicon-16x16.png': [16, 16],
  'favicon-32x32.png': [32, 32],
  'favicon-48x48.png': [48, 48],
  'apple-touch-icon.png': [180, 180],
  'icon-192.png': [192, 192],
  'icon-512.png': [512, 512],
  'og-image.png': [1200, 630],
  'github-banner.svg': [1600, 480],
  'github-banner.png': [1600, 480],
};
assert.deepEqual(new Set(await readdir(dir)), new Set([...Object.keys(expected), 'favicon.ico']));
for (const [file, dimensions] of Object.entries(expected)) {
  const bytes = await load(file);
  const image = sharp(bytes);
  const meta = await image.metadata();
  assert.equal(meta.format, file.split('.').at(-1), file);
  assert.deepEqual([meta.width, meta.height], dimensions, file);
  if (meta.format === 'svg') {
    const xml = bytes.toString();
    assert(xml.includes(`viewBox="0 0 ${dimensions.join(' ')}"`), file);
    assert.match(xml, /<title>dawnproof/);
    assert.doesNotMatch(xml, /<(?:text|script|image|foreignObject)\b|href=|font-family|@import/i, file);
  }
  const rgba = await image.ensureAlpha().raw().toBuffer();
  assert(
    rgba.some((v, i) => i % 4 === 0 && v !== rgba[0]),
    `${file} is blank`,
  );
  if (/^(?:logo|wordmark|symbol)/.test(file)) {
    assert.equal(rgba[3], 0, file);
    assert(
      rgba.some((v, i) => i % 4 === 3 && v === 255),
      file,
    );
  }
  if (/^(?:apple|icon-|og-image|github-banner)/.test(file)) {
    assert(
      rgba.every((v, i) => i % 4 !== 3 || v === 255),
      `${file} has transparent pixels`,
    );
  }
}

const ico = await load('favicon.ico');
assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, 3, 0]);
let offset = 54;
for (const [index, size] of [16, 32, 48].entries()) {
  const start = 6 + index * 16;
  assert.deepEqual([...ico.subarray(start, start + 8)], [size, size, 0, 0, 1, 0, 32, 0]);
  assert.equal(ico.readUInt32LE(start + 12), offset);
  const next = offset + ico.readUInt32LE(start + 8);
  assert(ico.subarray(offset, next).equals(await load(`favicon-${size}x${size}.png`)));
  offset = next;
}
assert.equal(offset, ico.length);

const icon = await sharp(await load('favicon-16x16.png'))
  .raw()
  .ensureAlpha()
  .toBuffer();
const rgb = (x: number, y: number) => icon.toString('hex', 4 * (16 * y + x), 4 * (16 * y + x) + 3);
for (let x = 1; x <= 14; x++) {
  assert.equal(rgb(x, 11), '0b0e14');
  assert.equal(rgb(x, 12), 'f5b96b');
  assert.equal(rgb(x, 13), 'f5b96b');
}
for (const [x, y] of [
  [4, 7],
  [5, 8],
  [6, 9],
  [7, 8],
  [8, 7],
  [9, 6],
  [10, 5],
  [11, 4],
]) {
  assert.equal(rgb(x, y), '0b0e14', `check closed at (${x}, ${y})`);
}
console.log(
  'PASS: 19 assets; decoded 10 SVGs, 8 PNGs, 3 embedded ICO frames; native 16 px check and horizon intact.',
);
