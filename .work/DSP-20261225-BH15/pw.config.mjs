// tests/ を起動済みのプレビュー (4199) に当てる。既定の 4173 は別の作業のサーバが使用中のため。
export default {
	testDir: '../../tests',
	testMatch: /(.+\.)?(test|spec)\.[jt]s/,
	outputDir: '/tmp/bh15-pw',
	use: {
		channel: 'chrome', // Playwright 同梱の Chromium が未導入のため
		baseURL: 'http://localhost:4199',
		launchOptions: {
			args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
		}
	}
};
