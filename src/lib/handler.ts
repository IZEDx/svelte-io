import {
	Queue,
	Resource,
	type Teardown,
	events,
	path as p,
	type interceptor,
} from "./utils/index.ts";
import type { MaybePromise } from "bun";
import { chalk } from "./utils/logging.ts";
import type { Router } from "./router.ts";
import { Store } from "./store.js";
import type { ServerSocket } from "./transports/base.server.ts";

/*
export type InputCtx<P extends p.Path> = {
	path: p.Type<P>;
	sender?: Actor;
};

export type HandlerCtx<R extends Router<any, any>, P extends p.Path, T> = {
	path: p.Type<P>;
	sender?: Actor;
	handler: RouteHandler<R, P, T>;
	store: HandlerStore<R, P, T>;
	params: p.Params<P>;
};
*/

export type HandlerOptions<Data, R extends Router<Data, any>, P extends p.Path, T> = {
	default?: T;
	query: (store: HandlerStore<Data, R, P, T>, sender?: ServerSocket<Data>) => MaybePromise<T>;
	authorize?(
		store: HandlerStore<Data, R, P, T>,
		sender?: ServerSocket<Data>,
	): MaybePromise<Permission>;
	mutate?(
		store: HandlerStore<Data, R, P, T>,
		mutation: interceptor.Mutation,
		sender?: ServerSocket<Data>,
	): MaybePromise<void>;

	init?: (handler: RouteHandler<Data, R, P, T>) => MaybePromise<Teardown>;
	dispose?: (handler: RouteHandler<Data, R, P, T>) => MaybePromise<any>;
	initStore?: (store: HandlerStore<Data, R, P, T>) => MaybePromise<Teardown>;
	disposeStore?: (store: HandlerStore<Data, R, P, T>) => MaybePromise<any>;
};

export type BoundMethods<T, This> = T extends {}
	? {
			[K in keyof T]: T[K] extends (...args: infer P) => infer R
				? (this: This, ...args: P) => R
				: T[K];
		}
	: never;

export type Permission = "none" | "read" | "write" | "all";

export class HandlerStore<Data, R extends Router<Data, any>, P extends p.Path, T> extends Store<
	T,
	ServerSocket<Data>
> {
	#writeQueue = new Queue();

	subscribers = new Set<ServerSocket<Data>>();
	onSubscribe = events.createEmitter<(sender: ServerSocket<Data>) => Promise<void>>();
	onUnsubscribe = events.createEmitter<(sender: ServerSocket<Data>) => Promise<void>>();

	static async create<Data, R extends Router<any, any>, P extends p.Path, T>(
		handler: RouteHandler<Data, R, P, T>,
		path: p.Type<P>,
	): Promise<HandlerStore<Data, R, P, T>> {
		const store = new HandlerStore(
			handler,
			p.normalize(path) as p.Type<P>,
			p.parse(handler.path, path),
		);
		await store.init();

		return store;
	}

	private constructor(
		public handler: RouteHandler<Data, R, P, T>,
		public path: p.Type<P>,
		public params: p.Params<P>,
	) {
		super();

		this.onInit.once(async () => {
			await this.load();
			return [
				await this.handler.options.initStore?.(this),
				this.onMutation((m, sender) => {
					this.#writeQueue.add(async () => {
						await this.handler.options.mutate?.(this, m, sender);
						this.handler.router.io.emit(
							[...this.subscribers.values()].filter((s) => s !== sender),
							"io_mutate",
							this.path,
							[m],
						);
					});
				}),
				() => {
					this.subscribers.clear();
					return this.handler.options.disposeStore?.(this);
				},
			];
		});
	}

	async authorize(requiredPerm: Permission, sender?: ServerSocket<Data>) {
		if (requiredPerm === "none" || !sender || !this.handler.options.authorize) return true;
		const p = await this.handler.options.authorize(this, sender);
		if (p === "all") return true;
		return p === requiredPerm;
	}

	async load(sender?: ServerSocket<Data>): Promise<T> {
		if (!(await this.authorize("read", sender))) throw new Error("Unauthorized");
		const result = await this.handler.options.query(this, sender);
		this.state = result;
		return result;
	}

	async mutate(batch: interceptor.Mutation[], sender?: ServerSocket<Data>): Promise<void> {
		if (!(await this.authorize("write", sender))) throw new Error("Unauthorized");

		super.mutate(batch, sender);

		await this.#writeQueue.whenDone;
	}

	async subscribeActor(sender: ServerSocket<Data>) {
		if (!(await this.authorize("read", sender))) throw new Error("Unauthorized");
		if (!this.subscribers.has(sender)) {
			this.subscribers.add(sender);
			await this.onSubscribe.emit(sender);
		}
		return () => {
			this.unsubscribeActor(sender);
		};
	}

	async unsubscribeActor(sender: ServerSocket<Data>) {
		if (this.subscribers.has(sender)) {
			this.subscribers.delete(sender);
			await this.onUnsubscribe.emit(sender);
			if (this.subscribers.size === 0) {
				this.dispose();
			}
		}
	}

	async dispose() {
		if (this.subscribers.size === 0) {
			await super.dispose();
		}
	}
}

export class RouteHandler<Data, R extends Router<Data, any>, P extends p.Path, T> extends Resource {
	options = {} as HandlerOptions<Data, R, P, T>;
	stores = new Map<p.Type<P>, HandlerStore<Data, R, P, T>>();

	//onReplicate = events.createEmitter<(actors: Actor[], batch: Mutation[]) => Promise<void>>();

	constructor(
		public router: R,
		public readonly path: P,
		options: BoundMethods<HandlerOptions<Data, R, P, T>, RouteHandler<Data, R, P, T>>,
	) {
		super({
			autoInit: false,
			name: "handler",
			color: chalk.blue.bold,
			propagate: false,
		});
		this.options = options as any;
		for (const key in this.options) {
			const k = key as keyof typeof this.options;
			const v = this.options[k];
			if (v instanceof Function) {
				this.options[k] = v.bind(this) as any;
			}
		}

		this.onInit.once(async () => {
			return this.options.init?.(this);
		});
		this.onDispose.once(async () => {
			await Promise.all(
				this.stores.values().map((s) => {
					s.subscribers.clear();
					return s.dispose();
				}),
			);
			return this.options.dispose?.(this);
		});
	}

	async getStore(path: p.Type<P>) {
		let store = this.stores.get(path);
		if (store) {
			//console.log(`Store ${id.replace(/\s+/g, " ")} exists`);
			await store.whenInitialized;
			return store;
		}

		store = await HandlerStore.create(this, path);
		store.onDispose.once(async () => {
			this.stores.delete(path);
		});
		return store;
	}
}
