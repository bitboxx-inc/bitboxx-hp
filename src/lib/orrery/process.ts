/**
 * 工程グラデーション (BH05)。
 *
 * 一枚の絵の中で、製図 → ワイヤーフレーム → クレイ → 仕上げ途中 → 完成 の各工程を、
 * 画面上の位置による連続したグラデーションとして同時に見せる。
 *
 * 画面の各点に工程値 p (0 = 製図、1 = 完成) を割り当てる。p は画面の軸 (横長は左 → 右、
 * 縦長は左下 → 右上) に沿って線形に進む。各工程の「効き」は p の smoothstep 曲線 (CURVES) で決め、
 * 同じ曲線を GLSL (立体・線・方眼の紙) と SVG のグラデーション (図面の UI) の両方に使う。
 * だから 3D と図面の UI の境目がずれない。
 *
 * BH06: 惑星だけは「軌道上の位置」で工程が決まった。BH09 からは画面の左右 (splitProcess)。
 * 軌道の後方では製図、正面 (焦点の位置) に近づくほど進み、正面に着いた瞬間に
 * 帯ごとに完成へスナップする (グリッチ)。立方体と図面の UI は BH05 の画面位置のまま。
 */
import * as THREE from 'three';

/** smoothstep の区間 [a, b]。in = 0→1 で現れる、out = 1→0 で消える */
type Ramp = readonly [number, number];

export const CURVES = {
	/** ① 製図の稜線: 最初から濃く、クレイが現れる手前で消える */
	draftOut: [0.3, 0.5] as Ramp,
	/** ② ワイヤーフレーム: 製図の後半で現れ、クレイの面に覆われながら消える */
	wireIn: [0.16, 0.3] as Ramp,
	wireOut: [0.44, 0.58] as Ramp,
	/** ③ クレイの面: 網点のように粒で現れる (ディザ) */
	surfIn: [0.36, 0.5] as Ramp,
	/** ④→⑤ 仕上げ: クレイ → 金属・ガラス・印刷へ。途中は半分磨かれ、半分透ける */
	finIn: [0.48, 0.72] as Ramp,
	/** 図面の UI (寸法・中心線・グリッド): 製図側で濃く、完成側で消える */
	uiOut: [0.56, 0.9] as Ramp
} as const;

/** 工程の名前 (読み出し用)。境目は曲線の中点にそろえる */
export const STAGES = [
	{ n: '01', name: 'DRAFT', until: 0.23 },
	{ n: '02', name: 'WIREFRAME', until: 0.43 },
	{ n: '03', name: 'CLAY', until: 0.55 },
	{ n: '04', name: 'FINISHING', until: 0.72 },
	{ n: '05', name: 'FINAL', until: Infinity }
] as const;

export const stageOf = (p: number) => STAGES.find((s) => p < s.until) ?? STAGES[4];

/**
 * 軌道の工程 (BH06)。δ = 正面 (焦点の位置) からの方位の差 [rad, 0..π]。
 * - 後方 (δ = π) は製図 (p = 0)。正面に近づくほど進むが、着くまでは仕上げ途中 (0.7) で止める。
 * - δ < snap で「到着」: グリッチで完成 (p = 1) にスナップ。δ > release まで完成のまま (ヒステリシス)。
 */
/**
 * 製図と完成の分割 (BH09): 画面幅のちょうど真ん中の鉛直線で割る。左半分 = 製図、右半分 = 完成。
 * 軸の傾き (ロール) にも立方体の位置にも影響されない。
 * 惑星は中央の線を左から右へ越えた瞬間に、グリッチで完成へスナップする (BH06 の「到着」の置き換え)。
 * 左半分では、中央の線に近づくほど工程が進む (線の手前で仕上げの途中まで)。
 */
export const SPLIT_DIR: [number, number] = [1, 0];
export const FRONT = {
	snapX: 0.5, // これより右 (x/W) に入ったら完成
	releaseX: 0.47, // これより左へ戻ったら解除 (線の上で行き来してもちらつかない幅)
	reach: 0.32, // 左半分で工程が進み始める距離 (x/W、線から)
	preMax: 0.7, // 到着前の上限 (仕上げ途中)
	glitchSec: 0.36 // グリッチの長さ
} as const;
/** 左半分での到着前の工程。sx = x/W */
export const splitProcess = (sx: number) => {
	const k = 1 - Math.min(1, Math.max(0, (FRONT.snapX - sx) / FRONT.reach));
	return FRONT.preMax * Math.pow(k, 1.6);
};

