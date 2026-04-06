// Called during the HTTP -> WebSocket upgrade handshake.
// Return an object to accept (becomes ws.getUserData()).
// Return false to reject with 401.

import { io } from "$lib/server/svelteio.js";

export default io.hooks;
