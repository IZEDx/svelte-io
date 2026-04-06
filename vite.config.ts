import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";
import uws from "svelte-adapter-uws/vite";
import { svelteIO } from "./src/lib/plugin/plugin.ts";

export default defineConfig({
	plugins: [sveltekit(), uws(), svelteIO()],
});
