import type { MaybePromise } from "bun";
import { sleep } from "./misc.ts";

export interface QueueOptions<T, R = any> {
	process?: (item: T) => MaybePromise<R>;
	autoProcess?: boolean;
	interval?: number;
}

export class Queue<T = Function, R = any> {
	#items: T[] = [];

	constructor(public options?: QueueOptions<T, R>) {}

	#wait?: Promise<void>;
	#results = [] as R[];

	get whenDone() {
		return this.#wait;
	}

	get length() {
		return this.#items.length;
	}

	get hasItems() {
		return this.#items.length > 0;
	}

	async processNext() {
		if (!this.hasItems) return;
		const next = this.#items.shift() as T;

		let result;
		if (this.options?.process) {
			result = this.options.process(next);
		} else if (typeof next === "function") {
			result = next();
		}
		if (this.#wait) this.#results.push(result);
		return result;
	}

	async processAll() {
		if (!this.#wait) {
			this.#results = [];
			this.#wait = (async () => {
				while (this.hasItems) {
					await Promise.all([this.processNext(), sleep(this.options?.interval ?? 0)]);
				}
				this.#wait = undefined;
			})();
		}
		await this.#wait;
		return this.#results;
	}

	add(...items: T[]) {
		for (const item of items) {
			this.#items.push(item);
		}
		if (this.options?.autoProcess ?? true) {
			return this.processAll();
		}
	}
}
