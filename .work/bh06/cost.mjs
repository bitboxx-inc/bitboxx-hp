// BH06 計測 (BH05 と同じ条件 + グリッチの窓の間だけのフレーム): 転送量 (初回 / モデル到着まで) とフレームの描画コスト (vsync 無効で上限なし)。
//   node .work/bh06/cost.mjs [baseUrl] [label]
import { chromium } from '@playwright/test';
const baseUrl = process.argv[2] ?? 'http://localhost:4173/';
const label = process.argv[3] ?? 'bh06';
const browser = await chromium.launch({
	channel: 'chrome',
	args: [
		'--enable-gpu',
		'--ignore-gpu-blocklist',
		'--disable-gpu-vsync',
		'--disable-frame-rate-limit'
	]
});
const rows = [];
for (const [name, vp, tier, dpr] of [
	['desktop-high', { width: 1440, height: 900 }, 'high', 2],
	['desktop-low', { width: 1440, height: 900 }, 'low', 2],
	['mobile-auto', { width: 390, height: 844 }, undefined, 3]
]) {
	const ctx = await browser.newContext({
		viewport: vp,
		deviceScaleFactor: dpr,
		isMobile: name.startsWith('mobile'),
		hasTouch: name.startsWith('mobile')
	});
	const page = await ctx.newPage();
	const cdp = await ctx.newCDPSession(page);
	await cdp.send('Network.enable');
	let bytes = 0,
		glb = 0;
	const byType = {};
	cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
	const urls = new Map();
	cdp.on('Network.responseReceived', (e) => urls.set(e.requestId, e.response.url));
	cdp.on('Network.loadingFinished', (e) => {
		const u = urls.get(e.requestId) ?? '';
		const t = u.endsWith('.glb')
			? 'glb'
			: /\.js(\?|$)/.test(u)
				? 'js'
				: /\.css/.test(u)
					? 'css'
					: /fonts\.g/.test(u)
						? 'font'
						: 'other';
		byType[t] = (byType[t] ?? 0) + e.encodedDataLength;
		if (t === 'glb') glb = e.encodedDataLength;
	});
	if (tier) await page.addInitScript((t) => (window.__orreryTune = { tier: t }), tier);
	else await page.addInitScript(() => (window.__orreryTune = {}));
	const t0 = Date.now();
	await page.goto(baseUrl, { waitUntil: 'load' });
	const loadMs = Date.now() - t0;
	const loadBytes = bytes;
	const hasModel = await page
		.waitForSelector('[data-model]', { timeout: 5000 })
		.then(() => true)
		.catch(() => false);
	let modelMs = null;
	if (hasModel) {
		await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 });
		modelMs = Date.now() - t0;
	}
	await page.waitForTimeout(1500);
	// フレームコスト: rAF 間隔 (vsync なし = 描画が律速) を 4 秒
	const f = await page.evaluate(
		() =>
			new Promise((res) => {
				const ts = [];
				const end = performance.now() + 4000;
				const tick = (t) => {
					ts.push(t);
					if (t < end) requestAnimationFrame(tick);
					else {
						const d = ts
							.slice(1)
							.map((x, i) => x - ts[i])
							.sort((a, b) => a - b);
						const info = window.__orreryInfo?.info?.render;
						res({
							n: d.length,
							med: d[d.length >> 1],
							p95: d[Math.floor(d.length * 0.95)],
							calls: info?.calls,
							tris: info?.triangles,
							tier: window.__orreryInfo?.tier
						});
					}
				};
				requestAnimationFrame(tick);
			})
	);
	// グリッチの窓: 時間を 1/20 にして焦点を送り、glitchT >= 0 の間のフレームだけ集める
	const g = await page.evaluate(
		() =>
			new Promise((res) => {
				const host = document.querySelector('[role="application"]');
				host.focus();
				host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
				const d = [];
				let last = 0,
					seen = false;
				const stop = performance.now() + 20000;
				const tick = (t) => {
					const on = window.__orreryInfo.planets().some((p) => p.glitchT >= 0);
					if (on && last) d.push(t - last);
					if (on && !seen) window.__orreryTune.timeScale = 0.05;
					if (on) seen = true;
					last = t;
					if ((seen && !on) || t > stop) {
						window.__orreryTune.timeScale = 1;
						d.sort((a, b) => a - b);
						res({ n: d.length, med: d[d.length >> 1], p95: d[Math.floor(d.length * 0.95)] });
					} else requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
			})
	);
	// 停止の確認: タブを隠す相当 (画面外) → rAF が止まっているか
	const paused = await page.evaluate(async () => {
		const host = document.querySelector('[role="application"]');
		const before = window.__orreryInfo?.info?.render?.frame ?? 0;
		host.parentElement.style.transform = 'translateY(200vh)';
		await new Promise((r) => setTimeout(r, 300));
		const a = window.__orreryInfo?.info?.render?.frame ?? 0;
		await new Promise((r) => setTimeout(r, 1000));
		const b = window.__orreryInfo?.info?.render?.frame ?? 0;
		host.parentElement.style.transform = '';
		return { framesWhileOffscreen: b - a, before };
	});
	rows.push({
		name,
		tier: f.tier,
		loadMs,
		modelMs,
		initialKB: +(loadBytes / 1024).toFixed(1),
		totalKB: +(bytes / 1024).toFixed(1),
		glbKB: +(glb / 1024).toFixed(1),
		byTypeKB: Object.fromEntries(
			Object.entries(byType).map(([k, v]) => [k, +(v / 1024).toFixed(1)])
		),
		frameMed: +f.med?.toFixed(2),
		frameP95: +f.p95?.toFixed(2),
		fpsUncapped: +(1000 / f.med).toFixed(0),
		glitchFrames: g.n,
		glitchMed: +g.med?.toFixed(2),
		glitchP95: +g.p95?.toFixed(2),
		drawCalls: f.calls,
		triangles: f.tris,
		framesWhileOffscreen: paused.framesWhileOffscreen
	});
	await ctx.close();
}
await browser.close();
console.log(JSON.stringify({ label, rows }, null, 1));
