<script lang="ts">
	import type { ResearchIndicatorGlyph } from '#lib/client/researchPresentation.js';

	interface Props {
		glyph: ResearchIndicatorGlyph;
		size?: number;
	}

	let { glyph, size = 16 }: Props = $props();
</script>

<!--
	One shape per Research state. The shape (not only its colour) is the cue, and
	the colour is inherited from the surrounding `color`, so the indicator, the
	drawer header and the thesis options all draw the same glyphs.
-->
<svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false">
	{#if glyph === 'intact'}
		<circle cx="8" cy="8" r="6.5" fill="currentColor" />
		<path
			d="M5 8.3l2.1 2.1L11 6.2"
			fill="none"
			stroke="#fff"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
	{:else if glyph === 'observation'}
		<path
			d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linejoin="round"
		/>
		<circle cx="8" cy="8" r="2" fill="currentColor" />
	{:else if glyph === 'risk'}
		<path d="M8 1.8L15 14H1z" fill="currentColor" stroke="currentColor" stroke-linejoin="round" />
		<path d="M8 6v4M8 11.6v.4" stroke="#fff" stroke-width="1.6" stroke-linecap="round" />
	{:else if glyph === 'not-assessed'}
		<circle
			cx="8"
			cy="8"
			r="6.2"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-dasharray="2.4 2"
		/>
	{:else if glyph === 'unknown'}
		<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
		<path
			d="M6.2 6.4a1.9 1.9 0 113 1.5c-.7.5-1.2.8-1.2 1.6M8 11.5v.3"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linecap="round"
		/>
	{:else if glyph === 'unavailable'}
		<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
		<path
			d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linecap="round"
		/>
	{:else}
		<circle cx="3.5" cy="8" r="1.4" fill="currentColor" />
		<circle cx="8" cy="8" r="1.4" fill="currentColor" />
		<circle cx="12.5" cy="8" r="1.4" fill="currentColor" />
	{/if}
</svg>

<style>
	svg {
		display: block;
		flex: 0 0 auto;
	}
</style>
