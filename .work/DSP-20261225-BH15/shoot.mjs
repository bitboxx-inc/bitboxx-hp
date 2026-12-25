// BH15 撮影。node .work/DSP-20261225-BH15/shoot.mjs <outdir> [url]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '.work/DSP-20261225-BH15/shots';
const url = process.argv[3] ?? 'http://localhost:4199/';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal']
});
// 画面ごとに並列で撮る
await Promise.all(
	[
		['desktop', 1440, 900],
		['laptop', 1024, 768],
		['tablet', 768, 1024],
		['mobile', 390, 844, true],
		['mobile-s', 320, 568, true],
		['mobile-land', 844, 390, true],
		['mobile-land-s', 667, 375, true]
	].map(async ([name, width, height, mobile]) => {
		const opt = {
			viewport: { width, height },
			isMobile: !!mobile,
			hasTouch: !!mobile,
			deviceScaleFactor: mobile ? 2 : 1
		};
		const ctx = await browser.newContext(opt);
		const page = await ctx.newPage();
		page.on('pageerror', (e) => console.error(name, '[pageerror]', e.message));
		page.on('console', (m) => m.type() === 'error' && console.error(name, '[console]', m.text()));
		await page.addInitScript(() => (window.__orreryTune = { t0: 12, freeze: true }));
		await page.goto(url, { waitUntil: 'load' });
		await page
			.waitForSelector('[data-model="loaded"]', { timeout: 30000 })
			.catch(() => console.error(name, 'model not loaded'));
		await page.waitForTimeout(2600);
		await page.screenshot({ path: `${out}/${name}-home.png` });
		// お知らせと HUD・惑星ラベルの矩形の重なり
		console.log(
			name,
			JSON.stringify(
				await page.evaluate(() => {
					const n = document.querySelector('.holiday-notice');
					if (!n) return 'no notice';
					const a = n.getBoundingClientRect();
					const hits = [
						...document.querySelectorAll(
							'.news-beacon, .planet-label, .readout, .orrery-stage nav, .orrery-stage img, .orrery-stage div.font-techno'
						)
					]
						.filter(
							(e) => getComputedStyle(e).display !== 'none' && +getComputedStyle(e).opacity > 0.02
						)
						.filter((e) => {
							const b = e.getBoundingClientRect();
							return (
								b.width &&
								a.left < b.right &&
								b.left < a.right &&
								a.top < b.bottom &&
								b.top < a.bottom
							);
						})
						.map((e) => e.className || e.tagName);
					return {
						rect: [a.left, a.top, a.right, a.bottom].map(Math.round),
						vw: innerWidth,
						sw: document.documentElement.scrollWidth,
						hits
					};
				})
			)
		);
		if (name === 'desktop' || name === 'mobile') {
			await page.evaluate(() => {
				location.hash = '#about';
			});
			await page.waitForTimeout(1200);
			await page.screenshot({ path: `${out}/${name}-panel.png` });
		}
		await ctx.close();
		if (name === 'desktop' || name === 'mobile') {
			const c2 = await browser.newContext({ ...opt, javaScriptEnabled: false });
			const p2 = await c2.newPage();
			await p2.goto(url);
			await p2.waitForTimeout(2200);
			await p2.screenshot({ path: `${out}/${name}-nojs.png` });
			await c2.close();
		}
	})
);
await browser.close();
