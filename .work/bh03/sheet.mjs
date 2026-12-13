// 比較シート。 node .work/bh03/sheet.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const d = '.work/bh03/shots';
const im = (p, cap) =>
	`<figure><img src="data:image/png;base64,${readFileSync(`${d}/${p}`).toString('base64')}"><figcaption>${cap}</figcaption></figure>`;
const page = (
	title,
	cols,
	cells
) => `<body style="margin:0;background:#ddd;color:#111;font:14px sans-serif;padding:12px"><h3 style="margin:0 0 8px">${title}</h3>
<div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px">${cells.join('')}</div><style>img{width:100%;display:block;border:1px solid #bbb}figure{margin:0}figcaption{padding:4px 0}</style></body>`;
const sheets = {
	'sheet-desktop': page(
		'BH03 前 (BH01 公開版) / 後 — desktop',
		2,
		['home', 'about', 'contact', 'news', 'nojs'].flatMap((f) => [
			im(`before/desktop-${f}.png`, `前 ${f}`),
			im(`after/desktop-${f}.png`, `後 ${f}`)
		])
	),
	'sheet-mobile': page(
		'BH03 前 / 後 — mobile',
		4,
		['home', 'reduced-home', 'about', 'contact'].flatMap((f) => [
			im(`before/mobile-${f}.png`, `前 ${f}`),
			im(`after/mobile-${f}.png`, `後 ${f}`)
		])
	),
	'sheet-glow': page(
		'判断用: sakura の発光の強さ (reduced-motion で同じ構図)',
		3,
		[0, 1, 1.8]
			.map((g) =>
				im(
					`variants/desktop-glow${g}.png`,
					`glow ${g}${g === 1 ? ' (採用)' : g === 0 ? ' (発光なし・照準だけ)' : ''}`
				)
			)
			.concat([0, 1, 1.8].map((g) => im(`variants/mobile-glow${g}.png`, `mobile glow ${g}`)))
	)
};
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 2000, height: 800 } });
for (const [n, h] of Object.entries(sheets)) {
	await p.setContent(h);
	await p.screenshot({ path: `${d}/${n}.png`, fullPage: true });
}
await b.close();
