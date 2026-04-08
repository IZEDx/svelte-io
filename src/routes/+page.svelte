<script lang="ts">
	import { test } from "./test.io.ts";

	const tes = test("hello");
	const tes2 = test("hello");
</script>

{#if tes.state}
	{tes.state?.foo}
	{tes.state?.testParam}
	{tes.state.counter}
	{tes2.state.counter}
	<button
		onclick={() => {
			tes.state.counter++;
		}}
	>
		Up
	</button>
{/if}
<h1>Welcome to your library project</h1>
<p>Create your package using @sveltejs/package and preview/showcase your work with SvelteKit</p>
<p>
	Visit <a href="https://svelte.dev/docs/kit">svelte.dev/docs/kit</a>
	to read the documentation
</p>
