// 実 GPU での rAF 計測 (3 秒)。headless でも --enable-gpu で Metal を使う。
import { chromium } from '@playwright/test';
const b = await chromium.launch({
	channel: 'chrome',
	headless: true,
	args: ['--enable-gpu', '--ignore-gpu-blocklist']
});
for (const vp of [
	{ width: 1440, height: 900, dpr: 2 },
	{ width: 390, height: 844, dpr: 3 }
]) {
	const p = await b.newPage({
		viewport: { width: vp.width, height: vp.height },
		deviceScaleFactor: vp.dpr
	});
	const t0 = Date.now();
	await p.goto(process.argv[2] ?? 'http://localhost:4173/', { waitUntil: 'load' });
	const r = await p.evaluate(
		() =>
			new Promise((res) => {
				const ts = [];
				const s = performance.now();
				const f = (t) => {
					ts.push(t);
					if (t - s < 3000) requestAnimationFrame(f);
					else {
						const d = ts
							.slice(1)
							.map((x, i) => x - ts[i])
							.sort((a, b) => a - b);
						res({
							fps: (ts.length / 3).toFixed(1),
							p50: d[d.length >> 1].toFixed(2),
							p95: d[Math.floor(d.length * 0.95)].toFixed(2),
							max: d[d.length - 1].toFixed(1),
							renderer: (() => {
								const g = document.createElement('canvas').getContext('webgl');
								const e = g.getExtension('WEBGL_debug_renderer_info');
								return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?';
							})()
						});
					}
				};
				requestAnimationFrame(f);
			})
	);
	console.log(
		vp.width + 'x' + vp.height + '@' + vp.dpr,
		JSON.stringify(r),
		'load+3s',
		Date.now() - t0,
		'ms'
	);
	await p.close();
}
await b.close();
