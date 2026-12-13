// BH05 幅スキャン: 各幅 × 各焦点で、HUD・ラベル・図面の文字が重ならないか / 画面外へはみ出さないか。
//   node .work/bh06/width-scan.mjs [out.json]
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const out = process.argv[2] ?? '.work/bh06/width-scan.json';
const sizes = [
	[320, 640],
	[360, 740],
	[375, 667],
	[390, 844],
	[414, 896],
	[480, 900],
	[600, 960],
	[768, 1024],
	[820, 1180],
	[1024, 768],
	[1280, 800],
	[1440, 900],
	[1680, 1050],
	[1920, 1080],
	[2560, 1440]
];
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist']
});
const results = [];
let overlaps = 0,
	overflows = 0;
for (const [w, h] of sizes) {
	const mobile = w < 768;
	const ctx = await browser.newContext({
		viewport: { width: w, height: h },
		isMobile: mobile,
		hasTouch: mobile
	});
	const page = await ctx.newPage();
	await page.addInitScript(
		(t0) => (window.__orreryTune = { t0, freeze: true }),
		Number(process.env.T0 ?? 12)
	);
	await page.goto('http://localhost:4173/', { waitUntil: 'load' });
	await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 });
	for (let f = 0; f < 5; f++) {
		if (f > 0) {
			await page.locator('[role="application"]').focus();
			await page.keyboard.press('ArrowRight');
		}
		await page.waitForTimeout(2600);
		const r = await page.evaluate(() => {
			const W = innerWidth,
				H = innerHeight;
			const vis = (el) => {
				for (let e = el; e && e !== document.body; e = e.parentElement) {
					const cs = getComputedStyle(e);
					if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05)
						return false;
				}
				return true;
			};
			const items = [];
			const add = (name, el) => {
				if (!el || !vis(el)) return;
				const b = el.getBoundingClientRect();
				if (b.width < 1 || b.height < 1) return;
				items.push({ name, x0: b.left, y0: b.top, x1: b.right, y1: b.bottom });
			};
			add('logo', document.querySelector('img[alt="bitboxx"]'));
			add('news', document.querySelector('.news-beacon'));
			add(
				'est',
				[...document.querySelectorAll('div')].find(
					(d) => d.textContent?.trim().startsWith('EST.') && d.children.length < 3
				)
			);
			add('legal', document.querySelector('nav'));
			document.querySelectorAll('.readout').forEach((e, i) => add(i ? 'cam' : 'readout', e));
			document
				.querySelectorAll('.planet-label')
				.forEach((e) => add('label:' + e.querySelector('.label-en')?.textContent, e));
			document
				.querySelectorAll('.drafting text')
				.forEach((e) => add('svg:' + (e.textContent ?? '').split(' ')[0], e));
			const ov = [];
			for (let a = 0; a < items.length; a++)
				for (let b = a + 1; b < items.length; b++) {
					const A = items[a],
						B = items[b];
					const x = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
					const y = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
					if (x > 0.5 && y > 0.5)
						ov.push(`${A.name} × ${B.name} (${x.toFixed(0)}×${y.toFixed(0)})`);
				}
			const of = items
				.filter((i) => i.x0 < -0.5 || i.y0 < -0.5 || i.x1 > W + 0.5 || i.y1 > H + 0.5)
				.map(
					(i) =>
						`${i.name} [${i.x0.toFixed(0)},${i.y0.toFixed(0)},${i.x1.toFixed(0)},${i.y1.toFixed(0)}]`
				);
			if (document.documentElement.scrollWidth > W)
				of.push(`scrollWidth ${document.documentElement.scrollWidth}`);
			return { ov, of, n: items.length };
		});
		overlaps += r.ov.length;
		overflows += r.of.length;
		results.push({ size: `${w}x${h}`, focus: f, ...r });
		if (r.ov.length || r.of.length)
			console.log(`${w}x${h} f${f}`, JSON.stringify(r.ov), JSON.stringify(r.of));
	}
	await ctx.close();
}
await browser.close();
writeFileSync(out, JSON.stringify({ overlaps, overflows, results }, null, 1));
console.log(`checked ${results.length} states — overlaps ${overlaps}, overflows ${overflows}`);
