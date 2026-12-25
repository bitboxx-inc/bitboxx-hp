// BH15FIX 前後の比較撮影。修正前のビルドで重なりが最も深い時刻を探し、同じ時刻・同じ焦点で両方を撮る。
//   node .work/DSP-20261225-BH15FIX/shoot.mjs <修正前 url> <修正後 url> <outdir>
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [before, after, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal']
});
const open = async (url, [, width, height, mobile], tune) => {
	const ctx = await browser.newContext({
		viewport: { width, height },
		isMobile: !!mobile,
		hasTouch: !!mobile,
		deviceScaleFactor: mobile ? 2 : 1
	});
	const page = await ctx.newPage();
	await page.addInitScript((t) => (window.__orreryTune = t), tune);
	await page.goto(url, { waitUntil: 'load' });
	await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 });
	// CSS の取りこぼしで枠の位置を測り違えないように
	await page.waitForFunction(
		() => getComputedStyle(document.querySelector('.holiday-notice')).position === 'fixed',
		null,
		{ timeout: 5000 }
	);
	await page.waitForTimeout(1600);
	// 焦点を 3 番目へ (全周期スキャンで最も深く重なった焦点)
	for (let k = 0; k < 2; k++)
		await page.evaluate(() =>
			document
				.querySelector('[role="application"]')
				.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
		);
	await page.waitForTimeout(2200);
	return { ctx, page };
};
const queue = [
	['1440x900', 1440, 900],
	['1280x720', 1280, 720],
	['1024x768', 1024, 768],
	['768x1024', 768, 1024],
	['390x844', 390, 844, true],
	['320x568', 320, 568, true],
	['844x390', 844, 390, true],
	['667x375', 667, 375, true],
	['568x320', 568, 320, true]
];
const run = async (size) => {
	const a = await open(before, size, { t0: 0 });
	const worst = await a.page.evaluate(async () => {
		const n = document.querySelector('.holiday-notice').getBoundingClientRect();
		const cam = document.querySelector('.readout.cam .ro-head');
		window.__orreryTune.timeScale = 30;
		let best = { gap: Infinity, t: 0 };
		for (;;) {
			await new Promise((r) => requestAnimationFrame(r));
			const t = +cam.textContent.match(/t\s*([\d.]+)/)[1];
			if (t > 116) return best;
			for (const { proj: p } of window.__orreryInfo.planets()) {
				const dx = Math.max(n.left - p.x, 0, p.x - n.right);
				const dy = Math.max(n.top - p.y, 0, p.y - n.bottom);
				const gap = dx || dy ? Math.hypot(dx, dy) - p.rpx : p.y - n.bottom - p.rpx;
				if (gap < best.gap) best = { gap, t };
			}
		}
	});
	await a.ctx.close();
	for (const [tag, url] of [
		['before', before],
		['after', after]
	]) {
		const { ctx, page } = await open(url, size, { t0: worst.t, freeze: true });
		await page.screenshot({ path: `${out}/${size[0]}-${tag}.png` });
		await ctx.close();
	}
	console.log(size[0], JSON.stringify(worst));
};
await Promise.all(
	[0, 1, 2].map(async () => {
		while (queue.length) await run(queue.shift());
	})
);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]); // Chrome を複数同時に使うと close が返らないことがある
process.exit(0);
