// BH12 撮影: 寸法表示 / ホバー (タップ) の赤枠 / 分解図 (分解中・組み戻し後)。
//   node .work/bh12/bh12-shot.mjs [outdir]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '.work/bh12/shots';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const targets = [
	{ name: 'desktop', viewport: { width: 1440, height: 900 } },
	{ name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
];
const info = (page) => page.evaluate(() => ({ planets: window.__orreryInfo.planets(), explode: window.__orreryInfo.explode() }));
for (const t of targets) {
	const ctx = await browser.newContext({ viewport: t.viewport, isMobile: t.isMobile, hasTouch: t.hasTouch, deviceScaleFactor: t.deviceScaleFactor ?? 1 });
	const page = await ctx.newPage();
	page.on('pageerror', (e) => console.error('[pageerror]', e.message));
	await page.addInitScript(() => (window.__orreryTune = { t0: 12, freeze: true }));
	await page.goto('http://localhost:4173/', { waitUntil: 'load' });
	await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 });
	await page.waitForTimeout(2600);
	// 1) 寸法 (製図側 = 左半分の惑星だけ)
	await page.screenshot({ path: `${out}/${t.name}-1-dims.png` });
	const dims = await page.evaluate(() =>
		[...document.querySelectorAll('.pdim')].map((g) => ({ op: g.style.opacity, txt: [...g.querySelectorAll('text')].map((x) => x.textContent).join(' | ') }))
	);
	console.log(t.name, 'dims', JSON.stringify(dims));
	// 2) 赤枠: 焦点でない、見えている惑星を選ぶ
	let st = await info(page);
	const i = st.planets.findIndex((p) => !p.focus && !p.proj.occluded && p.proj.x > 40 && p.proj.x < t.viewport.width - 40);
	const pp = st.planets[i].proj;
	if (t.isMobile) await page.touchscreen.tap(pp.x, pp.y);
	else await page.mouse.move(pp.x, pp.y, { steps: 4 });
	await page.waitForTimeout(400);
	await page.screenshot({ path: `${out}/${t.name}-2-hover.png` });
	st = await info(page);
	console.log(t.name, 'hover planet', i, 'flag', st.planets[i].hover);
	if (t.isMobile) {
		// 別の所 (空き) をタップで解除
		await page.touchscreen.tap(t.viewport.width * 0.85, t.viewport.height * 0.3);
		await page.waitForTimeout(400);
		st = await info(page);
		console.log(t.name, 'after tap elsewhere hover', st.planets.some((p) => p.hover));
	} else await page.mouse.move(5, t.viewport.height / 2);
	// 3) 分解図: キューブ (画面の中心) をクリック / タップ
	const cx = t.viewport.width / 2,
		cy = t.viewport.height / 2;
	const press = () => (t.isMobile ? page.touchscreen.tap(cx, cy) : page.mouse.click(cx, cy));
	await press();
	await page.waitForTimeout(350);
	await page.screenshot({ path: `${out}/${t.name}-3-exploding.png` });
	await page.waitForTimeout(900);
	if (!t.isMobile) await page.mouse.move(5, t.viewport.height / 2);
	await page.screenshot({ path: `${out}/${t.name}-4-exploded.png` });
	console.log(t.name, 'explode t', (await info(page)).explode);
	await press();
	await page.waitForTimeout(1300);
	if (!t.isMobile) await page.mouse.move(5, t.viewport.height / 2);
	await page.screenshot({ path: `${out}/${t.name}-5-reassembled.png` });
	console.log(t.name, 'reassembled t', (await info(page)).explode);
	await ctx.close();
}
await browser.close();
