import chalk from "chalk";
import { events, interceptor, misc, Store, type MaybePromise } from "../utils/index.ts";
import { io } from "./io.server.ts";
import type { ServerStoreContext, StateOptions, WS } from "./types.ts";

export class ServerStore<P extends string[] = string[], T = unknown> extends Store<
	T,
	ServerStoreContext<P, T>
> {
	subscribers = new Set<WS>();
	isLoading = false;
	isReady = false;
	isDestroyed = false;
	ready = new misc.Resolvable<boolean>();
	onDestroyed = events.createEmitter();

	constructor(
		name: string,
		public options: StateOptions<P, T>,
		public params: P,
	) {
		super(
			options.default ?? ({} as T),
			() => ({
				store: this,
			}),
			async (m, ctx) => {
				if (this.isDestroyed) return;
				if (!ctx.isLoad) await this.options.mutate?.call(ctx, m);

				io.publish(this.name, "mutate", [m]);
			},
		);
		this.name = name;
	}

	async load(force?: boolean, sender?: WS | null): Promise<T> {
		if (this.isDestroyed)
			throw new Error("Attempting to load store that waas already destroyed: " + this.name);
		if (this.isLoading) {
			await this.ready;
			return this.state;
		}
		if (this.isReady && !force) return this.state;
		io.logger.debug(chalk.magenta(this.name), chalk.yellow("is loading..."));
		this.ready = new misc.Resolvable<boolean>();
		this.isLoading = true;
		this.isReady = false;
		const ctx: ServerStoreContext<P, T> = {
			store: this,
			socket: sender,
			locals: sender?.getUserData(),
			isLoad: true,
		};
		const result = await this.options.query.call(ctx, ...this.params);
		const proxy = this.withContext(ctx);
		proxy.state = result;
		io.logger.debug(chalk.magenta(this.name), chalk.green.bold("finished loading"));
		this.isReady = true;
		this.isLoading = false;
		this.ready.resolve(true);
		return proxy.state;
	}

	async addSubscriber(ws: WS) {
		if (this.isDestroyed) return;
		clearTimeout(this.#deferDestroy);
		this.subscribers.add(ws);
		await this.load(false, ws);
		io.publish(
			this.name,
			"mutate",
			[
				{
					id: interceptor.createId(),
					path: "/",
					type: "assign",
					value: this._internal.state,
				},
			],
			ws,
		);
		io.logger.debug(
			chalk.magenta(this.name),
			chalk.green("added subscriber"),
			chalk.blue(ws.getUserData()._ioid),
		);
	}

	#deferDestroy: any;
	async deleteSubscriber(ws: WS) {
		clearTimeout(this.#deferDestroy);
		this.subscribers.delete(ws);
		io.logger.debug(
			chalk.magenta(this.name),
			chalk.red("deleted subscriber"),
			chalk.blue(ws.getUserData()._ioid),
		);

		if (this.subscribers.size === 0) {
			this.#deferDestroy = setTimeout(() => {
				this.destroy();
			}, this.options.keepAlive ?? 10_000);
		}
	}

	destroy(force = false) {
		if ((this.subscribers.size > 0 || this.#refs > 0) && !force) return;
		this.isDestroyed = true;
		this.subscribers.clear();
		this._internal.state = null as any;
		this.onDestroyed.emit();
		io.logger.debug(chalk.magenta(this.name), chalk.red.bold("was destroyed"));
	}

	#refs = 0;
	ref() {
		this.#refs++;
		clearTimeout(this.#deferDestroy);
	}

	unref() {
		this.#refs = Math.max(0, this.#refs - 1);
		if (this.#refs <= 0) {
			clearTimeout(this.#deferDestroy);
			this.#deferDestroy = setTimeout(() => {
				this.destroy();
			}, this.options.keepAlive ?? 10_000);
		}
	}

	async use<R>(cb: (state: T, store: ServerStore<P, T>) => MaybePromise<R>, sender?: WS | null) {
		this.ref();
		await this.load(false, sender);
		const result = await cb(this.state, this);
		this.unref();
		return result;
	}

	[Symbol.dispose]() {
		this.unref();
	}
}
