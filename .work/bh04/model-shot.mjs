// BH04 品質ループ: 圧縮後の GLB をスタジオ照明 (RoomEnvironment + Neutral) で撮る。
//   node .work/bh04/model-shot.mjs [high|low] [out.png]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
const ROOT = resolve(new URL('../..', import.meta.url).pathname);
const variant = process.argv[2] ?? 'high';
const out = process.argv[3] ?? `.work/bh04/shots/model-${variant}.png`;
const PAGE = `<!doctype html><html><head><style>html,body{margin:0;background:#fff}</style><script type="importmap">
{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}
</script></head><body><script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const W = 1600, H = 900;
const r = new THREE.WebGLRenderer({ antialias: true });
r.setSize(W, H); r.setPixelRatio(1);
r.toneMapping = THREE.NeutralToneMapping;
document.body.appendChild(r.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffffff);
const pm = new THREE.PMREMGenerator(r);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 100);
cam.position.set(0, 1.3, 7.2); cam.lookAt(0, 0, 0);
const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
const g = await l.loadAsync('/static/models/orrery-${variant}.glb');
const names = ['tetra', 'octa', 'cube', 'hexa', 'dodeca', 'icosa'];
const xs = [-3.0, -1.8, 0, 1.8, 3.0, 4.1];
const objs = names.map((n) => g.scene.getObjectByName(n));
// 並べる: 立方体を中央、左右に立体
const order = [['tetra',-3.1,0.2],['octa',-1.95,-0.25],['cube',0,0],['hexa',1.95,0.25],['dodeca',3.1,-0.2]];
for (const [n,x,y] of order) { const o = g.scene.getObjectByName(n); o.position.set(x,y,0); o.rotation.set(0.5,0.6+x*0.3,0.1); }
const ico = g.scene.getObjectByName('icosa'); ico.position.set(0,-1.45,0.6); ico.rotation.set(0.3,0.4,0);
g.scene.getObjectByName('cube').rotation.set(-0.12, 0.62, 0.04);
scene.add(g.scene);
// 接地の陰の代わりに薄いグリッド (エンジニアリングの床)
const grid = new THREE.GridHelper(14, 28, 0x111014, 0x111014);
grid.material.transparent = true; grid.material.opacity = 0.08; grid.position.y = -1.9; scene.add(grid);
r.render(scene, cam);
window.done = true;
</script></body></html>`;
const server = createServer(async (req, res) => {
	const url = decodeURIComponent(req.url.split('?')[0]);
	if (url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
	let body;
	try {
		body = await readFile(join(ROOT, url));
	} catch {
		return res.writeHead(404).end();
	}
	res
		.writeHead(200, {
			'content-type': extname(url) === '.js' ? 'text/javascript' : 'application/octet-stream'
		})
		.end(body);
}).listen(0);
const browser = await chromium.launch({
	channel: 'chrome',
	args: ['--enable-gpu', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.error(e));
page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForFunction(() => window.done, null, { timeout: 60000 });
await page.screenshot({ path: out });
console.log('wrote', out);
await browser.close();
server.close();
