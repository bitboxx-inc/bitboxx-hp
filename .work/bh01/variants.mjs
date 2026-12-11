// 迷いどころの比較撮影: 発光の強さ (glow) と青の濃さ (tint)。window.__orreryTune で上書き。
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = '.work/bh01/shots/variants';
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
	channel: 'chrome',
	headless: true,
	args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
const sets = [
	{ glow: 0.7, tint: 'steel' },
	{ glow: 1, tint: 'steel' },
	{ glow: 1.4, tint: 'steel' },
	{ glow: 1, tint: 'ice' },
	{ glow: 1, tint: 'deep' }
];
for (const v of sets) {
	for (const t of [
		{ n: 'desktop', vp: { width: 1440, height: 900 } },
		{ n: 'mobile', vp: { width: 390, height: 844 }, m: true }
	]) {
		const ctx = await b.newContext({
			viewport: t.vp,
			isMobile: t.m,
			hasTouch: t.m,
			deviceScaleFactor: t.m ? 2 : 1
		});
		await ctx.addInitScript((v) => {
			window.__orreryTune = v;
		}, v);
		const p = await ctx.newPage();
		await p.goto('http://localhost:4173/', { waitUntil: 'load' });
		await p.waitForTimeout(3000);
		await p.screenshot({ path: `${out}/${t.n}-glow${v.glow}-${v.tint}.png` });
		await ctx.close();
	}
}
// プライバシーモーダル (お問い合わせ内)
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.goto('http://localhost:4173/#contact', { waitUntil: 'load' });
await p.waitForTimeout(2500);
await p.getByRole('button', { name: 'プライバシーポリシー' }).first().click();
await p.waitForTimeout(800);
await p.screenshot({ path: `.work/bh01/shots/after/desktop-privacy-modal.png` });
await b.close();
console.log('done');
