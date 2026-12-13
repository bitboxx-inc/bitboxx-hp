/** @type {import('tailwindcss').Config} */
export default {
	content: ['./src/**/*.{html,js,svelte,ts}'],
	theme: {
		extend: {
			colors: {
				// ブランドカラー (docs/brand-colors.md)。地は白、柔らかい面は #F6F6F4。
				cream: {
					50: '#FFFFFF',
					100: '#F6F6F4'
				},
				// 主はインク。透明度付きで使うので CSS 変数 (RGB) 経由。
				ink: {
					DEFAULT: 'rgb(var(--ink-rgb) / <alpha-value>)',
					700: '#2A272F',
					500: '#4B4752'
				},
				// ink の上に乗る面の色 (塗りボタンの文字など)。ink と対で反転する。
				paper: 'rgb(var(--paper-rgb) / <alpha-value>)',
				// 差し色は sakura #FF2630 のみ (FF + 26 + 30 — 役員誕生日由来)。差し替え不可。
				// 面を塗らない。リンクのホバー・強調・立体の発光・見出しの一点にだけ使う。
				sakura: {
					DEFAULT: '#FF2630'
				}
			},
			fontFamily: {
				sans: [
					'"Space Grotesk"',
					'-apple-system',
					'BlinkMacSystemFont',
					'"Helvetica Neue"',
					'"Noto Sans JP"',
					'"Hiragino Kaku Gothic ProN"',
					'system-ui',
					'sans-serif'
				],
				display: [
					'"Fraunces"',
					'ui-serif',
					'Georgia',
					'"Hiragino Mincho ProN"',
					'"Noto Serif JP"',
					'serif'
				],
				mincho: ['"Noto Serif JP"', '"Hiragino Mincho ProN"', 'ui-serif', 'serif'],
				mono: ['"JetBrains Mono"', 'ui-monospace', 'Menlo', 'monospace']
			},
			letterSpacing: {
				hyper: '-0.04em'
			}
		}
	},
	plugins: []
};
