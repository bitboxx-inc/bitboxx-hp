// ケプラー計算の自己検証: 方程式の残差、近点/遠点の速さ、vis-viva と数値微分の一致、周期の閉じ。
import {
	ORBITS,
	orbitAt,
	period,
	eccentricAnomaly,
	perihelion,
	aphelion
} from '../../src/lib/orrery/kepler.ts';
let worst = 0;
for (let M = 0; M < 6.283; M += 0.01)
	for (const e of [0, 0.09, 0.21, 0.5]) {
		const E = eccentricAnomaly(M, e);
		worst = Math.max(worst, Math.abs(E - e * Math.sin(E) - M));
	}
console.log('Kepler eq max residual', worst.toExponential(2));
for (const [k, el] of ORBITS.entries()) {
	const T = period(el);
	let vmin = Infinity,
		vmax = 0,
		rmin = Infinity,
		rmax = 0,
		dmax = 0;
	for (let t = 0; t < T; t += T / 2000) {
		const s = orbitAt(el, t),
			s2 = orbitAt(el, t + 1e-3);
		const vn = Math.hypot(s2.x - s.x, s2.y - s.y, s2.z - s.z) / 1e-3;
		dmax = Math.max(dmax, Math.abs(vn - s.v) / s.v);
		vmin = Math.min(vmin, s.v);
		vmax = Math.max(vmax, s.v);
		rmin = Math.min(rmin, s.r);
		rmax = Math.max(rmax, s.r);
	}
	const a0 = orbitAt(el, 0),
		a1 = orbitAt(el, T);
	console.log(
		`#${k} T=${T.toFixed(1)}s q=${perihelion(el).toFixed(3)}/${rmin.toFixed(3)} Q=${aphelion(el).toFixed(3)}/${rmax.toFixed(3)} v近/v遠=${(vmax / vmin).toFixed(3)} (理論 ${((1 + el.e) / (1 - el.e)).toFixed(3)}) vis-viva誤差=${(dmax * 100).toFixed(3)}% 周期閉じ=${Math.hypot(a1.x - a0.x, a1.z - a0.z).toExponential(1)}`
	);
}
