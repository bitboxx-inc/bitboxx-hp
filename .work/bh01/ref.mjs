import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p
	.goto('https://motionsites.ai/design/3d-story', { waitUntil: 'networkidle', timeout: 60000 })
	.catch((e) => console.log(e.message));
await p.waitForTimeout(5000);
await p.screenshot({ path: '.work/bh01/shots/reference/page-1.png' });
await p.screenshot({ path: '.work/bh01/shots/reference/page-full.png', fullPage: true });
const frames = p.frames().map((f) => f.url());
console.log(frames.join('\n'));
const vids = await p.$$eval('video, iframe, img', (els) =>
	els.slice(0, 30).map((e) => e.tagName + ' ' + (e.src || e.currentSrc))
);
console.log(vids.join('\n'));
console.log((await p.innerText('body')).slice(0, 2500));
await b.close();
