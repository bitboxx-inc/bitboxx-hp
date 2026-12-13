// 判断用の比較撮影: sakura の発光 (glow) の強さ。window.__orreryTune で上書き。reduced-motion = 同じ構図。
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = '.work/bh03/shots/variants';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
	channel: 'chrome',
	headless: true,
	args: ['--enable-gpu', '--ignore-gpu-blocklist']
});
for (const glow of [0, 1, 1.8]) {
	for (const t of [
		{ n: 'desktop', vp: { width: 1440, height: 900 }, d: 1 },
		{ n: 'mobile', vp: { width: 390, height: 844 }, d: 2, m: true }
	]) {
		const ctx = await b.newContext({
			viewport: t.vp,
			deviceScaleFactor: t.d,
			isMobile: t.m,
			hasTouch: t.m,
			reducedMotion: 'reduce'
		});
		await ctx.addInitScript((g) => {
			window.__orreryTune = { glow: g };
		}, glow);
		const p = await ctx.newPage();
		await p.goto('http://localhost:4173/', { waitUntil: 'load' });
		await p.waitForTimeout(2500);
		await p.screenshot({ path: `${out}/${t.n}-glow${glow}.png` });
		await ctx.close();
	}
}
await b.close();
