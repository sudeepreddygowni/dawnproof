import headline from './headline.json' with { type: 'json' };

export const night = '#0B0E14';
export const dawn = '#F5B96B';
export const paper = '#F4F5F7';
export const slogan = 'Autonomous engineering. Verified by morning.';

// All three sketches share a 32-unit cell. B's 45° cuts meet the circle
// (cx 16, cy 18, r 14) at x+y = 29 and 35. The horizon stays on whole
// pixels at 16 px: one clear row, then two solid rows.
export const sketches = {
  A: 'M4 3H15a13 13 0 1 1 0 26H4Z M7 16L13 22 24 11 21 8 13 16 10 13Z',
  B: 'M2.584 22A14 14 0 0 1 23.079 5.921L13 16 8.5 11.5 5.5 14.5 13 22Z M13 22L26.387 8.613A14 14 0 0 1 29.416 22Z M2 24H30V28H2Z',
  C: 'M2 16L16 2 23 9 19 13 16 10 10 16 16 22 27 11 31 15 16 30Z M13 16L16 13 19 16 16 19Z',
};

export function symbol(fill = dawn, path = sketches.B) {
  return `<path fill="${fill}" fill-rule="evenodd" d="${path}"/>`;
}

export function svg(width: number, height: number, title: string, body: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">
<title>${title}</title>
${body}
</svg>\n`;
}

// Original lowercase lettering. The single-storey a shares the d's bowl;
// rotate the same d for p. Hand-space the rounds and cut the f's terminal.
const bowl =
  'V44.5H24.5V40.3C22.4 43.4 18.9 45.2 14.5 45.2C6.2 45.2 0 38.5 0 29S6.2 12.8 14.5 12.8C18.9 12.8 22.4 14.6 24.5 17.7Z M7.8 29C7.8 34.7 11.2 38.4 16.2 38.4S24.8 34.6 24.8 29S21.2 19.6 16.2 19.6S7.8 23.3 7.8 29Z';
const d = `M24.5 1H32${bowl}`;
const o =
  'M16 12.8C25.4 12.8 32 19.7 32 29S25.4 45.2 16 45.2S0 38.3 0 29S6.6 12.8 16 12.8Z M16 19.6C11 19.6 7.8 23.3 7.8 29S11 38.4 16 38.4S24.2 34.7 24.2 29S21 19.6 16 19.6Z';
const letters = [
  ['0', d],
  ['36', `M24.5 13.5H32${bowl}`],
  [
    '71',
    'M0 13.5H8L13.4 34.3 19.4 13.5H26L32 34.3 37.4 13.5H45.3L35.9 44.5H28.6L22.7 24.6 16.7 44.5H9.4Z',
  ],
  [
    '119',
    'M0 13.5H7.5V17.7C9.3 14.8 12.9 12.8 17.4 12.8C24.6 12.8 29 17.8 29 25.7V44.5H21.3V27C21.3 22.1 19 19.7 15 19.7C10.6 19.7 7.7 22.8 7.7 27.9V44.5H0Z',
  ],
  ['153', d, ' rotate(180 16 29)'],
  [
    '190',
    'M0 13.5H7.5V19C9.1 15.4 12.8 12.9 17.6 12.9H19.4V20.7H16.4C10.8 20.7 7.7 24 7.7 30.3V44.5H0Z',
  ],
  ['211', o],
  ['246', o],
  [
    '280',
    'M0 13.5H5V12C5 4.7 9.9 0.8 17 0.8H22V7.5H17.8C14 7.5 12.7 9.4 12.7 12.4V13.5H22L20.2 20H12.7V44.5H5V20H0Z',
  ],
];

export function wordmark(fill: string, x = 0) {
  const outlines = letters.map(
    ([tx, path, turn = '']) => `<path transform="translate(${tx})${turn}" d="${path}"/>`,
  );
  return `<g transform="translate(${x} 1.5) scale(.5)" fill="${fill}" fill-rule="evenodd">\n${outlines.join('\n')}\n</g>`;
}

export function logo(fill = paper, ink = dawn) {
  return `${symbol(ink)}\n${wordmark(fill, 40)}`;
}

export function tile(size: number, inset: number, radius: number) {
  const scale = (32 - inset * 2) / 32;
  const body = `<rect width="32" height="32" rx="${radius}" fill="${night}"/>
<g transform="translate(${inset} ${inset}) scale(${scale})">${symbol()}</g>`;
  return svg(size, size, 'dawnproof', `<g transform="scale(${size / 32})">${body}</g>`);
}

export function banner(og: boolean) {
  const width = og ? 1200 : 1600;
  const height = og ? 630 : 480;
  const x = og ? 76 : 98;
  const scale = og ? 10 : 12;
  const cx = og ? 970 : 1248;
  const cy = og ? 308 : 246;
  const base = cy + scale * 8;
  const titleSize = og ? 64 : 76;
  const rings = [18, 22, 26, 30, 34]
    .map((r, i) => `<circle r="${r * scale}" opacity="${0.24 - i * 0.05}"/>`)
    .join('\n');
  const lines = Object.values(headline)
    .map(
      (path, i) =>
        `<path fill="${i ? dawn : paper}" transform="translate(${x} ${(og ? 323 : 258) + i * (titleSize + 12)}) scale(${titleSize / 1000})" d="${path}"/>`,
    )
    .join('\n');
  return svg(
    width,
    height,
    `dawnproof — ${slogan}`,
    `<defs>
<radialGradient id="glow"><stop stop-color="${dawn}" stop-opacity=".16"/><stop offset="1" stop-color="${dawn}" stop-opacity="0"/></radialGradient>
<linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="${-21 * scale}" x2="${-11 * scale}"><stop stop-color="${dawn}" stop-opacity="0"/><stop offset="1" stop-color="${dawn}"/></linearGradient>
<clipPath id="sky"><rect width="${width}" height="${base}"/></clipPath>
</defs>
<rect width="${width}" height="${height}" fill="${night}"/>
<circle cx="${cx}" cy="${cy}" r="${scale * 38}" fill="url(#glow)"/>
<g clip-path="url(#sky)"><g transform="translate(${cx} ${cy})" stroke="url(#fade)" fill="none">${rings}</g></g>
<path stroke="${dawn}" opacity=".25" d="M${cx - 21 * scale} ${base}H${width}"/>
<g transform="translate(${cx - 16 * scale} ${cy - 18 * scale}) scale(${scale})">${symbol()}</g>
<g transform="translate(${x} ${og ? 82 : 72}) scale(1.625)">${logo()}</g>
${lines}`,
  );
}
