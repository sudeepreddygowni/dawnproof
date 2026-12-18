import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { banner, dawn, logo, night, paper, sketches, svg, symbol, tile, wordmark } from './design.ts';

const target = new URL('../public/brand/', import.meta.url);
const evidence = new URL('../../../runs/stage-06/brand/', import.meta.url);
await mkdir(target, { recursive: true });
await mkdir(evidence, { recursive: true });
const write = (name: string, data: string | Buffer) => writeFile(new URL(name, target), data);
const png = (source: string) => sharp(Buffer.from(source)).png().toBuffer();

await write('logo.svg', svg(192, 32, 'dawnproof', logo()));
await write('wordmark.svg', svg(152, 32, 'dawnproof', wordmark(dawn)));
for (const [suffix, fill] of [
  ['light', paper],
  ['dark', night],
]) {
  await write(`logo-${suffix}.svg`, svg(192, 32, 'dawnproof', logo(fill, fill)));
  await write(`wordmark-${suffix}.svg`, svg(152, 32, 'dawnproof', wordmark(fill)));
}
await write('symbol.svg', svg(32, 32, 'dawnproof', symbol()));
await write('symbol-monochrome.svg', svg(32, 32, 'dawnproof', symbol(night)));
await write('favicon.svg', tile(32, 0, 6));

// ICONDIR followed by three ICONDIRENTRY records and the actual PNG frames.
const sizes = [16, 32, 48];
const directory = Buffer.alloc(6 + sizes.length * 16);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
const frames: Buffer[] = [];
let offset = directory.length;
for (const [i, size] of sizes.entries()) {
  const image = await png(tile(size, 0, 6));
  await write(`favicon-${size}x${size}.png`, image);
  const record = 6 + 16 * i;
  directory[record] = directory[record + 1] = size;
  directory.writeUInt16LE(1, record + 4);
  directory.writeUInt16LE(32, record + 6);
  directory.writeUInt32LE(image.length, record + 8);
  directory.writeUInt32LE(offset, record + 12);
  frames.push(image);
  offset += image.length;
}
await write('favicon.ico', Buffer.concat([directory, ...frames]));

for (const size of [180, 192, 512]) {
  const filename = size === 180 ? 'apple-touch-icon.png' : `icon-${size}.png`;
  await write(filename, await png(tile(size, 4, 0)));
}
const github = banner(false);
await write('github-banner.svg', github);
await write('github-banner.png', await png(github));
await write('og-image.png', await png(banner(true)));

const notes = [
  ['D / verification', 'A strong initial. At 16 px the', 'check crowds the curved wall.'],
  ['Rising horizon / check', 'The open check and horizon', 'remain distinct at 16 px.'],
  ['Abstract checkpoint', 'The diamond survives at 16 px,', 'but the center dot loses clarity.'],
];
const concepts = Object.entries(sketches).map(([key, path], i) => {
  const [name, line1, line2] = notes[i];
  return `<g transform="translate(${44 + i * 328} 104)">
<rect width="304" height="380" rx="12" stroke="${key === 'B' ? dawn : '#363940'}" fill="none"/>
<text x="22" y="38" font-size="18" font-weight="bold">${key} · ${name}</text>
<g transform="translate(88 65) scale(4)">${symbol(dawn, path)}</g>
<g transform="translate(72 225) scale(.5)">${symbol(dawn, path)}</g>
<g transform="translate(200 217)">${symbol(dawn, path)}</g>
<g text-anchor="middle" font-size="13"><text x="80" y="269">16 px</text><text x="216" y="269">32 px</text></g>
<text x="22" y="318">${line1}</text><text x="22" y="342">${line2}</text>
</g>`;
});
const sheet = svg(
  1048,
  580,
  'dawnproof — symbol exploration',
  `<rect width="1048" height="580" fill="${night}"/>
<g font-family="sans-serif" font-size="15" fill="${paper}">
<text x="44" y="62" font-size="28" font-weight="bold">dawnproof / symbol studies</text>
${concepts.join('\n')}
<text x="44" y="536" fill="${dawn}">Selected: B. One silhouette for dawn and verification. View at 100% for native favicon sizes.</text>
</g>`,
);
await writeFile(new URL('concepts.svg', evidence), sheet);
