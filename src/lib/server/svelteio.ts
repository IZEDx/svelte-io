import type { CloseContext, WebSocketHandler } from "svelte-adapter-uws";
import {
	ServerStateHandler,
	type StateOptions,
	type StateParams,
	type StateType,
} from "./handler.ts";
import type { WebSocket } from "uWebSockets.js";
import type { TopicMessage } from "./types.ts";
import { json, type interceptor } from "../utils/index.ts";
import type { ServerStore } from "./store.ts";
import type { Store } from "../utils/store.ts";

export type WS = WebSocket<App.Locals>;

type ServerStateFactory<O extends StateOptions<any, any>> = ((
	...args: StateParams<O>
) => Store<StateType<O>>) & {
	handler: string;
};

export class SvelteIO {
	handlers = new Map<string, ServerStateHandler<any, any>>();
	platform?: App.Platform;

	state<O extends StateOptions<any, any>>(options: O): ServerStateFactory<O>;
	state<O extends StateOptions<any, any>>(name: string | O, options?: O) {
		if (typeof name !== "string" || !options)
			throw new Error("Could not create io state. Are you using the adapter?");
		const handler = new ServerStateHandler<StateParams<O>, StateType<O>>(name, options);
		this.handlers.set(name, handler);
		const factory = ((...args: StateParams<O>) => {
			return handler.getStore(...args);
		}) as any as ServerStateFactory<O>;
		factory.handler = name;
		return factory;
	}

	hooks: WebSocketHandler<App.Locals> = {
		open: (ws, { platform }) => {
			const { id } = ws.getUserData() as any;
			console.log(`User ${id} connected`);
			this.platform = platform;
		},
		// Called when a message is received
		// Note: subscribe/unsubscribe messages from the client store are
		// handled automatically BEFORE this function is called
		message: async (ws, { data, isBinary }) => {
			const msg = json.parse(Buffer.from(data).toString()) as TopicMessage;
			console.log("Got message:", msg);

			const [id, ...params] = msg.topic.split("/").map(decodeURIComponent);
			const handler = this.handlers.get(id);
			if (!handler) return;
			const p = handler.options.authorize?.(ws, params);
			if (p && p !== "all" && p !== "write") return;

			const store = handler.getStore(...params);
			await store.whenInitialized;

			switch (msg.event) {
				case "mutate":
					await store.mutate(msg.data, ws);
			}
		},

		// Called when a client tries to subscribe to a topic (optional)
		// Return false to deny the subscription
		subscribe: (ws, topic, { platform }) => {
			const [id, ...params] = topic.split("/").map(decodeURIComponent);
			const handler = this.handlers.get(id);
			if (!handler) return true;
			const p = handler.options.authorize?.(ws, params);
			if (p && p !== "all" && p !== "read") return false;

			const store = handler.getStore(...params);
			store.whenInitialized.then(() => {
				ws.send(
					json.stringify({
						topic,
						event: "mutate",
						data: [
							{
								path: "/",
								type: "assign",
								value: store.state,
							} satisfies interceptor.Mutation,
						],
					}),
				);
			});

			//const { role } = ws.getUserData();
			// Only admins can subscribe to admin topics
			//if (topic.startsWith("admin") && role !== "admin") return false;
		},

		// Called when a client tries to subscribe to a topic (optional)
		// Return false to deny the subscription
		unsubscribe: (ws, topic, { platform }) => {},

		// Called when the connection closes
		close: (ws: WS, { code, message, platform }: CloseContext) => {
			const { id } = ws.getUserData() as any;
			console.log(`User ${id} disconnected`);
		},
	};
}

export const io = new SvelteIO();
