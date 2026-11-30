const { existsSync, readFileSync, readdirSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');

const output = join(__dirname, '../dist-web');
const index = join(output, 'index.html');
let html = readFileSync(index, 'utf8');
html = html.replace(/<!-- PAANIBAARI PWA -->[\s\S]*?<!-- END PAANIBAARI PWA -->\s*/g, '');
html = html.replace(/<title>[^<]*<\/title>/i, '<title>PaaniBaari</title>');
html = html.replace(/<meta\b[^>]*\bname=(["'])viewport\1[^>]*>/i, '');
const head = [
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
  '<meta name="theme-color" content="#060914">',
  '<meta name="description" content="Hear your irrigation turn and confirm water handovers.">',
  '<link rel="manifest" href="/manifest.json">',
  '<link rel="apple-touch-icon" href="/pwa-192.png">',
  '<style>*, *::before, *::after { box-sizing: border-box; } html, body, #root { max-width: 100%; overflow-x: hidden; } html, body {background: #060914;} @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; } }</style>',
  '<script defer src="/register-pwa.js"></script>',
];
if (!html.includes('</head>') || !html.includes('<title>PaaniBaari</title>')) throw new Error('Expo exported an unexpected index.html.');
html = html.replace('</head>', '<!-- PAANIBAARI PWA -->\n' + head.join('\n') + '\n<!-- END PAANIBAARI PWA -->\n</head>');
writeFileSync(index, html);

const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/_expo\/[^"]+)"/g)].map(match => match[1]))];
function outputFiles(relative) {
  if (!existsSync(join(output, relative))) return [];
  return readdirSync(join(output, relative), { withFileTypes: true }).flatMap((entry) => {
    const path = relative + '/' + entry.name;
    return entry.isDirectory() ? outputFiles(path) : ['/' + path];
  });
}
for (const icon of ['pwa-192.png','pwa-512.png','manifest.json']) readFileSync(join(output, icon));
if (!assets.length) throw new Error('Expo’s static bundle is missing.');
const files = ['/index.html','/favicon.ico','/manifest.json','/pwa-192.png','/pwa-512.png','/register-pwa.js',...assets,...outputFiles('assets')];
const cache = 'paanibaari-shell-' + createHash('sha256').update(html).update(JSON.stringify(files)).digest('hex').slice(0,16);
writeFileSync(join(output, 'sw.js'), `
const cache = ${JSON.stringify(cache)};
const files = ${JSON.stringify(files)};
self.addEventListener('install', event => event.waitUntil(caches.open(cache).then(store => store.addAll(files))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(
  keys.filter(key => key.startsWith('paanibaari-shell-') && key !== cache).map(key => caches.delete(key))
))));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin ||
      event.request.headers.has('Authorization')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/index.html')));
  } else if (files.includes(url.pathname)) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
  }
});
`);
