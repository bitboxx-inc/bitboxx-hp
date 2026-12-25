<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fade } from 'svelte/transition';
	import { cubicIn, expoOut } from 'svelte/easing';
	import { base } from '$app/paths';
	import companyInfo from '$lib/data/company_info.json';
	import orreryData from '$lib/data/orrery.json';
	import PrivacyPolicy from '$lib/domains/PrivacyPolicy.svelte';
	import Orrery, { SOLID_NAME, type OrreryItem } from '$lib/components/Orrery.svelte';
	import PanelHead from '$lib/components/PanelHead.svelte';
	import { SITE_URL, SITE_NAME, SITE_ALT_NAMES, CONTACT_EMAIL, abs } from '$lib/site';
	import { newsIndex } from '$lib/news/loader';

	// ── 検索/回答エンジン向けメタ ──
	// タイトルは社名のみ。説明文と構造化データで事業内容・キーワードを補う。
	const PAGE_TITLE = SITE_NAME;
	const PAGE_DESCRIPTION =
		'株式会社bitboxx（ビットボックス）は、東京・日本橋のプロダクト／システム開発会社です。Excellent / Kawaii / Unique の三つのものさしで、企画・設計から開発・運用・保守・技術顧問までを一貫して手がけます。';

	// 軌道の構造は JSON で定義 (src/lib/data/orrery.json)。
	// 動作はノードごとに content / href / children のいずれかで判定する。
	type OrreryNode = {
		id: string;
		label: string;
		en: string;
		solid: string;
		content?: string; // コンテンツウィンドウを開く節 ID
		href?: string; // アンカー (#...) / 外部リンクへ遷移
		children?: OrreryNode[]; // 衛星 (将来のネスト)
	};
	const nodes = orreryData.nodes as OrreryNode[];

	// ノード → 惑星。軌道 (楕円・周期) は並び順に src/lib/orrery/kepler.ts の ORBITS が決める。
	const planets: OrreryItem[] = nodes.map((n) => ({
		id: n.id,
		label: n.label,
		en: n.en,
		solid: n.solid
	}));
	type ViewId = string;

	const services = [
		{
			num: '01',
			title: 'プロダクト開発',
			deliverable:
				'要件の整理から設計・実装・リリースまで、一貫して引き受けます。Web・モバイルアプリ、サーバー、クラウド基盤に加え、決済・課金や生成AIの組み込みまで対応します。',
			value: 'アイデアを、事業として動くプロダクトに変える。'
		},
		{
			num: '02',
			title: '運用・保守・改善',
			deliverable:
				'日々の運用と監視、障害対応、性能改善、機能追加まで。開発と同じチームが続けて担うので、引き継ぎで文脈が抜け落ちることがありません。',
			value: '作ったものを、毎日少しずつ良くしていく。'
		},
		{
			num: '03',
			title: 'UI／UX 設計',
			deliverable:
				'情報設計から画面設計、デザインシステムの構築、ブランドを形にしたビジュアルまで。使う人が迷わないことを、いちばんの基準にします。',
			value: '使う人に届く形と、伝わる体験。'
		},
		{
			num: '04',
			title: '技術顧問・アドバイザリー',
			deliverable:
				'技術戦略の立案、開発体制のレビュー、採用と育成の支援、中長期のロードマップや投資判断まで。経営と現場の両方の言葉で並走します。',
			value: '経営判断の場に、技術の目を入れる。'
		},
		{
			num: '05',
			title: 'アウトドア × デジタル',
			deliverable:
				'自分たちで手がけるアウトドア事業と、その体験を支える技術。フィールドの運営から、道具や予約、記録をつなぐプロダクトまで。事業者だからこそ分かる課題を、ものづくりに還元します。',
			value: '自然のなかで過ごす時間を、技術でもう一歩おもしろくする。'
		}
	];

	const stances = [
		{
			num: '01',
			headline: '「何をつくるか」から、並走する。',
			contrast: '多くの開発会社は仕様の通りにつくる。私たちは、仕様が固まる前から関わる。'
		},
		{
			num: '02',
			headline: '作って終わり、ではない。',
			contrast: '別会社へ引き継ぐとき、よく落ちる文脈がある。私たちは、その引き継ぎ自体が起きない。'
		},
		{
			num: '03',
			headline: 'つくらない、という選択も持つ。',
			contrast: '何でも引き受ける会社は多い。私たちは、価値が出るものだけを残す。'
		}
	];

	const works = [
		{
			num: 'Case 01',
			meta: '美容系事業会社 ／ アーキテクト伴走 ／ 継続支援',
			body: 'ホームページ制作、事業用システム開発、事業方針の相談を一体で。システム選定から進め方の整理、コスト管理、投資判断まで、技術と経営の両面で並走しています。'
		},
		{
			num: 'Case 02',
			meta: '不動産会社 ／ 運用保守 ／ 継続＋スポット',
			body: 'ホームページの更新、軽微な改善、社内アカウント管理を継続で。必要なときには、社内ツールの整備などにスポットで対応します。'
		}
	];

	const companyFacts: Array<[string, string]> = [
		['会社名', companyInfo.name],
		['所在地', `〒${companyInfo.postcode}  ${companyInfo.address}`],
		['代表者', companyInfo.representative],
		[
			'設立',
			`${companyInfo.established.substring(0, 4)}年${companyInfo.established.substring(5, 7)}月${companyInfo.established.substring(8, 10)}日`
		],
		['事業内容', companyInfo.business]
	];

	const titles: Record<string, { en: string; ja: string }> = Object.fromEntries(
		nodes.map((n) => [n.id, { en: n.en, ja: n.label }])
	);

	// ── 構造化データ (JSON-LD) ──
	// 回答エンジン (AI 検索) が「何をする会社か」を抽出できるよう、Organization に
	// 別名・スローガン・事業カタログ (services から生成) まで載せる。WebSite は
	// Google が正しいサイト名を表示するための宣言。
	const orgId = `${SITE_URL}#organization`;
	const websiteId = `${SITE_URL}#website`;

	const organizationLd = {
		'@type': 'Organization',
		'@id': orgId,
		name: SITE_NAME,
		alternateName: SITE_ALT_NAMES,
		url: SITE_URL,
		logo: { '@type': 'ImageObject', url: abs('black.svg') },
		image: abs('og.png'),
		description: PAGE_DESCRIPTION,
		slogan: 'Excellent. Kawaii. Unique.',
		email: CONTACT_EMAIL,
		foundingDate: companyInfo.established,
		founder: { '@type': 'Person', name: companyInfo.representative.replace(/^代表取締役\s*/, '') },
		areaServed: 'JP',
		knowsAbout: ['プロダクト開発', 'システム開発', 'UI/UX設計', '運用保守', '技術顧問'],
		address: {
			'@type': 'PostalAddress',
			postalCode: companyInfo.postcode,
			addressRegion: '東京都',
			addressLocality: '中央区',
			streetAddress: '日本橋箱崎町16-11 ルミネ日本橋601',
			addressCountry: 'JP'
		},
		contactPoint: {
			'@type': 'ContactPoint',
			email: CONTACT_EMAIL,
			contactType: 'sales',
			areaServed: 'JP',
			availableLanguage: ['ja']
		},
		hasOfferCatalog: {
			'@type': 'OfferCatalog',
			name: '事業内容',
			itemListElement: services.map((s) => ({
				'@type': 'Offer',
				itemOffered: { '@type': 'Service', name: s.title, description: s.deliverable }
			}))
		}
	};

	const websiteLd = {
		'@type': 'WebSite',
		'@id': websiteId,
		url: SITE_URL,
		name: SITE_NAME,
		alternateName: SITE_ALT_NAMES,
		inLanguage: 'ja',
		publisher: { '@id': orgId }
	};

	const jsonLd = { '@context': 'https://schema.org', '@graph': [organizationLd, websiteLd] };
	const jsonLdTag =
		'<scr' + 'ipt type="application/ld+json">' + JSON.stringify(jsonLd) + '</scr' + 'ipt>';

	// ── アプリ状態 ──
	let mounted = false; // ハイドレーション後に orrery モードへ
	let showIntro = true; // 初回描画のチラつきを覆う幕 (mounted で消える)
	let view: ViewId | null = null;
	let orrery: Orrery;
	let noticeEl: HTMLElement; // 休業のお知らせ。惑星のラベルがこの下に入らないよう Orrery に渡す

	// お知らせ (NEWS)。惑星ではないので view として別扱いする。
	const latestNews = newsIndex[0] ?? null;
	let beaconIsNew = false; // 直近30日以内の新着があれば HUD ビーコンの赤点を灯す
	const isViewId = (h: string) => planets.some((p) => p.id === h) || h === 'news';
	function daysSince(sortKey: string): number {
		const [y, m, d] = sortKey.split('.').map(Number);
		if (!y || !m || !d) return Infinity;
		return (Date.now() - new Date(y, m - 1, d).getTime()) / 86400000;
	}

	// ── 詳細の窓: 表題欄と開閉 (BH08) ──
	// 表題欄: 何番目の軌道の、どの立体の図面か (オアリーの読み出し ORBIT 0n/05 と同じ数え方)
	function sheetOf(id: string): { sheet: string; solid: string | null } {
		const i = planets.findIndex((p) => p.id === id);
		if (i < 0) return { sheet: id.toUpperCase(), solid: null };
		const pad = (n: number) => String(n).padStart(2, '0');
		return {
			sheet: `${pad(i + 1)}/${pad(planets.length)}`,
			solid: SOLID_NAME[planets[i].solid] ?? null
		};
	}
	// 窓が広がり始める点 (押した惑星のレティクル)。ハッシュで直接開いたときは画面の中央
	let openFrom: { x: number; y: number; r: number } | null = null;
	// マウント直後に「文書の全節 → 窓 1 枚」へ切り替わるときは遷移させない
	let animatePanels = false;
	let reducedMotion = false;

	// 窓: 紙は不透明度を早く上げきり (背後の宇宙と文字が混ざらない)、レティクルの点から広がる。
	// transform と opacity だけ。本文は CSS で少し遅れて出る (.panel-inner)
	function sheetIn(node: HTMLElement) {
		if (!animatePanels) return { duration: 0 };
		if (reducedMotion) return { duration: 150, css: (t: number) => `opacity:${t}` };
		const ox = openFrom ? openFrom.x - node.offsetLeft : node.offsetWidth / 2;
		const oy = openFrom ? openFrom.y - node.offsetTop : node.offsetHeight / 2;
		return {
			delay: 90,
			duration: 420,
			easing: expoOut,
			css: (t: number) =>
				`transform-origin:${ox.toFixed(0)}px ${oy.toFixed(0)}px;transform:scale(${(0.9 + 0.1 * t).toFixed(4)});opacity:${Math.min(1, t * 2.6).toFixed(3)}`
		};
	}
	// 閉じる: 本文ごと紙が薄れながら、もとの点へ少し縮む (開くの逆)
	function sheetOut(node: HTMLElement) {
		if (!animatePanels) return { duration: 0 };
		if (reducedMotion) return { duration: 120, css: (t: number) => `opacity:${t}` };
		// 先に文字を退かせ (CSS)、紙は不透明のまま。紙が薄れるのは後半だけ (背後の宇宙と文字が混ざらない)
		node.classList.add('is-closing');
		const ox = openFrom ? openFrom.x - node.offsetLeft : node.offsetWidth / 2;
		const oy = openFrom ? openFrom.y - node.offsetTop : node.offsetHeight / 2;
		return {
			duration: 260,
			easing: cubicIn,
			css: (t: number) =>
				`transform-origin:${ox.toFixed(0)}px ${oy.toFixed(0)}px;transform:scale(${(0.94 + 0.06 * t).toFixed(4)});opacity:${Math.min(1, t * 2.2).toFixed(3)}`
		};
	}

	// 窓の四隅の印 (製図のトンボ)。レティクルの四隅から窓の四隅へ広がり、開いている間は窓の外角に残る。
	// 4 つの角を translate だけで動かす (線幅は変わらない)
	const MK = 12; // 印の腕の長さ (px)
	const MK_GAP = 7; // 窓の角からの離れ
	type Box = { l: number; t: number; r: number; b: number };
	function sheetBox(): Box | null {
		const el = document.querySelector<HTMLElement>('.content-root.as-panel .doc-section');
		if (!el) return null;
		const l = el.offsetLeft - MK_GAP,
			t = el.offsetTop - MK_GAP;
		return { l, t, r: l + el.offsetWidth + MK_GAP * 2, b: t + el.offsetHeight + MK_GAP * 2 };
	}
	function reticleBox(): Box | null {
		if (!openFrom) return null;
		const { x, y, r } = openFrom;
		return { l: x - r, t: y - r, r: x + r, b: y + r };
	}
	function placeMarks(node: HTMLElement, a: Box, b: Box, k: number) {
		const L = (u: number, v: number) => u + (v - u) * k;
		const l = L(a.l, b.l),
			t = L(a.t, b.t),
			r = L(a.r, b.r),
			bt = L(a.b, b.b);
		const pts = [
			[l, t],
			[r - MK, t],
			[l, bt - MK],
			[r - MK, bt - MK]
		];
		node.querySelectorAll<HTMLElement>('.mk').forEach((m, i) => {
			m.style.transform = `translate(${pts[i][0].toFixed(1)}px,${pts[i][1].toFixed(1)}px)`;
		});
	}
	function marksIn(node: HTMLElement) {
		let to: Box | null = null;
		let from: Box | null = null;
		const anim = animatePanels && !reducedMotion;
		return {
			duration: anim ? 440 : 0,
			easing: expoOut,
			tick: (k: number) => {
				to ??= sheetBox();
				from ??= reticleBox() ?? to;
				if (to && from) placeMarks(node, from, to, anim ? k : 1);
			},
			css: (k: number) => `opacity:${anim ? Math.min(1, k * 4).toFixed(3) : 1}`
		};
	}
	function marksOut(node: HTMLElement) {
		const from = reticleBox();
		const to = sheetBox();
		const anim = animatePanels && !reducedMotion && !!from && !!to;
		return {
			duration: anim ? 320 : 0,
			easing: cubicIn,
			tick: (k: number) => {
				if (anim) placeMarks(node, from!, to!, k);
			},
			css: (k: number) => `opacity:${Math.min(1, k * 1.6).toFixed(3)}`
		};
	}
	// 開いている間は窓の角に合わせ続ける (画面の大きさが変わったとき)
	function marksFollow(node: HTMLElement) {
		const onResize = () => {
			const b = sheetBox();
			if (b) placeMarks(node, b, b, 1);
		};
		window.addEventListener('resize', onResize);
		return { destroy: () => window.removeEventListener('resize', onResize) };
	}

	onMount(() => {
		mounted = true;
		reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		tick().then(() => (animatePanels = true));
		// 幕のフェード完了後に DOM から除去
		const introTimer = setTimeout(() => (showIntro = false), 650);
		beaconIsNew = !!latestNews && daysSince(latestNews.sortKey) <= 30;
		const fromHash = (location.hash || '').replace('#', '') as ViewId;
		if (planets.some((p) => p.id === fromHash)) {
			view = fromHash;
			orrery?.focusTo(fromHash);
		} else if (fromHash === 'news') {
			view = 'news';
		}
		const onPop = () => {
			const h = (location.hash || '').replace('#', '') as ViewId;
			openFrom = null;
			if (isViewId(h)) enter(h, false);
			else back(false);
		};
		window.addEventListener('popstate', onPop);
		return () => {
			clearTimeout(introTimer);
			window.removeEventListener('popstate', onPop);
			document.body.style.overflow = ''; // 離脱時はスクロールロックを解除 (規約ページ等)
		};
	});

	// アプリモードではページは固定。ウィンドウ内だけがスクロールする。
	$: if (typeof document !== 'undefined' && mounted) {
		document.body.style.overflow = 'hidden';
	}

	function onSelect(e: CustomEvent<string>) {
		const node = nodes.find((n) => n.id === e.detail);
		if (!node) return;
		// 将来: children を持つノードは、ここで衛星のサブ軌道へドリルダウンする。
		if (node.children && node.children.length) {
			// TODO: 衛星ナビゲーション (ネスト)。今は最初の子へフォールバックしない。
			orrery?.leave();
			return;
		}
		if (node.href) {
			if (node.href.startsWith('#')) location.hash = node.href;
			else window.open(node.href, '_blank', 'noopener');
			orrery?.leave();
			return;
		}
		openFrom = orrery?.reticle() ?? null;
		enter(node.content ?? node.id, true);
	}

	async function enter(id: ViewId, push: boolean) {
		view = id;
		await tick();
		panelScroller?.scrollTo(0, 0);
		if (push) history.pushState({ view: id }, '', `#${id}`);
	}

	function back(push = true) {
		view = null;
		orrery?.leave();
		if (push && location.hash) history.pushState({}, '', location.pathname);
	}

	let panelScroller: HTMLElement;

	// ── お問い合わせフォーム / プライバシーモーダル ──
	let yourname = '';
	let company = '';
	let email = '';
	let text = '';
	let pr = false;
	let showPrivacyModal = false;
	let privacyDialogEl: HTMLDivElement | null = null;
	let privacyCloseBtnEl: HTMLButtonElement | null = null;
	let privacyTriggerEl: HTMLElement | null = null;

	async function openPrivacyModal(event: MouseEvent) {
		event.preventDefault();
		privacyTriggerEl = event.currentTarget as HTMLElement;
		showPrivacyModal = true;
		await tick();
		privacyCloseBtnEl?.focus();
	}
	function closePrivacyModal() {
		showPrivacyModal = false;
		privacyTriggerEl?.focus();
	}

	function onKeydown(e: KeyboardEvent) {
		if (showPrivacyModal) {
			if (e.key === 'Escape') {
				e.preventDefault();
				closePrivacyModal();
			}
			return;
		}
		if (e.key === 'Escape' && view) {
			e.preventDefault();
			back();
		}
	}

	function send() {
		if (isDisabled(pr, yourname, email, text)) return;
		const companyLine = company ? `\n会社名: ${company}` : '';
		const mailto = `mailto:contact@bitboxx.co.jp?subject=ホームページからのお問い合わせ&body=${encodeURIComponent(
			`問い合わせ内容:\n${text}\n\n---\n氏名: ${yourname}${companyLine}\nメールアドレス: ${email}\n---`
		)}`;
		window.location.href = mailto;
	}
	function isDisabled(pr: boolean, yourname: string, email: string, text: string) {
		return !pr || yourname === '' || email === '' || text === '';
	}
