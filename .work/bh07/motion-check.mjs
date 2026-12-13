// 公転を止めずに、焦点の惑星が正面で完成するかを 12 秒見る
import { chromium } from '@playwright/test';
const base = process.argv[2] ?? 'http://localhost:4173/';
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.addInitScript(() => (window.__orreryTune = {}));
await page.goto(base);
await page.waitForSelector('[data-model="loaded"]');
for (let k = 0; k < 2; k++) {
	await page.waitForTimeout(3000);
	for (let i = 0; i < 4; i++) {
		const st = await page.evaluate(() => window.__orreryInfo.planets());
		const f = st.find((p) => p.focus);
		console.log(`focus=${st.indexOf(f)} delta=${f.delta.toFixed(3)} p=${f.p.toFixed(2)} done=${f.done}`);
		await page.waitForTimeout(1000);
	}
	await page.locator('[role="application"]').focus();
	await page.keyboard.press('ArrowRight');
}
await b.close();
