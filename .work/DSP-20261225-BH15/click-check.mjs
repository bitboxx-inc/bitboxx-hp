// 実 GPU の Chrome で、焦点の惑星ラベルを実座標で押し、詳細の窓が開くことを確かめる
import { chromium } from '@playwright/test';
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--use-angle=metal']
});
await Promise.all(
	(process.argv.slice(2).length ? process.argv.slice(2) : ['4199']).flatMap((port) =>
		[
			[1440, 900],
			[390, 844]
		].map(async ([width, height]) => {
			const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
			await page.goto(`http://localhost:${port}/`);
			await page.locator('.planet-label.is-focused').waitFor({ state: 'visible' });
			await page.waitForTimeout(2500);
			const b = await page.locator('.planet-label.is-focused').boundingBox();
			await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
			const ok = await page
				.getByRole('button', { name: '戻る' })
				.waitFor({ timeout: 5000 })
				.then(
					() => true,
					() => false
				);
			console.log(port, `${width}x${height}`, ok ? 'opened' : 'NOT OPENED', page.url());
		})
	)
);
await browser.close();
