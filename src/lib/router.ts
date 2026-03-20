import { type HandlerOptions, type HandlerStore, RouteHandler } from "./handler.js";
import { path, Resource } from "./utils/index.ts";
import type { UnionToIntersection } from "./utils/types.ts";
import { SvelteIOServer } from "./svelteio.server.ts";
import type { ServerSocket } from "./transports/base.server.ts";
import type { WebSocketHandler } from "svelte-adapter-uws";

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
	routeHandlerMap = {} as FlattenedHandlerMap<Data, Router<Data, Def>, Def>;
	routeHandlers = [] as RouteHandler<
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

		this.#setupRouteHandlers(routes);

		this.onInit(async () => {
			for (const handler of this.routeHandlers) {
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
					for (const store of this.routeHandlers.flatMap((h) => [...h.stores.values()])) {
						await store.unsubscribeActor(socket);
					}
				}),
			];
		});
	}

	#setupRouteHandlers(def: RouteDef<Data, Router<Data, Def>, any>, p = "/") {
		for (const key in def) {
			const v = def[key];
			if ("query" in v && v.query instanceof Function) {
				const handler = new RouteHandler<Data, Router<Data, Def>, any, any>(
					this,
					p,
					v as any,
				);
				this.useResource(handler);
				this.routeHandlers.push(handler as any);
				(this.routeHandlerMap as any)[key] = handler;
			} else {
				this.#setupRouteHandlers(v as any, path.join(p, key));
			}
		}
	}

	handlers: WebSocketHandler<Data> = {
		subscribe: (ws, topic, ctx) => {
			(async () => {
				await using store = await this.getStore(topic as ValidPaths<this>);
			})();
			await store.subscribeActor(socket);
		},
		message(ws, ctx) {},
	};

	getRouteHandler<P extends ValidPaths<this>>(p: P): HandlerAtPath<this, P> {
		return this.routeHandlers.find((h) => path.match(h.path, p)) as any;
	}

	getStore<P extends ValidPaths<this>>(p: P): Promise<StoreAtPath<this, P>> {
		const handler = this.getRouteHandler(p) as any;
		return handler.getStore(p);
	}
}

export type ValidPaths<R extends Router<any, any>> = keyof R["routeHandlerMap"] & string;
export type HandlerAtPath<
	R extends Router<any, any>,
	P extends ValidPaths<R>,
> = R["routeHandlerMap"][P];
export type StoreAtPath<R extends Router<any, any>, P extends ValidPaths<R>> =
	HandlerAtPath<R, P> extends RouteHandler<infer Data, R, infer PP, infer T>
		? HandlerStore<Data, R, PP, T>
		: never;
export type RouterData<R extends Router<any, any>> =
	R extends Router<infer Data, any> ? Data : never;
