// BH11: 惑星どうしの重なりを、カメラの式を写した計算だけで掃く (ブラウザ不要)。
//   node .work/bh11/overlap-model.mjs  → 候補パラメータごとの重なり率
import * as THREE from 'three';
import { ORBITS, orbitAt } from '../../src/lib/orrery/kepler.ts';
const sizes = [[320,640],[360,740],[375,667],[390,844],[414,896],[480,900],[600,960],[768,1024],[820,1180],[1024,768],[1280,800],[1440,900],[1680,1050],[1920,1080],[2560,1440]];
export function scan({ el = 0.42, azAdd = 0, rollK = 1, ts = [12, 47], rad = 0.4, orbits = ORBITS } = {}) {
	let n = 0, ov = 0, minGap = Infinity; const where = [];
	for (const [W, H] of sizes) {
		const cam = new THREE.PerspectiveCamera(W < 720 ? 44 : 32, W / H, 0.1, 120);
		const roll = rollK * Math.atan2(1 / W, 2 / H);
		const pf = Math.min(1, Math.max(0, (1 - W / H) / 0.42));
		const camEl = el + pf * 0.12;
		const alpha = Math.atan2(H, W) - roll;
		const azOffset = Math.atan2(Math.sin(camEl) * Math.cos(alpha), Math.sin(alpha)) + azAdd;
		const dist = 13.2 * (1 + pf * 0.42);
		for (const t of ts) {
			const pos = orbits.map((o) => { const s = orbitAt(o, t); return new THREE.Vector3(s.x, s.y, s.z); });
			for (let f = 0; f < 5; f++) {
				const az = Math.atan2(pos[f].z, pos[f].x) + azOffset;
				cam.position.set(Math.cos(az) * Math.cos(camEl) * dist, Math.sin(camEl) * dist, Math.sin(az) * Math.cos(camEl) * dist);
				cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.rotateZ(roll); cam.updateMatrixWorld();
				const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
				const px = (v) => { const p = v.clone().project(cam); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H]; };
				const pr = pos.map((p, i) => { const c = px(p); const top = px(p.clone().addScaledVector(up, rad * (i === f ? 1.15 : 1))); return { c, r: Math.hypot(c[0] - top[0], c[1] - top[1]) }; });
				n++;
				let bad = false;
				for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) {
					const g = Math.hypot(pr[a].c[0] - pr[b].c[0], pr[a].c[1] - pr[b].c[1]) - pr[a].r - pr[b].r;
					minGap = Math.min(minGap, g);
					if (g < 0) { bad = true; where.push(`${W}x${H} t${t} f${f} p${a}×p${b} ${g.toFixed(1)}`); }
				}
				if (bad) ov++;
			}
		}
	}
	return { n, ov, minGap, where };
}
if (process.argv[1].endsWith('overlap-model.mjs')) {
	const base = scan();
	console.log('base t12/47', base.ov, '/', base.n, base.minGap.toFixed(1), base.where.slice(0, 12));
	const ts = Array.from({ length: 200 }, (_, i) => i * 1.7);
	console.log('base 200 times', scan({ ts }).ov / (75 * 40));
}
