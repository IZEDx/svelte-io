import { Resource, events, interceptor, path } from "./index.ts";
import type { MaybePromise } from "bun";

/**
 * Generic store that fully supports schema, serializable values,
 * granular reactivity via interceptor, and mutation events.
 */
export class Store<T, Data = unknown> extends Resource {
	/** internal raw state */
	protected _internal = {} as {
		state: T;
	};

	onMutation =
		events.createEmitter<(mutation: interceptor.Mutation, data: Data) => MaybePromise<void>>();

	get name() {
		return this.__resourceOptions.name;
	}

	set name(v: string) {
		this.__resourceOptions.name = v;
	}

	constructor() {
		super({ autoInit: true, propagate: true });
	}

	get _intercepted() {
		return interceptor.intercept(this._internal, (mutation) => {
			this.onMutation.emit(
				{
					...mutation,
					path: path.join(...path.split(mutation.path).slice(1)),
				},
				null as any,
			);
			return interceptor.pass(); // never block, never override by default
		});
	}

	/** Exposed state wrapped in the interceptor */
	get state(): T {
		return this._intercepted.state;
	}

	set state(v: T) {
		this._intercepted.state = v;
	}

	mutate(batch: interceptor.Mutation[], data: Data) {
		for (const mutation of batch) {
			const p = path.join("state", mutation.path);
			const prop = p[p.length - 1];
			const target: any = path
				.split(p)
				.slice(0, -1)
				.reduce((obj: any, key) => obj?.[key], this._internal);

			if (!target) continue;

			switch (mutation.type) {
				case "assign":
					//console.log("assign", target, prop, mutation.newValue);
					target[prop] = mutation.value;
					break;
				case "delete":
					delete target[prop];
					break;
				case "splice":
					target[prop].splice(mutation.start, mutation.deleteCount, ...mutation.items);
			}

			this.onMutation.emit({ ...mutation, path: path.normalize(mutation.path) }, data);
		}
	}
}
