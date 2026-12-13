/**
 * 完成の瞬間のグリッチ (BH06)。
 *
 * 惑星が正面に着いた瞬間の数百ミリ秒だけ、その惑星のまわりの小さな正方形を
 * フレームバッファから写し取り (copyFramebufferToTexture)、横の帯ごとにずらして描き直す。
 * - 後処理のパス (シーンの描き直し) は使わない。増えるのは「小さな領域の写し 1 回 + 板 1 枚」だけで、
 *   それもグリッチの窓の間だけ。窓の外では何もしない。
 * - 色はインクと sakura だけ。RGB の色ずれは使わない。ずれるのは帯の横位置と、帯の中の走査線
 *   (インクの細線) だけ。sakura は「描画ヘッド」の 1 本の線として上から下へ一度だけ走る。
 * - 正方形の縁へ向かって効きを 0 に落とすので、継ぎ目は見えない。
 */
import * as THREE from 'three';

const SIZE = 512; // 写し取る正方形 (デバイス px)

export function createGlitch(renderer: THREE.WebGLRenderer) {
	const tex = new THREE.FramebufferTexture(SIZE, SIZE);
	const uniforms = {
		uTex: { value: tex },
		uRect: { value: new THREE.Vector3(0, 0, SIZE) }, // x0, y0 (左下原点), 一辺
		uRes: { value: new THREE.Vector2(1, 1) },
		uG: { value: 0 }, // 進み 0..1
		uSeed: { value: 0 },
		uDpr: { value: 1 },
		uC: { value: new THREE.Vector3(SIZE / 2, SIZE / 2, SIZE / 4) } // 惑星の中心 (正方形内の px) と半径
	};
	const mat = new THREE.ShaderMaterial({
		uniforms,
		vertexShader: /* glsl */ `
			uniform vec3 uRect;
			uniform vec2 uRes;
			varying vec2 vUv;
			void main() {
				vUv = position.xy * 0.5 + 0.5;
				vec2 px = uRect.xy + vUv * uRect.z;
				gl_Position = vec4(px / uRes * 2.0 - 1.0, 0.0, 1.0);
			}`,
		// 写した画素は表示用の値 (sRGB・トーンマップ済み) なので、そのまま書き戻す
		fragmentShader: /* glsl */ `
			uniform sampler2D uTex;
			uniform vec3 uRect;
			uniform float uG;
			uniform float uSeed;
			uniform float uDpr;
			uniform vec3 uC;
			varying vec2 vUv;
			float h(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
			void main() {
				float S = uRect.z;
				vec2 p = vUv * S;
				float band = floor(p.y / (7.0 * uDpr));
				float stepN = floor(uG * 16.0);
				float on = step(0.6, h(vec2(band, stepN + uSeed)));
				float env = pow(1.0 - uG, 1.4);
				// 効くのは惑星の外接範囲だけ (横は半径の 1.3 倍、縦は 1.15 倍)。外へ向かって 0 に落とす
			vec2 q = abs(p - uC.xy) / uC.z;
			float edge = (1.0 - smoothstep(0.9, 1.3, q.x)) * (1.0 - smoothstep(0.85, 1.15, q.y))
				* (1.0 - smoothstep(0.42, 0.49, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5))));
				float shift = (h(vec2(band * 1.7, stepN * 3.1 + uSeed)) - 0.5) * 2.0 * 22.0 * uDpr;
				vec2 uv = vUv + vec2(shift * on * env * edge / S, 0.0);
				vec3 col = (uv.x < 0.0 || uv.x > 1.0) ? vec3(1.0) : texture2D(uTex, uv).rgb;
				// 走査線の乱れ: ずれた帯の中に、インクの細線を 3 px おきに
				float row = mod(p.y, 3.0 * uDpr);
				col = mix(col, vec3(0.0667, 0.0627, 0.0784), step(row, uDpr) * on * 0.14 * env * edge);
				// 描画ヘッド: sakura の線が 1 本、上から下へ一度だけ走る
				float headY = uC.y + uC.z * 1.15 * (1.0 - 2.0 * uG);
				float head = 1.0 - smoothstep(0.0, 0.9 * uDpr, abs(p.y - headY));
				col = mix(col, vec3(1.0, 0.149, 0.188), head * edge * 0.9);
				gl_FragColor = vec4(col, 1.0);
			}`,
		depthTest: false,
		depthWrite: false,
		toneMapped: false
	});
	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
	quad.frustumCulled = false;
	const scene = new THREE.Scene();
	scene.add(quad);
	const cam = new THREE.Camera();
	const pos = new THREE.Vector2();
	const buf = new THREE.Vector2();

	return {
		/**
		 * 通常の描画のあとに呼ぶ。cx, cy は惑星の中心、r は見かけの半径 (CSS px、左上原点)。
		 * 画面が SIZE より小さいときは何もしない (呼び出し側で既に除外している前提)。
		 */
		draw(cx: number, cy: number, r: number, g: number, seed: number) {
			renderer.getDrawingBufferSize(buf);
			if (buf.x < SIZE || buf.y < SIZE) return;
			const dpr = renderer.getPixelRatio();
			const x0 = Math.round(Math.min(buf.x - SIZE, Math.max(0, cx * dpr - SIZE / 2)));
			const y0 = Math.round(Math.min(buf.y - SIZE, Math.max(0, buf.y - cy * dpr - SIZE / 2)));
			pos.set(x0, y0);
			renderer.copyFramebufferToTexture(tex, pos);
			uniforms.uRect.value.set(x0, y0, SIZE);
			const rd = Math.min(SIZE * 0.42, r * dpr);
			uniforms.uC.value.set(cx * dpr - x0, buf.y - cy * dpr - y0, rd);
			uniforms.uRes.value.copy(buf);
			uniforms.uG.value = g;
			uniforms.uSeed.value = seed;
			uniforms.uDpr.value = dpr;
			const auto = renderer.autoClear;
			renderer.autoClear = false;
			renderer.render(scene, cam);
			renderer.autoClear = auto;
		},
		dispose() {
			tex.dispose();
			mat.dispose();
			quad.geometry.dispose();
		}
	};
}
