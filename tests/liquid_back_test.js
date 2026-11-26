// Run with Playwright installed, or PLAYWRIGHT_MODULE pointing to an existing playwright-core.
// Static page rendering deliberately blocks application scripts and external requests.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch({headless: true, timeout: 20000, ...(process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {})});
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => {
      if (['image', 'font', 'media'].includes(route.request().resourceType())) return route.abort();
      const url = new URL(route.request().url());
      if (url.hostname !== 'salon.test') return route.abort();
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
      let body = fs.readFileSync(file);
      if (file.endsWith('.html')) body = Buffer.from(body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''));
      route.fulfill({body, contentType: file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream'});
    });
    const files = ['index.html', ...['login','register','forgot-password','reset-password','set-password','verify-otp','verify-phone'].map(n => `frontend/auth/${n}.html`), 'frontend/public/payment-result.html', 'frontend/cashier/receipt.html', 'frontend/cashier/dashboard.html', 'frontend/customer/services-promos.html'];
    let count = 0;
    for (const width of [320, 768, 1440]) {
      console.log('Checking width', width);
      await page.setViewportSize({width, height: 1000});
      for (const file of files) {
        await page.goto('http://salon.test/' + file);
        // Materialize Alpine template controls without running account/application scripts.
        await page.evaluate(() => { for (const template of document.querySelectorAll('template')) { if (template.content.querySelector('.liquid-back')) document.body.append(template.content.cloneNode(true)); } });
        const buttons = page.locator('.liquid-back');
        assert(await buttons.count(), file);
        for (const button of await buttons.all()) {
          if (!await button.isVisible()) continue;
          const state = await button.evaluate(el => {const c=getComputedStyle(el), r=el.getBoundingClientRect(); return {height:r.height, width:r.width, scroll:el.scrollWidth, client:el.clientWidth, color:c.color, radius:c.borderRadius};});
          assert(state.height >= 44, `${file} touch height ${state.height}`);
          assert(state.scroll <= state.client + 1, `${file} text overflow at ${width}`);
          assert.equal(state.color, 'rgb(255, 255, 255)', file);
          assert.equal(state.radius, '999px', file);
          count++;
        }
      }
    }
    await page.goto('http://salon.test/frontend/auth/login.html');
    const button = page.locator('.liquid-back:visible').first();
    const before = await button.boundingBox();
    const href = await button.getAttribute('href');
    await button.hover(); await page.waitForTimeout(450);
    assert.equal(await button.evaluate(el=>getComputedStyle(el).color), 'rgb(7, 62, 50)');
    assert.equal(await button.evaluate(el=>getComputedStyle(el,'::after').transform), 'matrix(1, 0, 0, 1, -4, 0)');
    assert.equal((await button.boundingBox()).width, before.width);
    await page.mouse.down(); await page.waitForTimeout(450);
    assert((await button.boundingBox()).width < before.width);
    await page.mouse.move(0,0); await page.mouse.up(); await page.waitForTimeout(450);
    assert.equal(await button.evaluate(el=>getComputedStyle(el).color), 'rgb(255, 255, 255)');
    await page.keyboard.press('Tab');
    await button.focus();
    assert(await button.evaluate(el=>el.matches(':focus-visible')));
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await button.evaluate(el=>getComputedStyle(el).transitionDuration), '0s');
    await button.press('Enter'); await page.waitForURL('**/index.html');
    assert.equal(href, '../../index.html');
    await page.goto('http://salon.test/frontend/public/payment-result.html');
    await page.locator('#resultBack').evaluate(el=>{el.textContent='View my home service request'; el.classList.add('hidden');});
    assert.equal(await page.locator('#resultBack').isVisible(), false);
    await page.locator('#resultBack').evaluate(el=>el.classList.remove('hidden'));
    assert.equal(await page.locator('#resultBack').evaluate(el=>getComputedStyle(el,'::after').content), '""');
    console.log(`PASS ${count} visible controls across 12 pages / 3 widths; hover, reverse, press, stable width, keyboard navigation, reduced motion, dynamic labels and hidden state.`);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e); process.exitCode=1;});