</script>

<svelte:head>
	<title>{PAGE_TITLE}</title>
	<meta name="description" content={PAGE_DESCRIPTION} />
	<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />
	<meta name="author" content={SITE_NAME} />
	<link rel="canonical" href={SITE_URL} />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={SITE_NAME} />
	<meta property="og:title" content={PAGE_TITLE} />
	<meta property="og:description" content={PAGE_DESCRIPTION} />
	<meta property="og:url" content={SITE_URL} />
	<meta property="og:image" content={abs('og.png')} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="株式会社bitboxx — Excellent. Kawaii. Unique." />
	<meta property="og:locale" content="ja_JP" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={PAGE_TITLE} />
	<meta name="twitter:description" content={PAGE_DESCRIPTION} />
	<meta name="twitter:image" content={abs('og.png')} />
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html jsonLdTag}
</svelte:head>

<svelte:window on:keydown={onKeydown} />

<main class="relative" class:is-app={mounted}>
	<!-- ページ見出し (SEO / スクリーンリーダー) — 視覚は空間表現が担う -->
	<h1 class="sr-only">
		株式会社bitboxx — Excellent / Kawaii / Unique. 東京・日本橋のエンジニアリング会社
	</h1>

	<!-- 年末年始休業のお知らせ (BH15)。文書版では先頭の節、アプリでは HUD 上部の枠として出る。
	     掲載を終えるときは、この aside・noticeEl (Orrery の avoidTop)・.holiday-notice の CSS を外す。 -->
	<aside class="holiday-notice font-mincho" aria-labelledby="holiday-title" bind:this={noticeEl}>
		<h2 id="holiday-title">年末年始休業のお知らせ</h2>
		<p>
			誠に勝手ながら、12月29日（火）から1月4日（月）まで年末年始休業とさせていただきます。休業期間中のお問い合わせにつきましては、1月5日（火）以降に順次対応いたします。
		</p>
	</aside>

	<!-- ── 宇宙 (オアリー) — ハイドレーション後のみ ── -->
	{#if mounted}
		<div class="orrery-stage fixed inset-0 z-0" class:dimmed={view} style="background:#ffffff">
			<Orrery
				bind:this={orrery}
				items={planets}
				paused={!!view}
				avoidTop={noticeEl}
				on:select={onSelect}
			/>
			<!-- 四隅だけ柔らかい面 (#F6F6F4) に寄せる。中央の白を広く残し、立体の白い面と地を分ける -->
			<div
				class="stage-vignette pointer-events-none absolute inset-0 z-[5]"
				aria-hidden="true"
			></div>

			<!-- HUD — 必要最低限。意味ある数値 (創業からの経過日数) はここに一度だけ。 -->
			<div class="pointer-events-none absolute inset-0 z-20">
				<!-- 左上: bitboxx ロゴ -->
				<div class="absolute left-5 md:left-9 top-5 md:top-8">
					<img src="{base}/black.svg" alt="bitboxx" class="h-5 md:h-6 w-auto opacity-[0.78]" />
				</div>

				<!-- ロゴ直下: お知らせ「交信ビーコン」— 最新1件を静かに表示。押すと NEWS ウィンドウが開く。
				     中心の「!?」コアが発する交信、という見立て。惑星系(5立体)には手を入れない。 -->
				{#if latestNews}
					<button
						class="news-beacon pointer-events-auto absolute left-5 md:left-9 top-[3.05rem] md:top-[4.05rem] text-left"
						on:click={(e) => {
							const b = e.currentTarget.getBoundingClientRect();
							openFrom = {
								x: b.left + b.width / 2,
								y: b.top + b.height / 2,
								r: Math.max(b.width, b.height) / 2
							};
							enter('news', true);
						}}
						aria-label={`お知らせ: ${latestNews.title}`}
					>
						<span class="beacon-rule" aria-hidden="true"></span>
						<span class="beacon-meta font-techno">
							{#if beaconIsNew}<span class="beacon-dot" aria-hidden="true"></span>{/if}
							NEWS<span class="beacon-sep">·</span><span class="font-mono">{latestNews.date}</span>
						</span>
						<span class="beacon-title font-mincho">{latestNews.title}</span>
					</button>
				{/if}
				<div
					class="font-techno absolute right-5 md:right-9 top-5 md:top-8 text-right text-[6px] md:text-[9px] leading-[2] tracking-[0.22em] md:tracking-[0.3em] text-ink/55"
				>
					EST. 2024.04.25<br />
					© {new Date().getFullYear()} BITBOXX
				</div>
				<!-- 下部: Legal リンク (横並び) -->
				<nav
					class="font-mincho pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-5 md:bottom-7 flex items-center gap-4 md:gap-7 text-[8px] md:text-[11px] text-ink/55"
				>
					<a href="{base}/terms_of_service" class="hover:text-sakura transition-colors">利用規約</a>
					<span class="text-ink/25">/</span>
					<a href="{base}/privacy_policy" class="hover:text-sakura transition-colors"
						>プライバシーポリシー</a
					>
				</nav>
			</div>
		</div>

		<!-- デジタルウィンドウの背面 (宇宙はうっすら透ける) -->
		{#if view}
			<button
				class="tech-backdrop"
				on:click={() => back()}
				aria-label="閉じる"
				transition:fade={{ duration: 260 }}
			></button>
			<div class="sheet-marks" aria-hidden="true" in:marksIn out:marksOut use:marksFollow>
				<span class="mk tl"></span><span class="mk tr"></span><span class="mk bl"></span><span
					class="mk br"
				></span>
			</div>
		{/if}
	{/if}

	<!-- ── コンテンツ ──
       ハイドレーション前 (= プリレンダー HTML / JS 無効) は通常のスクロール文書として全節を表示。
       ハイドレーション後は選ばれた節を、テックなデジタルウィンドウとして開く。 -->
	<div class="content-root" class:as-panel={mounted}>
		{#if !mounted || view === 'about'}
			<section id="about" class="doc-section" bind:this={panelScroller} in:sheetIn out:sheetOut>
				{#if mounted}<PanelHead {...sheetOf('about')} on:back={() => back()} />{/if}
				<div class="panel-inner">
					<h2 class="sec-label" data-en={titles.about.en}>私たちのこと</h2>
					<p
						class="mt-8 md:mt-12 max-w-3xl font-mincho text-[20px] md:text-[28px] leading-[1.9] text-ink tracking-[0.02em]"
					>
						お客様のお手伝いをするとき、私たちが第一に考えるのは、<br class="hidden md:block" />
						<span class="underline-handwritten">お客様が本来の事業に集中できる時間</span
						>を生み出すことです。
					</p>
					<p class="mt-5 md:mt-7 font-mincho text-[14px] md:text-[15px] leading-[2.1] text-ink/65">
						システムやプロダクトをつくること自体は、そのための手段にすぎません。だからこそ、言われたものをそのままつくるのではなく、「本当に必要なものは何か」を一緒に見極めるところから始めます。
					</p>
					<p
						class="mt-12 md:mt-16 max-w-3xl font-mincho text-[18px] md:text-[22px] leading-[1.95] text-ink tracking-[0.02em]"
					>
						そのうえで私たちが引き受けるのは、<br class="hidden md:block" />
						<span class="underline-handwritten">Excellent</span>.（卓越した品質）か、<span
							class="text-sakura font-display italic">Kawaii</span
						><span class="text-sakura">.</span>（愛着のもてる体験）か、<span
							class="font-display italic">Unique</span
						><span class="text-sakura">.</span>（他にはない独自性）か。<br
							class="hidden md:block"
						/>
						関わる仕事に、このいずれかを宿すこと。
					</p>
					<p class="mt-5 font-mincho text-[14px] md:text-[15px] leading-[2.1] text-ink/65">
						私たちが手がけたものには、いつもこの三つのいずれかが息づいています。
					</p>

					<div class="mt-14 md:mt-20">
						{#each stances as s}
							<article
								class="grid md:grid-cols-12 gap-3 md:gap-10 py-9 md:py-12 border-t border-ink/15"
							>
								<p class="md:col-span-2 font-mono text-[11px] tracking-[0.3em] text-ink/50 pt-2">
									{s.num}
								</p>
								<div class="md:col-span-10">
									<h3
										class="font-display italic text-[26px] md:text-[40px] leading-[1.25] tracking-hyper text-ink"
									>
										{s.headline}
									</h3>
									<p
										class="mt-4 md:mt-5 font-mincho text-[13px] md:text-[14px] leading-[2] text-ink/60 border-l-2 border-sakura/60 pl-4 max-w-2xl"
									>
										{s.contrast}
									</p>
								</div>
							</article>
						{/each}
					</div>
				</div>
			</section>
		{/if}

		{#if !mounted || view === 'business'}
			<section id="business" class="doc-section" bind:this={panelScroller} in:sheetIn out:sheetOut>
				{#if mounted}<PanelHead {...sheetOf('business')} on:back={() => back()} />{/if}
				<div class="panel-inner">
					<div class="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
						<h2 class="sec-label" data-en={titles.business.en}>事業内容</h2>
						<p class="font-mincho text-[13px] text-ink/50">
							提供するもの<span class="mx-3 text-ink/30">／</span>そこから生まれる価値
						</p>
					</div>
					<div class="mt-8 md:mt-12">
						{#each services as s}
							<article
								class="relative grid md:grid-cols-12 gap-4 md:gap-10 py-10 md:py-12 border-t border-ink/15"
							>
								<div class="md:col-span-2">
									<p class="font-mono text-[11px] tracking-[0.3em] text-ink/50">{s.num}</p>
								</div>
								<div class="md:col-span-5">
									<h3 class="font-mincho text-lg md:text-xl text-ink">{s.title}</h3>
									<p
										class="mt-3 font-mincho text-[14px] md:text-[15px] leading-[2] text-ink/70 max-w-md"
									>
										{s.deliverable}
									</p>
								</div>
								<div class="md:col-span-5 md:pl-6 md:border-l md:border-ink/15">
									<p class="font-display italic text-[18px] md:text-[22px] leading-[1.55] text-ink">
										{s.value}
									</p>
								</div>
							</article>
						{/each}
					</div>
				</div>
			</section>
		{/if}

		{#if !mounted || view === 'works'}
			<section id="works" class="doc-section" bind:this={panelScroller} in:sheetIn out:sheetOut>
				{#if mounted}<PanelHead {...sheetOf('works')} on:back={() => back()} />{/if}
				<div class="panel-inner">
					<h2 class="sec-label" data-en={titles.works.en}>実績</h2>
					<div class="mt-8 md:mt-12">
						{#each works as w}
							<article
								class="grid md:grid-cols-12 gap-3 md:gap-10 py-9 md:py-12 border-t border-ink/15"
							>
								<p class="md:col-span-3 font-mono text-[11px] tracking-[0.3em] text-ink/50 pt-1">
									{w.num}
								</p>
								<div class="md:col-span-9 max-w-2xl">
									<h3 class="font-mincho text-base md:text-lg text-ink">{w.meta}</h3>
									<p class="mt-4 font-mincho text-[14px] md:text-[15px] leading-[2] text-ink/75">
										{w.body}
									</p>
								</div>
							</article>
						{/each}
					</div>
				</div>
			</section>
		{/if}

		{#if !mounted || view === 'company'}
			<section id="company" class="doc-section" bind:this={panelScroller} in:sheetIn out:sheetOut>
				{#if mounted}<PanelHead {...sheetOf('company')} on:back={() => back()} />{/if}
				<div class="panel-inner">
					<h2 class="sec-label" data-en={titles.company.en}>会社概要</h2>
					<dl class="mt-8 md:mt-12">
						{#each companyFacts as [label, value]}
							<div class="grid grid-cols-12 gap-3 md:gap-10 py-6 md:py-7 border-t border-ink/15">
								<dt class="col-span-12 md:col-span-3 font-mincho text-sm md:text-base text-ink">
									{label}
								</dt>
								<dd
									class="col-span-12 md:col-span-9 font-mincho text-[14px] md:text-[15px] leading-[2] text-ink/85"
								>
									{value}
								</dd>
							</div>
						{/each}
					</dl>
				</div>
			</section>
		{/if}

		{#if newsIndex.length && (!mounted || view === 'news')}
			<section id="news" class="doc-section" bind:this={panelScroller} in:sheetIn out:sheetOut>
				{#if mounted}<PanelHead {...sheetOf('news')} on:back={() => back()} />{/if}
				<div class="panel-inner">
					<h2 class="sec-label" data-en={'NEWS'}>お知らせ</h2>
					<ol class="mt-8 md:mt-12">
						{#each newsIndex as n (n.slug)}
							<li class="grid md:grid-cols-12 gap-2 md:gap-10 py-8 md:py-10 border-t border-ink/15">
								<div class="md:col-span-3 flex items-center gap-3 md:pt-1">
									<time
										class="font-mono text-[12px] tracking-[0.12em] text-ink/55"
										datetime={n.date}>{n.date}</time
									>
									{#if n.category}<span class="news-cat">{n.category}</span>{/if}
								</div>
								<div class="md:col-span-9 max-w-2xl">
									<h3 class="font-mincho text-[16px] md:text-[19px] leading-[1.7] text-ink">
										{n.title}
									</h3>
									{#if n.html}
										<!-- eslint-disable-next-line svelte/no-at-html-tags -->
										<div
											class="news-body mt-3 font-mincho text-[13px] md:text-[14px] leading-[2] text-ink/70"
										>
											{@html n.html}
										</div>
									{/if}
								</div>
							</li>
						{/each}
					</ol>
				</div>
			</section>
		{/if}

		{#if !mounted || view === 'contact'}
			<section id="contact" class="doc-section" bind:this={panelScroller} in:sheetIn out:sheetOut>
				{#if mounted}<PanelHead {...sheetOf('contact')} on:back={() => back()} />{/if}
				<div class="panel-inner">
					<h2 class="sec-label" data-en={titles.contact.en}>お問い合わせ</h2>
					<p
						class="mt-6 md:mt-8 max-w-2xl font-mincho text-[15px] md:text-[17px] leading-[2] text-ink/75"
					>
						ご相談・お見積りなど、お気軽にどうぞ。
					</p>
					<div class="mt-12 md:mt-16 grid md:grid-cols-12 gap-14 md:gap-10">
						<form
							on:submit|preventDefault={send}
							class="md:col-span-7 max-w-2xl space-y-10 md:space-y-12"
						>
							<label class="block">
								<span class="block font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase"
									>Name</span
								>
								<input
									type="text"
									bind:value={yourname}
									class="mt-3 w-full bg-transparent border-0 border-b border-ink/20 focus:border-sakura outline-none py-3 text-base md:text-lg font-mincho text-ink placeholder-ink/30 transition-colors"
									placeholder="山田 太郎"
									autocomplete="name"
								/>
							</label>
							<label class="block">
								<span class="block font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase">
									Company <span class="text-ink/30 ml-1 normal-case">opt.</span>
								</span>
								<input
									type="text"
									bind:value={company}
									class="mt-3 w-full bg-transparent border-0 border-b border-ink/20 focus:border-sakura outline-none py-3 text-base md:text-lg font-mincho text-ink placeholder-ink/30 transition-colors"
									placeholder="Your Company"
									autocomplete="organization"
								/>
							</label>
							<label class="block">
								<span class="block font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase"
									>Email</span
								>
								<input
									type="email"
									bind:value={email}
									class="mt-3 w-full bg-transparent border-0 border-b border-ink/20 focus:border-sakura outline-none py-3 text-base md:text-lg font-mincho text-ink placeholder-ink/30 transition-colors"
									placeholder="you@company.com"
									autocomplete="email"
								/>
							</label>
							<label class="block">
								<span class="block font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase"
									>Message</span
								>
								<textarea
									bind:value={text}
									rows="4"
									class="mt-3 w-full bg-transparent border-0 border-b border-ink/20 focus:border-sakura outline-none py-3 text-base font-mincho text-ink placeholder-ink/30 resize-none transition-colors leading-[1.9]"
									placeholder="ご相談内容をご記入ください"
								></textarea>
							</label>
							<div class="flex flex-col gap-6 pt-2">
								<label class="flex items-center gap-3 text-sm text-ink/75">
									<input type="checkbox" bind:checked={pr} class="w-4 h-4 accent-sakura" />
									<span class="font-mincho">
										<button
											type="button"
											on:click={openPrivacyModal}
											class="underline underline-offset-4 hover:text-sakura"
										>
											プライバシーポリシー
										</button>
										に同意する
									</span>
								</label>
								<button
									type="submit"
									disabled={isDisabled(pr, yourname, email, text)}
									class={`self-start inline-flex items-center gap-3 px-7 py-3.5 rounded-full transition-colors duration-300
                    ${isDisabled(pr, yourname, email, text) ? 'bg-ink/5 text-ink/35 cursor-not-allowed' : 'bg-ink text-paper hover:bg-sakura hover:text-white'}`}
								>
									<span class="font-mincho text-sm">送信する</span>
									<svg
										viewBox="0 0 24 24"
										width="14"
										height="14"
										fill="none"
										stroke="currentColor"
										stroke-width="2"><path d="M5 12h14M13 5l7 7-7 7" /></svg
									>
								</button>
							</div>
						</form>
						<aside
							class="md:col-span-4 md:col-start-9 md:border-l md:border-ink/15 md:pl-10 space-y-10"
						>
							<div>
								<p class="font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase">Direct</p>
								<a
									href="mailto:contact@bitboxx.co.jp"
									class="mt-3 inline-block font-mincho text-[15px] md:text-base text-ink hover:text-sakura transition-colors"
								>
									contact@bitboxx.co.jp
								</a>
								<p class="mt-2 font-mincho text-[12px] leading-[1.9] text-ink/55">
									平日 10:00–19:00 (JST)
								</p>
							</div>
							<div>
								<p class="font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase">Office</p>
								<p class="mt-3 font-mincho text-[13px] leading-[2] text-ink/75">
									〒103-0015<br />
									東京都中央区日本橋箱崎町16-11<br />
									ルミネ日本橋601
								</p>
							</div>
							<div>
								<p class="font-mono text-[10px] tracking-[0.3em] text-ink/45 uppercase">Legal</p>
								<ul class="mt-3 space-y-2 font-mincho text-[13px] text-ink/75">
									<li>
										<a href="/terms_of_service" class="hover:text-sakura transition-colors"
											>利用規約</a
										>
									</li>
									<li>
										<a href="/privacy_policy" class="hover:text-sakura transition-colors"
											>プライバシーポリシー</a
										>
									</li>
								</ul>
							</div>
						</aside>
					</div>
				</div>
			</section>
		{/if}
	</div>

	{#if showPrivacyModal}
		<div
			class="glass-scrim fixed inset-0 flex items-center justify-center z-[1000] px-4"
			on:click={(e) => {
				if (e.target === e.currentTarget) closePrivacyModal();
			}}
			on:keydown
			role="presentation"
		>
			<div
				bind:this={privacyDialogEl}
				class="glass-card text-ink rounded-3xl w-full max-w-3xl p-6 md:p-10 max-h-[90vh] flex flex-col"
				role="dialog"
				aria-modal="true"
				aria-labelledby="privacy-modal-title"
			>
				<div class="flex justify-between items-center mb-4 pb-4 border-b border-ink/10">
					<h2
						id="privacy-modal-title"
						class="font-display italic text-xl md:text-2xl tracking-hyper"
					>
						プライバシーポリシー
					</h2>
					<button
						bind:this={privacyCloseBtnEl}
						class="text-ink/60 hover:text-ink text-3xl leading-none"
						on:click={closePrivacyModal}
						aria-label="閉じる">×</button
					>
				</div>
				<div class="overflow-y-auto pr-2 flex-1">
					<PrivacyPolicy showTitle={false} />
				</div>
			</div>
		</div>
	{/if}

	<!-- ── 初期描画のチラつき (文書版) を覆う同色の幕 ──
	     プリレンダー HTML に含め、orrery の準備が整う (= mounted) と同時にスッと消える。
	     JS 無効でも CSS だけで自動フェードし、下の文書が読める。演出ではなくチラつき防止。 -->
	{#if showIntro}
		<div class="intro-veil" class:is-hiding={mounted} aria-hidden="true"></div>
	{/if}
</main>

<style>
	/* ── ベースライン (JS 前 / 無効): 通常スクロール文書 ── */
	.doc-section {
		position: relative;
		padding: 6rem 1.5rem;
	}
	@media (min-width: 768px) {
		.doc-section {
			padding: 9rem 2.5rem;
		}
	}
	.panel-inner {
		max-width: 1400px;
		margin: 0 auto;
	}
	.sec-label {
		display: inline-flex;
		align-items: center;
		gap: 0.85rem;
		font-family: 'Michroma', 'Space Grotesk', sans-serif;
		font-size: 10px;
		letter-spacing: 0.34em;
		color: rgb(var(--ink-rgb) / 0.6);
	}
	.sec-label::before {
		content: '';
		width: 34px;
		height: 1px;
		background: linear-gradient(90deg, rgb(var(--ink-rgb) / 0.5), rgb(var(--ink-rgb) / 0));
	}

	/* ── 年末年始休業のお知らせ (BH15) ── */
	.holiday-notice {
		margin: 2.5rem 1.5rem 0;
		padding: 0.7rem 0.9rem 0.75rem;
		background: #ffffff;
		border: 1px solid rgb(var(--ink-rgb) / 0.18);
		border-left: 2px solid #ff2630;
	}
	.holiday-notice h2 {
		font-size: 13px;
		line-height: 1.4;
		letter-spacing: 0.08em;
		color: rgb(var(--ink-rgb));
	}
	.holiday-notice p {
		margin-top: 0.3rem;
		font-size: 11px;
		line-height: 1.65;
		color: rgb(var(--ink-rgb) / 0.8);
	}
	@media (min-width: 768px) {
		.holiday-notice {
			margin: 2.5rem 2.5rem 0;
		}
	}
	/* アプリ: ロゴ・NEWS の帯のすぐ下。操作は下のオアリーへ通す */
	:global(.is-app) .holiday-notice {
		position: fixed;
		z-index: 10;
		top: 6.75rem;
		left: 1.25rem;
		right: 1.25rem;
		margin: 0;
		pointer-events: none;
	}
	@media (min-width: 768px) {
		:global(.is-app) .holiday-notice {
			top: 7.75rem;
			left: 2.25rem;
			right: 2.25rem;
		}
	}
	/* 横に余裕がある画面・背の低い横画面: NEWS と EST の間 (上部中央) に収める */
	@media (min-width: 1024px), (min-width: 768px) and (max-height: 500px) {
		:global(.is-app) .holiday-notice {
			top: 1rem;
			left: 50%;
			right: auto;
			width: min(35rem, 46vw);
			transform: translateX(-50%);
		}
	}
	/* 背の低い横画面は中央だと NEWS に掛かるので、NEWS と EST の間を左右の余白で取る */
	@media (min-width: 768px) and (max-width: 1023px) and (max-height: 500px) {
		:global(.is-app) .holiday-notice {
			left: 17rem;
			right: 12.25rem;
			width: auto;
			transform: none;
		}
	}
	@media (min-width: 640px) and (max-width: 767px) and (max-height: 500px) {
		:global(.is-app) .holiday-notice {
			top: 0.75rem;
			left: 14.25rem;
			right: 7.75rem;
		}
	}
	/* さらに小さい横画面 (568×320 など): 全幅だと高さの半分をふさぐので、NEWS の右・EST の下に置く */
	@media (max-width: 639px) and (max-height: 500px) and (orientation: landscape) {
		:global(.is-app) .holiday-notice {
			top: 3rem;
			left: 14.25rem;
		}
	}
	@media (min-width: 1280px) {
		:global(.is-app) .holiday-notice {
			top: 1.5rem;
		}
		.holiday-notice h2 {
			font-size: 14px;
		}
		.holiday-notice p {
			font-size: 12px;
		}
	}

	/* ── お知らせ「交信ビーコン」(HUD 左上・ロゴ直下) ── */
	.news-beacon {
		display: block;
		max-width: 46vw;
		padding-top: 0.55rem;
	}
	/* ロゴと切り離す細い罫。左端からスッと伸びる (HUD の EST 表記と同じ精度感) */
	.news-beacon .beacon-rule {
		display: block;
		width: 26px;
		height: 1px;
		margin-bottom: 0.5rem;
		background: linear-gradient(90deg, rgb(var(--ink-rgb) / 0.35), rgb(var(--ink-rgb) / 0));
	}
	.beacon-meta {
		display: flex;
		align-items: center;
		font-size: 7px;
		letter-spacing: 0.28em;
		color: rgb(var(--ink-rgb) / 0.55);
		line-height: 1;
	}
	.beacon-sep {
		margin: 0 0.5em;
		color: rgb(var(--ink-rgb) / 0.3);
	}
	/* 「新着あり」の合図。赤は焦点レティクル同様ごく控えめに、点のみ。 */
	.beacon-dot {
		width: 5px;
		height: 5px;
		margin-right: 0.7em;
		border-radius: 9999px;
		background: #ff2630;
		box-shadow: 0 0 0 0 rgba(255, 38, 48, 0.55);
		animation: beacon-pulse 2.4s ease-out infinite;
	}
	.beacon-title {
		display: block;
		margin-top: 0.5rem;
		max-width: 100%;
		font-size: 11px;
		line-height: 1.5;
		color: rgb(var(--ink-rgb) / 0.72);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: color 0.2s ease;
	}
	@media (min-width: 768px) {
		.beacon-meta {
			font-size: 8px;
		}
		.beacon-title {
			font-size: 12.5px;
			max-width: 20rem;
		}
	}
	.news-beacon:hover .beacon-title {
		color: #ff2630;
	}
	.news-beacon:focus-visible {
		outline: 1px solid rgba(255, 38, 48, 0.6);
		outline-offset: 5px;
		border-radius: 2px;
	}
	@keyframes beacon-pulse {
		0% {
			box-shadow: 0 0 0 0 rgba(255, 38, 48, 0.5);
		}
		70% {
			box-shadow: 0 0 0 7px rgba(255, 38, 48, 0);
		}
		100% {
			box-shadow: 0 0 0 0 rgba(255, 38, 48, 0);
		}
	}

	/* ── お知らせウィンドウ内: カテゴリタグ (赤い縦罫) と本文 ── */
	.news-cat {
		font-family: 'Michroma', 'Space Grotesk', sans-serif;
		font-size: 9px;
		letter-spacing: 0.2em;
		line-height: 1;
		color: rgb(var(--ink-rgb) / 0.5);
		padding-left: 0.55rem;
		border-left: 2px solid rgba(255, 38, 48, 0.55);
	}
	.news-body :global(p) {
		margin: 0;
	}
	.news-body :global(p + p) {
		margin-top: 0.9em;
	}
	.news-body :global(a) {
		color: #ff2630;
		text-underline-offset: 3px;
		text-decoration: underline;
	}

	/* 背面 — 白の幕。宇宙はうっすら残る */
	.tech-backdrop {
		position: fixed;
		inset: 0;
		z-index: 20;
		width: 100%;
		height: 100%;
		background: rgba(255, 255, 255, 0.55);
		cursor: pointer;
	}

	/* モーダル背景 — 白の幕 (ぼかしは使わない) */
	.glass-scrim {
		background: rgba(255, 255, 255, 0.72);
	}
	/* ウィンドウ — 白い紙。ガラス質 (ぼかしの重ね) はやめ、細いインクの罫と影だけで浮かせる */
	.glass-card {
		background: #ffffff;
		border: 1px solid rgb(var(--ink-rgb) / 0.1);
		box-shadow: 0 40px 100px -50px rgb(var(--ink-rgb) / 0.35);
	}
	/* 規約本文 (共通コンポーネント) は明るい地向けのグレー指定 — 夜の窓の中だけ読み替える */
	.glass-card :global(.text-gray-700) {
		color: rgb(var(--ink-rgb) / 0.72);
	}
	.glass-card :global(.text-gray-800) {
		color: rgb(var(--ink-rgb) / 0.92);
	}
	.glass-card :global(.border-b) {
		border-color: rgb(var(--ink-rgb) / 0.12);
	}

	/* ── アプリモード: 選んだ節を「テックなデジタルウィンドウ」として中央に開く ── */
	:global(.is-app) .content-root.as-panel {
		position: fixed;
		inset: 0;
		z-index: 30;
		display: grid;
		place-items: center;
		padding: 4vh 3vw;
		pointer-events: none;
	}
	/* モバイル: 窓はほぼ全面の紙。外周の余白は四隅の印が収まるだけ */
	@media (max-width: 767px) {
		:global(.is-app) .content-root.as-panel {
			padding: 12px;
		}
		:global(.is-app) .content-root.as-panel .doc-section {
			width: 100%;
			max-height: calc(100dvh - 24px);
		}
	}
	:global(.is-app) .content-root.as-panel .doc-section {
		position: relative;
		width: min(94vw, 1080px);
		/* 高さは中身に合わせる (上限だけ)。会社概要のような短い節で下が空かない */
		max-height: min(88vh, 880px);
		overflow-y: auto;
		overflow-x: hidden;
		padding: 0 1.25rem 3rem;
		/* 白い紙のウィンドウ。宇宙は背後の白い幕越しに残る。ぼかしは使わない */
		background: #ffffff;
		border: 1px solid rgb(var(--ink-rgb) / 0.1);
		box-shadow: 0 40px 100px -50px rgb(var(--ink-rgb) / 0.35);
		pointer-events: auto;
		/* 和文の改行: 文節で折り、最後の行に 1〜2 字だけ残さない (対応ブラウザのみ) */
		word-break: auto-phrase;
		text-wrap: pretty;
	}
	/* 本文は窓 (紙) より少し遅れて出る。紙が不透明になってから文字が乗る */
	:global(.is-app) .content-root.as-panel .panel-inner {
		animation: sheet-content-in 0.34s cubic-bezier(0.16, 1, 0.3, 1) 0.26s both;
	}
	@keyframes sheet-content-in {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		:global(.is-app) .content-root.as-panel .panel-inner {
			animation: none;
		}
	}
	:global(.is-app) .content-root.as-panel .doc-section:global(.is-closing) .panel-inner,
	:global(.is-app)
		.content-root.as-panel
		.doc-section:global(.is-closing)
		:global(.panel-head > *) {
		opacity: 0;
		transition: opacity 0.11s ease;
	}
	/* 本文の行長: 和文で 40 字前後まで */
	:global(.is-app) .content-root.as-panel .panel-inner p {
		max-width: 42em;
	}
	/* 窓の主題: 欧文の小見出し + 和文の大見出し (表題欄とは重ねない) */
	:global(.is-app) .content-root.as-panel .sec-label {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.85rem;
		font-family: 'Noto Serif JP', 'Hiragino Mincho ProN', serif;
		font-size: 24px;
		line-height: 1.3;
		letter-spacing: 0.08em;
		color: #111014;
	}
	:global(.is-app) .content-root.as-panel .sec-label::before {
		content: attr(data-en);
		width: auto;
		height: auto;
		background: none;
		font-family: 'Michroma', 'Space Grotesk', sans-serif;
		font-size: 9px;
		letter-spacing: 0.34em;
		color: rgb(var(--ink-rgb) / 0.45);
	}
	@media (min-width: 768px) {
		:global(.is-app) .content-root.as-panel .sec-label {
			font-size: 30px;
		}
	}
	/* 窓の四隅の印 (トンボ)。インクの細線。sakura はレティクル一点のまま */
	.sheet-marks {
		position: fixed;
		inset: 0;
		z-index: 31;
		pointer-events: none;
	}
	.sheet-marks .mk {
		position: absolute;
		left: 0;
		top: 0;
		width: 12px;
		height: 12px;
		border: 0 solid rgb(var(--ink-rgb) / 0.55);
		will-change: transform;
	}
	.sheet-marks .tl {
		border-width: 1px 0 0 1px;
	}
	.sheet-marks .tr {
		border-width: 1px 1px 0 0;
	}
	.sheet-marks .bl {
		border-width: 0 0 1px 1px;
	}
	.sheet-marks .br {
		border-width: 0 1px 1px 0;
	}
	@media (min-width: 768px) {
		:global(.is-app) .content-root.as-panel .doc-section {
			padding: 0 3rem 4rem;
		}
	}

	.stage-vignette {
		background: radial-gradient(
			120% 90% at 50% 45%,
			rgba(246, 246, 244, 0) 55%,
			rgba(246, 246, 244, 0.9) 100%
		);
	}
	.orrery-stage {
		transition: opacity 0.45s ease;
	}
	/* 窓を開いている間、宇宙は薄く残す (ぼかしは使わない: 製図の線をにじませない) */
	.orrery-stage.dimmed {
		opacity: 0.6;
		pointer-events: none;
	}

	/* ── チラつき防止の幕 (演出ではない) ── */
	.intro-veil {
		position: fixed;
		inset: 0;
		z-index: 1500;
		pointer-events: none;
		background: #ffffff;
		/* JS 無効時のフォールバック: しばらく覆ってから自動でフェードし文書を見せる */
		animation: intro-fade 1.6s ease forwards;
	}
	@keyframes intro-fade {
		0%,
		55% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			visibility: hidden;
		}
	}
	/* JS あり: 自動フェードは止め、orrery が整った瞬間 (mounted) にスッと消す */
	:global(.is-app) .intro-veil {
		animation: none;
		transition:
			opacity 0.45s ease,
			visibility 0.45s;
	}
	.intro-veil.is-hiding {
		opacity: 0;
		visibility: hidden;
	}
	@media (prefers-reduced-motion: reduce) {
		:global(.is-app) .intro-veil {
			transition:
				opacity 0.2s ease,
				visibility 0.2s;
		}
	}
</style>
