// 詳細の窓の幅スキャン: 横はみ出し・表題欄の重なり・戻るの押せる大きさ・四隅の印が画面内か
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
const BASE = process.env.BASE ?? 'http://localhost:4173/';
const widths = [[320, 640], [360, 740], [390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]];
const ids = ['about', 'business', 'works', 'company', 'news', 'contact'];
const b = await chromium.launch({ channel: 'chrome' });
const problems = [];
let n = 0;
for (const [w, h] of widths) {
	const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768 });
	const page = await ctx.newPage();
	for (const id of ids) {
		await page.goto(BASE + '#' + id, { waitUntil: 'load' });
		await page.waitForTimeout(900);
		const r = await page.evaluate((id) => {
			const sec = document.querySelector(`section#${id}`);
			if (!sec) return { missing: true };
			const out = [];
			if (sec.scrollWidth > sec.clientWidth + 1) out.push(`section overflow ${sec.scrollWidth}>${sec.clientWidth}`);
			if (document.documentElement.scrollWidth > innerWidth) out.push('page overflow');
			const back = sec.querySelector('.back-btn')?.getBoundingClientRect();
			const tb = sec.querySelector('.title-block')?.getBoundingClientRect();
			if (back && back.height < 44) out.push(`back ${back.height}px`);
			if (back && tb && back.right > tb.left) out.push('head overlap');
			const sr = sec.getBoundingClientRect();
			if (sr.left < 0 || sr.right > innerWidth || sr.top < 0 || sr.bottom > innerHeight) out.push('sheet off-screen');
			document.querySelectorAll('.sheet-marks .mk').forEach((m) => {
				const q = m.getBoundingClientRect();
				if (q.left < -1 || q.top < -1 || q.right > innerWidth + 1 || q.bottom > innerHeight + 1) out.push('mark off-screen');
			});
			// 本文の中の要素が窓の幅をはみ出していないか
			sec.querySelectorAll('.panel-inner *').forEach((el) => {
				const q = el.getBoundingClientRect();
				if (q.width && q.right > sr.right + 1) out.push(`child overflow <${el.tagName.toLowerCase()} class="${el.className}">`);
			});
			return { out: [...new Set(out)] };
		}, id);
		n++;
		if (r.missing || r.out.length) problems.push({ w, h, id, ...r });
	}
	await ctx.close();
}
await b.close();
writeFileSync('.work/bh08/panel-scan.json', JSON.stringify({ checked: n, problems }, null, 1));
console.log(`checked ${n} — problems ${problems.length}`);
for (const p of problems) console.log(JSON.stringify(p));
