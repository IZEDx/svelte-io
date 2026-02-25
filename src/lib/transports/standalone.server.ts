import type { SvelteIOServer, TransportAdapter } from "../svelteio.server.js";

type StandaloneOptions = {
	port?: number;
};

export function standalone<Data>(options: StandaloneOptions = {}): TransportAdapter<Data> {
	options.port = options.port ?? 3000;

	return async (io: SvelteIOServer<Data>) => {
		const bunServer = Bun.serve<any>({
			port: options.port,
			websocket: {
				// When client connects
				open: async (socket) => {
					if (io.isDisposed) return;
					try {
						io.logger.debug("new socket connecting...");
						await io.onConnect.emit(socket);
						io.logger.debug("new socket connected");
					} catch (e) {
						io.logger.error("error while handling connection", e);
					}
				},

				// When receiving message from client
				message: async (socket, message) => {
					if (io.isDisposed) return;
					if (typeof message !== "string") return;
					try {
						await io.onMessage.emit(socket, message);
					} catch (e) {
						io.logger.error("error while handling message", e);
					}
				},

				// When client disconnects
				close: async (socket, code, reason) => {
					if (!io.sockets.includes(socket)) return;
					try {
						io.logger.debug("socket disconnecting", code, reason);
						await io.onDisconnect.emit(socket, reason);
						io.logger.debug("socket disconnected");
					} catch (e) {
						io.logger.error("error while handling disconnection", e);
					}
				},
			},
			fetch(req, server) {
				// upgrade the request to a WebSocket
				if (server.upgrade(req)) {
					return; // do not return a Response
				}
				return new Response("Upgrade failed", { status: 500 });
			},
		});

		io.logger.info("websocket listening on", options.port);

		io.onDispose(async () => {
			await bunServer.stop(true);
			io.logger.info("websocket stopped");
		});

		return {
			type: "websocket",
			// TODO port check etc
			url: `ws://localhost:${options.port}`,
		};
	};
}
