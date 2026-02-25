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

io.on("io_subscribe", (socket, path) => {});

const test = router.routes.test[":id"];
// expected type: RouteHandler<"/test/:id", { result: string; }>

const test3 = router.handlerMap["/test/:id"];
// expected type: RouteHandler<"/test/:id", { result: string; }>

const store = await router.getStore("/test/123");
store.params.id === "123"; // true
store.state.result = "bla"; // will broadcast the change to all subscribers
