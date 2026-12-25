<script lang="ts" context="module">
	export type OrreryItem = {
		id: string;
		label: string; // 和文
		en: string; // 欧文ラベル
		solid: string; // 立体: cylinder | octa | hexa | dodeca | icosa (BH11: 四面体は使わない)
	};
	/** 立体の欧文名 (図面の表題欄・読み出しで共用) */
	export const SOLID_NAME: Record<string, string> = {
		cylinder: 'CYLINDER',
		octa: 'OCTAHEDRON',
		hexa: 'HEXAHEDRON',
		dodeca: 'DODECAHEDRON',
		icosa: 'ICOSAHEDRON'
	};
</script>

<script lang="ts">
	/**
	 * Orrery — three.js による空間ナビゲーション (BH04: 技術で奥行きを作る)。
	 *
	 * - 中心の「!?」立方体と 5 つのプラトン立体は、事前に手続き生成した GLB
	 *   (static/models/orrery-{high,low}.glb、scripts/models/ で再現可能) を読むだけ。
	 *   読み込むまでは稜線だけの「設計図」を描き、届いたら実物に置き換える。
	 * - 惑星はケプラー運動 (src/lib/orrery/kepler.ts): 楕円軌道、近点で速く遠点で遅い。
	 * - 真の透視投影。カメラは焦点の惑星の方位を追う。縦長画面ではカメラをロールする。
	 * - 材質は PBR (研磨アルミ / 光学ガラス / 黒い金属の枠) + 環境反射。発光・ぼかしは使わない。
	 * - 図面の UI (SVG/DOM): 寸法線 r、近点 q / 遠点 Q、軌道要素の実数、カメラ、縮尺。
	 *   インクの細線とモノスペース。sakura は焦点のレティクル一点だけ。
	 * - 描画は必要なときだけ: タブ非表示・画面外・コンテンツ表示中は止める。
	 * - 工程グラデーション (BH05, src/lib/orrery/process.ts): 一枚の絵の中で、製図 → ワイヤー →
	 *   クレイ → 仕上げ途中 → 完成 が画面の軸に沿って連続して見える。立体・線はシェーダで、
	 *   図面の UI は同じ曲線の CSS マスクで濃さを変える。
	 * - 軌道の工程 (BH06): 惑星は軌道上の位置で工程が決まる。後方は製図、正面に近づくほど進み、
	 *   正面に着いた瞬間にグリッチで完成へスナップする (src/lib/orrery/glitch.ts)。
	 */
	import { createEventDispatcher, onMount } from 'svelte';
	import { base } from '$app/paths';
	import * as THREE from 'three';
	import {
		ORBITS,
		orbitAt,
		orbitPath,
		apsides,
		period,
		perihelion,
		aphelion
	} from '$lib/orrery/kepler';
	import {
		CURVES,
		createUniforms,
		createPaper,
		createObjUniforms,
		splitProcess,
		SPLIT_DIR,
		SPLIT_SPAN,
		FRONT,
		orbitAttributes,
		patchOrbit,
		smooth,
		type ObjUniforms,
		patchLine,
		patchSurface,
		GAZE_DIR,
		gazeAngle,
		fadeAt,
		gradientLine,
		gradientStops,
		stageOf,
		type Axis,
		type LineKind
	} from '$lib/orrery/process';
	import { createGlitch } from '$lib/orrery/glitch';

	export let items: OrreryItem[] = [];
	export let avoidTop: HTMLElement | null = null; // 画面上部の掲示。ラベルも惑星もこれを避ける
	/** コンテンツのウィンドウを開いている間は true (描画を止める) */
	export let paused = false;

	const dispatch = createEventDispatcher<{ select: string; focus: string }>();

	let host: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let labelEls: HTMLButtonElement[] = [];
	let reticleEl: HTMLDivElement;
	// 図面の UI
	let svgEl: SVGSVGElement;
	let planetMarks: SVGPathElement[] = [];
	let dimSolid: SVGPathElement, dimHidden: SVGPathElement, dimText: SVGTextElement;
	let apsQ: SVGGElement, apsBigQ: SVGGElement;
	let apsQText: SVGTextElement, apsBigQText: SVGTextElement;
	let scaleBar: SVGGElement;
	let readoutEl: HTMLDivElement, camPanelEl: HTMLDivElement;
	// BH12: 製図側の惑星の寸法 / ホバーの赤枠 / キューブの分解図
	let pdimEls: SVGGElement[] = [];
	let leftClip: SVGRectElement;
	let hoverEl: HTMLDivElement;
	let xplEls: SVGGElement[] = [];
	const CUBE_SIZE = 1.32; // 中心の立方体の一辺 [u] (GLB の PARAMS.cube.size と同じ)
	const PANEL_THICK = 0.08; // 分解図の板の厚み [u]
	// 分解図の部品 = キューブの 6 面の板。n は面の外向き (キューブのローカル座標)
	const CUBE_PANELS: { name: string; n: [number, number, number] }[] = [
		{ name: 'TOP', n: [0, 1, 0] },
		{ name: 'BOTTOM', n: [0, -1, 0] },
		{ name: 'SIDE A', n: [0, 0, 1] },
		{ name: 'SIDE B', n: [1, 0, 0] },
		{ name: 'SIDE C', n: [0, 0, -1] },
		{ name: 'SIDE D', n: [-1, 0, 0] }
	];

	let focusIndex = 0;
	// 読み出し (約 10Hz で更新)
	let ro = {
		n: '01',
		solid: '',
		a: '',
		e: '',
		i: '',
		T: '',
		q: '',
		Q: '',
		r: '',
		nu: '',
		v: '',
		x: '',
		y: '',
		z: '',
		stage: '',
		p: ''
	};
	let cam = { az: '', el: '', f: '', d: '', t: '' };
	let loaded = false;

	type Reticle = { x: number; y: number; r: number };
	let api: {
		leave: () => void;
		focusTo: (id: string) => void;
		setPaused: (p: boolean) => void;
		reticle: () => Reticle | null;
	} = {
		leave: () => {},
		focusTo: () => {},
		setPaused: () => {},
		reticle: () => null
	};
	/** 焦点のレティクルの位置と半径 (CSS px)。詳細の窓はここから広がる */
	export function reticle() {
		return api.reticle();
	}
	export function leave() {
		api.leave();
	}
	export function focusTo(id: string) {
		api.focusTo(id);
	}
	$: api.setPaused(paused);

	onMount(() => {
		const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

		// ── 比較撮影・計測用のフック (本番では未定義 → 既定値) ──
		// timeScale: 撮影用に時間の進みを遅くする (グリッチの途中を撮るため)
		type Tune = { tier?: 'high' | 'low'; t0?: number; freeze?: boolean; timeScale?: number };
		const tune = ((window as unknown as { __orreryTune?: Tune }).__orreryTune ?? {}) as Tune;

		// ── 品質の段 ── 小さい画面・タッチ主体・非力な端末は low。
		// low: DPR 1.5 まで / テクスチャ 512 / ガラスの透過 (transmission) を使わない。
		// どちらも後処理 (ポストエフェクト) は使わない (handover 参照)。
		const nav = navigator as Navigator & { deviceMemory?: number };
		const small = Math.min(window.innerWidth, window.innerHeight) < 720;
		const coarse = window.matchMedia('(pointer: coarse)').matches;
		const weak = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4;
		const tier: 'high' | 'low' = tune.tier ?? (small || coarse || weak ? 'low' : 'high');
		const DPR_CAP = tier === 'high' ? 2 : 1.5;

		const WHITE = 0xffffff;
		const INK = 0x111014;

		// ── レンダラ ── 白い地は canvas が塗る (クリア色はトーンマッピングを通らない = #FFFFFF のまま)。
		// トーンマッピングは Neutral: 白とインクの色味を保ったまま、金属の反射のハイライトだけ丸める。
		const renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: true,
			alpha: false,
			powerPreference: 'high-performance'
		});
		renderer.setClearColor(WHITE, 1);
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.toneMapping = THREE.NeutralToneMapping;
		renderer.toneMappingExposure = 1;
		if ((window as unknown as { __orreryTune?: Tune }).__orreryTune)
			(window as unknown as { __orreryInfo: unknown }).__orreryInfo = { info: renderer.info, tier };

		const scene = new THREE.Scene();
		// 空気遠近: 奥のものほど白い地に溶ける (霧の色 = 地の色)
		const fog = new THREE.Fog(WHITE, 10.7, 30.2);
		scene.fog = fog;
		const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 120);
		// 工程グラデーションの共有 uniform (全ての立体・線のシェーダが同じ値を見る)
		const proc = createUniforms();
		// 製図の紙 (方眼) はキャンバスの中で描く
		const uDpr = { value: renderer.getPixelRatio() };
		scene.add(createPaper(proc, uDpr));
		// 完成の瞬間のグリッチ (写し取り + 板 1 枚)。デスクトップの high だけ。
		// モバイル・low は帯ごとの完成 (シェーダの uniform だけ) にとどめ、ずれは出さない
		const glitch = createGlitch(renderer);
		const glitchShift = tier === 'high' && !coarse && !small && !prefersReduced;

		// ── 線の材質 (インク)。霧が効くので奥の線は自然に薄くなる ──
		const lineMat = (opacity: number, kind: LineKind, obj?: ObjUniforms) =>
			patchLine(
				new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity, depthWrite: false }),
				kind,
				proc,
				obj
			);

		// ── 黄道面の極座標グリッド (1 u ごとの同心円 + 30° ごとの放射線)。ごく薄く ──
		{
			const pts: number[] = [];
			for (let r = 1; r <= 6; r++) {
				const seg = 128;
				for (let k = 0; k < seg; k++) {
					const a0 = (k / seg) * Math.PI * 2,
						a1 = ((k + 1) / seg) * Math.PI * 2;
					pts.push(Math.cos(a0) * r, 0, Math.sin(a0) * r, Math.cos(a1) * r, 0, Math.sin(a1) * r);
				}
			}
			for (let k = 0; k < 12; k++) {
				const a = (k / 12) * Math.PI * 2;
				pts.push(Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2, Math.cos(a) * 6, 0, Math.sin(a) * 6);
			}
			const g = new THREE.BufferGeometry();
			g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
			scene.add(new THREE.LineSegments(g, lineMat(0.07, 'ui')));
		}

		// ── 中心: 「!?」立方体 ──
		const CUBE = CUBE_SIZE;
		const cube = new THREE.Group();
		scene.add(cube);
		// レイキャスト用の見えない箱 (ラベルが立方体の裏に回ったかの判定)
		const cubeHit = new THREE.Mesh(
			new THREE.BoxGeometry(CUBE, CUBE, CUBE),
			new THREE.MeshBasicMaterial({ visible: false })
		);
		cube.add(cubeHit);

		// ── 製図とワイヤーフレーム ── 原始形状から作る線 (生成は一瞬で軽い)。
		// 製図 = 稜線 (①)、ワイヤー = 三角形分割の網 (②)。どちらも工程値で濃さが決まり、
		// 製図側にだけ現れる。読み込み前は全体が製図として描かれる。
		const solidGeo = (s: string): THREE.BufferGeometry => {
			switch (s) {
				case 'cylinder':
					return new THREE.CylinderGeometry(0.25, 0.25, 0.46, 48, 1);
				case 'hexa':
					return new THREE.BoxGeometry(0.42, 0.42, 0.42);
				case 'octa':
					return new THREE.OctahedronGeometry(0.36);
				case 'dodeca':
					return new THREE.DodecahedronGeometry(0.32);
				default:
					return new THREE.IcosahedronGeometry(0.32);
			}
		};
		const addDrawing = (
			geo: THREE.BufferGeometry,
			parent: THREE.Object3D,
			wireSrc: THREE.BufferGeometry | undefined,
			mats: { draft: THREE.Material; wire: THREE.Material }
		) => {
			// 30°: 多面体の稜はすべて、円柱は縁の輪だけ (側面の継ぎ目は製図に描かない)
			parent.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), mats.draft));
			parent.add(new THREE.LineSegments(new THREE.WireframeGeometry(wireSrc ?? geo), mats.wire));
			geo.dispose();
			wireSrc?.dispose();
		};
		// 立方体のワイヤーは 4×4 の格子 (CAD のメッシュの見え方)。読み込み前の仮の姿。
		// BH11: モデルが届いたら cubeObj.uPObj = 1 にして、立方体は常に全体を完成図で描く (線は消える)
		const cubeObj = createObjUniforms();
		addDrawing(
			new THREE.BoxGeometry(CUBE, CUBE, CUBE),
			cube,
			new THREE.BoxGeometry(CUBE, CUBE, CUBE, 4, 4, 4),
			{ draft: lineMat(0.8, 'draft', cubeObj), wire: lineMat(0.34, 'wire', cubeObj) }
		);

		// ── 惑星 ──
		type Planet = {
			fs: number; // focus の度合い 0..1
			group: THREE.Group;
			orbit: THREE.LineLoop;
			el: (typeof ORBITS)[number];
			state: ReturnType<typeof orbitAt>;
			// 軌道の工程 (BH06)
			obj: ObjUniforms;
			sx: number; // 画面上の横位置 (x/W)。0.5 より右が完成の側
			pCur: number; // 今の工程値 (到着後は 1)
			done: boolean; // 正面に着いて完成している
			glitchT: number; // グリッチの進み 0..1 (負 = なし)
		};
		const planets: Planet[] = [];
		const planetDim: [string, string][] = [];
		const hitMeshes: THREE.Mesh[] = [];
		const hitMat = new THREE.MeshBasicMaterial({ visible: false });
		const hitGeo = new THREE.SphereGeometry(0.62, 8, 8);
		items.forEach((it, i) => {
			const el = ORBITS[i % ORBITS.length];
			const group = new THREE.Group();
			// 惑星の線と面は、この惑星の工程値 (obj) を見る
			const obj = createObjUniforms(i * 7.13 + 1.7);
			const mats = { draft: lineMat(0.8, 'draft', obj), wire: lineMat(0.34, 'wire', obj) };
			const cyl = it.solid === 'cylinder';
			// BH12 寸法: 形状と軌道要素の実際の値から作る。φ = 円柱は直径、多面体は外接球の直径
			const geo = solidGeo(it.solid);
			geo.computeBoundingSphere();
			const cp = (geo as THREE.CylinderGeometry).parameters;
			planetDim[i] = [
				cyl
					? `φ${(cp.radiusTop * 2).toFixed(2)} h${cp.height.toFixed(2)}`
					: `φ${(geo.boundingSphere!.radius * 2).toFixed(2)}`,
				`R${el.a.toFixed(2)} ∠${el.i.toFixed(1)}°`
			];
			pdimEls[i]?.querySelectorAll('text').forEach((t, j) => (t.textContent = planetDim[i][j]));
			// 円柱のワイヤーは 12 本の母線 (48 分割のままだと線が詰まって面に見える)
			addDrawing(
				geo,
				group,
				cyl ? new THREE.CylinderGeometry(0.25, 0.25, 0.46, 12, 1) : undefined,
				mats
			);
			// 円柱の製図: 縁の輪 2 本だけでは輪に見えるので、母線を 4 本足して筒と読ませる
			if (cyl) {
				const gen: number[] = [];
				for (let k = 0; k < 4; k++) {
					const a = (k * Math.PI) / 2;
					const x = 0.25 * Math.cos(a),
						z = 0.25 * Math.sin(a);
					gen.push(x, -0.23, z, x, 0.23, z);
				}
				const gg = new THREE.BufferGeometry();
				gg.setAttribute('position', new THREE.Float32BufferAttribute(gen, 3));
				group.add(new THREE.LineSegments(gg, mats.draft));
			}
			scene.add(group);
			// 軌道 = 工程ライン: 左半分は点線 (製図)、右半分は実線 (完成)
			const pts = orbitPath(el, 256);
			const oa = orbitAttributes(pts);
			const og = new THREE.BufferGeometry();
			og.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
			og.setAttribute('aAng', new THREE.BufferAttribute(oa.ang, 1));
			og.setAttribute('aDist', new THREE.BufferAttribute(oa.dist, 1));
			const orbit = new THREE.LineLoop(
				og,
				patchOrbit(
					new THREE.LineBasicMaterial({
						color: INK,
						transparent: true,
						opacity: 0.2,
						depthWrite: false
					}),
					proc
				)
			);
			scene.add(orbit);
			planets.push({
				fs: 0,
				group,
				orbit,
				el,
				state: orbitAt(el, 0),
				obj,
				sx: 0,
				pCur: 0,
				done: false,
				glitchT: -1
			});
			const hit = new THREE.Mesh(hitGeo, hitMat);
			scene.add(hit);
			hitMeshes.push(hit);
		});

		// 焦点の軌道の長軸 (近点–遠点を結ぶ線、破線 = 図面の中心線)
		const apseGeo = new THREE.BufferGeometry();
		apseGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Array(6).fill(0), 3));
		const apseLine = new THREE.Line(
			apseGeo,
			patchLine(
				new THREE.LineDashedMaterial({
					color: INK,
					transparent: true,
					opacity: 0.32,
					dashSize: 0.22,
					gapSize: 0.09,
					depthWrite: false
				}),
				'ui',
				proc
			)
		);
		scene.add(apseLine);
		const apsePts = items.map((_, i) => apsides(ORBITS[i % ORBITS.length]));
		let apseFor = -1;
		const setApse = (i: number) => {
			if (apseFor === i) return;
			apseFor = i;
			const { q, Q } = apsePts[i];
			const a = apseGeo.attributes.position as THREE.BufferAttribute;
			a.setXYZ(0, Q.x, Q.y, Q.z);
			a.setXYZ(1, q.x, q.y, q.z);
			a.needsUpdate = true;
			apseGeo.computeBoundingSphere();
			apseLine.computeLineDistances();
		};

		// ── GLB の遅延読み込み ── 初回描画 (設計図) の後、アイドル時に取りに行く。
		// GLTFLoader / meshopt デコーダも動的 import (初回の JS を軽く保つ)。
		let disposed = false;
		let envTex: THREE.Texture | null = null;
		let builtT = -1; // 読み込み後の組み上がり (0..1)。-1 = 未着 (全体が製図)
		const loadModels = async () => {
			const [{ GLTFLoader }, { MeshoptDecoder }, { RoomEnvironment }] = await Promise.all([
				import('three/examples/jsm/loaders/GLTFLoader.js'),
				import('three/examples/jsm/libs/meshopt_decoder.module.js'),
				import('three/examples/jsm/environments/RoomEnvironment.js')
			]);
			if (disposed) return;
			// 環境光: スタジオ照明 (RoomEnvironment) を PMREM に焼く。HDRI の取得は不要
			const pm = new THREE.PMREMGenerator(renderer);
			const room = new RoomEnvironment();
			envTex = pm.fromScene(room, 0.04).texture;
			room.dispose();
			pm.dispose();
			scene.environment = envTex;

			const loader = new GLTFLoader();
			loader.setMeshoptDecoder(MeshoptDecoder);
			const gltf = await loader.loadAsync(`${base}/models/orrery-${tier}.glb`);
			if (disposed) return;
			const root = gltf.scene;
			const maxAniso = renderer.capabilities.getMaxAnisotropy();
			root.traverse((o) => {
				const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
				if (!m) return;
				for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap])
					if (t) t.anisotropy = Math.min(8, maxAniso); // ヘアラインは斜めから見ても潰さない
				// low: ガラスの透過をやめる (透過は画面をもう一度描く分だけ重い)。
				// 代わりに薄い反射膜として描く: 環境の映り込みと縁の濃さで「ガラス」と読ませる。
				// クレイの帯では不透明な面になるので、深度は書く (透明度は仕上げとともに下がる)
				if (tier === 'low' && m.transmission > 0) {
					const lowGlass = new THREE.MeshPhysicalMaterial({
						color: WHITE,
						metalness: 0,
						roughness: 0.06,
						transparent: true,
						opacity: 0.38,
						specularIntensity: 1,
						clearcoat: 1,
						clearcoatRoughness: 0.05
					});
					(o as THREE.Mesh).material = lowGlass;
					m.dispose();
				}
			});
			// クレイ → 仕上げの工程をシェーダに足す。立方体は常に完成 (BH11)、惑星は画面の左右。
			// 枠の材質は 5 つで共有されているので、惑星ごとに複製する (グリッチの uniform が惑星ごと)
			const cubeModel = root.getObjectByName('cube');
			if (cubeModel) {
				cubeModel.traverse((o) => {
					const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
					if (m) patchSurface(m, proc, cubeObj);
				});
				cube.add(cubeModel);
				cubeObj.uPObj.value = 1;
				// 分解図の板: 本体と同じ材質 (= 常に完成図の質感)。外の面が元の面の位置に来るよう内側へ厚みを取る
				const cm = cubeModel.getObjectByProperty('type', 'Mesh') as THREE.Mesh | undefined;
				if (cm) {
					cubeMesh = cubeModel;
					const pg = new THREE.BoxGeometry(CUBE, CUBE, PANEL_T);
					pg.translate(0, 0, -PANEL_T / 2);
					for (const pn of CUBE_PANELS) {
						const m = new THREE.Mesh(pg, cm.material);
						const n = new THREE.Vector3(...pn.n);
						m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
						m.userData.n = n;
						m.visible = false;
						cube.add(m);
						cubeParts.push(m);
					}
				}
			}
			const originals = new Set<THREE.Material>();
			items.forEach((it, i) => {
				const s = root.getObjectByName(it.solid);
				if (!s) return;
				s.traverse((o) => {
					const mesh = o as THREE.Mesh;
					const m = mesh.material as THREE.MeshStandardMaterial | undefined;
					if (!m) return;
					originals.add(m);
					mesh.material = patchSurface(m.clone(), proc, planets[i].obj);
				});
				planets[i].group.add(s);
			});
			originals.forEach((m) => m.dispose());
			builtT = 0;
			loaded = true;
			still();
			drawOnce(); // 止まっている間 (コンテンツ表示中) に届いても、背後の 1 枚は実物に描き直す
		};
		const idle = (cb: () => void) =>
			'requestIdleCallback' in window
				? (
						window as Window & { requestIdleCallback: (cb: () => void, o?: object) => number }
					).requestIdleCallback(cb, { timeout: 600 })
				: setTimeout(cb, 120);
		idle(() => {
			loadModels().catch((e) => console.warn('[orrery] model load failed', e));
		});

		// ── カメラ ──
		const CAM_DIST = 13.2;
		const CAM_EL = 0.42; // 仰角 (rad) ≈ 24°
		// 焦点の惑星を正面から外す方位 (resize で決まる)。焦点が「中心 → 画面の右下の隅」の線上
		// (視線の終点の方向) に来るように解く。デスクトップ ≈ 0.33、縦長は負 (≈ −0.2)
		let azOffset = 0.3;
		const ORIGIN = new THREE.Vector3();
		const lookAt = new THREE.Vector3();
		const camBase = new THREE.Vector3();
		const tmp = new THREE.Vector3();
		const tmp2 = new THREE.Vector3();
		const right = new THREE.Vector3();
		const camUp = new THREE.Vector3();
		let camAz = 0; // 現在の方位
		let camRoll = 0;
		let rollTarget = 0; // 軌道の手前 (完成の側) が工程の軸の向きを向くロール (resize で決まる)
		let camEl = CAM_EL;

		// ── 入力状態 ──
		let mx = 0,
			my = 0;
		let dragging = false,
			dragStartX = 0,
			dragStartY = 0,
			dragOffset = 0,
			moved = false;
		let dragVel = 0,
			lastDelta = 0,
			lastMoveT = 0,
			dragStartFocus = 0;
		let wheelAcc = 0;
		let wheelLock = 0;
		// 着陸の寄り。dir = 1 で寄る (0.85 秒)、−1 で戻る (0.6 秒)。戻りきったら active = false
		const approach = { active: false, t: 0, dir: 1 };
		let lastReticle: Reticle | null = null;
		let lastProj: { x: number; y: number; rpx: number }[] = [];
		// BH12
		let hoverIndex = -1; // 赤枠の惑星 (マウスはホバー、タッチは 1 回目のタップ)
		const explode = { on: false, t: 0 }; // キューブの分解図 (t: 0 = 組んだ状態 … 1 = 分解)
		const PANEL_T = PANEL_THICK;
		const EXPLODE_D = 0.62; // 分解で板が外へ離れる距離 [u]
		let cubeMesh: THREE.Object3D | null = null;
		const cubeParts: THREE.Mesh[] = [];
		let cubeT = 0; // 立方体の回転の時計 (分解中は止める)

		const raycaster = new THREE.Raycaster();
		const ndc = new THREE.Vector2();

		const TAU = Math.PI * 2;
		const norm = (a: number) => {
			while (a > Math.PI) a -= TAU;
			while (a < -Math.PI) a += TAU;
			return a;
		};
		const setFocus = (i: number, announce = true) => {
			focusIndex = ((i % items.length) + items.length) % items.length;
			still();
			if (announce) dispatch('focus', items[focusIndex].id);
		};

		// ── 工程の軸 ── BH09: 画面の真ん中の鉛直線で左右に割る (左 = 製図、右 = 完成)。境目は動かさない
		const axis: Axis = { split: 0.5, span: 0, uiSpan: 0.9, dir: [1, 0] };
		let lastMaskSplit = -1,
			lastMaskSpan = -1;
		// SVG の線の塗り (画面座標のグラデーション)。stop は描画後に 1 度だけ集める
		const setGradient = (
			id: string,
			ramp: readonly [number, number],
			span: number,
			root: SVGSVGElement | undefined
		) => {
			const g = root?.querySelector<SVGLinearGradientElement>(`#${id}`);
			if (!g) return;
			const l = gradientLine(axis, W, H);
			g.setAttribute('x1', l.x1.toFixed(1));
			g.setAttribute('y1', l.y1.toFixed(1));
			g.setAttribute('x2', l.x2.toFixed(1));
			g.setAttribute('y2', l.y2.toFixed(1));
			const st = gradientStops(axis, ramp, span);
			g.querySelectorAll('stop').forEach((el, k) => {
				el.setAttribute('offset', String(Math.min(1, Math.max(0, st[k].offset))));
				el.setAttribute('stop-opacity', st[k].alpha.toFixed(3));
			});
		};
		const updateMasks = () => {
			// グラデーションの書き換えは SVG の再ペイントになるので、軸が画面の 1% 動くまでは
			// 書き換えない (UI の薄れは数百 px にわたるので、この程度の遅れは見えない)。
			if (Math.abs(axis.split - lastMaskSplit) < 0.01 && Math.abs(axis.span - lastMaskSpan) < 0.01)
				return;
			lastMaskSplit = axis.split;
			lastMaskSpan = axis.span;
			setGradient('bh05-ui', CURVES.uiOut, axis.uiSpan, svgEl);
		};

		// ── サイズ ──
		let W = 0,
			H = 0;
		const resize = () => {
			W = host.clientWidth;
			H = host.clientHeight;
			renderer.setSize(W, H);
			camera.aspect = W / Math.max(1, H);
			camera.fov = W < 720 ? 44 : 32;
			camera.updateProjectionMatrix();
			svgEl?.setAttribute('viewBox', `0 0 ${W} ${H}`);
			leftClip?.setAttribute('width', String(W / 2));
			leftClip?.setAttribute('height', String(H));
			renderer.getDrawingBufferSize(proc.uPRes.value);
			uDpr.value = renderer.getPixelRatio();
			proc.uPBandPx.value = 6 * uDpr.value;
			// 工程の軸 (BH09): 画面の真ん中の鉛直線で左右に割る (左 = 製図、右 = 完成)。傾きとは無関係
			axis.dir = SPLIT_DIR;
			// 傾き: BH08 で視線の Z の順から出した大きさ (横長 17.4°、縦長 47.3°) はそのまま、
			// 向きだけを画面の鉛直中心軸で左右反転する (「/」→「\」)。ロールの符号を反転するだけ
			rollTarget = +gazeAngle(GAZE_DIR, W, H);
			// 正射影で近似: 方位の差 δ の点は、ロール前の画面で水平から α 下に見える
			//   tan α = sin(仰角)·cos δ / sin δ。ロール後に隅の向きになる α = 隅の角 + ロール を解く
			const pfR = Math.min(1, Math.max(0, (1 - W / Math.max(1, H)) / 0.42));
			const sinEl = Math.sin(CAM_EL + pfR * 0.12);
			const alpha = Math.atan2(H, W) - rollTarget;
			azOffset = Math.atan2(sinEl * Math.cos(alpha), Math.sin(alpha));
			proc.uPDir.value.set(axis.dir[0], axis.dir[1]);
			lastMaskSplit = -1;
		};
		resize();

		// 掲示 (avoidTop) を惑星が横切らないように、構図を下げ、足りなければ縮める (BH15)。
		// 公転とカメラの方位はどの組み合わせも起こり得るので、「全軌道 × 全方位」の通り道で判定する。
		// レンズのシフトとズームだけを使う (カメラの位置は変えない = 透視も軌道の傾きも変わらない)。
		// 掲示がなければ何もしない。
		const AVOID_GAP = 10; // 惑星と掲示の間に空ける余白 [px]
		let fitKey = '';
		const fitBelowNotice = (n: Box) => {
			const key = [W, H, n.x0, n.y0, n.x1, n.y1].map(Math.round).join();
			if (key === fitKey || !W || !H) return;
			fitKey = key;
			const c = new THREE.PerspectiveCamera(camera.fov, W / H, 0.1, 120);
			const pf = Math.min(1, Math.max(0, (1 - W / H) / 0.42));
			const dist = CAM_DIST * (1 + pf * 0.42);
			const paths = ORBITS.slice(0, items.length).map((o) => orbitPath(o, 48));
			const a = new THREE.Vector3(),
				b = new THREE.Vector3(),
				up = new THREE.Vector3();
			// 通り道の円 (画面の中心からの x, y と半径 r)。仰角はポインタで ±0.05 動く
			const pts: number[] = [];
			let bottom = 0;
			for (const de of [-0.05, 0, 0.05])
				for (let k = 0; k < 48; k++) {
					const az = (k / 48) * Math.PI * 2,
						el = CAM_EL + pf * 0.12 + de;
					c.position
						.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el))
						.multiplyScalar(dist);
					c.lookAt(ORIGIN);
					c.rotateZ(rollTarget);
					c.updateMatrixWorld();
					up.setFromMatrixColumn(c.matrixWorld, 1).multiplyScalar(0.4);
					for (const path of paths)
						for (let j = 0; j < path.length; j += 3) {
							a.set(path[j], path[j + 1], path[j + 2]);
							b.copy(a).add(up).project(c);
							a.project(c);
							const y = (-a.y * H) / 2;
							const r = Math.hypot(((a.x - b.x) * W) / 2, ((a.y - b.y) * H) / 2);
							pts.push((a.x * W) / 2, y, r);
							bottom = Math.max(bottom, y + r);
						}
				}
			// 倍率 z のとき、掲示に触れないために下げる量
			const shiftFor = (z: number) => {
				let d = 0;
				for (let j = 0; j < pts.length; j += 3) {
					const x = W / 2 + pts[j] * z,
						R = pts[j + 2] * z + AVOID_GAP;
					const dx = Math.max(n.x0 - x, 0, x - n.x1);
					if (dx < R) d = Math.max(d, n.y1 + Math.sqrt(R * R - dx * dx) - (H / 2 + pts[j + 1] * z));
				}
				return d;
			};
			// 下端は規約リンクの上まで。横長はもともとそれより下を通るので、今より下げないだけにする
			const limit = W < H ? H - 44 : Math.max(H - 44, H / 2 + bottom);
			const fits = (z: number) => H / 2 + bottom * z + shiftFor(z) <= limit;
			let zoom = 1;
			if (!fits(1)) {
				let lo = 0.3,
					hi = 1;
				for (let k = 0; k < 8; k++) {
					const m = (lo + hi) / 2;
					if (fits(m)) lo = m;
					else hi = m;
				}
				zoom = lo;
			}
			camera.zoom = zoom;
			camera.setViewOffset(W, H, 0, -shiftFor(zoom), W, H); // 投影行列もここで更新される
		};

		// ラベルの実寸 + HUD の安全域。毎フレーム測るとレイアウトを強制するので、
		// リサイズ時とフォント読込後にだけ測る。
		let labelHalf: { w: number; h: number }[] = [];
		let safeTop = 0,
			safeBottom = 0;
		const measureLabels = () => {
			labelHalf = labelEls.map((el) => ({
				w: (el?.offsetWidth ?? 0) / 2,
				h: (el?.offsetHeight ?? 0) / 2
			}));
			// 上: ロゴ / お知らせ / EST の帯。下: 読み出しパネルと規約リンクの帯
			const hr = host.getBoundingClientRect();
			safeTop = W < 768 ? 104 : 120;
			if (avoidTop) {
				const n = avoidTop.getBoundingClientRect();
				safeTop = Math.max(safeTop, n.bottom - hr.top + 8);
				fitBelowNotice({
					x0: n.left - hr.left,
					y0: n.top - hr.top,
					x1: n.right - hr.left,
					y1: n.bottom - hr.top
				});
			}
			const panels = [readoutEl, camPanelEl].filter((e) => e && e.offsetParent !== null);
			const top = panels.length
				? Math.min(...panels.map((e) => e.getBoundingClientRect().top - hr.top))
				: H - 60;
			safeBottom = Math.max(60, H - top + 8);
		};
		measureLabels();
		document.fonts?.ready.then(() => {
			measureLabels();
			still();
		});
		// 掲示の高さは和文フォントが届くと変わることがある
		const noticeRo = new ResizeObserver(() => {
			measureLabels();
			still();
			drawOnce();
		});
		if (avoidTop) noticeRo.observe(avoidTop);

		const projectPx = (v: THREE.Vector3) => {
			tmp.copy(v).project(camera);
			return { x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H, behind: tmp.z > 1 };
		};

		const easeInOut = (e: number) => (e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2);

		// 数値の書式 (図面の表記: 符号付き・桁揃え。負号は U+2212)
		const fx = (v: number, d = 3) => v.toFixed(d).replace('-', '−');
		const sg = (v: number, d = 3) => (v >= 0 ? '+' : '') + fx(v, d);
		const deg = (v: number, d = 1) => `${fx(v, d)}°`;

		// 図面の文字の当たり判定 (重なるなら出さない)
		type Box = { x0: number; y0: number; x1: number; y1: number };
		const hitAny = (b: Box, list: Box[]) =>
			list.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
		const MONO_ADV = 0.6; // JetBrains Mono の字幅 (em)
		const textBox = (
			cx: number,
			cy: number,
			chars: number,
			size: number,
			anchor: 'start' | 'middle' | 'end'
		): Box => {
			const w = chars * size * MONO_ADV;
			const x0 = anchor === 'start' ? cx : anchor === 'middle' ? cx - w / 2 : cx - w;
			return { x0: x0 - 3, y0: cy - size, x1: x0 + w + 3, y1: cy + 3 };
		};
		const inView = (b: Box) =>
			b.x0 >= 4 && b.x1 <= W - 4 && b.y0 >= safeTop && b.y1 <= H - safeBottom;

		// ── フレーム ──
		let snapAll = false;
		const ease = (k: number, dt: number) => (snapAll ? 1 : Math.min(1, dt * k));
		let simT = tune.t0 ?? 0;
		// 検証用: 惑星ごとの工程の状態 (__orreryTune があるときだけ)
		const dbg = (window as unknown as { __orreryInfo?: Record<string, unknown> }).__orreryInfo;
		if (dbg)
			dbg.planets = () =>
				planets.map((p, i) => ({
					sx: p.sx,
					p: p.pCur,
					done: p.done,
					glitchT: p.glitchT,
					focus: i === focusIndex,
					hover: i === hoverIndex,
					proj: lastProj[i] // 画面上の円 (中心・外接球の半径 px)。幅スキャンの惑星どうしの重なり判定に使う
				}));
		if (dbg) dbg.explode = () => explode.t;
		let lastReadout = -1;
		const frame = (time: number, dt: number) => {
			if (!tune.freeze && !prefersReduced) simT += dt;

			// 惑星: ケプラー運動
			for (let i = 0; i < planets.length; i++) {
				const pl = planets[i];
				const s = orbitAt(pl.el, simT);
				pl.state = s;
				const g = pl.group;
				g.position.set(s.x, s.y, s.z);
				if (!prefersReduced) {
					g.rotation.y += dt * 0.35;
					g.rotation.x += dt * 0.2;
				} else {
					g.rotation.set(0.5, 0.6 + i, 0.1);
				}
				hitMeshes[i].position.copy(g.position);
				const focused = i === focusIndex;
				pl.fs += ((focused ? 1 : 0) - pl.fs) * ease(5, dt);
				g.scale.setScalar(1 + 0.15 * pl.fs);
				(pl.orbit.material as THREE.LineBasicMaterial).opacity = 0.16 + 0.4 * pl.fs;
			}
			setApse(focusIndex);

			// 立方体はごくゆっくり回る (reduced-motion では止めて、ロゴが読める角度)
			if (prefersReduced) cube.rotation.set(-0.12, 0.62, 0.04);
			else {
				// 分解図の間は回転を止める (部品の寸法を読めるように)
				if (!explode.on && explode.t === 0) cubeT += dt;
				cube.rotation.y = cubeT * 0.11;
				cube.rotation.x = Math.sin(cubeT * 0.07) * 0.22;
			}
			// 分解図: 0.7 秒で開く / 閉じる。reduced-motion では一度に
			explode.t = snapAll
				? +explode.on
				: Math.min(1, Math.max(0, explode.t + (explode.on ? dt : -dt) / 0.7));
			const xE = easeInOut(explode.t);
			if (cubeMesh) cubeMesh.visible = xE === 0;
			for (const m of cubeParts) {
				m.visible = xE > 0;
				m.position.copy(m.userData.n).multiplyScalar(CUBE / 2 + xE * EXPLODE_D);
			}

			// 工程: 読み込み後、全体が製図から 1.4 秒で組み上がる (時間で動くのはここだけ)。
			// その後は空間のグラデーション。境目はポインタに緩やかに連動する。
			if (builtT >= 0 && builtT < 1) builtT = snapAll ? 1 : Math.min(1, builtT + dt / 1.4);
			proc.uPBuilt.value = builtT < 0 ? 0 : easeInOut(builtT);

			// カメラ — 焦点の惑星の方位を追う (最短の向きで滑らかに)
			const fp = planets[focusIndex];
			const fpos = fp.group.position;
			const targetAz = Math.atan2(fpos.z, fpos.x) + azOffset + dragOffset + mx * 0.1;
			camAz += norm(targetAz - camAz) * ease(2.6, dt);
			const aspect = W / Math.max(1, H);
			const pf = Math.min(1, Math.max(0, (1 - aspect) / 0.42)); // 縦長の度合い
			const elT = CAM_EL + my * 0.05 + pf * 0.12;
			camEl += (elT - camEl) * ease(3, dt);
			const dist = CAM_DIST * (1 + pf * 0.42);
			// 霧は「カメラからの距離」で効くので、引いた分だけずらす (中心の濃さを画面によらず揃える)
			fog.near = dist - 2.5;
			fog.far = dist + 17;
			camBase.set(
				Math.cos(camAz) * Math.cos(camEl) * dist,
				Math.sin(camEl) * dist,
				Math.sin(camAz) * Math.cos(camEl) * dist
			);
			// 構図: 軌道の中心を光軸に置く。中心から横にずらして見ると、透視で軌道が斜めに歪む
			// (BH04〜BH07 の「右下がり」の原因)。傾きはロールだけで、理屈どおりに決める
			lookAt.copy(ORIGIN);
			let appE = 0;
			if (approach.active) {
				appE = easeInOut(Math.min(1, approach.t));
				tmp.subVectors(camBase, fpos).normalize();
				tmp2.copy(fpos).addScaledVector(tmp, 1.9);
				camera.position.lerpVectors(camBase, tmp2, appE);
				lookAt.lerp(fpos, appE);
			} else {
				camera.position.copy(camBase);
			}
			camera.up.set(0, 1, 0);
			camera.lookAt(lookAt);
			// 傾き: 軌道の手前 (正面 = 完成の位置) を、工程の軸の向き (視線の終点 = 右下) へ向ける。
			// 奥 (製図) は視線の入口 = 左上の側に来る。横長は 17°、縦長は 47° ほど (左下がり→右上がりの「/」)
			camRoll += (rollTarget - camRoll) * ease(3.5, dt);
			camera.rotateZ(camRoll);
			camera.updateMatrixWorld();

			// 惑星の工程 (BH09): 画面の左右で決まる。中央の線を左から右へ越えた瞬間に、グリッチで完成へ
			const ready = prefersReduced || builtT >= 1;
			for (let i = 0; i < planets.length; i++) {
				const pl = planets[i];
				pl.sx = projectPx(pl.group.position).x / W;
				const pre = splitProcess(pl.sx);
				if (!pl.done && ready && pl.sx >= FRONT.snapX) {
					pl.done = true;
					pl.glitchT = prefersReduced ? -1 : 0;
				} else if (pl.done && pl.sx < FRONT.releaseX && !(approach.active && i === focusIndex)) {
					pl.done = false;
				}
				if (pl.glitchT >= 0) {
					pl.glitchT += dt / FRONT.glitchSec;
					if (pl.glitchT >= 1) {
						pl.glitchT = -1;
						pl.pCur = 1;
					}
				}
				if (pl.glitchT < 0) {
					// 完成は瞬時 (グリッチの終わり)。左へ戻ると約 0.6 秒で製図へ
					// (BH06 の 1.6/s では、カメラが回ったとき左半分に完成品が残り「左 = 製図」が崩れる)
					const target = pl.done ? 1 : pre;
					pl.pCur = pl.done || prefersReduced ? target : pl.pCur + (target - pl.pCur) * ease(5, dt);
				}
				pl.obj.uPGlitch.value = pl.glitchT >= 0 ? pl.glitchT : -1;
			}

			canvas.style.opacity = String(0.45 + 0.55 * (1 - appE));
			// 工程の境目 (BH11): 画面幅の真ん中に固定し、幅は画面の 4%。中央をまたぐ形は、その形の途中で
			// 製図から完成へ切り替わる。立方体は常に完成なので、立方体の大きさには合わせない
			if (!approach.active) {
				axis.split = 0.5;
				axis.span = SPLIT_SPAN;
				proc.uPSplit.value = axis.split;
				proc.uPSpan.value = axis.span;
				updateMasks();
			}
			renderer.render(scene, camera);
			// グリッチの窓の間だけ: 惑星のまわりを写し取り、帯ごとにずらして描き直す
			if (glitchShift) {
				const gp = planets.find((p) => p.glitchT >= 0);
				if (gp) {
					const c = projectPx(gp.group.position);
					const cx = c.x,
						cy = c.y;
					tmp2.setFromMatrixColumn(camera.matrixWorld, 1);
					tmp2.multiplyScalar(0.4 * gp.group.scale.x).add(gp.group.position);
					const top = projectPx(tmp2);
					glitch.draw(cx, cy, Math.hypot(top.x - cx, top.y - cy), gp.glitchT, gp.obj.uPSeed.value);
				}
			}

			// ── DOM オーバーレイ ──
			const cubeC = projectPx(ORIGIN);
			const blocked: Box[] = [];
			let dMin = Infinity,
				dMax = -Infinity;
			const labelDist: number[] = [];
			for (let i = 0; i < planets.length; i++) {
				const d = camera.position.distanceTo(planets[i].group.position);
				labelDist[i] = d;
				if (d < dMin) dMin = d;
				if (d > dMax) dMax = d;
			}
			const dSpan = Math.max(0.001, dMax - dMin);
			// 画面の右・上方向 (ロール込み) をカメラの姿勢から取る
			right.setFromMatrixColumn(camera.matrixWorld, 0);
			camUp.setFromMatrixColumn(camera.matrixWorld, 1);
			// 1) 惑星の投影 (中心・半径・遮蔽)
			type Proj = { x: number; y: number; rpx: number; hidden: boolean; occluded: boolean };
			const proj: Proj[] = planets.map((pl) => {
				const pos = pl.group.position;
				const sp = projectPx(pos);
				tmp2.copy(pos).addScaledVector(camUp, 0.4 * (1 + 0.15 * pl.fs));
				const topp = projectPx(tmp2);
				// 立方体の裏に回り込んでいるか
				tmp.subVectors(pos, camera.position);
				const distToPlanet = tmp.length();
				tmp.normalize();
				raycaster.set(camera.position, tmp);
				const ch = raycaster.intersectObject(cubeHit, false);
				const occluded = ch.length > 0 && ch[0].distance < distToPlanet - 0.2;
				return {
					x: sp.x,
					y: sp.y,
					rpx: Math.hypot(sp.x - topp.x, sp.y - topp.y),
					hidden: sp.behind,
					occluded
				};
			});
			const fpPx = proj[focusIndex];
			lastProj = proj;
			const reticleR = Math.max(20, fpPx.rpx * 0.95 + 8);
			// 図面の UI は寄りの間は隠す。戻りの終わり際 (t < 0.25) から戻す
			const showUi = !approach.active || (approach.dir < 0 && approach.t < 0.25);
			// 立体そのもの・立方体・レティクルはラベルで覆わない
			const disks: Box[] = proj.map((p) => ({
				x0: p.x - p.rpx * 0.8,
				y0: p.y - p.rpx * 0.8,
				x1: p.x + p.rpx * 0.8,
				y1: p.y + p.rpx * 0.8
			}));
			tmp2.copy(camUp).multiplyScalar(CUBE * 0.62 + xE * EXPLODE_D * 1.6);
			const cubeR = Math.hypot(projectPx(tmp2).x - cubeC.x, projectPx(tmp2).y - cubeC.y);
			disks.push({
				x0: cubeC.x - cubeR,
				y0: cubeC.y - cubeR,
				x1: cubeC.x + cubeR,
				y1: cubeC.y + cubeR
			});
			if (showUi)
				blocked.push({
					x0: fpPx.x - reticleR,
					y0: fpPx.y - reticleR,
					x1: fpPx.x + reticleR,
					y1: fpPx.y + reticleR
				});

			// 2) ラベル: 焦点 → 手前の順に置く。候補 (外向き / 上下 / 左右) のうち、
			//    画面の安全域に収めたときに何にも重ならず、ずれの少ないものを選ぶ
			const overlapArea = (b: Box, list: Box[]) => {
				let a = 0;
				for (const o of list) {
					const w = Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0);
					const h = Math.min(b.y1, o.y1) - Math.max(b.y0, o.y0);
					if (w > 0 && h > 0) a += w * h;
				}
				return a;
			};
			const order = planets
				.map((_, i) => i)
				.sort((a, b) =>
					a === focusIndex ? -1 : b === focusIndex ? 1 : labelDist[a] - labelDist[b]
				);
			const placed: {
				el: HTMLElement;
				x: number;
				y: number;
				hw: number;
				hh: number;
				fsN: number;
				focused: boolean;
				shown: boolean;
			}[] = [];
			for (const i of order) {
				const focused = i === focusIndex;
				const p = proj[i];
				const el = labelEls[i];
				if (!el) continue;
				const depthT = (labelDist[i] - dMin) / dSpan;
				const fsN = focused ? 1 : 1 - depthT * 0.3;
				const lh = labelHalf[i] ?? { w: 40, h: 14 };
				const hw = lh.w * fsN,
					hh = lh.h * fsN;
				const lo = approach.active || p.hidden || p.occluded ? 0 : focused ? 1 : 0.8;
				let ox = p.x - cubeC.x,
					oy = p.y - cubeC.y;
				const ol = Math.hypot(ox, oy) || 1;
				ox /= ol;
				oy /= ol;
				const gap = focused ? reticleR + 8 : p.rpx + 8;
				const dirs: [number, number][] = [
					[ox, oy],
					[0, 1],
					[0, -1],
					[1, 0],
					[-1, 0],
					[-ox, -oy],
					// 斜め (狭い画面で上下左右がすべて塞がるとき用)
					[0.71, -0.71],
					[-0.71, -0.71],
					[0.71, 0.71],
					[-0.71, 0.71]
				];
				let best = { x: p.x, y: p.y, score: Infinity };
				for (let k = 0; k < dirs.length; k++) {
					const [dx, dy] = dirs[k];
					const off = gap + Math.abs(dx) * hw + Math.abs(dy) * hh;
					const cx = p.x + dx * off,
						cy = p.y + dy * off;
					const lx = Math.min(W - hw - 10, Math.max(hw + 10, cx));
					const ly = Math.min(H - safeBottom - hh, Math.max(safeTop + hh, cy));
					const b = { x0: lx - hw, y0: ly - hh, x1: lx + hw, y1: ly + hh };
					// ラベル同士は少しでも重なれば強く避ける (面積だけだと数 px の接触を許してしまう)
					const ovL = overlapArea(b, blocked);
					const score =
						(ovL > 0 ? 1e6 : 0) +
						ovL * 4 +
						overlapArea(b, disks) * 2 +
						Math.hypot(lx - cx, ly - cy) * 3 +
						k * 6; // 同点なら外向きを優先
					if (score < best.score) best = { x: lx, y: ly, score };
				}
				placed.push({ el, x: best.x, y: best.y, hw, hh, fsN, focused, shown: lo > 0 });
				el.style.opacity = String(lo);
				el.style.pointerEvents = approach.active || p.occluded ? 'none' : 'auto';
				el.classList.toggle('is-focused', focused);
				if (lo > 0)
					// ラベル同士の間に 6 px のすき間を取る (測った大きさと描いた字形の差を吸収)
					blocked.push({
						x0: best.x - hw - 6,
						y0: best.y - hh - 6,
						x1: best.x + hw + 6,
						y1: best.y + hh + 6
					});
			}

			// 候補がすべて塞がっていて重なりが残るときは、焦点でない方を最短の向きへ押し出す (数回)
			for (let it = 0; it < 4; it++) {
				let moved = false;
				for (let a = 0; a < placed.length; a++)
					for (let b = a + 1; b < placed.length; b++) {
						const A = placed[a],
							B = placed[b];
						if (!A.shown || !B.shown) continue;
						const px = Math.min(A.x + A.hw, B.x + B.hw) - Math.max(A.x - A.hw, B.x - B.hw) + 6;
						const py = Math.min(A.y + A.hh, B.y + B.hh) - Math.max(A.y - A.hh, B.y - B.hh) + 6;
						if (px <= 0 || py <= 0) continue;
						const M = B.focused ? A : B,
							O = M === A ? B : A;
						if (px < py) M.x += px * (M.x >= O.x ? 1 : -1);
						else M.y += py * (M.y >= O.y ? 1 : -1);
						M.x = Math.min(W - M.hw - 10, Math.max(M.hw + 10, M.x));
						M.y = Math.min(H - safeBottom - M.hh, Math.max(safeTop + M.hh, M.y));
						moved = true;
					}
				if (!moved) break;
			}
			for (const q of placed)
				q.el.style.transform = `translate(-50%,-50%) translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px) scale(${q.fsN.toFixed(3)})`;

			svgEl.style.opacity = showUi ? '1' : '0';
			// 製図の中心線 (一点鎖線の十字): 各惑星。立方体は常に完成なので付けない (BH11)
			{
				let d = '';
				const mark = (x: number, y: number, L: number) => {
					d += `M${(x - L).toFixed(1)},${y.toFixed(1)}H${(x + L).toFixed(1)}M${x.toFixed(1)},${(y - L).toFixed(1)}V${(y + L).toFixed(1)}`;
				};
				// 惑星の中心線は、その惑星の工程 (軌道) で濃さが決まる
				proj.forEach((p, i) => {
					const el = planetMarks[i];
					if (!el) return;
					d = '';
					if (!p.hidden && !p.occluded) mark(p.x, p.y, p.rpx * 1.35 + 6);
					el.setAttribute('d', d);
					const pe = planets[i].pCur;
					el.style.strokeOpacity = (
						0.5 *
						(1 - smooth(CURVES.draftOut, Math.min(pe, builtT < 0 ? 0 : proc.uPBuilt.value)))
					).toFixed(3);
				});
			}

			// BH12 赤枠: ホバー (タッチは 1 回目のタップ) の惑星
			if (hoverEl) {
				const hp = proj[hoverIndex];
				const on = showUi && !!hp && !hp.hidden && !hp.occluded;
				hoverEl.style.opacity = on ? '1' : '0';
				if (on) {
					const r = Math.max(16, hp.rpx * 1.05 + 4);
					hoverEl.style.transform = `translate(${(hp.x - r).toFixed(1)}px,${(hp.y - r).toFixed(1)}px)`;
					hoverEl.style.width = hoverEl.style.height = `${(2 * r).toFixed(1)}px`;
				}
			}

			const planetDisks = disks.slice(0, planets.length);
			// BH12 分解図: 各板に名前と寸法。板の中心から外へ引出線を出し、空いている所に置く
			cubeParts.forEach((m, k) => {
				const g = xplEls[k];
				if (!g) return;
				if (xE < 0.6 || !showUi) {
					g.style.opacity = '0';
					return;
				}
				const c = projectPx(m.getWorldPosition(tmp));
				let dx = c.x - cubeC.x,
					dy = c.y - cubeC.y;
				const dl = Math.hypot(dx, dy);
				// 正面を向いた板は中心に重なるので、斜め上へ逃がす
				if (dl < 8) {
					dx = 0.6;
					dy = -0.8;
				} else {
					dx /= dl;
					dy /= dl;
				}
				const base = Math.atan2(dy, dx);
				let ok = false;
				for (const da of [0, 0.35, -0.35, 0.7, -0.7])
					for (const L of [cubeR * 0.55 + 18, cubeR * 0.55 + 42]) {
						if (ok) break;
						const ux = Math.cos(base + da),
							uy = Math.sin(base + da);
						const tx = c.x + ux * L,
							ty = c.y + uy * L;
						const anchor = ux >= 0 ? 'start' : 'end';
						const b1 = textBox(tx, ty, 8, 9, anchor);
						const b2 = textBox(tx, ty + 13, 13, 9, anchor);
						// 4 px の余白: 字形の実寸は見積もりより少し広い
						const bx = {
							x0: Math.min(b1.x0, b2.x0) - 4,
							y0: b1.y0 - 4,
							x1: Math.max(b1.x1, b2.x1) + 4,
							y1: b2.y1 + 4
						};
						if (!inView(bx) || hitAny(bx, blocked) || hitAny(bx, planetDisks)) continue;
						blocked.push(bx);
						g.querySelector('path')!.setAttribute(
							'd',
							`M${c.x.toFixed(1)},${c.y.toFixed(1)}L${tx.toFixed(1)},${(ty - 3).toFixed(1)}`
						);
						g.querySelectorAll('text').forEach((t, j) => {
							t.setAttribute('x', tx.toFixed(1));
							t.setAttribute('y', (ty + j * 13).toFixed(1));
							t.setAttribute('text-anchor', anchor);
						});
						ok = true;
					}
				g.style.opacity = ok ? ((xE - 0.6) / 0.4).toFixed(3) : '0';
			});

			// BH12 製図側の寸法: φ の寸法線 + φ / R ∠。画面の左半分だけ (中央の線で切る = BH11 の分割)。
			// 惑星の下に置き、塞がっていれば上に。どちらも塞がっていれば出さない
			proj.forEach((p, i) => {
				const g = pdimEls[i];
				if (!g) return;
				const vis = showUi && !p.hidden && !p.occluded && p.x - p.rpx < W / 2;
				let ok = false;
				if (vis)
					for (const side of [1, -1]) {
						const ly = p.y + side * (p.rpx + 7);
						const t1 = ly + (side > 0 ? 11 : -4);
						const t2 = t1 + side * 13;
						const chars = Math.max(planetDim[i][0].length, planetDim[i][1].length);
						const hw = Math.max(p.rpx, (chars * 9 * MONO_ADV) / 2 + 3);
						const bx = {
							x0: p.x - hw,
							y0: Math.min(ly, t1, t2) - 9,
							x1: p.x + hw,
							y1: Math.max(ly, t1, t2) + 4
						};
						if (
							!inView(bx) ||
							hitAny(bx, blocked) ||
							hitAny(
								bx,
								disks.filter((_, j) => j !== i) // 自分以外の惑星と立方体
							)
						)
							continue;
						blocked.push(bx);
						const x0 = p.x - p.rpx,
							x1 = p.x + p.rpx;
						// 寸法線 + 両端の補助線 + 45° の端末記号
						g.querySelector('path')!.setAttribute(
							'd',
							`M${x0.toFixed(1)},${ly.toFixed(1)}H${x1.toFixed(1)}` +
								`M${x0.toFixed(1)},${(ly - 4).toFixed(1)}V${(ly + 4).toFixed(1)}` +
								`M${x1.toFixed(1)},${(ly - 4).toFixed(1)}V${(ly + 4).toFixed(1)}` +
								`M${(x0 - 3).toFixed(1)},${(ly + 3).toFixed(1)}l6,-6` +
								`M${(x1 - 3).toFixed(1)},${(ly + 3).toFixed(1)}l6,-6`
						);
						const ts = g.querySelectorAll('text');
						ts[0].setAttribute('x', p.x.toFixed(1));
						ts[0].setAttribute('y', t1.toFixed(1));
						ts[1].setAttribute('x', p.x.toFixed(1));
						ts[1].setAttribute('y', t2.toFixed(1));
						ok = true;
						break;
					}
				g.style.opacity = ok ? '1' : '0';
			});

			// レティクル (sakura の一点)
			if (reticleEl) {
				if (!showUi) reticleEl.style.opacity = '0';
				else {
					const rad = reticleR;
					reticleEl.style.opacity = '1';
					lastReticle = { x: fpPx.x, y: fpPx.y, r: rad };
					reticleEl.style.transform = `translate(-50%,-50%) translate(${fpPx.x.toFixed(1)}px,${fpPx.y.toFixed(1)}px)`;
					reticleEl.style.setProperty('--r', `${rad.toFixed(1)}px`);
				}
			}

			if (showUi) {
				// 寸法線 r: 中心 (焦点) → 焦点の惑星。図面の流儀で、線は対象から少し離して平行に引き、
				// 引出線で結ぶ。立方体に隠れる区間は破線 (かくれ線)。
				const p0 = cubeC,
					p1 = fpPx;
				let ux = p1.x - p0.x,
					uy = p1.y - p0.y;
				const L = Math.hypot(ux, uy) || 1;
				ux /= L;
				uy /= L;
				// 法線は画面の上側へ (文字が線の上に乗る)
				let nx = -uy,
					ny = ux;
				if (ny > 0) {
					nx = -nx;
					ny = -ny;
				}
				const OFF = 22;
				const a = { x: p0.x + nx * OFF, y: p0.y + ny * OFF };
				const b = { x: p1.x + nx * OFF, y: p1.y + ny * OFF };
				// 立方体の投影上の半径 (かくれ線の区間)
				const cr = cubeR;
				const h = { x: a.x + ux * cr, y: a.y + uy * cr }; // 立方体の縁
				const ext = (p: { x: number; y: number }, s: number, e: number) =>
					`M${(p.x + nx * s).toFixed(1)},${(p.y + ny * s).toFixed(1)}L${(p.x + nx * e).toFixed(1)},${(p.y + ny * e).toFixed(1)}`;
				const tick = (p: { x: number; y: number }) => {
					// 45° の斜線の端末記号 (建築図面の流儀)
					const tx = (ux + nx) * 4.2,
						ty = (uy + ny) * 4.2;
					return `M${(p.x - tx).toFixed(1)},${(p.y - ty).toFixed(1)}L${(p.x + tx).toFixed(1)},${(p.y + ty).toFixed(1)}`;
				};
				dimSolid.setAttribute(
					'd',
					`M${h.x.toFixed(1)},${h.y.toFixed(1)}L${b.x.toFixed(1)},${b.y.toFixed(1)}` +
						ext(p1, 4, OFF + 6) +
						tick(b)
				);
				dimHidden.setAttribute(
					'd',
					`M${a.x.toFixed(1)},${a.y.toFixed(1)}L${h.x.toFixed(1)},${h.y.toFixed(1)}` + tick(a)
				);
				// 寸法値: 線に沿って (読める向きに)。ラベルと重なるなら線の上を滑らせ、置けなければ出さない
				let ang = (Math.atan2(uy, ux) * 180) / Math.PI;
				if (ang > 90) ang -= 180;
				if (ang < -90) ang += 180;
				const dimLen = Math.hypot(b.x - h.x, b.y - h.y);
				const tw = (dimText.textContent ?? '').length * 9 * (MONO_ADV + 0.02) + 12; // 字間と白い縁取りの分
				const ca = Math.abs(Math.cos((ang * Math.PI) / 180)),
					sa = Math.abs(Math.sin((ang * Math.PI) / 180));
				const bw = (tw * ca + 16 * sa) / 2,
					bh = (tw * sa + 16 * ca) / 2;
				let dimOk = false;
				if (dimLen > 70) {
					for (const f of [0.5, 0.38, 0.62, 0.28, 0.72]) {
						const m = { x: h.x + (b.x - h.x) * f + nx * 5, y: h.y + (b.y - h.y) * f + ny * 5 };
						const bx = { x0: m.x - bw, y0: m.y - bh, x1: m.x + bw, y1: m.y + bh };
						if (hitAny(bx, blocked)) continue;
						dimText.setAttribute(
							'transform',
							`translate(${m.x.toFixed(1)},${m.y.toFixed(1)}) rotate(${ang.toFixed(1)})`
						);
						blocked.push(bx);
						dimOk = true;
						break;
					}
				}
				dimSolid.parentElement!.style.opacity = dimLen > 70 ? '1' : '0';
				// 寸法値は変形 (回転) がかかるので、工程の薄れは要素の不透明度で
				const mid = { x: (h.x + b.x) / 2, y: (h.y + b.y) / 2 };
				dimText.style.opacity = dimOk
					? fadeAt(axis, CURVES.uiOut, mid.x, mid.y, W, H, axis.uiSpan).toFixed(3)
					: '0';

				// 近点 q / 遠点 Q
				const { q, Q } = apsePts[focusIndex];
				const place = (
					g: SVGGElement,
					t: SVGTextElement,
					p: { x: number; y: number; z: number }
				) => {
					const s = projectPx(tmp.set(p.x, p.y, p.z));
					g.setAttribute('transform', `translate(${s.x.toFixed(1)},${s.y.toFixed(1)})`);
					const chars = (t.textContent ?? '').length;
					const bx = textBox(s.x + 8, s.y - 6, chars, 9, 'start');
					const ok = !s.behind && inView(bx) && !hitAny(bx, blocked);
					g.style.opacity = ok
						? fadeAt(axis, CURVES.uiOut, s.x, s.y, W, H, axis.uiSpan).toFixed(3)
						: '0';
					if (ok) blocked.push(bx);
				};
				place(apsQ, apsQText, q);
				place(apsBigQ, apsBigQText, Q);

				// 縮尺: 原点の奥行きでの 1 u の長さ
				tmp2.copy(right).multiplyScalar(1);
				const s1 = projectPx(tmp2);
				const unitPx = Math.hypot(s1.x - cubeC.x, s1.y - cubeC.y);
				scaleBar.setAttribute('transform', `scale(${(unitPx / 100).toFixed(4)},1)`);
			}

			// 読み出し (約 10Hz。静止画モードでは毎回)
			if (snapAll || time - lastReadout > 0.1) {
				lastReadout = time;
				const s = fp.state;
				const el = fp.el;
				ro = {
					n: String(focusIndex + 1).padStart(2, '0'),
					solid: SOLID_NAME[items[focusIndex].solid] ?? '',
					a: fx(el.a),
					e: fx(el.e),
					i: deg(el.i),
					T: `${fx(period(el), 1)} s`,
					q: fx(perihelion(el)),
					Q: fx(aphelion(el)),
					r: fx(s.r),
					nu: deg(s.nu),
					v: fx(s.v),
					x: sg(s.x),
					y: sg(s.y),
					z: sg(s.z),
					...(() => {
						// 惑星の実際の工程 (軌道の工程。到着していれば完成)
						const fpl = planets[focusIndex];
						const pv = Math.min(fpl.done ? 1 : fpl.pCur, builtT < 0 ? 0 : proc.uPBuilt.value);
						const st = stageOf(pv);
						return { stage: `${st.n} ${st.name}`, p: fx(pv, 2) };
					})()
				};
				const vfov = camera.getEffectiveFOV(); // 掲示を避けるズームも焦点距離に含める
				cam = {
					az: deg(((((camAz * 180) / Math.PI) % 360) + 360) % 360),
					el: deg((camEl * 180) / Math.PI),
					f: `${fx(12 / Math.tan(((vfov / 2) * Math.PI) / 180), 1)} mm`,
					d: fx(camera.position.length(), 2),
					t: fx(simT, 1)
				};
				dimText.textContent = `r ${ro.r}`;
				apsQText.textContent = `q ${ro.q}`;
				apsBigQText.textContent = `Q ${ro.Q}`;
			}
		};

		// ── ループ ── 止める条件: コンテンツ表示中 (着陸が終わってから) / タブ非表示 / 画面外
		let raf = 0;
		let last = performance.now();
		let visible = !document.hidden;
		let onScreen = true;
		let isPaused = false;
		const shouldRun = () =>
			!prefersReduced &&
			visible &&
			onScreen &&
			!(isPaused && !(approach.active && (approach.t < 1 || approach.dir < 0)));
		const loop = (now: number) => {
			raf = 0;
			const dt = Math.min(0.05, (now - last) / 1000) * (tune.timeScale ?? 1);
			last = now;
			if (approach.active && approach.dir > 0 && approach.t < 1)
				approach.t = Math.min(1, approach.t + dt / 0.85);
			else if (approach.active && approach.dir < 0) {
				approach.t = Math.max(0, approach.t - dt / 0.6);
				if (approach.t === 0) {
					approach.active = false;
					approach.dir = 1;
				}
			}
			frame(now / 1000, dt);
			if (shouldRun()) raf = requestAnimationFrame(loop);
		};
		// ループが止まっていても 1 枚だけ描く (loop は描いたあと shouldRun で止まる)
		const drawOnce = () => {
			if (prefersReduced || raf) return;
			last = performance.now();
			raf = requestAnimationFrame(loop);
		};
		const kick = () => {
			if (!raf && shouldRun()) {
				last = performance.now();
				raf = requestAnimationFrame(loop);
			}
		};
		// reduced-motion: 状態が変わった時だけ静止画を 1 枚描き直す
		let stillRaf = 0;
		const still = () => {
			if (!prefersReduced || stillRaf) return;
			stillRaf = requestAnimationFrame(() => {
				stillRaf = 0;
				snapAll = true;
				frame(0, 0);
			});
		};
		if (prefersReduced) still();
		else kick();

		const onVis = () => {
			visible = !document.hidden;
			kick();
		};
		document.addEventListener('visibilitychange', onVis);
		const io = new IntersectionObserver((ents) => {
			onScreen = ents[0]?.isIntersecting ?? true;
			kick();
		});
		io.observe(host);

		// ── 入力 ──
		const onMove = (e: PointerEvent) => {
			const r = host.getBoundingClientRect();
			if (!prefersReduced) {
				mx = ((e.clientX - r.left) / r.width) * 2 - 1;
				my = ((e.clientY - r.top) / r.height) * 2 - 1;
			}
			// BH12 ホバー: マウスだけ (タッチはタップで)。惑星は赤枠、惑星とキューブの上ではカーソルを押せる表示に
			if (!dragging && e.pointerType === 'mouse' && !approach.active) {
				ndc.set(
					((e.clientX - r.left) / r.width) * 2 - 1,
					-(((e.clientY - r.top) / r.height) * 2 - 1)
				);
				raycaster.setFromCamera(ndc, camera);
				const hits = raycaster.intersectObjects(hitMeshes, false);
				const hi = hits.length ? hitMeshes.indexOf(hits[0].object as THREE.Mesh) : -1;
				const onCube =
					hi < 0 && raycaster.intersectObjects([cubeHit, ...cubeParts], false).length > 0;
				// サイトのカーソル (Cursor.svelte) を「押せる」表示に
				if (hi >= 0 || onCube) host.dataset.cursor = 'hover';
				else delete host.dataset.cursor;
				if (hi !== hoverIndex) {
					hoverIndex = hi;
					still();
				}
			}
			if (dragging) {
				if (Math.abs(e.clientX - dragStartX) > 6 || Math.abs(e.clientY - dragStartY) > 6)
					moved = true;
				const portrait = W < H;
				const delta = portrait
					? (e.clientY - dragStartY) / r.height
					: (e.clientX - dragStartX) / r.width;
				const now = performance.now();
				const dtv = Math.max(8, now - lastMoveT) / 1000;
				const inst = (delta - lastDelta) / dtv;
				dragVel = dragVel * 0.55 + inst * 0.45;
				lastDelta = delta;
				lastMoveT = now;
				dragOffset = -delta * 2.4;
				still();
			}
		};
		const onDown = (e: PointerEvent) => {
			if (approach.active) return;
			if (e.target !== host && e.target !== canvas && e.target !== svgEl) return;
			dragging = true;
			moved = false;
			dragStartX = e.clientX;
			dragStartY = e.clientY;
			dragVel = 0;
			lastDelta = 0;
			lastMoveT = performance.now();
			dragStartFocus = focusIndex;
		};
		const onUp = (e: PointerEvent) => {
			if (!dragging) return;
			dragging = false;
			if (!moved) {
				const r = host.getBoundingClientRect();
				ndc.set(
					((e.clientX - r.left) / r.width) * 2 - 1,
					-(((e.clientY - r.top) / r.height) * 2 - 1)
				);
				raycaster.setFromCamera(ndc, camera);
				const hits = raycaster.intersectObjects(hitMeshes, false);
				const hi = hits.length ? hitMeshes.indexOf(hits[0].object as THREE.Mesh) : -1;
				// BH12 タッチ: 1 回目のタップで赤枠 (ホバーの代わり)、同じ惑星の 2 回目で着陸。ほかの所のタップで解除
				const touch = e.pointerType !== 'mouse';
				if (hi >= 0 && (!touch || hoverIndex === hi)) {
					hoverIndex = -1;
					selectHandler(hi);
				} else {
					hoverIndex = hi;
					// キューブ: クリック / タップで分解図を開く・閉じる
					if (hi < 0 && raycaster.intersectObjects([cubeHit, ...cubeParts], false).length)
						explode.on = !explode.on;
				}
				still();
				dragOffset = 0;
				return;
			}
			// 離した瞬間の勢いを少し先へ投影し、隣へ送るか戻すかを決める (1 ジェスチャ = 最大 1 惑星)
			const proj = dragOffset + -2.4 * dragVel * 0.18;
			const step = Math.abs(proj) < 0.45 ? 0 : proj > 0 ? 1 : -1;
			dragOffset = 0;
			dragVel = 0;
			setFocus(dragStartFocus + step);
		};
		const onWheel = (e: WheelEvent) => {
			if (approach.active) return;
			e.preventDefault();
			const now = performance.now();
			if (now < wheelLock) return;
			wheelAcc += e.deltaY + e.deltaX;
			if (Math.abs(wheelAcc) > 220) {
				setFocus(focusIndex + (wheelAcc > 0 ? 1 : -1));
				wheelAcc = 0;
				wheelLock = now + 380;
			}
		};
		const onKey = (e: KeyboardEvent) => {
			if (approach.active) return;
			if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
				e.preventDefault();
				setFocus(focusIndex + 1);
			} else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
				e.preventDefault();
				setFocus(focusIndex - 1);
			}
		};

		// 画面の外へ出たら赤枠を消す
		const onLeave = (e: PointerEvent) => {
			if (e.pointerType === 'mouse') hoverLabel(-1);
		};
		host.addEventListener('pointermove', onMove, { passive: true });
		host.addEventListener('pointerleave', onLeave);
		host.addEventListener('pointerdown', onDown, { passive: true });
		window.addEventListener('pointerup', onUp, { passive: true });
		host.addEventListener('wheel', onWheel, { passive: false });
		host.addEventListener('keydown', onKey);
		const onResize = () => {
			resize();
			measureLabels();
			still();
			kick();
			drawOnce();
		};
		window.addEventListener('resize', onResize);

		api = {
			leave: () => {
				// 寄りから滑らかに戻る (跳ばない)。reduced motion は即座に
				if (approach.active && !prefersReduced && approach.t > 0) approach.dir = -1;
				else {
					approach.active = false;
					approach.t = 0;
					approach.dir = 1;
				}
				kick();
				still();
			},
			reticle: () => lastReticle,
			focusTo: (id: string) => {
				const i = items.findIndex((it) => it.id === id);
				if (i >= 0) {
					setFocus(i, false);
					// 方位を即座に合わせる (戻ったときに大きく振らない)
					const p = orbitAt(planets[i].el, simT);
					camAz = Math.atan2(p.z, p.x) + azOffset;
				}
			},
			setPaused: (p: boolean) => {
				isPaused = p;
				kick();
			}
		};
		api.setPaused(paused);

		selectHandler = (i: number) => {
			if (approach.active) return;
			setFocus(i, false);
			// 押した惑星のレティクル (焦点でなければ、その惑星の見かけの大きさから)
			const pj = lastProj[i];
			if (pj) lastReticle = { x: pj.x, y: pj.y, r: Math.max(20, pj.rpx * 0.95 + 8) };
			// 着陸 = 到着。まだ完成していなければ、寄りながらグリッチで完成する (BH06 と同じ規則)
			const pl = planets[i];
			if (!pl.done && builtT >= 1) {
				pl.done = true;
				pl.glitchT = prefersReduced ? -1 : 0;
				if (prefersReduced) pl.pCur = 1;
			}
			approach.active = true;
			approach.dir = 1;
			approach.t = 0;
			kick();
			still();
			dispatch('select', items[i].id);
		};
		hoverLabel = (i: number) => {
			hoverIndex = i;
			still();
		};
		focusBtnHandler = (i: number) => {
			if (!approach.active && i !== focusIndex) setFocus(i);
		};

		return () => {
			disposed = true;
			cancelAnimationFrame(raf);
			cancelAnimationFrame(stillRaf);
			io.disconnect();
			noticeRo.disconnect();
			document.removeEventListener('visibilitychange', onVis);
			host.removeEventListener('pointermove', onMove);
			host.removeEventListener('pointerleave', onLeave);
			host.removeEventListener('pointerdown', onDown);
			window.removeEventListener('pointerup', onUp);
			host.removeEventListener('wheel', onWheel);
			host.removeEventListener('keydown', onKey);
			window.removeEventListener('resize', onResize);
			scene.traverse((o) => {
				const mesh = o as THREE.Mesh;
				if (mesh.geometry) mesh.geometry.dispose();
				const mat = mesh.material as THREE.Material | THREE.Material[];
				const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
				for (const m of mats) {
					for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
					m.dispose();
				}
			});
			envTex?.dispose();
			glitch.dispose();
			renderer.dispose();
		};
	});

	// SVG のグラデーションの stop (process.ts の gradientStops と同じ 7 点)
	const STOP_KEYS = [0, 1, 2, 3, 4, 5, 6];

	let selectHandler: (i: number) => void = () => {};
	let hoverLabel: (i: number) => void = () => {};
	let focusBtnHandler: (i: number) => void = () => {};
