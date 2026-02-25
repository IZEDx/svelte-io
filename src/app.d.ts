// See https://svelte.dev/docs/kit/types#app.d.ts

import type { router } from "./routes/test.server.ts";

// for information about these interfaces
declare global {
	namespace App {
		type Router = typeof router;
		// interface Error {}
		interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
