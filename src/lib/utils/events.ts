import type { MaybePromise } from "bun";
import type { Teardown } from "./resource.ts";

type Listener<P extends any[] = any[], R = any> = (...args: P) => R;

export interface TypedEventEmitter<F extends Listener> {
	(listener: F): Teardown;
	emit(
		...args: Parameters<F>
	): ReturnType<F> extends Promise<infer R> ? Promise<R[]> : ReturnType<F>[];
	once(listener: F): Teardown;
}

export function createEmitter<F extends Listener>(): TypedEventEmitter<F> {
	let listeners = [] as F[];

	const subscribe = ((listener: F) => {
		listeners.push(listener);
		return () => {
			listeners = listeners.filter((l) => l !== listener);
		};
	}) as TypedEventEmitter<F>;

	subscribe.emit = (...args: Parameters<F>): any => {
		const results = listeners.map((listener) => listener(...args));
		if (results.find(() => true) instanceof Promise) return Promise.all(results);
		return results;
	};

	subscribe.once = (listener: F) => {
		const _listener = (...args: Parameters<F>) => {
			listeners = listeners.filter((l) => l !== _listener);
			return listener(...args) as ReturnType<F>;
		};
		return subscribe(_listener as F);
	};

	return subscribe;
}
