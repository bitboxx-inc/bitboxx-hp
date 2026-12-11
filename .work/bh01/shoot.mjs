// BH01 前後比較用スクリーンショット。
// 使い方: node .work/bh01/shoot.mjs <outdir> [baseUrl]   (vite preview :4173 を想定)
import { chromium } from '@playwright/test';
const out = process.argv[2] ?? '.work/bh01/shots/tmp';
const baseUrl = process.argv[3] ?? 'http://localhost:4173/';
const { mkdirSync } = await import('node:fs');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	channel: 'chrome',
	headless: true,
	args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const targets = [
	{ name: 'desktop', viewport: { width: 1440, height: 900 } },
	{
		name: 'mobile',
		viewport: { width: 390, height: 844 },
		isMobile: true,
		hasTouch: true,
		deviceScaleFactor: 2
	}
];
const states = ['', 'about', 'business', 'contact', 'news'];
for (const t of targets) {
	for (const reduced of [false, true]) {
		const ctx = await browser.newContext({
			viewport: t.viewport,
			isMobile: t.isMobile,
			hasTouch: t.hasTouch,
			deviceScaleFactor: t.deviceScaleFactor ?? 1,
			reducedMotion: reduced ? 'reduce' : 'no-preference'
		});
		for (const s of reduced ? [''] : states) {
			const page = await ctx.newPage();
			await page.goto(baseUrl + (s ? '#' + s : ''), { waitUntil: 'load', timeout: 90000 });
			await page.waitForTimeout(3000);
			await page.screenshot({
				path: `${out}/${t.name}${reduced ? '-reduced' : ''}-${s || 'home'}.png`
			});
			await page.close();
		}
		await ctx.close();
	}
	// JS 無効 (プリレンダー文書)
	const nojs = await browser.newContext({ viewport: t.viewport, javaScriptEnabled: false });
	const p = await nojs.newPage();
	await p.goto(baseUrl, { waitUntil: 'load' });
	await p.waitForTimeout(2000);
	await p.screenshot({ path: `${out}/${t.name}-nojs.png` });
	await nojs.close();
}
await browser.close();
console.log('done ->', out);
