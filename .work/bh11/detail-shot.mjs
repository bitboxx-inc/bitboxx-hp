// 詳細ビューの撮影。node .work/bh11/detail-shot.mjs <outdir> [id...]
//   惑星のラベルを押して開き、遷移の途中 (open-1, open-2)・開いた状態 (open)・本文の中ほど (body)・
//   閉じる途中 (close-1, close-2)・閉じた後 (closed) を撮る。reduced motion も 1 本。
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '.work/bh11/shots/detail';
const ids = process.argv.slice(3).length ? process.argv.slice(3) : ['about', 'business', 'works', 'company', 'contact'];
const BASE = process.env.BASE ?? 'http://localhost:4173/';
const T = (process.env.T ?? '90,240').split(',').map(Number);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const ja = { about: '私たちのこと', business: '事業内容', works: '実績', company: '会社概要', contact: 'お問い合わせ' };
const targets = [
	{ name: 'desktop', viewport: { width: 1440, height: 900 } },
	{ name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
];
for (const t of targets) {
	for (const id of ids) {
		for (const reduced of [false, ...(id === 'about' ? [true] : [])]) {
			const ctx = await browser.newContext({ ...t, reducedMotion: reduced ? 'reduce' : 'no-preference' });
			const page = await ctx.newPage();
			page.on('pageerror', (e) => console.error('[pageerror]', e.message));
			await page.addInitScript(() => (window.__orreryTune = { t0: 12, freeze: true }));
			await page.goto(BASE, { waitUntil: 'load' });
			await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 }).catch(() => {});
			await page.waitForTimeout(2200);
			const tag = `${t.name}-${id}${reduced ? '-reduced' : ''}`;
			const btn = page.locator('button.planet-label', { hasText: ja[id] });
			const t0 = Date.now();
			await btn.click({ force: true });
			for (const [k, ms] of T.entries()) {
				await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)));
				await page.screenshot({ path: `${out}/${tag}-open-${k + 1}.png` });
			}
			await page.waitForTimeout(1200);
			await page.screenshot({ path: `${out}/${tag}-open.png` });
			const sc = page.locator(`section#${id}`);
			const sh = await sc.evaluate((el) => {
				el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) * 0.5);
				return [el.scrollHeight, el.clientHeight];
			});
			await page.waitForTimeout(300);
			if (sh[0] > sh[1] + 40) await page.screenshot({ path: `${out}/${tag}-body.png` });
			const c0 = Date.now();
			await page.keyboard.press('Escape');
			for (const [k, ms] of T.entries()) {
				await page.waitForTimeout(Math.max(0, ms - (Date.now() - c0)));
				await page.screenshot({ path: `${out}/${tag}-close-${k + 1}.png` });
			}
			await page.waitForTimeout(1200);
			await page.screenshot({ path: `${out}/${tag}-closed.png` });
			await ctx.close();
		}
	}
}
await browser.close();
