// BH15FIX 全周期スキャン: 公転を早送りし、全フレームでお知らせ枠と惑星・ラベル・焦点の枠の重なりを数える。
//   node .work/DSP-20261225-BH15FIX/sweep.mjs <url> <outdir> [秒数=112] [画面名,...]
// 焦点 5 通り × 画面ごと。最も外の軌道の周期は 110 s。
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const url = process.argv[2] ?? 'http://localhost:4199/';
const out = process.argv[3];
const SPAN = +(process.argv[4] ?? 112);
const only = process.argv[5]?.split(',');
mkdirSync(out, { recursive: true });
const SIZES = [
	['1920x1080', 1920, 1080],
	['1440x900', 1440, 900],
	['1280x720', 1280, 720],
	['1024x768', 1024, 768],
	['768x1024', 768, 1024],
	['390x844', 390, 844, true],
	['390x664', 390, 664, true], // アドレスバーが出ている状態
	['320x568', 320, 568, true],
	['844x390', 844, 390, true],
	['667x375', 667, 375, true],
	['568x320', 568, 320, true]
].filter((s) => !only || only.includes(s[0]));
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal']
});
const rows = [];
const queue = [...SIZES];
const run = async ([name, width, height, mobile]) => {
	const ctx = await browser.newContext({
		viewport: { width, height },
		isMobile: !!mobile,
		hasTouch: !!mobile,
		deviceScaleFactor: 1
	});
	const page = await ctx.newPage();
	page.on('pageerror', (e) => console.error(name, '[pageerror]', e.message));
	await page.addInitScript(() => (window.__orreryTune = { t0: 0 }));
	await page.goto(url, { waitUntil: 'load' });
	await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 });
	// CSS の取りこぼしで枠の位置を測り違えないように
	await page.waitForFunction(
		() => getComputedStyle(document.querySelector('.holiday-notice')).position === 'fixed',
		null,
		{ timeout: 5000 }
	);
	await page.waitForTimeout(2500);
	// MOUSE=0.5,0.02 のように渡すと、ポインタでカメラの仰角・方位を振った状態で測る
	if (process.env.MOUSE) {
		const [mx, my] = process.env.MOUSE.split(',').map(Number);
		await page.mouse.move(mx * width, my * height);
	}
	const r = await page.evaluate(async (SPAN) => {
		const tune = window.__orreryTune;
		const host = document.querySelector('[role="application"]');
		const notice = document.querySelector('.holiday-notice');
		const labels = [...document.querySelectorAll('.planet-label')];
		const beacon = document.querySelector('.news-beacon');
		const raf = () => new Promise((r) => requestAnimationFrame(r));
		const area = (a, b) =>
			Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
			Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
		const R = {
			frames: 0,
			maxStep: 0,
			planet: 0,
			label: 0,
			reticle: 0,
			reticlePanel: 0, // 焦点の枠と下の読み出しパネル
			labelLabel: 0, // ラベル同士
			off: 0,
			labelOff: 0,
			labelBeacon: 0,
			minGap: Infinity,
			maxBottom: 0,
			minX: Infinity,
			maxX: 0,
			minR: Infinity,
			maxR: 0,
			worst: null
		};
		const n = notice.getBoundingClientRect();
		R.notice = [n.left, n.top, n.right, n.bottom].map(Math.round);
		for (let f = 0; f < 5; f++) {
			tune.timeScale = 30; // 1 フレーム ≈ 0.5 s
			let sim = 0,
				last = performance.now();
			while (sim < SPAN) {
				await raf();
				const now = performance.now();
				const step = Math.min(0.05, (now - last) / 1000) * 30;
				sim += step;
				R.maxStep = Math.max(R.maxStep, step);
				last = now;
				const ps = window.__orreryInfo.planets();
				R.frames++;
				let pHit = 0;
				for (const { proj: p } of ps) {
					const dx = Math.max(n.left - p.x, 0, p.x - n.right);
					const dy = Math.max(n.top - p.y, 0, p.y - n.bottom);
					const inside = dx === 0 && dy === 0;
					const gap = inside
						? -Math.min(p.y - n.top, n.bottom - p.y) - p.rpx
						: Math.hypot(dx, dy) - p.rpx;
					if (gap < 0) pHit++;
					if (gap < R.minGap) {
						R.minGap = gap;
						R.worst = { focus: f, t: +sim.toFixed(1), x: Math.round(p.x), y: Math.round(p.y) };
					}
					R.maxBottom = Math.max(R.maxBottom, p.y + p.rpx);
					R.minX = Math.min(R.minX, p.x - p.rpx);
					R.maxX = Math.max(R.maxX, p.x + p.rpx);
					R.minR = Math.min(R.minR, p.rpx);
					R.maxR = Math.max(R.maxR, p.rpx);
					if (p.x - p.rpx < 0 || p.x + p.rpx > innerWidth || p.y + p.rpx > innerHeight) R.off++;
				}
				if (pHit) R.planet++;
				let lHit = 0;
				for (const l of labels) {
					if (+l.style.opacity < 0.02) continue;
					const b = l.getBoundingClientRect();
					if (area(b, n) > 0) lHit++;
					if (beacon && area(b, beacon.getBoundingClientRect()) > 0) R.labelBeacon++;
					if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) R.labelOff++;
				}
				if (lHit) R.label++;
				const shown = labels
					.filter((l) => +l.style.opacity >= 0.02)
					.map((l) => l.getBoundingClientRect());
				if (shown.some((x, i) => shown.some((y, j) => j > i && area(x, y) > 0))) R.labelLabel++;
				const rb = [...document.querySelectorAll('.reticle .rb')].map((e) =>
					e.getBoundingClientRect()
				);
				const rr = {
					left: Math.min(...rb.map((b) => b.left)),
					right: Math.max(...rb.map((b) => b.right)),
					top: Math.min(...rb.map((b) => b.top)),
					bottom: Math.max(...rb.map((b) => b.bottom))
				};
				if (
					[...document.querySelectorAll('.readout')].some(
						(e) => area(rr, e.getBoundingClientRect()) > 0
					)
				)
					R.reticlePanel++;
				if (
					[...document.querySelectorAll('.reticle .rb')].some(
						(e) => area(e.getBoundingClientRect(), n) > 0
					)
				)
					R.reticle++;
			}
			tune.timeScale = 1;
			host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
			for (let k = 0; k < 40; k++) await raf();
		}
		return R;
	}, SPAN);
	for (const k of Object.keys(r)) if (typeof r[k] === 'number') r[k] = Math.round(r[k] * 10) / 10;
	rows.push({ name, ...r });
	console.log(JSON.stringify(rows.at(-1)));
	await page.evaluate(() => (window.__orreryTune.timeScale = 1));
	await ctx.close();
};
// 4 画面ずつ並列
await Promise.all(
	[0, 1, 2, 3].map(async () => {
		while (queue.length) await run(queue.shift());
	})
);
writeFileSync(`${out}/sweep.json`, JSON.stringify(rows, null, '\t'));
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]); // Chrome を複数同時に使うと close が返らないことがある
process.exit(0);
