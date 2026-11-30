const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createReadStream, existsSync, readFileSync } = require('node:fs');
const { extname, join, resolve, sep } = require('node:path');

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = join(__dirname, '../dist-web');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };

async function verify() {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /max-width: 100%; overflow-x: hidden/);
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) {
    const png = readFileSync(join(root, icon.src));
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes);
  }

  const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + sep) || !existsSync(file) || !types[extname(file)]) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': types[extname(file)] });
    createReadStream(file).pipe(response);
  });
  await new Promise((ready, fail) => { server.on('error', fail); server.listen(0, '127.0.0.1', ready); });
  const base = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE || undefined });
    for (const [width, height] of [[360,740],[390,844],[768,1024],[1440,900]]) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const problems = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (item) => { if (item.type() === 'error') problems.push(item.text()); });
      page.on('response', (response) => { if (response.status() >= 400) problems.push(response.status() + ' ' + response.url()); });
      await page.goto(base);
      const fits = async () => assert.ok(await page.evaluate(() => {
        const viewport = document.documentElement.clientWidth;
        return document.documentElement.scrollWidth <= viewport &&
          [...document.querySelectorAll('#root input, #root [role="button"]')].every((element) => {
            const rect = element.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= viewport + 1;
          });
      }), 'Horizontal overflow at ' + width);
      await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
      await fits();
      await page.getByRole('button', { name: 'Create account', exact: true }).click();
      await page.getByRole('heading', { name: 'Create account', exact: true }).waitFor();
      await page.getByText('Profile photo (required)', { exact: true }).waitFor();
      await fits();
      await page.evaluate(() => Promise.race([
        navigator.serviceWorker.ready.then(() => true),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker did not activate')), 10000)),
      ]));
      await context.setOffline(true);
      await page.reload();
      await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
      assert.deepEqual(problems, []);
      console.log(width + 'x' + height + ' sign-in, signup and offline shell passed');
      await context.close();
    }
  } finally {
    await browser?.close();
    server.close();
  }
}

verify().catch((error) => { console.error(error); process.exitCode = 1; });
