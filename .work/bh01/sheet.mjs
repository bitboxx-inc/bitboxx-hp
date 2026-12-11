// 比較シート (HTML → PNG)。node .work/bh01/sheet.mjs
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
const dir = '.work/bh01/shots';
const img = (p) => 'data:image/png;base64,' + readFileSync(`${dir}/${p}`).toString('base64');
const cell = (p, cap) => `<figure><img src="${img(p)}"><figcaption>${cap}</figcaption></figure>`;
const page = (
	title,
	cells,
	cols
) => `<html><body style="margin:0;background:#111;color:#ddd;font:14px sans-serif;padding:16px">
<h2 style="margin:0 0 12px">${title}</h2><div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:12px">${cells.join('')}</div>
<style>img{width:100%;display:block}figure{margin:0}figcaption{padding:6px 0}</style></body></html>`;
const sheets = {
	'sheet-glow': page(
		'発光の強さ (tint=steel)',
		[
			cell('variants/desktop-glow0.7-steel.png', 'glow 0.7 (控えめ)'),
			cell('variants/desktop-glow1-steel.png', 'glow 1.0 (採用)'),
			cell('variants/desktop-glow1.4-steel.png', 'glow 1.4 (強め)')
		],
		3
	),
	'sheet-tint': page(
		'青の濃さ (glow=1.0)',
		[
			cell('variants/desktop-glow1-ice.png', 'ice (ほぼ白)'),
			cell('variants/desktop-glow1-steel.png', 'steel (採用)'),
			cell('variants/desktop-glow1-deep.png', 'deep (濃い群青)')
		],
		3
	),
	'sheet-before-after': page(
		'前 / 後',
		[
			cell('before/desktop-home.png', '前 desktop'),
			cell('after/desktop-home.png', '後 desktop'),
			cell('before/desktop-about.png', '前 about'),
			cell('after/desktop-about.png', '後 about')
		],
		2
	),
	'sheet-mobile': page(
		'前 / 後 mobile (通常 / reduced-motion)',
		[
			cell('before/mobile-home.png', '前'),
			cell('after/mobile-home.png', '後'),
			cell('before/mobile-reduced-home.png', '前 reduced'),
			cell('after/mobile-reduced-home.png', '後 reduced'),
			cell('after/mobile-contact.png', '後 contact')
		],
		5
	)
};
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 2400, height: 800 } });
for (const [n, html] of Object.entries(sheets)) {
	await p.setContent(html);
	await p.screenshot({ path: `${dir}/${n}.png`, fullPage: true });
}
await b.close();
