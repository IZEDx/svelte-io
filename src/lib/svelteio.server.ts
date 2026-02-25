import type { IOEvents, IOPackets } from "./types.ts";
import { type Teardown, Resource, type path, events, misc, json } from "./utils/index.ts";
import chalk from "chalk";
import { Router, type RouteDef } from "./router.ts";
import type { HandlerOptions, HandlerStore } from "./handler.ts";
import type { MaybeGetter, MaybePromise } from "./utils/types.ts";
import { resolveGetter } from "./utils/misc.ts";
import { SVELTEIO_PATH, type TransportStrategy } from "./transports/common.ts";
import { createId as cuid2 } from "@paralleldrive/cuid2";

export type ServerSocket<Data> = {
	id?: string;
	data: Data;
	send(message: string): void;
	close(): void;
};

export type ServerListener<Data, K extends keyof IOEvents.C2S = keyof IOEvents.C2S> = (
	socket: ServerSocket<Data>,
	...args: Parameters<IOEvents.C2S[K]>
) => MaybePromise<ReturnType<IOEvents.C2S[K]>>;

export type SocketFilter<Data> = (s: ServerSocket<Data>) => Promise<boolean> | boolean;

export type TransportAdapter<Data> = (io: SvelteIOServer<Data>) => MaybePromise<TransportStrategy>;

export class SvelteIOServer<Data> extends Resource {
	router?: Router<Data, any>;
	sockets: ServerSocket<Data>[] = [];
	version = cuid2();
	strategy: TransportStrategy = { type: "invalid" };

	private listeners = new Map<keyof IOEvents.C2S, ServerListener<Data>[]>();
	private ackListeners = new Map<string, Function>();

	onConnect = events.createEmitter<(socket: ServerSocket<Data>) => Promise<void>>();
	onDisconnect =
		events.createEmitter<(socket: ServerSocket<Data>, reason: string) => Promise<void>>();
	onMessage =
		events.createEmitter<(socket: ServerSocket<Data>, message: string) => Promise<void>>();

	static async create<Data = any>(
		adapter: TransportAdapter<Data>,
	): Promise<SvelteIOServer<Data>> {
		const io = new SvelteIOServer<Data>();
		await io.init();
		io.strategy = await adapter(io);
		return io;
	}

	private constructor() {
		super({
			name: "io",
			color: chalk.yellow.bold,
		});

		this.onInit.once(async () => {
			return [
				this.onConnect(async (socket) => {
					socket.id = socket.id ?? cuid2();
					this.sockets.push(socket);
					this.emit([socket], "version", this.version);
				}),
				this.onDisconnect(async (socket) => {
					this.sockets = this.sockets.filter((s) => s !== socket);
				}),
				this.onMessage(async (socket, message) => {
					const packet = json.parse<IOPackets.C2S>(message);
					if (packet.type === "ack") {
						const listener = this.ackListeners.get(packet.id);
						this.ackListeners.delete(packet.id);
						try {
							await listener?.(packet.result);
						} catch (e) {
							console.error("Error on incoming ack", e);
						}
					} else {
						this.listeners.get(packet.event)?.map(async (listener) => {
							try {
								const result = await listener(socket, ...packet.args);
								socket.send(
									json.stringify({
										type: "ack",
										id: packet.id,
										result,
									}),
								);
							} catch (e) {
								console.error("Error on incoming message", e);
							}
						});
					}
				}),
				misc.createLoop(30_000, () => {
					this.sockets.forEach(async (socket) => {
						const timeout = setTimeout(() => {
							socket.close();
						}, 10_000);
						const ack = await this.emit([socket], "version", this.version);
						clearTimeout(timeout);
					});
				}),
				() => {
					this.listeners.clear();
					this.sockets = [];
				},
			];
		});
	}

	get hasConnections() {
		return this.sockets.length > 0;
	}

	async createRouter<Def extends RouteDef<Data, Router<Data, Def>, Def>>(
		routes: Def,
	): Promise<Router<Data, Def>> {
		this.router = new Router(this, routes);
		await this.useResource(this.router);
		return this.router;
	}

	createHandler<
		R extends Router<any, any>,
		P extends path.Path,
		Q extends (
			store: HandlerStore<Data, R, P, any>,
			sender?: ServerSocket<Data>,
		) => MaybePromise<any>,
	>(
		handler: MaybeGetter<
			Omit<HandlerOptions<Data, R, P, Awaited<ReturnType<Q>>>, "query"> & {
				query: Q;
			}
		>,
	): HandlerOptions<Data, R, P, Awaited<ReturnType<Q>>> {
		return resolveGetter(handler as any);
	}

	on<K extends keyof IOEvents.C2S>(event: K, listener: ServerListener<Data, K>): Teardown {
		if (this.isDisposed) return;

		if (!this.listeners.has(event)) {
			this.listeners.set(event, []);
		}

		this.listeners.get(event)?.push(listener);

		return () => {
			const listeners = this.listeners.get(event);
			if (listeners) {
				this.listeners.set(
					event,
					listeners.filter((l) => l !== listener),
				);
			}
		};
	}

	async emit<K extends keyof IOEvents.S2C>(
		target: SocketFilter<Data> | ServerSocket<Data>[],
		event: K,
		...args: Parameters<IOEvents.S2C[K]>
	): Promise<ReturnType<IOEvents.S2C[K]> | void> {
		if (this.isDisposed) return;
		let sockets = [] as ServerSocket<Data>[];

		if (target instanceof Array) {
			sockets = target;
		} else if (typeof target === "function") {
			sockets = (
				await Promise.all(
					this.sockets.map(async (sock) => {
						const pass = await target(sock);
						return pass ? sock : undefined;
					}),
				)
			).filter((s) => !!s);
		}

		const id = cuid2();
		for (const sock of sockets) {
			sock.send(
				json.stringify({
					type: "event",
					id,
					event,
					args,
				}),
			);
		}

		return new Promise<ReturnType<IOEvents.S2C[K]>>((res) => {
			this.ackListeners.set(id, res);
		});
	}

	handle = async (request: Request): Promise<Response | null> => {
		const url = new URL(request.url);

		if (!url.pathname.startsWith(SVELTEIO_PATH)) return null;
		return Response.json({
			transport: this.strategy,
			handlers: Object.fromEntries(
				this.router?.handlers.map((h) => [h.path, h.options.default]) ?? [],
			),
		});
	};
}

export const createServer = SvelteIOServer.create;