export const smooth = (r: Ramp, x: number) => {
	const t = Math.min(1, Math.max(0, (x - r[0]) / (r[1] - r[0])));
	return t * t * (3 - 2 * t);
};

export type Axis = {
	split: number; // 工程の中央 (p = 0.5) が来る位置 (軸上 0..1)
	span: number; // p が 0 → 1 に進む軸上の長さ (立体の工程)
	uiSpan: number; // 図面の UI の工程の長さ (立体より緩やかに、画面の端まで薄れていく)
	dir: [number, number]; // 正規化した CSS の座標 (x/W 右、y/H 下)。BH09 からは SPLIT_DIR (左 → 右)
};

/**
 * 視線の順に工程を進める (BH08)。
 *
 * 横書きの画面の視線は Z をたどる: 左上 → 右上 → (斜めに戻って) 左下 → 右下。
 * 工程 (製図 → 完成) をこの順番にそろえる: 四隅の t が 左上 0、右上 1/3、左下 2/3、右下 1 になるよう、
 * 画面の正規化座標 (x/W, y/H) で dir = (1, 2) とする。
 *   t = ((x/W − ½)·1 + (y/H − ½)·2) / 3 + ½
 *   → 左上 0、右上 ⅓、左下 ⅔、右下 1 (等間隔)
 * 画面の比によらず同じ式。px で見た向きは比で変わる (横長ほど縦に、縦長ほど対角に寝る)。
 *   1440×900 → 水平から 72.6°、390×844 → 42.7°
 */
export const GAZE_DIR: [number, number] = [1, 2];

/** 軸の向き (px の空間で、真下から右へ何 rad 回っているか)。カメラのロールはこれに合わせる */
export function gazeAngle(dir: [number, number], W: number, H: number) {
	return Math.atan2(dir[0] / W, dir[1] / H);
}

/** 半径 r px の円が、軸上で占める t の幅の半分 */
export function axisHalf(dir: [number, number], r: number, W: number, H: number) {
	return (r * Math.hypot(dir[0] / W, dir[1] / H)) / (Math.abs(dir[0]) + Math.abs(dir[1]));
}

/** 軸上の位置 t (0..1、CSS の linear-gradient と同じ定義) */
export function axisT(axis: Axis, x: number, y: number, W: number, H: number) {
	const [dx, dy] = axis.dir;
	return ((x / W - 0.5) * dx + (y / H - 0.5) * dy) / (Math.abs(dx) + Math.abs(dy)) + 0.5;
}

export function processAt(axis: Axis, x: number, y: number, W: number, H: number) {
	const t = axisT(axis, x, y, W, H);
	return Math.min(1, Math.max(0, 0.5 + (t - axis.split) / axis.span));
}

// ── シェーダ ──

const f = (v: number) => v.toFixed(4);
const ss = (r: Ramp, x: string) => `smoothstep(${f(r[0])}, ${f(r[1])}, ${x})`;

export type ProcessUniforms = {
	uPSplit: { value: number };
	uPSpan: { value: number };
	uPDir: { value: THREE.Vector2 };
	uPRes: { value: THREE.Vector2 };
	uPBuilt: { value: number };
	uPUiSpan: { value: number };
	uPClay: { value: THREE.Color };
	uPFrontAz: { value: number }; // 正面の方位 (軌道の工程ライン用)
	uPBandPx: { value: number }; // グリッチの帯の高さ (デバイス px)
};

/** 立体ごとの工程 (BH06)。uPObj < 0 なら画面位置 (BH05) に従う */
export type ObjUniforms = {
	uPObj: { value: number }; // この立体の工程値 (到着前の値)
	uPGlitch: { value: number }; // グリッチの進み 0..1 (負 = なし)
	uPSeed: { value: number };
};
export const createObjUniforms = (seed = 0): ObjUniforms => ({
	uPObj: { value: 0 },
	uPGlitch: { value: -1 },
	uPSeed: { value: seed }
});
const SCREEN_OBJ: ObjUniforms = {
	uPObj: { value: -1 },
	uPGlitch: { value: -1 },
	uPSeed: { value: 0 }
};

