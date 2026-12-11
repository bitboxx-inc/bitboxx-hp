import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:4173/privacy_policy', { waitUntil: 'load' });
await p.waitForTimeout(1500);
await p.screenshot({ path: '.work/bh01/shots/after/desktop-privacy-page.png' });
console.log(
	await p.evaluate(() =>
		[
			getComputedStyle(document.body).backgroundColor,
			getComputedStyle(document.querySelector('.min-h-screen')).color,
			getComputedStyle(document.querySelector('.min-h-screen')).backgroundColor
		].join(' | ')
	)
);
await b.close();
