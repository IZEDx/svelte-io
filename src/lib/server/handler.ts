import type { MaybePromise } from "../utils/types.ts";
import { Resource, type interceptor } from "../utils/index.ts";
import { ServerStore } from "./store.js";
import chalk from "chalk";
import type { WS } from "./svelteio.ts";

export type Permission = "none" | "read" | "write" | "all";
export type StateOptions<P extends string[], T> = {
	default?: T;
	query: (...params: P) => MaybePromise<T>;

	authorize?(sender: WS | null, params: P): Permission;
	mutate?(mutation: interceptor.Mutation): MaybePromise<void>;

	/*
	init?: (handler: ServerStateHandler<P, T>) => MaybePromise<Teardown>;
	dispose?: (handler: ServerStateHandler<P, T>) => MaybePromise<any>;
	initStore?: (store: ServerStore<P, T>) => MaybePromise<Teardown>;
	disposeStore?: (store: ServerStore<P, T>) => MaybePromise<any>;
	*/
};
export type StateParams<O extends StateOptions<any, any>> = Parameters<O["query"]>;
export type StateType<O extends StateOptions<any, any>> = Awaited<ReturnType<O["query"]>>;

export class ServerStateHandler<P extends string[], T> extends Resource {
	stores = new Map<string, ServerStore<P, T>>();

	//onReplicate = events.createEmitter<(actors: Actor[], batch: Mutation[]) => Promise<void>>();

	constructor(
		public name: string,
		public options: StateOptions<P, T>,
	) {
		super({
			autoInit: false,
			name: "handler",
			color: chalk.blue.bold,
			propagate: false,
		});
	}
	async authorize(sender: WS | null, requiredPerm: Permission, ...params: P) {
		if (requiredPerm === "none" || !sender || !this.options.authorize) return true;
		const p = await this.options.authorize(sender, params);
		return p === "all" || p === requiredPerm;
	}

	getStore(...params: P) {
		const key = params.map(encodeURIComponent).join("/");
		let store = this.stores.get(key) as ServerStore<P, T>;
		if (store) {
			return store;
		}

		store = new ServerStore(this, params);
		this.stores.set(key, store);
		store.onDispose.once(async () => {
			this.stores.delete(key);
		});

		return store;
	}
}