export function createUniforms(): ProcessUniforms {
	return {
		uPSplit: { value: 0.5 },
		uPSpan: { value: 0.3 },
		uPDir: { value: new THREE.Vector2(1, 0) },
		uPRes: { value: new THREE.Vector2(1, 1) },
		uPBuilt: { value: 0 },
		uPUiSpan: { value: 0.9 },
		// クレイ = 無地の下地。柔らかい面の色 #F6F6F4 (ブランドの面の色) をマットに
		uPClay: { value: new THREE.Color(0xf6f6f4) },
		uPFrontAz: { value: 0 },
		uPBandPx: { value: 6 }
	};
}

const COMMON = /* glsl */ `
uniform float uPSplit;
uniform float uPSpan;
uniform vec2 uPDir;
uniform vec2 uPRes;
uniform float uPBuilt;
uniform float uPUiSpan;
uniform vec3 uPClay;
uniform float uPFrontAz;
uniform float uPBandPx;
uniform float uPObj;
uniform float uPGlitch;
uniform float uPSeed;
float procHash(vec2 q) {
	return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453);
}
// 軸上の位置 t。gl_FragCoord は左下原点なので、CSS (左上原点) にそろえてから軸へ射影する
float procT() {
	vec2 u = gl_FragCoord.xy / uPRes;
	vec2 c = vec2(u.x, 1.0 - u.y) - 0.5;
	return dot(c, uPDir) / (abs(uPDir.x) + abs(uPDir.y)) + 0.5;
}
// 工程値 p。読み込み直後は全体が製図から組み上がる (uPBuilt: 0 → 1)
// 惑星 (uPObj >= 0) は軌道の工程。グリッチ中は画面の横の帯ごとに、到着前の値か完成 (1) かを
// 選ぶ。帯の選び方は約 45 Hz で変わり、進むほど完成の帯が増える = 「描画が完了していく」
float procP() {
	if (uPObj >= 0.0) {
		float p = uPObj;
		if (uPGlitch >= 0.0) {
			float band = floor(gl_FragCoord.y / uPBandPx);
			float stepN = floor(uPGlitch * 16.0);
			p = procHash(vec2(band, stepN + uPSeed)) < pow(uPGlitch, 0.8) ? 1.0 : uPObj;
		}
		return min(p, uPBuilt);
	}
	return min(clamp(0.5 + (procT() - uPSplit) / uPSpan, 0.0, 1.0), uPBuilt);
}
// 図面の UI 用の工程値 (同じ中心、より長い区間)
float procPui() {
	return min(clamp(0.5 + (procT() - uPSplit) / uPUiSpan, 0.0, 1.0), uPBuilt);
}
// 画面に固定した網点 (interleaved gradient noise)。面が粒で現れる
float procDither() {
	return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}
`;

const LINE_CURVE = {
	draft: `1.0 - ${ss(CURVES.draftOut, 'pP')}`,
	wire: `${ss(CURVES.wireIn, 'pP')} * (1.0 - ${ss(CURVES.wireOut, 'pP')})`,
	ui: `1.0 - ${ss(CURVES.uiOut, 'pU')}`,
	// 軌道は情報なので消し切らない (完成側で 45% まで)
	orbit: `mix(1.0, 0.45, ${ss(CURVES.uiOut, 'pU')})`
} as const;
export type LineKind = keyof typeof LINE_CURVE;

const share = (
	shader: THREE.WebGLProgramParametersWithUniforms,
	u: ProcessUniforms,
	obj: ObjUniforms = SCREEN_OBJ
) => {
	Object.assign(shader.uniforms, u, obj);
	shader.fragmentShader = shader.fragmentShader.replace(
		'#include <clipping_planes_pars_fragment>',
		'#include <clipping_planes_pars_fragment>\n' + COMMON
	);
};

/** 線 (LineBasic / LineDashed) — 工程に応じて濃さだけ変える */
export function patchLine(
	mat: THREE.LineBasicMaterial,
	kind: LineKind,
	u: ProcessUniforms,
	obj?: ObjUniforms
) {
	mat.onBeforeCompile = (shader) => {
		share(shader, u, obj);
		shader.fragmentShader = shader.fragmentShader.replace(
			'#include <opaque_fragment>',
			`{ float pP = procP(); float pU = procPui(); diffuseColor.a *= ${LINE_CURVE[kind]}; }\n#include <opaque_fragment>`
		);
	};
	mat.customProgramCacheKey = () => `bh05-line-${kind}`;
	return mat;
}

