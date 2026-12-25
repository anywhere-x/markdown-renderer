import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const project = fileURLToPath(new URL('../../', import.meta.url));
const server = await createServer({
  configFile: `${project}vite.config.ts`, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.route(`${origin}/html-height-fixture`, route => route.fulfill({ contentType: 'text/html', body: '<html><body style="margin:0;padding:20px"></body></html>' }));
  await page.goto(`${origin}/html-height-fixture`);
  await page.evaluate(async ({ modulePath, project }) => {
    await import(`/@fs/${project}src/styles/index.css`);
    const { createHtmlComponent } = await import(modulePath);
    const host = document.createElement('section'); host.id = 'height-test'; host.style.width = '700px';
    document.body.appendChild(host);
    let handle;
    window.heightTest = {
      host,
      mount(html, options = {}, fullscreen = false) {
        handle?.destroy(); host.replaceChildren();
        host.style.height = fullscreen ? '420px' : '';
        handle = createHtmlComponent(options).mount(host, { lang: 'html', text: html, complete: true, raw: '' }, { fullscreen });
      },
      destroy() { handle?.destroy(); },
    };
  }, { modulePath: process.env.HTML_TEST_MODULE || `/@fs/${project}src/optional/html.ts`, project });
  const source = `<style>
    * { box-sizing: border-box; }
    body { padding: 48px 24px; }
    .picker { position: relative; width: 340px; }
    .trigger { height: 58px; }
    .panel { position: absolute; top: 66px; width: 340px; padding: 6px; visibility: hidden; opacity: 0; }
    .panel.open { visibility: visible; opacity: 1; }
    .list { height: 120px; overflow-y: auto; }
    .long { height: 700px; }
  </style>
  <div class="picker"><div class="trigger">Picker</div><div class="panel"><div class="list"><div class="long">Clipped list</div></div></div></div>`;
  await page.evaluate(source => window.heightTest.mount(source), source);
  const iframe = page.locator('#height-test iframe');
  const frame = page.frameLocator('#height-test iframe');
  const waitHeight = expected => page.waitForFunction(h => Math.abs(document.querySelector('#height-test iframe').getBoundingClientRect().height - h) < 1, expected);
  await waitHeight(154);
  assert.equal(await frame.locator('body').evaluate(el => getComputedStyle(el).overflow), 'visible');
  assert.ok(await frame.locator('body').evaluate(el => el.scrollHeight) > 154, 'hidden absolute content would inflate scrollHeight');
  await frame.locator('.panel').evaluate(el => el.classList.add('open'));
  await waitHeight(294); // top 48 + trigger 58 + gap 8 + panel 132 + padding 48
  assert.ok(await frame.locator('.list').evaluate(el => el.scrollHeight) > 600, 'long list stays clipped inside its scroll container');
  await frame.locator('.panel').evaluate(el => el.classList.remove('open'));
  await waitHeight(154);
  await frame.locator('.panel').evaluate(el => { el.style.cssText = 'visibility:visible;opacity:1;'; el.classList.add('open'); });
  await waitHeight(294);
  await frame.locator('.list').evaluate(el => el.style.height = '80px');
  await waitHeight(254);

  const cssPanel = `<style>
    .picker { position:relative; height:80px; width:200px; }
    .panel { position:absolute; top:80px; height:300px; width:200px; visibility:hidden; }
    .picker:focus-within .panel { visibility:visible; }
  </style><div class="picker"><button>Focus to open</button><div class="panel">Panel</div></div>`;
  await page.evaluate(source => window.heightTest.mount(source), cssPanel);
  await waitHeight(80);
  await frame.getByRole('button', { name: 'Focus to open' }).focus();
  await waitHeight(380);
  await frame.getByRole('button', { name: 'Focus to open' }).evaluate(el => el.blur());
  await waitHeight(80);
  await page.evaluate(source => window.heightTest.mount(source), cssPanel.replace(':focus-within', ':hover'));
  await waitHeight(80);
  await frame.getByRole('button', { name: 'Focus to open' }).hover();
  await waitHeight(380);
  await frame.locator('body').hover({ position: { x: 500, y: 40 } });
  await waitHeight(80);

  await page.evaluate(() => window.heightTest.mount('<div id="content" style="height:200px">Grow and shrink</div>'));
  await waitHeight(200);
  await frame.locator('#content').evaluate(el => el.style.height = '480px'); await waitHeight(480);
  await frame.locator('#content').evaluate(el => el.style.height = '90px'); await waitHeight(90);
  await frame.locator('#content').evaluate(el => { el.style.height = '180px'; el.style.overflow = 'hidden'; el.innerHTML = '<div style="height:1500px;position:relative">Clipped</div>'; });
  await waitHeight(180);

  await page.evaluate(() => window.heightTest.mount('<div id="bordered" style="height:140px;border:10px solid red;overflow:hidden;box-sizing:border-box"><div style="height:900px">Bordered clipping</div></div>'));
  await waitHeight(140);
  await page.evaluate(() => window.heightTest.mount('<div style="height:100px;margin:30px 0 40px">Collapsed margins</div>'));
  await waitHeight(170);
  await page.evaluate(() => window.heightTest.mount('<style>body{height:180px;padding:20px;box-sizing:border-box;overflow:hidden}</style><div style="height:800px">Author body clipping</div>'));
  await waitHeight(180);
  await page.evaluate(() => window.heightTest.mount('<div id="responsive" style="width:100%;aspect-ratio:2">Responsive</div>'));
  await waitHeight(350);
  await page.locator('#height-test').evaluate(el => el.style.width = '400px');
  await waitHeight(200);
  await page.evaluate(() => window.heightTest.mount('<img id="late-image" alt="" style="display:block">'));
  await frame.locator('#late-image').evaluate(img => { img.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="180"/>'; });
  await waitHeight(180);
  await page.evaluate(() => window.heightTest.mount('<div style="height:300px">Limited</div>', { maxHeight: 150 }));
  await waitHeight(150);
  await page.evaluate(() => window.heightTest.mount('<div style="height:900px">Fullscreen</div>', {}, true));
  await waitHeight(420);
  await page.evaluate(() => window.heightTest.destroy());
  assert.equal(await iframe.count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS HTML auto height: hidden popover, open/close, clipped scroll area, dynamic grow/shrink, bordered clip, collapsed margins, responsive width, late image, height cap, fullscreen and destroy.');
} finally {
  await browser.close();
  await server.close();
}
