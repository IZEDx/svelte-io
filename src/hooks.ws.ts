// Called during the HTTP -> WebSocket upgrade handshake.
// Return an object to accept (becomes ws.getUserData()).
// Return false to reject with 401.

import { io } from "$lib/server/index.js";

export const { close, message, open, subscribe, unsubscribe, upgrade } = io.hooks((ctx) => {
	return {
		name: "Hello",
	};
});