</script>

<div
	bind:this={host}
	class="absolute inset-0 touch-none outline-none"
	tabindex="-1"
	data-model={loaded ? 'loaded' : 'blueprint'}
	role="application"
	aria-label="bitboxx の空間ナビゲーション"
>
	<canvas bind:this={canvas} class="absolute inset-0" aria-hidden="true"></canvas>

	<!-- 図面のレイヤー: 寸法線 r / 近点 q・遠点 Q / 縮尺。インクの細線とモノスペース -->
	<!-- 図面のレイヤー (1 枚): 中心線・寸法線 r / 近点 q・遠点 Q。インクの細線とモノスペース。
	     工程の薄れは画面座標のグラデーション (線) と要素の不透明度 (文字) で付ける -->
	<svg bind:this={svgEl} class="drafting absolute inset-0 z-[6] h-full w-full" aria-hidden="true">
		<defs>
			<linearGradient id="bh05-ui" gradientUnits="userSpaceOnUse">
				{#each STOP_KEYS as k (k)}<stop stop-color="#111014" />{/each}
			</linearGradient>
			<clipPath id="bh12-left"
				><rect bind:this={leftClip} x="0" y="0" width="0" height="0" /></clipPath
			>
		</defs>
		<!-- BH12 製図側の寸法 (φ / 軌道半径 R / 傾き ∠)。画面の左半分で切る -->
		<g clip-path="url(#bh12-left)">
			{#each items as it, i (it.id)}<g bind:this={pdimEls[i]} class="pdim" style="opacity:0">
					<path class="ln" />
					<text class="mono" text-anchor="middle"></text>
					<text class="mono" text-anchor="middle"></text>
				</g>{/each}
		</g>
		<!-- BH12 分解図: 板の名前と寸法 (□ 一辺 / t 厚み) -->
		{#each CUBE_PANELS as pn, k (pn.name)}<g bind:this={xplEls[k]} style="opacity:0">
				<path class="ln" />
				<text class="mono">{pn.name}</text>
				<text class="mono">□{CUBE_SIZE.toFixed(3)} t{PANEL_THICK.toFixed(3)}</text>
			</g>{/each}
		<!-- 惑星の中心線 (一点鎖線の十字) -->
		{#each items as it, i (it.id)}<path
				bind:this={planetMarks[i]}
				class="planet-center-ln"
			/>{/each}
		<g class="dim">
			<path bind:this={dimSolid} class="ln ui-ln" />
			<path bind:this={dimHidden} class="ln hidden-ln ui-ln" />
			<text bind:this={dimText} class="mono" text-anchor="middle" dy="-2">r</text>
		</g>
		<g bind:this={apsQ}>
			<path class="ln" d="M-5,0H5M0,-5V5" />
			<text bind:this={apsQText} class="mono" x="8" y="-6">q</text>
		</g>
		<g bind:this={apsBigQ}>
			<path class="ln" d="M-5,0H5M0,-5V5" />
			<circle class="ln" r="2.5" fill="none" />
			<text bind:this={apsBigQText} class="mono" x="8" y="-6">Q</text>
		</g>
	</svg>

	<!-- 焦点の惑星の照準ブラケット (sakura はここだけ) -->
	<div bind:this={reticleEl} class="reticle absolute left-0 top-0 z-10" aria-hidden="true">
		<span class="rb tl"></span>
		<span class="rb tr"></span>
		<span class="rb bl"></span>
		<span class="rb br"></span>
	</div>

	<!-- BH12 ホバーの赤枠 -->
	<div bind:this={hoverEl} class="hover-frame absolute left-0 top-0 z-10" aria-hidden="true"></div>

	<!-- 惑星ラベル (実 DOM ボタン)。クリックで着陸 -->
	{#each items as it, i (it.id)}
		<button
			bind:this={labelEls[i]}
			class="planet-label absolute left-0 top-0 z-10 select-none text-center"
			on:click={() => selectHandler(i)}
			on:focus={() => focusBtnHandler(i)}
			on:mouseenter={() => hoverLabel(i)}
			on:mouseleave={() => hoverLabel(-1)}
			aria-label={`${it.label} へ`}
		>
			<span class="label-en font-techno block text-[7px] md:text-[8px] tracking-[0.42em]"
				>{it.en}</span
			>
			<span class="label-ja font-mincho block text-[13px] md:text-[15px] tracking-[0.22em] mt-1.5"
				>{it.label}</span
			>
		</button>
	{/each}

	<!-- 読み出し: 焦点の惑星の軌道要素 (実数) -->
	<div
		bind:this={readoutEl}
		class="readout pointer-events-none absolute z-20 left-5 md:left-9 bottom-12 md:bottom-7 font-mono"
		aria-hidden="true"
	>
		<p class="ro-head">
			ORBIT {ro.n}/{String(items.length).padStart(2, '0')}<span class="ro-sep"></span>{ro.solid}
		</p>
		<!-- 行ごとに 3 組 (記号 / 値)。モバイルでは出さない (BH12) -->
		<div class="ro-rows">
			<p class="ro-row">
				<i>a</i><b>{ro.a}</b><i>e</i><b>{ro.e}</b><i>i</i><b>{ro.i}</b>
			</p>
			<p class="ro-row">
				<i>T</i><b>{ro.T}</b><i>q</i><b>{ro.q}</b><i>Q</i><b>{ro.Q}</b>
			</p>
			<p class="ro-row">
				<i>r</i><b>{ro.r}</b><i>θ</i><b>{ro.nu}</b><i>v</i><b>{ro.v}</b>
			</p>
			<p class="ro-row">
				<i>x</i><b>{ro.x}</b><i>y</i><b>{ro.y}</b><i>z</i><b>{ro.z}</b>
			</p>
		</div>
		<!-- 焦点の惑星が今いる工程 (画面上の位置の工程値 p) -->
		<p class="ro-stage">STAGE {ro.stage}<span class="ro-sep"></span><i>p</i> {ro.p}</p>
	</div>

	<!-- カメラ / 縮尺 -->
	<div
		bind:this={camPanelEl}
		class="readout cam pointer-events-none absolute z-20 right-5 md:right-9 bottom-12 md:bottom-7 font-mono text-right"
		aria-hidden="true"
	>
		<p class="ro-head">CAM<span class="ro-sep"></span>t {cam.t} s</p>
		<p class="ro-line">
			<span class="k">az</span>{cam.az} <span class="k">el</span>{cam.el}
		</p>
		<p class="ro-line">
			<span class="k">f</span>{cam.f} <span class="k">d</span>{cam.d}
		</p>
		<svg class="scale" width="120" height="16" viewBox="0 0 120 16" aria-hidden="true">
			<g transform="translate(118,0)">
				<g bind:this={scaleBar} class="scale-bar">
					<path
						class="ln"
						d="M-100,10H0M-100,6V14M-50,8V12M0,6V14"
						vector-effect="non-scaling-stroke"
					/>
				</g>
			</g>
		</svg>
		<p class="ro-line">1 u</p>
	</div>
</div>

<style>
	.planet-label {
		color: #111014;
		text-shadow:
			0 0 2px rgba(255, 255, 255, 0.95),
			0 0 10px rgba(255, 255, 255, 0.9);
		transition: opacity 0.25s ease;
	}
	.planet-label .label-en {
		color: rgba(17, 16, 20, 0.58);
	}
	.planet-label .label-ja {
		font-weight: 300;
	}
	.planet-label:global(.is-focused) .label-ja {
		font-weight: 400;
	}
	.planet-label:focus-visible {
		outline: 1px solid rgba(17, 16, 20, 0.6);
		outline-offset: 6px;
		border-radius: 2px;
	}

	/* 図面 */
	.drafting {
		pointer-events: none;
		transition: opacity 0.25s ease;
	}
	.drafting :global(.ln),
	.scale :global(.ln) {
		stroke: rgba(17, 16, 20, 0.62);
		stroke-width: 0.75px;
		fill: none;
	}
	.drafting :global(.hidden-ln) {
		stroke-dasharray: 3 2.5;
		stroke: rgba(17, 16, 20, 0.4);
	}
	.drafting :global(.mono) {
		font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace;
		font-size: 9px;
		letter-spacing: 0.02em;
		fill: rgba(17, 16, 20, 0.78);
		paint-order: stroke;
		stroke: #fff;
		stroke-width: 3px;
		stroke-linejoin: round;
	}
	/* 工程で薄れる線: 画面座標のグラデーション (bh05-ui / bh05-draft) で塗る */
	.drafting :global(.ui-ln) {
		stroke: url(#bh05-ui);
		stroke-opacity: 0.62;
	}
	.drafting :global(.ui-ln.hidden-ln) {
		stroke: url(#bh05-ui);
		stroke-opacity: 0.4;
	}
	.drafting :global(.planet-center-ln) {
		fill: none;
		stroke: #111014;
		stroke-width: 0.75px;
		stroke-dasharray: 10 2.5 1.5 2.5;
	}
	.ro-stage {
		margin-top: 4px;
		padding-top: 3px;
		border-top: 0.75px solid rgba(17, 16, 20, 0.18);
		letter-spacing: 0.16em;
		font-size: 8px;
		color: rgba(17, 16, 20, 0.62);
	}
	.ro-stage i {
		color: rgba(17, 16, 20, 0.5);
	}
	.drafting g {
		transition: opacity 0.2s ease;
	}

	/* 読み出し */
	.readout {
		font-size: 9px;
		line-height: 1.7;
		color: rgba(17, 16, 20, 0.78);
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.02em;
	}
	.ro-head {
		font-size: 8px;
		letter-spacing: 0.24em;
		color: rgba(17, 16, 20, 0.55);
		padding-bottom: 3px;
		margin-bottom: 4px;
		border-bottom: 0.75px solid rgba(17, 16, 20, 0.4);
	}
	.ro-sep {
		display: inline-block;
		width: 14px;
	}
	.ro-row {
		display: grid;
		grid-template-columns: 1.4em 8.5ch 1.4em 8.5ch 1.4em 8.5ch;
		column-gap: 4px;
	}
	.ro-row i {
		color: rgba(17, 16, 20, 0.5);
	}
	.ro-row b {
		white-space: nowrap;
		font-weight: 400;
		text-align: right;
		padding-right: 10px;
	}
	.cam .k {
		color: rgba(17, 16, 20, 0.5);
		font-style: italic;
		margin: 0 6px 0 10px;
	}
	.scale {
		display: inline-block;
		margin-top: 4px;
		overflow: visible;
	}
	/* BH12: スマホでは左下の読み出し (軌道要素の数値) も右下のカメラも出さない */
	@media (max-width: 767px) {
		.readout {
			display: none;
		}
	}

	/* BH12 ホバーの赤枠 (sakura #FF2630) */
	.hover-frame {
		border: 1px solid #ff2630;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.15s ease;
	}

	/* 照準ブラケット — sakura の唯一の一点 */
	.reticle {
		width: 0;
		height: 0;
		pointer-events: none;
		transition: opacity 0.2s ease;
	}
	.reticle .rb {
		position: absolute;
		width: 9px;
		height: 9px;
		border: 0 solid #ff2630;
	}
	.reticle .tl {
		left: calc(-1 * var(--r, 30px));
		top: calc(-1 * var(--r, 30px));
		border-left-width: 1.25px;
		border-top-width: 1.25px;
	}
	.reticle .tr {
		left: calc(var(--r, 30px) - 9px);
		top: calc(-1 * var(--r, 30px));
		border-right-width: 1.25px;
		border-top-width: 1.25px;
	}
	.reticle .bl {
		left: calc(-1 * var(--r, 30px));
		top: calc(var(--r, 30px) - 9px);
		border-left-width: 1.25px;
		border-bottom-width: 1.25px;
	}
	.reticle .br {
		left: calc(var(--r, 30px) - 9px);
		top: calc(var(--r, 30px) - 9px);
		border-right-width: 1.25px;
		border-bottom-width: 1.25px;
	}
</style>