/**
 * 面 (MeshStandard / MeshPhysical) — クレイ → 仕上げ。
 * - 面の有無: 網点のディザで discard (透明の並べ替えが要らず、深度も正しい)
 * - 仕上げ fin: 色 (クレイ → 素材・印刷)、金属度 (0 → 素材)、粗さ (0.9 → 素材 = 磨かれていく)、
 *   法線 (平ら → ヘアライン)、ガラスの透過 (0 → 素材 = 半分透ける)、クリアコート
 */
export function patchSurface(
	mat: THREE.MeshStandardMaterial,
	u: ProcessUniforms,
	obj?: ObjUniforms
) {
	mat.onBeforeCompile = (shader) => {
		share(shader, u, obj);
		let fs = shader.fragmentShader;
		fs = fs.replace(
			'#include <alphahash_fragment>',
			`#include <alphahash_fragment>
			float pP = procP();
			if (${ss(CURVES.surfIn, 'pP')} < procDither() + 1e-4) discard;
			float pFin = ${ss(CURVES.finIn, 'pP')};
			diffuseColor.rgb = mix(uPClay, diffuseColor.rgb, pFin);
			diffuseColor.a = mix(1.0, diffuseColor.a, pFin);`
		);
		fs = fs.replace(
			'#include <metalnessmap_fragment>',
			`#include <metalnessmap_fragment>
			metalnessFactor *= pFin;
			roughnessFactor = mix(0.9, roughnessFactor, pFin);`
		);
		fs = fs.replace(
			'#include <normal_fragment_maps>',
			`#include <normal_fragment_maps>
			normal = normalize(mix(nonPerturbedNormal, normal, pFin));`
		);
		fs = fs.replace(
			'#include <lights_physical_fragment>',
			`#include <lights_physical_fragment>
			#ifdef USE_CLEARCOAT
				material.clearcoat *= pFin;
			#endif`
		);
		fs = fs.replace(
			'#include <transmission_fragment>',
			THREE.ShaderChunk.transmission_fragment.replace(
				'material.transmission = transmission;',
				'material.transmission = transmission * pFin;'
			)
		);
		shader.fragmentShader = fs;
	};
	mat.customProgramCacheKey = () => 'bh05-surface';
	return mat;
}

// ── SVG の塗り (マスクの代わり) ──
// CSS のマスクは中身が毎フレーム変わる SVG に掛けると、毎フレーム再ラスタライズになる
// (BH05 の計測で p95 が 4.2 → 5.6 ms)。線は画面座標の linearGradient で塗り、
// 変形のかかった文字は要素ごとの不透明度で薄めて、同じ曲線を再現する。

/** 軸の t を SVG の linearGradient (userSpaceOnUse) の端点に直す */
export function gradientLine(axis: Axis, W: number, H: number) {
	const [dx, dy] = axis.dir;
	const n = Math.abs(dx) + Math.abs(dy);
	const a = dx / (W * n),
		b = dy / (H * n);
	const l2 = a * a + b * b;
	const gx = a / l2,
		gy = b / l2;
	return { x1: W / 2 - gx / 2, y1: H / 2 - gy / 2, x2: W / 2 + gx / 2, y2: H / 2 + gy / 2 };
}

/** 消えていく曲線を 7 点の stop に (offset は t、alpha は 0..1) */
export function gradientStops(axis: Axis, ramp: Ramp, span = axis.span) {
	const out: { offset: number; alpha: number }[] = [];
	const N = 7;
	for (let k = 0; k < N; k++) {
		const p = ramp[0] + ((ramp[1] - ramp[0]) * k) / (N - 1);
		out.push({ offset: axis.split + (p - 0.5) * span, alpha: 1 - smooth(ramp, p) });
	}
	return out;
}

/** 画面上の点での「消えていく曲線」の値 */
export function fadeAt(
	axis: Axis,
	ramp: Ramp,
	x: number,
	y: number,
	W: number,
	H: number,
	span = axis.span
) {
	const t = axisT(axis, x, y, W, H);
	return 1 - smooth(ramp, Math.min(1, Math.max(0, 0.5 + (t - axis.split) / span)));
}

