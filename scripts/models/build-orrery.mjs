// BH04: orrery-model.js を headless Chrome で実行し、GLB を書き出す。
//   node scripts/models/build-orrery.mjs            → .work/bh04/3d/orrery-raw-{1024,512}.glb
// 続けて optimize-orrery.sh で meshopt + webp に圧縮し static/models/ へ置く。
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(new URL('../..', import.meta.url).pathname);
const OUT = join(ROOT, '.work/bh04/3d');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html' };

const PAGE = `<!doctype html><html><head><script type="importmap">
{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}
</script></head><body><script type="module">
import { buildOrrery } from '/scripts/models/orrery-model.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
window.exportGlb = async (texSize) => {
	const scene = buildOrrery({ texSize });
	scene.traverse((o) => {
		const m = o.material;
		if (!m) return;
		for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'])
			if (m[k]) m[k].userData.mimeType = 'image/png'; // 可逆で書き出し、圧縮は後段 (gltf-transform)
	});
	const buf = await new GLTFExporter().parseAsync(scene, { binary: true });
	const bytes = new Uint8Array(buf);
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
};
window.ready = true;
</script></body></html>`;

const server = createServer(async (req, res) => {
	const url = decodeURIComponent(req.url.split('?')[0]);
	if (url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
	try {
		const body = await readFile(join(ROOT, url));
		res
			.writeHead(200, { 'content-type': TYPES[extname(url)] ?? 'application/octet-stream' })
			.end(body);
	} catch {
		res.writeHead(404).end();
	}
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
try {
	const page = await browser.newPage();
	page.on('console', (m) => console.log('[page]', m.text()));
	page.on('pageerror', (e) => console.error('[page error]', e));
	await page.goto(`http://localhost:${port}/`);
	await page.waitForFunction(() => window.ready === true);
	await mkdir(OUT, { recursive: true });
	for (const size of [1024, 512]) {
		const b64 = await page.evaluate((s) => window.exportGlb(s), size);
		const file = join(OUT, `orrery-raw-${size}.glb`);
		await writeFile(file, Buffer.from(b64, 'base64'));
		console.log('wrote', file, (Buffer.byteLength(b64, 'base64') / 1024).toFixed(1), 'KB');
	}
} finally {
	await browser.close();
	server.close();
}
