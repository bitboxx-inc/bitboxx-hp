<script lang="ts" context="module">
	export type OrreryItem = {
		id: string;
		label: string; // 和文
		en: string; // 欧文ラベル
		solid: string; // プラトン立体: tetra | octa | dodeca | icosa
		r: number; // 軌道半径
		phase: number; // 軌道上の初期位相 (deg)
	};
</script>

<script lang="ts">
	/**
	 * Orrery — three.js による本格 3D の空間ナビゲーション。
	 *
	 * 中心に bitboxx「!?」ロゴの立方体 (実材質・環境反射) が回り、項目が惑星として
	 * 黄道面の軌道を回る。スクロール / ドラッグ / ←→ で次の惑星が手前に来て (focus)、
	 * ラベルが実 DOM ボタンになりクリック / Enter で「着陸」= カメラがその惑星へ寄り、
	 * 'select' を上位へ送る。
	 *
	 * 表現 (BH01): 暗い星空に、縁が発光する半透明の立体。ライト・環境マップは使わず、
	 * フレネルのシェーダ + 加算合成の稜線 + 光暈スプライトで「光そのもの」として描く。
	 */
	import { createEventDispatcher, onMount } from 'svelte';
	import * as THREE from 'three';
	import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

	export let items: OrreryItem[] = [];

	const dispatch = createEventDispatcher<{ select: string; focus: string }>();

	let host: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let labelEls: HTMLButtonElement[] = [];
	let reticleEl: HTMLDivElement;

	let focusIndex = 0;

	let api: { leave: () => void; focusTo: (id: string) => void } = {
		leave: () => {},
		focusTo: () => {}
	};
	export function leave() {
		api.leave();
	}
	export function focusTo(id: string) {
		api.focusTo(id);
	}

	onMount(() => {
		const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

		// ── 表現の調整値 (BH01: 「3D Story」系の暗い星空 + 発光する半透明の立体) ──
		// 比較撮影用に window.__orreryTune で上書きできる (本番では未定義 → 既定値)。
		const TINTS: Record<string, { rim: number; core: number; halo: number }> = {
			steel: { rim: 0xa4bdf0, core: 0x0e1530, halo: 0x5a76bd }, // 既定: 灰みの青。夜気に近い
			deep: { rim: 0x6f95f5, core: 0x0c1844, halo: 0x3557c4 }, // 濃い群青
			ice: { rim: 0xd2e0f7, core: 0x141a28, halo: 0x8796b8 } // ほぼ白の淡青
		};
		const tune = ((window as unknown as { __orreryTune?: { glow?: number; tint?: string } })
			.__orreryTune ?? {}) as { glow?: number; tint?: string };
		const GLOW = Math.max(0.2, Math.min(2, tune.glow ?? 1));
		const TINT = TINTS[tune.tint ?? 'steel'] ?? TINTS.steel;
		const WARM = 0xffd8b4; // 中心の芯だけ暖色 (参照の「花芯」の温度)。赤 #FF2630 とは別系統。

		// ── レンダラ ──
		// 不透明キャンバス — 背景の夜もここで塗る。透過キャンバスに加算合成すると α が 1 に
		// 振り切れて下地の CSS グラデーションを黒く抜いてしまうため (合成も 1 枚で済み軽い)。
		const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
		renderer.setClearColor(0x04050a, 1);
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.outputColorSpace = THREE.SRGBColorSpace;

		const scene = new THREE.Scene();
		const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
		const small = Math.min(window.innerWidth, window.innerHeight) < 720;

		// 共有 uniform — 時間 (瞬き・呼吸) と画素密度
		const uTime = { value: 0 };
		const uPR = { value: renderer.getPixelRatio() };

		// ── 発光する半透明体 (フレネル) ──
		// 正面を向く面ほど透け、縁に向かうほど光る。加算合成なので背景の星が透けて見える。
		// 環境マップもライトも使わない (PMREM 生成を省き、初期表示を軽くする)。
		const fresnelVert = `
			varying vec3 vN;
			varying vec3 vV;
			void main() {
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				vN = normalize(normalMatrix * normal);
				vV = normalize(-mv.xyz);
				gl_Position = projectionMatrix * mv;
			}`;
		const fresnelFrag = `
			uniform vec3 uRim;
			uniform vec3 uCore;
			uniform float uGlow;
			uniform float uAlpha;
			varying vec3 vN;
			varying vec3 vV;
			void main() {
				float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
				float rim = pow(f, 2.4);
				// 縁は青から白へ抜ける (光の芯は白、にじみが青)
				vec3 rimCol = mix(uRim, vec3(1.0), rim * 0.45);
				vec3 col = uCore * (0.5 + 0.5 * (1.0 - f)) + rimCol * rim * 1.2 * uGlow;
				gl_FragColor = vec4(col * uAlpha, 1.0);
			}`;
		const makeFresnel = (side: THREE.Side, alpha: number) =>
			new THREE.ShaderMaterial({
				uniforms: {
					uRim: { value: new THREE.Color(TINT.rim) },
					uCore: { value: new THREE.Color(TINT.core) },
					uGlow: { value: GLOW },
					uAlpha: { value: alpha }
				},
				vertexShader: fresnelVert,
				fragmentShader: fresnelFrag,
				side,
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});
		// 稜線 — 加算の細い光。裏側の稜線も透けて見え、「中身のある透明体」に見せる
		const edgeColor = new THREE.Color(TINT.rim).lerp(new THREE.Color(0xffffff), 0.35);
		const edgeMat = (opacity: number) =>
			new THREE.LineBasicMaterial({
				color: edgeColor,
				transparent: true,
				opacity: Math.min(1, opacity * GLOW),
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});

		// 柔らかい光暈 (スプライト)。ポストプロセスのブルームの代わりに 1 枚の放射グラデーション。
		const glowTex = makeGlowTexture();
		const makeGlow = (color: number, opacity: number, scale: number) => {
			const sp = new THREE.Sprite(
				new THREE.SpriteMaterial({
					map: glowTex,
					color,
					transparent: true,
					opacity,
					depthWrite: false,
					dithering: true, // 大きな光暈の階調段差 (バンディング) を散らす
					blending: THREE.AdditiveBlending
				})
			);
			sp.scale.setScalar(scale);
			return sp;
		};

		// ── 星空 ── 近景 / 遠景の 2 層。大半は静止、2 割だけがゆっくり瞬く (opacity のみ)。
		const starVert = `
			attribute float aSize;
			attribute float aPhase;
			attribute float aTw;
			attribute vec3 aColor;
			uniform float uTime;
			uniform float uPR;
			varying float vA;
			varying vec3 vC;
			void main() {
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				float tw = 1.0 - aTw * (0.5 + 0.5 * sin(uTime * (0.35 + aPhase * 0.25) + aPhase * 6.2831));
				vA = tw;
				vC = aColor;
				gl_PointSize = aSize * uPR;
				gl_Position = projectionMatrix * mv;
			}`;
		const starFrag = `
			varying float vA;
			varying vec3 vC;
			void main() {
				float d = length(gl_PointCoord - 0.5) * 2.0;
				float a = smoothstep(1.0, 0.0, d);
				a *= a;
				gl_FragColor = vec4(vC, a * vA);
			}`;
		const makeStars = (count: number, rMin: number, rMax: number, sizeBase: number) => {
			const pos = new Float32Array(count * 3);
			const size = new Float32Array(count);
			const phase = new Float32Array(count);
			const tw = new Float32Array(count);
			const col = new Float32Array(count * 3);
			const c = new THREE.Color();
			for (let i = 0; i < count; i++) {
				// 球殻に一様分布
				const u = Math.random() * 2 - 1;
				const th = Math.random() * Math.PI * 2;
				const rr = rMin + Math.random() * (rMax - rMin);
				const sq = Math.sqrt(1 - u * u);
				pos[i * 3] = sq * Math.cos(th) * rr;
				pos[i * 3 + 1] = u * rr;
				pos[i * 3 + 2] = sq * Math.sin(th) * rr;
				// 明るい星はごく一部 (参照のまばらさ)
				const bright = Math.random() < 0.035;
				size[i] = bright
					? sizeBase * (2.2 + Math.random() * 1.2)
					: sizeBase * (0.8 + Math.random() * 0.9);
				phase[i] = Math.random();
				tw[i] = Math.random() < 0.2 ? 0.35 + Math.random() * 0.4 : 0;
				// 色温度のゆらぎ — 大半は青白、少しだけ暖色
				const k = Math.random();
				c.setHex(k < 0.12 ? 0xffe6cc : k < 0.55 ? 0xdfe8ff : 0xf4f6ff);
				const lum = bright ? 1 : 0.55 + Math.random() * 0.35;
				col[i * 3] = c.r * lum;
				col[i * 3 + 1] = c.g * lum;
				col[i * 3 + 2] = c.b * lum;
			}
			const g = new THREE.BufferGeometry();
			g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
			g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
			g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
			g.setAttribute('aTw', new THREE.BufferAttribute(tw, 1));
			g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
			const m = new THREE.ShaderMaterial({
				uniforms: { uTime, uPR },
				vertexShader: starVert,
				fragmentShader: starFrag,
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});
			const pts = new THREE.Points(g, m);
			scene.add(pts);
			return pts;
		};
		const starsFar = makeStars(small ? 700 : 1400, 60, 90, 1.25);
		const starsNear = makeStars(small ? 140 : 260, 24, 40, 1.6);

		// 中心の奥にごく淡い大気 (星雲ではなく「暗がりの濃淡」程度)
		const nebula = makeGlow(TINT.halo, 0.12 * GLOW, 26);
		nebula.position.set(0, -0.6, 4);
		scene.add(nebula);

		// ── 中心: 「!?」ロゴ立方体 — 発光する半透明の箱。芯に暖色の光を一つ。
		const CUBE = 1.32;
		const cube = new THREE.Group();
		scene.add(cube);
		const cubeGeo = new RoundedBoxGeometry(CUBE, CUBE, CUBE, 4, 0.07);
		const cubeBack = new THREE.Mesh(cubeGeo, makeFresnel(THREE.BackSide, 0.35));
		const cubeFront = new THREE.Mesh(cubeGeo, makeFresnel(THREE.FrontSide, 0.75));
		cube.add(cubeBack, cubeFront);
		// ロゴ面: 透明地に光る線。表面だけ (裏返しの「!?」は見せない)
		const logoTex = makeLogoTexture();
		logoTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
		const logoFaces = new THREE.Mesh(
			new THREE.BoxGeometry(CUBE * 1.002, CUBE * 1.002, CUBE * 1.002),
			new THREE.MeshBasicMaterial({
				map: logoTex,
				color: 0xdfe8fb,
				transparent: true,
				opacity: Math.min(1, 0.62 * GLOW),
				depthWrite: false,
				blending: THREE.AdditiveBlending
			})
		);
		cube.add(logoFaces);
		cube.add(
			new THREE.LineSegments(
				new THREE.EdgesGeometry(new THREE.BoxGeometry(CUBE, CUBE, CUBE)),
				edgeMat(0.55)
			)
		);
		const core = makeGlow(WARM, 0.3 * GLOW, 2.1);
		scene.add(core);
		const cubeAura = makeGlow(TINT.halo, 0.2 * GLOW, 4.6);
		scene.add(cubeAura);

		// ── 軌道リング + 惑星 ──
		// 5 つの惑星 = 5 つのプラトン立体 (完全な正多面体はこの 5 つしか存在しない、という定理が
		// 「知的な根拠」)。中心の「!?」立方体はブランドマークで別格。色分けはしない。
		const solidGeo = (s: string): THREE.BufferGeometry => {
			switch (s) {
				case 'tetra':
					return new THREE.TetrahedronGeometry(0.4); // 4 面
				case 'hexa':
					return new THREE.BoxGeometry(0.42, 0.42, 0.42); // 6 面
				case 'octa':
					return new THREE.OctahedronGeometry(0.36); // 8 面
				case 'dodeca':
					return new THREE.DodecahedronGeometry(0.32); // 12 面
				default:
					return new THREE.IcosahedronGeometry(0.32); // 20 面
			}
		};

		// 光の線 (軌道・装飾リング)。手前ほど明るく、奥へ行くほど暗がりに沈む (フォグの代わり)。
		const lineVert = `
			varying float vDepth;
			void main() {
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				vDepth = -mv.z;
				gl_Position = projectionMatrix * mv;
			}`;
		const lineFrag = `
			uniform vec3 uColor;
			uniform float uAlpha;
			uniform vec2 uRange;
			varying float vDepth;
			void main() {
				float k = 1.0 - smoothstep(uRange.x, uRange.y, vDepth);
				gl_FragColor = vec4(uColor * uAlpha * (0.18 + 0.82 * k), 1.0);
			}`;
		const makeLineMat = (alpha: number, near: number, far: number) =>
			new THREE.ShaderMaterial({
				uniforms: {
					uColor: { value: new THREE.Color(TINT.rim) },
					uAlpha: { value: alpha },
					uRange: { value: new THREE.Vector2(near, far) }
				},
				vertexShader: lineVert,
				fragmentShader: lineFrag,
				transparent: true,
				depthWrite: false,
				blending: THREE.AdditiveBlending
			});
		const circle = (radius: number, seg: number) => {
			const pts: THREE.Vector3[] = [];
			for (let i = 0; i < seg; i++) {
				const a = (i / seg) * Math.PI * 2;
				pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
			}
			return new THREE.BufferGeometry().setFromPoints(pts);
		};
		// 全惑星は中心から等距離 — 軌道は一本のリングを共有する。
		const orbitRing = new THREE.LineLoop(circle(items[0].r, 256), makeLineMat(0.5, 9, 17));
		scene.add(orbitRing);

		type Planet = {
			fs: number; // focus の度合い 0..1 (寄り・光の強さを滑らかに遷移)
			group: THREE.Group;
			halo: THREE.Sprite;
			front: THREE.ShaderMaterial;
			edges: THREE.LineBasicMaterial;
		};
		const planets: Planet[] = [];
		const planetMeshes: THREE.Object3D[] = [];
		const hitMeshes: THREE.Mesh[] = [];
		const hitMat = new THREE.MeshBasicMaterial({
			transparent: true,
			opacity: 0,
			depthWrite: false
		});
		const hitGeo = new THREE.SphereGeometry(0.62, 8, 8);
		items.forEach((it) => {
			const geo = solidGeo(it.solid);
			const group = new THREE.Group();
			const front = makeFresnel(THREE.FrontSide, 0.85);
			group.add(new THREE.Mesh(geo, makeFresnel(THREE.BackSide, 0.4)));
			group.add(new THREE.Mesh(geo, front));
			const edges = edgeMat(0.5);
			group.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edges));
			scene.add(group);
			const halo = makeGlow(TINT.halo, 0.16 * GLOW, 1.7);
			scene.add(halo);
			planets.push({ fs: 0, group, halo, front, edges });
			planetMeshes.push(group);
			// クリックを取りやすくする不可視の当たり判定 (惑星に追従)
			const hit = new THREE.Mesh(hitGeo, hitMat);
			scene.add(hit);
			hitMeshes.push(hit);
		});

		// ── 漂う装飾リング — 手前は大きめ (元の構図)。奥に中・小を 1 つずつ。光の細線として。
		const halos: THREE.LineLoop[] = [];
		const addHalo = (
			radius: number,
			pos: [number, number, number],
			rot: [number, number, number],
			alpha: number,
			spin: number
		) => {
			const ring = new THREE.LineLoop(circle(radius, 220), makeLineMat(alpha, 8, 34));
			ring.position.set(pos[0], pos[1], pos[2]);
			ring.rotation.set(rot[0], rot[1], rot[2]);
			ring.userData.spin = spin;
			scene.add(ring);
			halos.push(ring);
		};
		for (let i = 0; i < 3; i++) {
			const a = i * 2.4;
			const dist = 9 + i * 3;
			addHalo(
				5 + i * 2.5,
				[Math.cos(a) * dist, (i % 2 ? 1 : -1) * (2.5 + i), Math.sin(a) * dist],
				[0.6 + i * 0.5, i * 0.7, i * 0.4],
				0.22,
				0.05 * (i % 2 ? 1 : -1)
			);
		}
		addHalo(3.6, [6.5, -2.5, 16], [0.8, 0.6, 0.3], 0.16, -0.06);
		addHalo(2.0, [-5.5, 3.5, 27], [0.5, 1.0, 0.6], 0.12, 0.07);

		// ── カメラ基準 ──
		const CAM_Y = 5.4;
		const CAM_Z = -11.6;
		const ORIGIN = new THREE.Vector3(0, 0, 0);
		const camBase = new THREE.Vector3();
		const lookAt = new THREE.Vector3();
		const tmp = new THREE.Vector3();
		const tmp2 = new THREE.Vector3();

		// レスポンシブ: 縦長画面では軌道面を Z 軸まわりに倒し、惑星を縦並びにする。
		// 閾値でパチッと切り替えず、毎フレーム目標角へ滑らかに寄せる (ぐわっと倒れる)。
		let orbitTilt = 0;
		const Z_AXIS = new THREE.Vector3(0, 0, 1);
		const Q_FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
		const qOrbit = new THREE.Quaternion();

		// ── 入力状態 (Canvas2D 版から踏襲) ──
		let mx = 0,
			my = 0;
		let master = 0,
			masterTarget = 0;
		let dragging = false,
			dragStartX = 0,
			dragStartY = 0,
			dragBase = 0,
			dragOffset = 0,
			moved = false;
		// スワイプの勢い (フリック判定用)。離した瞬間の速度を慣性として少し先に投影し、
		// 次の惑星まで送るか・その場へ戻すかを決める。
		let dragVel = 0, // 正規化変位 / 秒 (平滑化済み)
			lastDelta = 0,
			lastMoveT = 0,
			dragStartFocus = 0;
		let wheelAcc = 0;
		let wheelLock = 0; // スクロールのクールダウン (連続ステップ防止)
		let approach = { active: false, t: 0, target: new THREE.Vector3() };

		// 惑星クリック用レイキャスト (奥のオブジェクトも当たるよう、見えない大きめの当たり判定)
		const raycaster = new THREE.Raycaster();
		const ndc = new THREE.Vector2();

		const TAU = Math.PI * 2;
		const norm = (a: number) => {
			while (a > Math.PI) a -= TAU;
			while (a < -Math.PI) a += TAU;
			return a;
		};
		const snap = (i: number) => -Math.PI / 2 - (items[i].phase * Math.PI) / 180;
		const setFocus = (i: number, announce = true) => {
			focusIndex = ((i % items.length) + items.length) % items.length;
			still();
			if (announce) dispatch('focus', items[focusIndex].id);
		};
		const planetAngle = (i: number) => (items[i].phase * Math.PI) / 180 + master;

		// ── サイズ ──
		let W = 0,
			H = 0;
		const resize = () => {
			W = host.clientWidth;
			H = host.clientHeight;
			renderer.setSize(W, H);
			camera.aspect = W / Math.max(1, H);
			camera.fov = W < 720 ? 46 : 34;
			camera.updateProjectionMatrix();
		};
		resize();

		// ラベルの実寸 (中心から外向きに置くとき、幅の半分だけ余分に離す)。
		// 毎フレーム測るとレイアウトを強制するので、リサイズ時とフォント読込後にだけ測る。
		let labelHalf: { w: number; h: number }[] = [];
		const measureLabels = () => {
			labelHalf = labelEls.map((el) => ({
				w: (el?.offsetWidth ?? 0) / 2,
				h: (el?.offsetHeight ?? 0) / 2
			}));
		};
		measureLabels();
		document.fonts?.ready.then(() => {
			measureLabels();
			still();
		});

		const projectPx = (v: THREE.Vector3) => {
			tmp.copy(v).project(camera);
			return { x: (tmp.x * 0.5 + 0.5) * W, y: (-tmp.y * 0.5 + 0.5) * H, behind: tmp.z > 1 };
		};

		const easeInOut = (e: number) => (e < 0.5 ? 4 * e * e * e : 1 - Math.pow(-2 * e + 2, 3) / 2);

		// ── フレーム ──
		// ease(k): 通常は dt に比例した追従。reduced-motion では途中経過を描かず目標へ即座に揃える。
		let snapAll = false;
		const ease = (k: number, dt: number) => (snapAll ? 1 : Math.min(1, dt * k));
		const frame = (time: number, dt: number) => {
			uTime.value = time;
			// master を focus + 入力へ寄せる
			if (!approach.active) {
				let t = snap(focusIndex) + mx * 0.3 + dragOffset;
				t = master + norm(t - master);
				masterTarget = t;
				master += (masterTarget - master) * ease(6, dt);
			}

			// 軌道面の傾き — 縦長では斜め (襷: 左上→右下) に。目標へ滑らかに寄せる。
			const aspect = W / Math.max(1, H);
			const pf = Math.min(1, Math.max(0, (1 - aspect) / 0.42));
			const tiltTarget = pf * 0.82; // 0 = 横並び(N/E/S/W), ~0.82rad(47°) = 斜めの襷
			orbitTilt += (tiltTarget - orbitTilt) * ease(3.5, dt);
			const cb = Math.cos(orbitTilt),
				sb = Math.sin(orbitTilt);
			qOrbit.setFromAxisAngle(Z_AXIS, orbitTilt).multiply(Q_FLAT);
			orbitRing.quaternion.copy(qOrbit);

			// 惑星配置 (軌道面の傾きを反映)
			for (let i = 0; i < items.length; i++) {
				const ang = planetAngle(i);
				const cx = Math.cos(ang) * items[i].r;
				const cz = Math.sin(ang) * items[i].r;
				const p = planetMeshes[i];
				p.position.set(cx * cb, cx * sb, cz);
				p.rotation.y += dt * 0.5;
				p.rotation.x += dt * 0.3;
				hitMeshes[i].position.copy(p.position);
				// focus は色でなく、寄り (scale) と照準レティクルで示す。光暈も少しだけ強まる。
				const focused = i === focusIndex;
				const pl = planets[i];
				pl.fs += ((focused ? 1 : 0) - pl.fs) * ease(5, dt);
				p.scale.setScalar(1 + 0.4 * pl.fs);
				// 呼吸 — 周期 7〜9 秒、振幅 ±6%。惑星ごとに位相をずらし、揃って明滅させない。
				const breath = 1 + 0.06 * Math.sin(time * (0.7 + i * 0.05) + i * 1.3);
				pl.halo.position.copy(p.position);
				pl.halo.scale.setScalar((1.7 + 0.9 * pl.fs) * breath);
				pl.halo.material.opacity = (0.14 + 0.16 * pl.fs) * GLOW;
				pl.front.uniforms.uGlow.value = GLOW * (1 + 0.35 * pl.fs) * breath;
				pl.edges.opacity = Math.min(1, (0.42 + 0.3 * pl.fs) * GLOW);
			}

			// 星空はごくゆっくり回る (遠景の方が遅い = 視差)
			starsFar.rotation.y = time * 0.0035;
			starsNear.rotation.y = time * 0.007;
			core.material.opacity = 0.3 * GLOW * (1 + 0.08 * Math.sin(time * 0.6));

			// 立方体の回転
			cube.rotation.y = time * 0.18;
			cube.rotation.x = time * 0.12;

			// 装飾リングは常にゆっくり首を振り続ける (周囲の線が止まらない)
			for (const h of halos) {
				h.rotation.z += dt * h.userData.spin;
				h.rotation.x += dt * h.userData.spin * 0.6;
				h.rotation.y += dt * h.userData.spin * 0.25;
			}

			// カメラ — 縦長ではやや水平視点に寄せ、少し引いて画角に余白を作る
			const camY = CAM_Y - pf * 2.2;
			const zoom = 1 + pf * 0.42;
			camBase.set(mx * 0.32, camY, CAM_Z * zoom);
			let appE = 0;
			if (approach.active) {
				appE = easeInOut(Math.min(1, approach.t));
				tmp.subVectors(camBase, approach.target).normalize();
				tmp2.copy(approach.target).addScaledVector(tmp, 1.7);
				camera.position.lerpVectors(camBase, tmp2, appE);
				lookAt.lerpVectors(ORIGIN, approach.target, appE);
			} else {
				camera.position.copy(camBase);
				lookAt.set(mx * 0.18, my * 0.12, 0);
			}
			camera.lookAt(lookAt);

			const dim = 1 - appE;
			// 着陸中は宇宙全体を沈める (canvas の opacity = 合成のみで済む)
			canvas.style.opacity = String(0.35 + 0.65 * dim);

			const fp = planetMeshes[focusIndex];
			renderer.render(scene, camera);

			// ── DOM オーバーレイ (ラベル / レティクル) ──
			// ラベルは「中心から外向き」に置く。奥 (上側) の惑星でも中央キューブに被らない。
			const cubeC = projectPx(ORIGIN);
			// 奥行き — 遠い惑星ほどラベルも縮小する。カメラからの距離を毎フレーム正規化。
			let dMin = Infinity,
				dMax = -Infinity;
			const labelDist: number[] = [];
			for (let i = 0; i < items.length; i++) {
				const d = camera.position.distanceTo(planetMeshes[i].position);
				labelDist[i] = d;
				if (d < dMin) dMin = d;
				if (d > dMax) dMax = d;
			}
			const dSpan = Math.max(0.001, dMax - dMin);
			for (let i = 0; i < items.length; i++) {
				const focused = i === focusIndex;
				const pos = planetMeshes[i].position;
				const sp = projectPx(pos);
				const el = labelEls[i];
				if (!el) continue;
				// 立体の投影上の半径 (focus は 1.4 倍に拡大している)
				tmp2.set(pos.x, pos.y + 0.46 * (focused ? 1.4 : 1), pos.z);
				const topp = projectPx(tmp2);
				const rpx = Math.hypot(sp.x - topp.x, sp.y - topp.y);
				// 距離に応じて文字を縮小 (近い=1.0 / 最遠=約0.66)。focus 惑星は常に最前列で 1.0。
				const depthT = (labelDist[i] - dMin) / dSpan;
				const fontScale = (1 - depthT * 0.34).toFixed(3);
				// 中心 → 惑星の外向き方向へオフセット
				let dx = sp.x - cubeC.x,
					dy = sp.y - cubeC.y;
				const dlen = Math.hypot(dx, dy) || 1;
				dx /= dlen;
				dy /= dlen;
				// 外向き方向に投影したラベルの半幅 (横向きなら幅、縦向きなら高さが効く)
				const lh = labelHalf[i];
				const ext = lh ? Math.abs(dx) * lh.w + Math.abs(dy) * lh.h : 30;
				const off = rpx + 12 + ext * Number(fontScale);

				// 中央キューブの裏に回り込んでいるか (カメラ→惑星のレイがキューブに遮られる)
				tmp.subVectors(pos, camera.position);
				const distToPlanet = tmp.length();
				tmp.normalize();
				raycaster.set(camera.position, tmp);
				const ch = raycaster.intersectObject(cubeFront, false);
				const occluded = ch.length > 0 && ch[0].distance < distToPlanet - 0.2;
				const lo = approach.active || sp.behind || occluded ? 0 : focused ? 1 : 0.82;
				// 画面端で切れないよう、ラベルは画面内に収める (立体が見切れていても名前は読める)
				const fsN = Number(fontScale);
				const mxL = (lh ? lh.w * fsN : 40) + 10;
				const lx = Math.min(W - mxL, Math.max(mxL, sp.x + dx * off));
				el.style.transform = `translate(-50%,-50%) translate(${lx}px,${sp.y + dy * off}px) scale(${fontScale})`;
				el.style.opacity = String(lo);
				el.style.pointerEvents = approach.active || occluded ? 'none' : 'auto';
				el.classList.toggle('is-focused', focused);
			}

			// レティクルの四隅ブラケット (DOM, crisp)
			if (reticleEl) {
				if (approach.active) {
					reticleEl.style.opacity = '0';
				} else {
					const c = projectPx(fp.position);
					tmp.copy(fp.position).add(new THREE.Vector3(0, 0.34, 0));
					const top = projectPx(tmp);
					const rad = Math.max(26, Math.hypot(c.x - top.x, c.y - top.y) * 1.8);
					reticleEl.style.opacity = '1';
					reticleEl.style.transform = `translate(-50%,-50%) translate(${c.x}px,${c.y}px)`;
					reticleEl.style.setProperty('--r', `${rad}px`);
				}
			}
		};

		// ── ループ ──
		let raf = 0;
		let last = performance.now();
		const loop = (now: number) => {
			raf = requestAnimationFrame(loop);
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;
			if (approach.active) approach.t += dt / 0.85;
			frame(now / 1000, dt);
		};
		// reduced-motion: ループを回さず、状態が変わった時だけ「静止画」を 1 枚描き直す。
		// (以前は初回 1 枚きりで、縦長の傾き・focus 変更・リサイズが画面に反映されなかった)
		let stillRaf = 0;
		const still = () => {
			if (!prefersReduced || stillRaf) return;
			stillRaf = requestAnimationFrame(() => {
				stillRaf = 0;
				snapAll = true;
				frame(0, 0);
			});
		};
		if (prefersReduced) {
			master = snap(0);
			still();
		} else {
			raf = requestAnimationFrame(loop);
		}

		// ── 入力 ──
		const onMove = (e: PointerEvent) => {
			const r = host.getBoundingClientRect();
			// 視差 (カーソル追従) は reduced-motion では使わない
			if (!prefersReduced) {
				mx = ((e.clientX - r.left) / r.width) * 2 - 1;
				my = ((e.clientY - r.top) / r.height) * 2 - 1;
			}
			if (dragging) {
				if (Math.abs(e.clientX - dragStartX) > 6 || Math.abs(e.clientY - dragStartY) > 6)
					moved = true;
				// 縦長 (スマホ) では縦スワイプで惑星を回す。横長では横ドラッグ。
				const portrait = W < H;
				const delta = portrait
					? (e.clientY - dragStartY) / r.height
					: (e.clientX - dragStartX) / r.width;
				// 速度 = 変位の時間微分。指の勢いを平滑化して保持する。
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
			if (e.target !== host && e.target !== canvas) return;
			dragging = true;
			moved = false;
			dragStartX = e.clientX;
			dragStartY = e.clientY;
			dragBase = master;
			// フリック判定の初期化
			dragVel = 0;
			lastDelta = 0;
			lastMoveT = performance.now();
			dragStartFocus = focusIndex;
		};
		const onUp = (e: PointerEvent) => {
			if (!dragging) return;
			dragging = false;
			if (!moved) {
				// クリック — レイキャストで惑星に当てる (奥のオブジェクトも遷移)
				const r = host.getBoundingClientRect();
				ndc.set(
					((e.clientX - r.left) / r.width) * 2 - 1,
					-(((e.clientY - r.top) / r.height) * 2 - 1)
				);
				raycaster.setFromCamera(ndc, camera);
				const hits = raycaster.intersectObjects(hitMeshes, false);
				if (hits.length) selectHandler(hitMeshes.indexOf(hits[0].object as THREE.Mesh));
				dragOffset = 0;
				return;
			}
			// ドラッグ終了 → 慣性 (離した瞬間の速度) を少し先へ投影してスナップ先を決める。
			// 遅い指 = ほぼ現在位置 → 最寄り (= 元の惑星に戻る)。
			// 速い指 = 大きく投影 → 隣へ「くるっと」送られる。
			const PROJECT = 0.18; // 投影する慣性の秒数
			const projOffset = dragOffset + -2.4 * dragVel * PROJECT;
			const eff = dragBase + projOffset;
			let best = 0,
				bestD = Infinity;
			for (let i = 0; i < items.length; i++) {
				const d = Math.abs(norm(snap(i) - eff));
				if (d < bestD) {
					bestD = d;
					best = i;
				}
			}
			// 1 ジェスチャ = 最大 1 惑星 (ホイール/矢印と挙動を統一)。開始時の惑星から ±1 に丸める。
			const n = items.length;
			let step = (((best - dragStartFocus) % n) + n) % n;
			if (step > n / 2) step -= n; // 最短の符号付きステップ
			if (step > 1) step = 1;
			else if (step < -1) step = -1;
			dragOffset = 0;
			dragVel = 0;
			setFocus(dragStartFocus + step);
		};
		const onWheel = (e: WheelEvent) => {
			if (approach.active) return;
			e.preventDefault();
			const now = performance.now();
			if (now < wheelLock) return; // クールダウン中は無視
			wheelAcc += e.deltaY + e.deltaX;
			if (Math.abs(wheelAcc) > 220) {
				setFocus(focusIndex + (wheelAcc > 0 ? 1 : -1));
				wheelAcc = 0;
				wheelLock = now + 380; // 1 ジェスチャ = 1 ステップ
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

		host.addEventListener('pointermove', onMove, { passive: true });
		host.addEventListener('pointerdown', onDown, { passive: true });
		window.addEventListener('pointerup', onUp, { passive: true });
		host.addEventListener('wheel', onWheel, { passive: false });
		host.addEventListener('keydown', onKey);
		const onResize = () => {
			resize();
			measureLabels();
			still();
		};
		window.addEventListener('resize', onResize);

		api = {
			leave: () => {
				approach.active = false;
				approach.t = 0;
				if (!prefersReduced && !raf) raf = requestAnimationFrame(loop);
				still();
			},
			focusTo: (id: string) => {
				const i = items.findIndex((it) => it.id === id);
				if (i >= 0) {
					master = snap(i);
					setFocus(i, false);
				}
			}
		};

		// どの惑星でも (奥でも) クリックすればそこへ着陸する
		selectHandler = (i: number) => {
			if (approach.active) return;
			setFocus(i, false);
			approach.active = true;
			approach.t = 0;
			approach.target.copy(planetMeshes[i].position);
			still();
			dispatch('select', items[i].id);
		};
		focusBtnHandler = (i: number) => {
			if (!approach.active && i !== focusIndex) setFocus(i);
		};

		return () => {
			cancelAnimationFrame(raf);
			cancelAnimationFrame(stillRaf);
			host.removeEventListener('pointermove', onMove);
			host.removeEventListener('pointerdown', onDown);
			window.removeEventListener('pointerup', onUp);
			host.removeEventListener('wheel', onWheel);
			host.removeEventListener('keydown', onKey);
			window.removeEventListener('resize', onResize);
			scene.traverse((o) => {
				const mesh = o as THREE.Mesh;
				if (mesh.geometry) mesh.geometry.dispose();
				const mat = mesh.material as THREE.Material | THREE.Material[];
				if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
				else if (mat) mat.dispose();
			});
			logoTex.dispose();
			glowTex.dispose();
			renderer.dispose();
		};
	});

	// 「!?」ロゴをキャンバステクスチャに描く (box フレーム + ! + ?)。
	// 透明地に光る線 — 加算合成で箱の表面に「刻まれた光」として乗る。
	function makeLogoTexture(): THREE.CanvasTexture {
		const S = 512;
		const c = document.createElement('canvas');
		c.width = c.height = S;
		const x = c.getContext('2d')!;
		const BOX = 'm240,240H0V0h240v240Zm-226.46-13.54h212.92V13.54H13.54v212.92Z';
		const EXCL =
			'm85.61,92.07l-6.37,54.13h-11.72l-6.53-54.13v-29.43h24.63v29.43Zm-.63,63.42v22.74h-23.45v-22.74h23.45Z';
		const QUES =
			'm158.16,135.43c-.63,1.99-.97,5.08-1.02,9.28h-21.25c.31-8.86,1.16-14.99,2.52-18.37,1.36-3.39,4.88-7.28,10.54-11.69l5.74-4.49c1.89-1.41,3.41-2.96,4.56-4.64,2.1-2.89,3.14-6.06,3.14-9.52,0-3.98-1.16-7.62-3.5-10.89s-6.6-4.92-12.79-4.92-10.4,2.02-12.94,6.06-3.82,8.23-3.82,12.59h-22.74c.63-14.95,5.85-25.54,15.66-31.79,6.19-3.99,13.79-5.98,22.82-5.98,11.86,0,21.7,2.83,29.55,8.5,7.84,5.67,11.76,14.06,11.76,25.18,0,6.82-1.71,12.56-5.11,17.23-1.99,2.83-5.82,6.45-11.49,10.86l-5.59,4.33c-3.04,2.36-5.06,5.12-6.06,8.27Zm.63,42.8h-23.45v-22.74h23.45v22.74Z';
		const margin = 64;
		const scale = (S - margin * 2) / 240;
		x.translate(margin, margin);
		x.scale(scale, scale);
		const draw = () => {
			x.fill(new Path2D(BOX), 'evenodd');
			x.fill(new Path2D(EXCL));
			x.fill(new Path2D(QUES));
		};
		// 1 回目: にじみ (光暈)、2 回目: 芯の線
		x.fillStyle = 'rgba(255,255,255,0.55)';
		x.shadowColor = 'rgba(170,200,255,0.9)';
		x.shadowBlur = 18;
		draw();
		x.shadowBlur = 0;
		x.fillStyle = '#ffffff';
		draw();
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		return tex;
	}

	// 放射グラデーション 1 枚 — 光暈スプライト共通 (白。色はマテリアル側で乗せる)
	function makeGlowTexture(): THREE.CanvasTexture {
		const S = 256;
		const c = document.createElement('canvas');
		c.width = c.height = S;
		const x = c.getContext('2d')!;
		const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
		g.addColorStop(0, 'rgba(255,255,255,1)');
		g.addColorStop(0.18, 'rgba(255,255,255,0.55)');
		g.addColorStop(0.45, 'rgba(255,255,255,0.14)');
		g.addColorStop(1, 'rgba(255,255,255,0)');
		x.fillStyle = g;
		x.fillRect(0, 0, S, S);
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		return tex;
	}

	let selectHandler: (i: number) => void = () => {};
	let focusBtnHandler: (i: number) => void = () => {};
</script>

<div
	bind:this={host}
	class="absolute inset-0 touch-none outline-none"
	tabindex="-1"
	role="application"
	aria-label="bitboxx の空間ナビゲーション"
>
	<canvas bind:this={canvas} class="absolute inset-0" aria-hidden="true"></canvas>

	<!-- focus 惑星の照準ブラケット -->
	<div bind:this={reticleEl} class="reticle absolute left-0 top-0 z-10" aria-hidden="true">
		<span class="rb tl"></span>
		<span class="rb tr"></span>
		<span class="rb bl"></span>
		<span class="rb br"></span>
	</div>

	<!-- 惑星ラベル (実 DOM ボタン) — どれも読みやすく同色。クリックで着陸。 -->
	{#each items as it, i (it.id)}
		<button
			bind:this={labelEls[i]}
			class="planet-label absolute left-0 top-0 z-10 select-none text-center"
			on:click={() => selectHandler(i)}
			on:focus={() => focusBtnHandler(i)}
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
</div>

<style>
	/* 浮遊文字 — 和文は明朝の細字、欧文は小さく字間を開けた青灰。
	   縁取りはやめ、夜の色の柔らかい影で光る立体の上でも読めるようにする。 */
	.planet-label {
		color: #e9edf7;
		text-shadow:
			0 0 2px rgba(4, 6, 14, 0.9),
			0 0 14px rgba(4, 6, 14, 0.85);
		transition: opacity 0.25s ease;
	}
	.planet-label .label-en {
		color: rgba(170, 192, 240, 0.72);
	}
	.planet-label .label-ja {
		font-weight: 300;
	}
	.planet-label:global(.is-focused) .label-ja {
		font-weight: 400;
		color: #ffffff;
	}
	.planet-label:focus-visible {
		outline: 1px solid rgba(255, 38, 48, 0.6);
		outline-offset: 6px;
		border-radius: 2px;
	}

	/* 照準ブラケット */
	.reticle {
		width: 0;
		height: 0;
		pointer-events: none;
		transition: opacity 0.2s ease;
	}
	.reticle .rb {
		position: absolute;
		width: 10px;
		height: 10px;
		border: 0 solid rgba(255, 38, 48, 0.85);
	}
	.reticle .tl {
		left: calc(-1 * var(--r, 30px));
		top: calc(-1 * var(--r, 30px));
		border-left-width: 1.4px;
		border-top-width: 1.4px;
	}
	.reticle .tr {
		left: calc(var(--r, 30px) - 10px);
		top: calc(-1 * var(--r, 30px));
		border-right-width: 1.4px;
		border-top-width: 1.4px;
	}
	.reticle .bl {
		left: calc(-1 * var(--r, 30px));
		top: calc(var(--r, 30px) - 10px);
		border-left-width: 1.4px;
		border-bottom-width: 1.4px;
	}
	.reticle .br {
		left: calc(var(--r, 30px) - 10px);
		top: calc(var(--r, 30px) - 10px);
		border-right-width: 1.4px;
		border-bottom-width: 1.4px;
	}
</style>