/**
 * 製図の紙 (方眼) — 画面いっぱいの板を 1 枚、キャンバスの中で描く。
 * DOM にマスク付きで重ねると毎フレーム合成し直しになるので、シェーダで描く (draw call 1 つ)。
 * 4 mm 相当 (24 px) の細線 + 20 mm 相当 (120 px) の線。製図の曲線で、完成側では消える。
 */
export function createPaper(u: ProcessUniforms, dpr: { value: number }) {
	const mat = new THREE.ShaderMaterial({
		uniforms: { ...u, ...SCREEN_OBJ, uDpr: dpr, uInk: { value: new THREE.Color(0x111014) } },
		vertexShader: /* glsl */ `
			void main() { gl_Position = vec4(position.xy, 0.9999, 1.0); }`,
		fragmentShader: /* glsl */ `
			${COMMON}
			uniform float uDpr;
			uniform vec3 uInk;
			float gridLine(vec2 px, float step, float w) {
				vec2 d = abs(fract(px / step + 0.5) - 0.5) * step;
				float m = min(d.x, d.y);
				return 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.75, m);
			}
			void main() {
				vec2 px = (gl_FragCoord.xy - uPRes * 0.5) / uDpr;
				float a = max(gridLine(px, 24.0, 0.5) * 0.022, gridLine(px, 120.0, 0.75) * 0.045);
				a *= 1.0 - ${ss(CURVES.draftOut, 'procP()')};
				gl_FragColor = vec4(uInk, a);
				#include <colorspace_fragment>
			}`,
		// 奥 (z = 0.9999) に置いて深度テストする: 立体の面の後ろに隠れ、線より先に描かれる
		transparent: true,
		depthTest: true,
		depthWrite: false
	});
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
	mesh.frustumCulled = false;
	mesh.renderOrder = -10;
	return mesh;
}

/**
 * 軌道 = 工程ライン (BH06)。後方は点線 (製図の想像線) で薄く、正面に近づくほど実線で濃くなる。
 * 頂点ごとの方位 aAng と、線に沿った長さ aDist を持つ LineLoop に使う。
 */
export function patchOrbit(mat: THREE.LineBasicMaterial, u: ProcessUniforms) {
	mat.onBeforeCompile = (shader) => {
		share(shader, u);
		shader.vertexShader = shader.vertexShader
			.replace(
				'void main() {',
				'attribute float aAng;\nattribute float aDist;\nvarying float vAng;\nvarying float vDist;\nvoid main() {'
			)
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAng = aAng;\nvDist = aDist;');
		shader.fragmentShader = shader.fragmentShader
			.replace('void main() {', 'varying float vAng;\nvarying float vDist;\nvoid main() {')
			.replace(
				'#include <opaque_fragment>',
				`{
					float pU = procPui();
					diffuseColor.a *= ${LINE_CURVE.orbit};
					// BH09: 左半分は点線 (製図)、右半分は実線 (完成)。中央の線の前後で切り替わる
					float k = smoothstep(0.44, 0.56, gl_FragCoord.x / uPRes.x);
					if (fract(vDist / 0.16) > mix(0.42, 1.01, smoothstep(0.3, 0.8, k))) discard;
					diffuseColor.a *= mix(0.45, 1.0, k);
				}
				#include <opaque_fragment>`
			);
	};
	mat.customProgramCacheKey = () => 'bh06-orbit';
	return mat;
}

/** 軌道の頂点 (xyz の並び) に方位と累積の長さを付ける */
export function orbitAttributes(pts: number[]) {
	const n = pts.length / 3;
	const ang = new Float32Array(n),
		dist = new Float32Array(n);
	let acc = 0;
	for (let k = 0; k < n; k++) {
		const x = pts[k * 3],
			y = pts[k * 3 + 1],
			z = pts[k * 3 + 2];
		ang[k] = Math.atan2(z, x);
		if (k > 0) {
			const dx = x - pts[k * 3 - 3],
				dy = y - pts[k * 3 - 2],
				dz = z - pts[k * 3 - 1];
			acc += Math.hypot(dx, dy, dz);
		}
		dist[k] = acc;
	}
	return { ang, dist };
}
