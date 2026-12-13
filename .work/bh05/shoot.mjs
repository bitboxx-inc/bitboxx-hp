// BH05 撮影。node .work/bh05/shoot.mjs <outdir> [scene...]
//   scenes: home f1..f4 (焦点を送る) about contact blueprint low reduced  (desktop + mobile)
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '.work/bh05/shots/tmp';
const only = process.argv.slice(3);
const baseUrl = 'http://localhost:4173/';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal']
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
const scenes = [
	{ id: 'home' },
	{ id: 'zoom', zoom: true },
	{ id: 'pointer-left', pointer: 0.12 },
	{ id: 'pointer-right', pointer: 0.88 },
	{ id: 'f1', keys: 1 },
	{ id: 'f2', keys: 2 },
	{ id: 'f3', keys: 3 },
	{ id: 'f4', keys: 4 },
	{ id: 'about', hash: 'about' },
	{ id: 'contact', hash: 'contact' },
	{ id: 'blueprint', block: true },
	{ id: 'low', tier: 'low' },
	{ id: 'reduced', reduced: true }
].filter((s) => !only.length || only.includes(s.id));
for (const t of targets) {
	for (const s of scenes) {
		const ctx = await browser.newContext({
			viewport: t.viewport,
			isMobile: t.isMobile,
			hasTouch: t.hasTouch,
			deviceScaleFactor: s.zoom ? 3 : (t.deviceScaleFactor ?? 1),
			reducedMotion: s.reduced ? 'reduce' : 'no-preference'
		});
		const page = await ctx.newPage();
		page.on('pageerror', (e) => console.error('[pageerror]', e.message));
		page.on('console', (m) => m.type() === 'error' && console.error('[console]', m.text()));
		await page.addInitScript((tune) => (window.__orreryTune = tune), {
			t0: 12,
			freeze: true,
			...(s.tier ? { tier: s.tier } : {})
		});
		if (s.block) await page.route('**/models/*.glb', () => {});
		await page.goto(baseUrl + (s.hash ? '#' + s.hash : ''), { waitUntil: 'load', timeout: 90000 });
		if (!s.block)
			await page
				.waitForSelector('[data-model="loaded"]', { timeout: 30000 })
				.catch(() => console.error('model not loaded', t.name, s.id));
		await page.waitForTimeout(800);
		if (s.keys) {
			await page.locator('[role="application"]').focus();
			for (let k = 0; k < s.keys; k++) {
				await page.keyboard.press('ArrowRight');
				await page.waitForTimeout(450);
			}
		}
		if (s.pointer != null && !t.isMobile) {
			await page.mouse.move(t.viewport.width * s.pointer, t.viewport.height * 0.5, { steps: 8 });
		}
		await page.waitForTimeout(2200);
		const { width: W, height: H } = t.viewport;
		await page.screenshot({
			path: `${out}/${t.name}-${s.id}.png`,
			...(s.zoom
				? {
						clip: t.isMobile
							? { x: 0, y: H * 0.33, width: W, height: H * 0.34 }
							: { x: W * 0.3, y: H * 0.28, width: W * 0.4, height: H * 0.4 }
					}
				: {})
		});
		await ctx.close();
	}
}
await browser.close();
console.log('done ->', out);
