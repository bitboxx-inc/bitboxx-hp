<script lang="ts">
	/**
	 * 詳細の窓の頭 = 製図の表題欄 (BH08)。
	 * 左に「戻る」(押せる範囲 44 px)。右に、どの軌道・どの立体の図面かを示す欄。
	 * 窓の主題 (和文の大見出し) は本文の h2 が担う。ここには重ねて出さない。
	 */
	import { createEventDispatcher } from 'svelte';
	export let sheet: string; // 例: 02/05
	export let solid: string | null = null; // 例: OCTAHEDRON
	const dispatch = createEventDispatcher<{ back: void }>();
</script>

<div class="panel-head">
	<button class="back-btn" on:click={() => dispatch('back')}>
		<span aria-hidden="true">←</span> 戻る
	</button>
	<dl class="title-block">
		<div class="cell">
			<dt>SHEET</dt>
			<dd>{sheet}</dd>
		</div>
		{#if solid}
			<div class="cell">
				<dt>SOLID</dt>
				<dd>{solid}</dd>
			</div>
		{/if}
	</dl>
</div>

<style>
	.panel-head {
		position: sticky;
		top: 0;
		z-index: 6;
		display: flex;
		align-items: stretch;
		justify-content: space-between;
		margin: 0 -1.25rem 2rem;
		padding: 0 0.5rem 0 0.25rem;
		background: #ffffff;
		border-bottom: 1px solid rgb(var(--ink-rgb) / 0.12);
		animation: head-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) 0.2s both;
	}
	@media (min-width: 768px) {
		.panel-head {
			margin: 0 -3rem 3rem;
			padding: 0 2rem 0 1.75rem;
		}
	}
	.back-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 48px;
		padding: 0 1rem;
		font-family: 'Michroma', 'Space Grotesk', 'Noto Sans JP', sans-serif;
		font-size: 11px;
		letter-spacing: 0.2em;
		color: rgb(var(--ink-rgb) / 0.78);
		transition: color 0.2s ease;
	}
	.back-btn:hover,
	.back-btn:focus-visible {
		color: #111014;
	}
	/* 表題欄: 細い罫で区切った欄。項目名は小さく、値は等幅 */
	.title-block {
		display: flex;
		align-items: stretch;
		margin: 0;
	}
	.cell {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0.2rem;
		padding: 0.55rem 1rem;
		border-left: 1px solid rgb(var(--ink-rgb) / 0.12);
	}
	dt {
		font-family: 'JetBrains Mono', ui-monospace, monospace;
		font-size: 8px;
		letter-spacing: 0.24em;
		color: rgb(var(--ink-rgb) / 0.45);
	}
	dd {
		margin: 0;
		font-family: 'JetBrains Mono', ui-monospace, monospace;
		font-size: 11px;
		letter-spacing: 0.12em;
		color: rgb(var(--ink-rgb) / 0.82);
	}
	@media (max-width: 380px) {
		.cell {
			padding: 0.55rem 0.7rem;
		}
	}
	@keyframes head-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.panel-head {
			animation: none;
		}
	}
</style>
