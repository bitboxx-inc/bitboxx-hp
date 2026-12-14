// BH04: 「!?」立方体と 5 つの立体 (BH11: 四面体をやめて円柱 + 4 つのプラトン立体) を手続きで作る (ブラウザで動く ES モジュール)。
// build-orrery.mjs が headless Chrome で読み込み、GLB に書き出す。外部素材は使わない。
// 同じ引数 (seed / texSize) なら同じモデルになる。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const PARAMS = {
	seed: 20240425, // 創業日
	cube: { size: 1.32, radius: 0.07, segments: 5 },
	frame: { tube: 0.0105, tubeSides: 10, node: 0.019 },
	// 立体の大きさ (外接球の半径相当)。BH01〜03 と同じ寸法
	solids: {
		cylinder: [0.25, 0.46], // 半径・高さ (BH11: 四面体の置き換え。外接球は四面体とほぼ同じ)
		octa: 0.36,
		hexa: 0.42, // 一辺
		dodeca: 0.32,
		icosa: 0.32
	},
	ink: 0x111014,
	aluminum: [0.913, 0.921, 0.925] // 研磨アルミの反射色 (リニア)
};

function mulberry32(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// 「!?」ロゴ (static/black.svg のパス)
const BOX = 'm240,240H0V0h240v240Zm-226.46-13.54h212.92V13.54H13.54v212.92Z';
const EXCL =
	'm85.61,92.07l-6.37,54.13h-11.72l-6.53-54.13v-29.43h24.63v29.43Zm-.63,63.42v22.74h-23.45v-22.74h23.45Z';
const QUES =
	'm158.16,135.43c-.63,1.99-.97,5.08-1.02,9.28h-21.25c.31-8.86,1.16-14.99,2.52-18.37,1.36-3.39,4.88-7.28,10.54-11.69l5.74-4.49c1.89-1.41,3.41-2.96,4.56-4.64,2.1-2.89,3.14-6.06,3.14-9.52,0-3.98-1.16-7.62-3.5-10.89s-6.6-4.92-12.79-4.92-10.4,2.02-12.94,6.06-3.82,8.23-3.82,12.59h-22.74c.63-14.95,5.85-25.54,15.66-31.79,6.19-3.99,13.79-5.98,22.82-5.98,11.86,0,21.7,2.83,29.55,8.5,7.84,5.67,11.76,14.06,11.76,25.18,0,6.82-1.71,12.56-5.11,17.23-1.99,2.83-5.82,6.45-11.49,10.86l-5.59,4.33c-3.04,2.36-5.06,5.12-6.06,8.27Zm.63,42.8h-23.45v-22.74h23.45v22.74Z';

function logoMask(S) {
	const c = new OffscreenCanvas(S, S);
	const x = c.getContext('2d');
	const margin = S * (64 / 512);
	x.translate(margin, margin);
	x.scale((S - margin * 2) / 240, (S - margin * 2) / 240);
	x.fillStyle = '#fff';
	x.fill(new Path2D(BOX), 'evenodd');
	x.fill(new Path2D(EXCL));
	x.fill(new Path2D(QUES));
	return x.getImageData(0, 0, S, S).data; // R = 印刷の有無
}

const toTexture = (canvas, colorSpace) => {
	const t = new THREE.CanvasTexture(canvas);
	t.colorSpace = colorSpace;
	// flipY は既定 (true) のまま: three の UV (v=0 が下) で描き、GLTFExporter が glTF の向きへ反転して書き出す
	return t;
};

/**
 * 立方体の面のマップ (各面共通。RoundedBox の UV は面ごとに 0..1)。
 * - base color: 研磨アルミ + インクの印刷 (sRGB)
 * - ORM: R = AO (印刷の縁にごく浅い段差の陰) / G = 粗さ (ヘアラインの筋) / B = 金属 (印刷部は 0)
 * - normal: ヘアライン (横方向の細い筋)。OpenGL 形式 (+Y)
 */
function cubeMaps(S, seed) {
	const rand = mulberry32(seed);
	const mask = logoMask(S);
	// ヘアライン: 行ごとの 1 次元ノイズ (横に伸びる筋)
	const rows = new Float32Array(S);
	let acc = 0;
	for (let y = 0; y < S; y++) {
		acc = acc * 0.55 + (rand() - 0.5);
		rows[y] = acc;
	}
	// 面全体の大きなムラ (研磨の当たりの差)
	const big = (u, v) => 0.5 + 0.25 * Math.sin(u * 5.1 + v * 2.3) * Math.cos(v * 4.7 - u * 1.9);

	const mk = () => {
		const c = new OffscreenCanvas(S, S);
		return [c, c.getContext('2d'), new ImageData(S, S)];
	};
	const [cb, xb, ib] = mk();
	const [co, xo, io] = mk();
	const [cn, xn, inn] = mk();
	const ink = [17, 16, 20];
	const alu = PARAMS.aluminum.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255));
	const m = (x, y) => (x < 0 || y < 0 || x >= S || y >= S ? 0 : mask[(y * S + x) * 4] / 255);
	for (let y = 0; y < S; y++)
		for (let x = 0; x < S; x++) {
			const i = (y * S + x) * 4;
			const p = m(x, y); // 印刷の被覆 0..1 (縁はアンチエイリアス)
			const streak = rows[y] * 0.35 + (rand() - 0.5) * 0.05;
			const tone = 1 + streak * 0.025 + (big(x / S, y / S) - 0.5) * 0.03;
			for (let k = 0; k < 3; k++) ib.data[i + k] = Math.round(alu[k] * tone * (1 - p) + ink[k] * p);
			ib.data[i + 3] = 255;
			// 印刷の縁の右下にごく浅い陰 (インクの膜厚)。凸形状なので AO はここだけ
			const sh = Math.max(0, m(x - 2, y - 2) - p) * 0.12;
			const ao = 1 - sh;
			const rough = (0.2 + streak * 0.06 + (big(x / S, y / S) - 0.5) * 0.05) * (1 - p) + 0.55 * p;
			io.data[i] = Math.round(ao * 255);
			io.data[i + 1] = Math.round(Math.min(1, Math.max(0.05, rough)) * 255);
			io.data[i + 2] = Math.round((1 - p) * 255);
			io.data[i + 3] = 255;
			// 法線: 筋の高さの縦方向の傾きだけ (横方向は一様)
			const dy = (rows[Math.min(S - 1, y + 1)] - rows[Math.max(0, y - 1)]) * 0.18 * (1 - p);
			const nz = 1 / Math.sqrt(dy * dy + 1);
			inn.data[i] = 128;
			inn.data[i + 1] = Math.round((-dy * nz * 0.5 + 0.5) * 255);
			inn.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
			inn.data[i + 3] = 255;
		}
	xb.putImageData(ib, 0, 0);
	xo.putImageData(io, 0, 0);
	xn.putImageData(inn, 0, 0);
	return {
		base: toTexture(cb, THREE.SRGBColorSpace),
		orm: toTexture(co, THREE.NoColorSpace),
		normal: toTexture(cn, THREE.NoColorSpace)
	};
}

