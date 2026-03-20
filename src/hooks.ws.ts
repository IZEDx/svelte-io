// Called during the HTTP -> WebSocket upgrade handshake.
// Return an object to accept (becomes ws.getUserData()).
// Return false to reject with 401.

import type {
	CloseContext,
	MessageContext,
	OpenContext,
	SubscribeContext,
	UpgradeContext,
} from "svelte-adapter-uws";
import type { WebSocket } from "uWebSockets.js";
import { createServer } from "$lib/svelteio.server.js";
import { standalone } from "$lib/transports/standalone.server.js";

type UserData = { test: boolean };
export const io = await createServer<UserData>(standalone());

export const router = await io.createRouter({
	test: {
		":id": io.createHandler({
			query: async (store, sender) => {
				// id is correctly inferred as string here
				return { result: store.params.id };
			},
			// handler functions here are properly code completed
			mutate: async (store, mut, sender) => {
				sender?.data.test;
			},
		}),
	},
	test2: {
		":id": io.createHandler({
			query: async ({ params }) => {},
			mutate: async ({ handler }) => {},
		}),
	},
});

// Omit this export to accept all connections.
export async function upgrade({ headers, cookies, url, remoteAddress }: UpgradeContext) {
	/*
	const sessionId = cookies.session_id;
	if (!sessionId) return false;

	const user = await validateSession(sessionId);
	if (!user) return false;

	// Whatever you return here is available as ws.getUserData()
	return { userId: user.id, name: user.name };
    */
	return {};
}

// Called when a connection is established
export function open(ws: WebSocket<UserData>, { platform }: OpenContext) {
	const { userId } = ws.getUserData();
	console.log(`User ${userId} connected`);

	// Subscribe this connection to a user-specific topic
	ws.subscribe(`user:${userId}`);
}

// Called when a message is received
// Note: subscribe/unsubscribe messages from the client store are
// handled automatically BEFORE this function is called
export function message(ws: WebSocket<UserData>, { data, isBinary }: MessageContext) {
	const msg = JSON.parse(Buffer.from(data).toString());
	console.log("Got message:", msg);
}

// Called when a client tries to subscribe to a topic (optional)
// Return false to deny the subscription
export function subscribe(ws: WebSocket<UserData>, topic: string, { platform }: SubscribeContext) {
	const { role } = ws.getUserData();
	// Only admins can subscribe to admin topics
	if (topic.startsWith("admin") && role !== "admin") return false;
}

// Called when the connection closes
export function close(ws: WebSocket<UserData>, { code, message, platform }: CloseContext) {
	const { userId } = ws.getUserData();
	console.log(`User ${userId} disconnected`);
}
