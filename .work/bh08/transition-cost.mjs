// 詳細の窓を開閉する間のフレームの描画コスト (vsync なし)。node transition-cost.mjs <baseUrl> <label>
import { chromium } from '@playwright/test';
const base = process.argv[2] ?? 'http://localhost:4173/';
const label = process.argv[3] ?? 'bh08';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const rows = [];
for (const [name, vp, dpr, mob] of [['desktop', { width: 1440, height: 900 }, 2, false], ['mobile', { width: 390, height: 844 }, 3, true]]) {
	const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dpr, isMobile: mob, hasTouch: mob });
	const page = await ctx.newPage();
	await page.addInitScript(() => (window.__orreryTune = {}));
	await page.goto(base, { waitUntil: 'load' });
	await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 });
	await page.waitForTimeout(2500);
	const all = { open: [], close: [] };
	for (const id of ['私たちのこと', '事業内容', '会社概要']) {
		for (const phase of ['open', 'close']) {
			const rec = page.evaluate(
				() =>
					new Promise((res) => {
						const d = [];
						let last = 0;
						const end = performance.now() + 1100;
						const tick = (t) => {
							if (last) d.push(t - last);
							last = t;
							if (t < end) requestAnimationFrame(tick);
							else res(d);
						};
						requestAnimationFrame(tick);
					})
			);
			if (phase === 'open') await page.locator('button.planet-label', { hasText: id }).click({ force: true });
			else await page.keyboard.press('Escape');
			all[phase].push(...(await rec));
			await page.waitForTimeout(600);
		}
	}
	for (const phase of ['open', 'close']) {
		const d = all[phase].sort((a, c) => a - c);
		rows.push({ name, phase, n: d.length, med: +d[d.length >> 1].toFixed(2), p95: +d[Math.floor(d.length * 0.95)].toFixed(2), max: +d[d.length - 1].toFixed(2), over33: d.filter((x) => x > 33).length, over50: d.filter((x) => x > 50).length });
	}
	await ctx.close();
}
await b.close();
console.log(JSON.stringify({ label, rows }, null, 1));
