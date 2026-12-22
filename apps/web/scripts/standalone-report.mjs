// Render the dashboard's own MorningReport component, with the site's compiled CSS,
// into one self-contained HTML file. No component, style or token is redefined here.
// Usage: node scripts/standalone-report.mjs <morning-report.json|-> <out.html|-> [manifest.json]
// Requires a current `npm run build` (its CSS is what the website serves).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(web, 'package.json'));
const swc = require('next/dist/build/swc');
await swc.loadBindings();

// Same JSX transform as the site; extensionless relative imports resolve as Next does.
registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith('.') && context.parentURL?.startsWith('file:') && !/\.(?:[cm]?[jt]sx?|json)$/.test(spec)) {
      for (const ext of ['.ts', '.tsx']) {
        const url = new URL(spec + ext, context.parentURL);
        if (existsSync(url)) return next(url.href, context);
      }
    }
    return next(spec, context);
  },
  load(url, context, next) {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return next(url, context);
    const { code } = swc.transformSync(readFileSync(new URL(url), 'utf8'), {
      filename: fileURLToPath(url),
      jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' },
      module: { type: 'es6' },
    });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

export async function standaloneReport(raw, manifest) {
  const digest = createHash('sha256').update(raw).digest('hex');
  if (manifest) {
    const sealed = manifest.sha256?.['report/morning-report.json'];
    if (sealed !== digest) throw new Error('Report does not match the sealed manifest');
  }
  const { morning } = await import(pathToFileURL(join(web, 'lib/evidence.ts')).href);
  const report = morning.parse(JSON.parse(raw));
  if (manifest && (report.run.id !== manifest.run?.id || report.schema !== manifest.reportSchema)) {
    throw new Error('Manifest identity mismatch');
  }
  const { MorningReport } = await import(pathToFileURL(join(web, 'app/report.tsx')).href);
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const article = renderToStaticMarkup(createElement(MorningReport, { report, local: false, open() {} }));

  // The website's stylesheets in served order, with fonts and the brand symbol inlined.
  const page = readFileSync(join(web, '.next/server/app/index.html'), 'utf8');
  const sheets = [...page.matchAll(/<link rel="stylesheet" href="\/_next\/static\/css\/([^"]+\.css)"/g)].map((m) => m[1]);
  if (!sheets.length) throw new Error('Run `npm run build` first');
  const inline = (url) => {
    const file = url.startsWith('/_next/static/') ? join(web, '.next', url.slice('/_next'.length)) : join(web, 'public', url);
    const type = { woff2: 'font/woff2', woff: 'font/woff', svg: 'image/svg+xml' }[url.split('.').pop()];
    if (!type || !readdirSync(dirname(file)).includes(file.split('/').pop())) throw new Error(`Unexpected asset ${url}`);
    return `url(data:${type};base64,${readFileSync(file).toString('base64')})`;
  };
  const css = sheets
    .map((name) => readFileSync(join(web, '.next/static/css', name), 'utf8').replace(/url\((\/[^)]+)\)/g, (_, url) => inline(url)))
    .join('\n') + '\n.standalone{display:block}\n';
  const style = createHash('sha256').update(css).digest('base64');
  const csp = `default-src 'none'; style-src 'sha256-${style}'; font-src data:; img-src data:; script-src 'none'; base-uri 'none'; form-action 'none'`;
  const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<meta name="dawnproof-report-sha256" content="${digest}">
<title>Morning Report · ${escape(report.run.id)} · dawnproof</title><style>${css}</style></head>
<body><div class="workspace standalone"><main id="content"><div class="desk"><div class="stack content">${article}</div></div></main></div></body></html>
`;
}

if (import.meta.main) {
  const [input, output, manifestPath] = process.argv.slice(2);
  if (!input || !output) throw new Error('Usage: standalone-report.mjs <morning-report.json|-> <out.html|-> [manifest.json]');
  const raw = readFileSync(input === '-' ? 0 : input);
  const manifest = manifestPath ? JSON.parse(readFileSync(manifestPath, 'utf8')) : undefined;
  const html = await standaloneReport(raw, manifest);
  if (output === '-') process.stdout.write(html);
  else {
    writeFileSync(output, html);
    console.log(JSON.stringify({ output, bytes: html.length, sha256: createHash('sha256').update(html).digest('hex') }));
  }
}
