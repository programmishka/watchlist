<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';

	let { children } = $props();
</script>

<svelte:head>
	<!-- One stable application title, never user data (TASK-075). -->
	<title>Watchlist</title>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
