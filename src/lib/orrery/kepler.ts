/**
 * ケプラー運動 (BH04)。five プラトン立体の軌道を、本物の楕円軌道として解く。
 *
 * - 第 1 法則: 中心 (「!?」立方体) を焦点とする楕円。離心率 e。
 * - 第 2 法則: 面積速度一定 → 平均近点角 M を時間に比例させ、ケプラー方程式 E − e·sinE = M を
 *   ニュートン法で解く。近点 (q) で速く、遠点 (Q) で遅くなる。
 * - 第 3 法則: 周期 T ∝ a^1.5。
 *
 * 単位は場面の単位 u (立方体の一辺 = 1.32 u)。three に依存しない純粋な関数。
 */

export type OrbitElements = {
	a: number; // 軌道長半径 [u]
	e: number; // 離心率
	i: number; // 軌道傾斜角 [deg]
	node: number; // 昇交点黄経 Ω [deg]
	peri: number; // 近点引数 ω [deg]
	m0: number; // 元期の平均近点角 M0 [deg]
};

export type OrbitState = {
	x: number; // 場面の座標 (y が上、軌道の基準面は xz)
	y: number;
	z: number;
	r: number; // 中心からの距離 [u]
	nu: number; // 真近点角 [deg, 0..360)
	v: number; // 速さ [u/s]
	M: number; // 平均近点角 [deg, 0..360)
};

const D = Math.PI / 180;
const TAU = Math.PI * 2;

/** 周期の基準: a = 1 u のとき T0 秒。第 3 法則で T = T0·a^1.5 */
export const T0 = 10.8;

export const period = (el: OrbitElements) => T0 * Math.pow(el.a, 1.5);
export const perihelion = (el: OrbitElements) => el.a * (1 - el.e);
export const aphelion = (el: OrbitElements) => el.a * (1 + el.e);

/** ケプラー方程式 E − e·sinE = M を解く (ニュートン法、最大 8 回で 1e-9 rad に収束) */
export function eccentricAnomaly(M: number, e: number): number {
	let E = e < 0.8 ? M : Math.PI;
	for (let k = 0; k < 8; k++) {
		const f = E - e * Math.sin(E) - M;
		const d = 1 - e * Math.cos(E);
		const dE = f / d;
		E -= dE;
		if (Math.abs(dE) < 1e-9) break;
	}
	return E;
}

/** 軌道面の点 (近点方向を +x') を場面の座標へ回す: ω → i → Ω */
function toScene(
	el: OrbitElements,
	px: number,
	pz: number,
	out: { x: number; y: number; z: number }
) {
	const w = el.peri * D,
		inc = el.i * D,
		O = el.node * D;
	// 近点引数で軌道面内を回す
	const x1 = px * Math.cos(w) - pz * Math.sin(w);
	const z1 = px * Math.sin(w) + pz * Math.cos(w);
	// 傾斜: 昇交線 (x 軸) まわりに傾ける
	const y2 = z1 * Math.sin(inc);
	const z2 = z1 * Math.cos(inc);
	// 昇交点黄経で基準面内を回す
	out.x = x1 * Math.cos(O) - z2 * Math.sin(O);
	out.z = x1 * Math.sin(O) + z2 * Math.cos(O);
	out.y = y2;
	return out;
}

/** 時刻 t [s] の状態 */
export function orbitAt(el: OrbitElements, t: number): OrbitState {
	const n = TAU / period(el);
	const M = (((el.m0 * D + n * t) % TAU) + TAU) % TAU;
	return stateFromM(el, M);
}

/** 平均近点角 M [rad] からの状態 */
export function stateFromM(el: OrbitElements, M: number): OrbitState {
	const { a, e } = el;
	const E = eccentricAnomaly(M, e);
	const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
	const r = a * (1 - e * Math.cos(E));
	// 活力の式 (vis-viva): v² = μ(2/r − 1/a)、μ = n²a³
	const n = TAU / period(el);
	const mu = n * n * a * a * a;
	const v = Math.sqrt(mu * (2 / r - 1 / a));
	const p = toScene(el, r * Math.cos(nu), r * Math.sin(nu), { x: 0, y: 0, z: 0 });
	return {
		...p,
		r,
		nu: (((nu / D) % 360) + 360) % 360,
		v,
		M: M / D
	};
}

/** 軌道の楕円を折れ線で (描画用)。焦点 = 原点 */
export function orbitPath(el: OrbitElements, segments = 256): number[] {
	const pts: number[] = [];
	const tmp = { x: 0, y: 0, z: 0 };
	for (let k = 0; k < segments; k++) {
		const nu = (k / segments) * TAU;
		const r = (el.a * (1 - el.e * el.e)) / (1 + el.e * Math.cos(nu));
		toScene(el, r * Math.cos(nu), r * Math.sin(nu), tmp);
		pts.push(tmp.x, tmp.y, tmp.z);
	}
	return pts;
}

/** 近点・遠点の場面の座標 (描画用) */
export function apsides(el: OrbitElements) {
	const q = toScene(el, perihelion(el), 0, { x: 0, y: 0, z: 0 });
	const Q = toScene(el, -aphelion(el), 0, { x: 0, y: 0, z: 0 });
	return { q, Q };
}

/**
 * 5 つの軌道。内側から順に、ノードの並び (orrery.json) の順に割り当てる。
 * 値は見え方で選んだもので、実在の天体ではない。離心率は「速さの差」が目で分かる幅に収めた。
 */
export const ORBITS: OrbitElements[] = [
	{ a: 2.7, e: 0.09, i: 2.1, node: 0, peri: 30, m0: 0 },
	{ a: 3.2, e: 0.21, i: 5.4, node: 72, peri: 110, m0: 140 },
	{ a: 3.7, e: 0.05, i: 1.2, node: 144, peri: 200, m0: 250 },
	{ a: 4.2, e: 0.16, i: 3.8, node: 216, peri: 290, m0: 20 },
	{ a: 4.7, e: 0.12, i: 6.6, node: 288, peri: 340, m0: 200 }
];
