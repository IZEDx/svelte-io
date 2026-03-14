import type { Handle, ServerInit } from "@sveltejs/kit";
import { building } from "$app/environment";
import { createServer } from "$lib/svelteio.server.js";
import { standalone } from "$lib/transports/standalone.server.js";

export const io = await createServer<{ test: boolean }>(standalone());

export const router = await io.createRouter({
	test: {
		":id": io.createHandler({
			query: async (store, sender) => {
				// id is correctly inferred as string here
				return { result: store.params.id };
			},
			// handler functions here are properly code completed
			mutate: async (store, mut, sender) => {
				sender?.data.test;
			},
		}),
	},
	test2: {
		":id": io.createHandler({
			query: async ({ params }) => {},
			mutate: async ({ handler }) => {},
		}),
	},
});

export const init: ServerInit = async () => {
	if (!building) {
		await io.init();
	}
};

export const handle: Handle = async ({ event, resolve }) => {
	return (await io.handle(event.request)) ?? resolve(event);
};