function buildCube(texSize) {
	const { size, radius, segments } = PARAMS.cube;
	const maps = cubeMaps(texSize, PARAMS.seed);
	const mat = new THREE.MeshStandardMaterial({
		name: 'brushed-aluminum-ink',
		color: 0xffffff,
		map: maps.base,
		metalness: 1,
		roughness: 1,
		metalnessMap: maps.orm,
		roughnessMap: maps.orm,
		aoMap: maps.orm,
		normalMap: maps.normal,
		normalScale: new THREE.Vector2(1, 1)
	});
	const geo = new RoundedBoxGeometry(size, size, size, segments, radius);
	geo.setAttribute('uv1', geo.attributes.uv.clone()); // aoMap 用 (glTF の TEXCOORD_0 を共有)
	const mesh = new THREE.Mesh(geo, mat);
	mesh.name = 'cube';
	return mesh;
}

function solidGeometry(kind) {
	const s = PARAMS.solids;
	switch (kind) {
		case 'cylinder':
			return new THREE.CylinderGeometry(s.cylinder[0], s.cylinder[0], s.cylinder[1], 48, 1);
		case 'octa':
			return new THREE.OctahedronGeometry(s.octa);
		case 'hexa':
			return new THREE.BoxGeometry(s.hexa, s.hexa, s.hexa);
		case 'dodeca':
			return new THREE.DodecahedronGeometry(s.dodeca);
		default:
			return new THREE.IcosahedronGeometry(s.icosa);
	}
}

