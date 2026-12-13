// 本番の撮影と確認。node .work/bh07/prod-shot.mjs <prefix>
import { chromium } from '@playwright/test';
const prefix = process.argv[2] ?? 'after';
const base = process.argv[3] ?? 'https://www.bitboxx.co.jp/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const out = [];
for (const [name, vp, mob] of [['desktop', { width: 1440, height: 900 }, false], ['mobile', { width: 390, height: 844 }, true]]) {
	for (const path of ['', 'privacy_policy', 'terms_of_service']) {
		const ctx = await browser.newContext({ viewport: vp, isMobile: mob, hasTouch: mob, deviceScaleFactor: mob ? 2 : 1 });
		const page = await ctx.newPage();
		const errs = [];
		page.on('pageerror', (e) => errs.push(e.message));
		page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
		const res = await page.goto(base + path, { waitUntil: 'load', timeout: 90000 });
		let info = {};
		if (!path) {
			const loaded = await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 }).then(() => true).catch(() => false);
			await page.waitForTimeout(4000);
			info = await page.evaluate(() => ({
				stage: [...document.querySelectorAll('*')].map((e) => e.childNodes.length === 1 && e.textContent).find((t) => t && /^STAGE\b/.test(t.trim())) ?? null,
				readout: document.body.innerText.match(/STAGE\s+\d\d\s+\w+/)?.[0] ?? null
			}));
			info.modelLoaded = loaded;
		}
		const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
		await page.screenshot({ path: `.work/bh07/shots/${prefix}-${name}-${path || 'home'}.png` });
		out.push({ name, path: '/' + path, status: res.status(), overflow, errs, ...info });
		await ctx.close();
	}
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
