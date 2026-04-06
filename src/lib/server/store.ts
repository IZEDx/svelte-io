import { Queue, type interceptor } from "../utils/index.ts";
import { Store } from "../utils/store.ts";
import type { ServerStateHandler } from "./handler.ts";
import { io, type WS } from "./svelteio.ts";

export class ServerStore<P extends string[], T> extends Store<T, WS | null> {
	#writeQueue = new Queue();
	id: string;

	constructor(
		public handler: ServerStateHandler<P, T>,
		public params: P,
	) {
		super();
		this.id = [handler.name, ...params].map(encodeURIComponent).join("/");

		this.onInit.once(async () => {
			await this.load();
			return [
				this.onMutation((m, sender) => {
					this.#writeQueue.add(async () => {
						await this.handler.options.mutate?.(m);
						if (!sender) io.platform?.publish(this.id, "mutate", [m]);
					});
				}),
			];
		});
	}

	async load(): Promise<T> {
		const result = await this.handler.options.query(...this.params);
		this.state = result;
		return result;
	}

	async mutate(batch: interceptor.Mutation[], sender: WS | null = null): Promise<void> {
		super.mutate(batch, sender);
		await this.#writeQueue.whenDone;
	}
	/*
	async dispose() {
		if (this.subscribers.size === 0) {
			await super.dispose();
		}
	}
        */
}
