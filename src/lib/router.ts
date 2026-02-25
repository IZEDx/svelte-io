import { type HandlerOptions, type HandlerStore, RouteHandler } from "./handler.js";
import { path, Resource } from "./utils/index.ts";
import type { UnionToIntersection } from "./utils/types.ts";
import { SvelteIOServer } from "./svelteio.server.ts";
import type { ServerSocket } from "./transports/base.server.ts";

export type RouteDef<Data, R extends Router<Data, any>, D, P extends string = ""> = {
	[K in keyof D]: D[K] extends HandlerOptions<any, any, any, infer T>
		? HandlerOptions<Data, R, `${P}/${Extract<K, string>}`, T>
		: RouteDef<Data, R, D[K], `${P}/${Extract<K, string>}`>;
};

type FlattenedHandlerMap<Data, R extends Router<any, any>, Def> =
	Def extends HandlerOptions<Data, R, infer P, infer T>
		? { [_ in P as path.Type<P>]: RouteHandler<Data, R, P, T> }
		: UnionToIntersection<
				{
					[K in keyof Def]: FlattenedHandlerMap<Data, R, Def[K]>;
				}[keyof Def]
			>;

export class Router<Data, Def extends RouteDef<Data, Router<Data, Def>, Def>> extends Resource {
	handlerMap = {} as FlattenedHandlerMap<Data, Router<Data, Def>, Def>;
	handlers = [] as RouteHandler<
		Data,
		Router<Data, Def>,
		ValidPaths<this>,
		HandlerAtPath<this, ValidPaths<this>>
	>[];

	constructor(
		public io: SvelteIOServer<Data>,
		public readonly routes: Def,
	) {
		super({
			name: "svelteio-router",
			autoInit: false,
		});

		this.#setupHandlers(routes);

		this.onInit(async () => {
			for (const handler of this.handlers) {
				await handler.init();
			}
			return [
				this.io.on("io_subscribe", async (socket, path) => {
					await using store = await this.getStore(path as ValidPaths<this>);
					await store.subscribeActor(socket);
				}),
				this.io.on("io_unsubscribe", async (socket, path) => {
					await using store = await this.getStore(path as ValidPaths<this>);
					await store.unsubscribeActor(socket);
				}),
				this.io.on("io_mutate", async (socket, path, batch) => {
					await using store = await this.getStore(path as ValidPaths<this>);
					await store.mutate(batch, socket);
				}),
				this.io.onDisconnect(async (socket) => {
					for (const store of this.handlers.flatMap((h) => [...h.stores.values()])) {
						await store.unsubscribeActor(socket);
					}
				}),
			];
		});
	}

	#setupHandlers(def: RouteDef<Data, Router<Data, Def>, any>, p = "/") {
		for (const key in def) {
			const v = def[key];
			if ("query" in v && v.query instanceof Function) {
				const handler = new RouteHandler<Data, Router<Data, Def>, any, any>(
					this,
					p,
					v as any,
				);
				this.useResource(handler);
				this.handlers.push(handler as any);
				(this.handlerMap as any)[key] = handler;
			} else {
				this.#setupHandlers(v as any, path.join(p, key));
			}
		}
	}

	getHandler<P extends ValidPaths<this>>(p: P): HandlerAtPath<this, P> {
		return this.handlers.find((h) => path.match(h.path, p)) as any;
	}

	getStore<P extends ValidPaths<this>>(p: P): Promise<StoreAtPath<this, P>> {
		const handler = this.getHandler(p) as any;
		return handler.getStore(p);
	}
}

export type ValidPaths<R extends Router<any, any>> = keyof R["handlerMap"] & string;
export type HandlerAtPath<R extends Router<any, any>, P extends ValidPaths<R>> = R["handlerMap"][P];
export type StoreAtPath<R extends Router<any, any>, P extends ValidPaths<R>> =
	HandlerAtPath<R, P> extends RouteHandler<infer Data, R, infer PP, infer T>
		? HandlerStore<Data, R, PP, T>
		: never;
export type RouterData<R extends Router<any, any>> =
	R extends Router<infer Data, any> ? Data : never;
