import { connect, on } from "svelte-adapter-uws/client";
import { json } from "../utils/index.ts";
import { ClientStore } from "./store.svelte.ts";
import { extract, type MaybeGetter } from "runed";

export class SvelteIO {
	handlers = new Map<string, any>();
	socket = connect();
	on = on;

	constructor() {
		this.socket.events.subscribe((e) => {
			console.log("<", e);
		});
	}

	state(name: MaybeGetter<string>) {
		return (...args: MaybeGetter<string>[]) => {
			return new ClientStore(name, () => args.map(extract) as string[]);
		};
	}

	publish(topic: string, event: string, data: any) {
		this.socket.sendQueued({
			topic,
			event,
			data: json.stringify(data),
		});
	}
}

export const io = new SvelteIO();
