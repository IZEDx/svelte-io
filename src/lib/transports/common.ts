export type WebsocketStrategy = {
	type: "websocket";
	url: string;
};

export type SSEStrategy = {
	type: "sse";
	url: string;
};

export type TransportStrategy =
	| WebsocketStrategy
	| SSEStrategy
	| {
			type: "invalid";
	  };

export const SVELTEIO_PATH = "/svelte.io";