/** 稜線に沿った管 + 頂点の球 = 黒い金属の枠。1 つの形状に結合 (描画は 1 回) */
function frameGeometry(geo, nodes = true) {
	const { tube, tubeSides, node } = PARAMS.frame;
	// 30°: 多面体の稜はすべて拾い (正二十面体でも 41.8°)、円柱の側面の継ぎ目 (7.5°) は拾わない = 縁の輪 2 本
	const edges = new THREE.EdgesGeometry(geo, 30);
	const p = edges.attributes.position;
	const parts = [];
	const verts = new Map();
	const up = new THREE.Vector3(0, 1, 0);
	for (let k = 0; k < p.count; k += 2) {
		const a = new THREE.Vector3().fromBufferAttribute(p, k);
		const b = new THREE.Vector3().fromBufferAttribute(p, k + 1);
		const len = a.distanceTo(b);
		const cyl = new THREE.CylinderGeometry(tube, tube, len, tubeSides, 1, true);
		const dir = b.clone().sub(a).normalize();
		cyl.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
		cyl.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
		parts.push(cyl);
		for (const v of [a, b])
			verts.set(
				v
					.toArray()
					.map((n) => n.toFixed(4))
					.join(','),
				v
			);
	}
	// 円柱の縁は滑らかな輪なので、頂点の球は付けない
	if (nodes)
		for (const v of verts.values()) {
			const sph = new THREE.SphereGeometry(node, 12, 8);
			sph.translate(v.x, v.y, v.z);
			parts.push(sph);
		}
	for (const g of parts) g.deleteAttribute('uv');
	return mergeVertices(mergeGeometries(parts.map((g) => g.toNonIndexed())));
}

function buildSolid(kind) {
	const group = new THREE.Group();
	group.name = kind;
	const geo = solidGeometry(kind);
	// ガラス: 枠の管の内側に収まるよう、ほんの少しだけ小さく
	const glassGeo = geo.clone();
	glassGeo.scale(0.985, 0.985, 0.985);
	glassGeo.deleteAttribute('uv');
	const glass = new THREE.Mesh(
		glassGeo,
		new THREE.MeshPhysicalMaterial({
			name: 'optical-glass',
			color: 0xffffff,
			metalness: 0,
			roughness: 0.04,
			transmission: 1,
			thickness: 0.32,
			ior: 1.5,
			attenuationColor: new THREE.Color(0xe9edf2),
			attenuationDistance: 0.9,
			specularIntensity: 1
		})
	);
	glass.name = `${kind}-glass`;
	const frame = new THREE.Mesh(
		frameGeometry(geo, kind !== 'cylinder'),
		new THREE.MeshStandardMaterial({
			name: 'ink-anodized-metal',
			color: PARAMS.ink,
			metalness: 1,
			roughness: 0.32
		})
	);
	frame.name = `${kind}-frame`;
	group.add(glass, frame);
	return group;
}

/** 全体: ルート直下に cube と 5 つの立体 (原点に置く。配置は Web 側が決める) */
export function buildOrrery({ texSize = 1024 } = {}) {
	const root = new THREE.Scene();
	root.name = 'bitboxx-orrery';
	root.add(buildCube(texSize));
	for (const k of ['cylinder', 'octa', 'hexa', 'dodeca', 'icosa']) root.add(buildSolid(k));
	return root;
}

export { THREE };
