import type { WebSocketHandler } from "svelte-adapter-uws";
import type {
	ServerStateFactory,
	StateFactory,
	StateOptions,
	StateParams,
	TopicMessage,
	UserData,
	WS,
} from "./types.ts";
import { interceptor, json, logging, Singleton } from "../utils/index.ts";
import { ServerStore } from "./store.server.ts";
import chalk from "chalk";

export class SvelteIO extends Singleton {
	platform?: App.Platform;

	stateFactories = new Map<string, ServerStateFactory>();
	stores = new Map<string, ServerStore>();

	constructor() {
		super({
			color: chalk.cyan,
			name: "svelte-io",
		});
		this.logger.options.logLevel = logging.LogLevel.INFO;

		this.onDispose.once(async () => {
			for (const store of this.stores.values()) {
				store.destroy(true);
			}
		});
	}

	state<O extends StateOptions<any, any>>(options: O): StateFactory<O>;
	state<O extends StateOptions<any, any>>(name: string | O, options?: O) {
		io.logger.debug(chalk.magenta(name), chalk.green.bold("registered"));
		if (typeof name !== "string" || !options)
			throw new Error("Could not create io state. Are you using the adapter?");
		const factory: ServerStateFactory<O> = (...params: StateParams<O>) => {
			const key = [name, ...params.map(encodeURIComponent)].join("/");

			let store = this.stores.get(key) as ServerStore<any, any>;
			if (!store) {
				store = new ServerStore(key, options, params);
				this.stores.set(key, store);
				store.onDestroyed.once(async () => {
					this.stores.delete(key);
				});
			}

			return store;
		};
		factory._name = name;
		factory._options = options;
		this.stateFactories.set(name, factory);
		return factory;
	}

	publish(topic: string, event: string, data: any, ...sockets: WS[]) {
		if (sockets.length === 0) {
			this.platform?.publish(topic, event, json.stringify(data));
		} else {
			for (const ws of sockets) {
				this.platform?.send(ws, topic, event, json.stringify(data));
			}
		}
	}

	hooks = (upgrade?: WebSocketHandler<App.Locals>["upgrade"]) => {
		return {
			upgrade: async (ctx) => {
				const result = (await upgrade?.(ctx)) as UserData | false | undefined;
				if (result === false) return false;
				return {
					_ioid: "user-" + interceptor.createId(),
					...result,
				};
			},
			open: (ws, ctx) => {
				const { _ioid } = ws.getUserData();
				io.logger.info(chalk.blue(_ioid), chalk.green.bold("connected"));
				this.platform = ctx.platform;
			},
			// Called when the connection closes
			close: (ws, ctx) => {
				const { _ioid } = ws.getUserData();
				ws.getTopics().forEach((topic) => {
					this.hooks().unsubscribe?.(ws, topic, ctx);
				});
				io.logger.info(chalk.blue(_ioid), chalk.red.bold("disconnected"));
			},
			// Called when a message is received
			// Note: subscribe/unsubscribe messages from the client store are
			// handled automatically BEFORE this function is called
			message: async (ws, ctx) => {
				const msg = JSON.parse(Buffer.from(ctx.data).toString()) as TopicMessage;
				msg.data = json.parse(msg.data);
				//console.log("Got message:", msg);

				const [name, ...params] = msg.topic.split("/").map(decodeURIComponent);
				const factory = this.stateFactories.get(name);
				if (!factory?._options) return;
				const p = factory._options.authorize?.(ws, params);
				if (p && p !== "all" && p !== "write") return;

				await factory(...params).use(async (state, store) => {
					switch (msg.event) {
						case "mutate":
							await store.mutate(msg.data, {
								store,
								socket: ws,
								locals: ws.getUserData(),
							});
					}
				}, ws);
			},

			// Called when a client tries to subscribe to a topic (optional)
			// Return false to deny the subscription
			subscribe: (ws, topic, ctx) => {
				const [name, ...params] = topic.split("/").map(decodeURIComponent);
				const factory = this.stateFactories.get(name);
				if (!factory) return true;

				const p = factory._options.authorize?.(ws, params);
				if (p && p !== "all" && p !== "read") return false;

				factory(...params).use(async (state, store) => {
					await store.addSubscriber(ws);
				}, ws);
				return true;
			},

			unsubscribe: async (ws, topic, ctx) => {
				const [name, ...params] = topic.split("/").map(decodeURIComponent);
				const factory = this.stateFactories.get(name);
				if (!factory) return;

				await factory(...params).use(async (state, store) => {
					await store.deleteSubscriber(ws);
				}, ws);
			},
		} satisfies WebSocketHandler<UserData>;
	};
}

export const io = await SvelteIO.get();
