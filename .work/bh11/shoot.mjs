// BH09 撮影。node .work/bh11/shoot.mjs <outdir> [scene...]
//   arrive: 焦点を送り、次の惑星が正面に来る直前 / グリッチ中 / 完成直後 の 3 枚 (timeScale で遅くして撮る)
//   home low reduced: 静止画
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '.work/bh11/shots';
const only = process.argv.slice(3);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal']
});
const targets = [
	{ name: 'desktop', viewport: { width: 1440, height: 900 } },
	{ name: 'mobile', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
];
const scenes = [{ id: 'arrive' }, { id: 'home' }, { id: 'f2', keys: 2 }, { id: 'f4', keys: 4 }, { id: 'low', tier: 'low' }, { id: 'reduced', reduced: true }].filter(
	(s) => !only.length || only.includes(s.id)
);
const state = (page) => page.evaluate(() => window.__orreryInfo.planets());
for (const t of targets) {
	for (const s of scenes) {
		const ctx = await browser.newContext({
			viewport: t.viewport,
			isMobile: t.isMobile,
			hasTouch: t.hasTouch,
			deviceScaleFactor: t.deviceScaleFactor ?? 1,
			reducedMotion: s.reduced ? 'reduce' : 'no-preference'
		});
		const page = await ctx.newPage();
		page.on('pageerror', (e) => console.error('[pageerror]', e.message));
		page.on('console', (m) => m.type() === 'error' && console.error('[console]', m.text()));
		await page.addInitScript((tune) => (window.__orreryTune = tune), {
			t0: 12,
			freeze: true,
			...(s.tier ? { tier: s.tier } : {})
		});
		await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 90000 });
		await page.waitForSelector('[data-model="loaded"]', { timeout: 30000 }).catch(() => console.error('model not loaded'));
		await page.waitForTimeout(2600);
		if (s.keys) {
			await page.locator('[role="application"]').focus();
			for (let k = 0; k < s.keys; k++) {
				await page.keyboard.press('ArrowRight');
				await page.waitForTimeout(450);
			}
			await page.waitForTimeout(2600);
		}
		if (s.id !== 'arrive') {
			await page.screenshot({ path: `${out}/${t.name}-${s.id}.png` });
			console.log(t.name, s.id, JSON.stringify((await state(page)).map((p) => +p.p.toFixed(2))));
			await ctx.close();
			continue;
		}
		// 焦点を次の惑星へ。カメラが回り、その惑星が正面に到着する
		await page.evaluate(() => (window.__orreryTune.timeScale = 0.12));
		await page.locator('[role="application"]').focus();
		await page.keyboard.press('ArrowRight');
		// BH09: 中央の線を左から右へ越える惑星を待つ (カメラが回ると惑星が画面を横切る)
		const shots = { before: false, mid: false, after: false };
		let target = -1;
		for (let n = 0; n < 3000 && !shots.after; n++) {
			const st = await state(page);
			if (!shots.before) {
				const i = st.findIndex((p) => !p.done && p.glitchT < 0 && p.sx > 0.488 && p.sx < 0.5); // BH11: 中央の線に掛かった瞬間 (形の途中で切り替わる)
				if (i >= 0) {
					target = i;
					await page.screenshot({ path: `${out}/${t.name}-1-before.png` });
					shots.before = true;
					console.log(t.name, 'before', i, JSON.stringify(st[i]));
				}
			} else {
				const p = st[target];
				if (!shots.mid && p.glitchT > 0.3 && p.glitchT < 0.6) {
					await page.screenshot({ path: `${out}/${t.name}-2-glitch.png` });
					shots.mid = true;
					console.log(t.name, 'glitch', JSON.stringify(p));
				} else if (shots.mid && p.done && p.glitchT < 0) {
					await page.waitForTimeout(300);
					await page.screenshot({ path: `${out}/${t.name}-3-after.png` });
					shots.after = true;
					console.log(t.name, 'after', JSON.stringify((await state(page))[target]));
				} else if (!p.done && p.glitchT < 0 && p.sx < 0.44) {
					shots.before = false; // 越えずに戻った: 待ち直す
				}
			}
			// 横切りが起きなければ焦点を送り直す
			if (n % 400 === 399 && !shots.before) await page.keyboard.press('ArrowRight');
			await page.waitForTimeout(16);
		}
		if (!shots.after) console.error('arrive incomplete', t.name, shots);
		await ctx.close();
	}
}
await browser.close();
