import { extract } from "runed";
import {
	Queue,
	Resource,
	events,
	interceptor,
	misc,
	path,
	type MaybeGetter,
	type MaybePromise,
} from "./index.ts";

type MutationListener<Context> = (
	mutation: interceptor.Mutation,
	ctx: Context,
) => MaybePromise<void>;
/**
 * Generic store that fully supports schema, serializable values,
 * granular reactivity via interceptor, and mutation events.
 */
export class Store<T, Context = unknown> {
	/** internal raw state */
	protected _internal = {} as {
		state: T;
	};

	#history = new misc.RingArray<interceptor.Mutation>(50);
	#writeQueue = new Queue();
	#onMutation: MutationListener<Context>;
	#defaultContext: MaybeGetter<Context>;

	name = "store-" + interceptor.createId();

	constructor(
		defaultValue: T,
		defaultContext: MaybeGetter<Context>,
		onMutation: MutationListener<Context>,
	) {
		this.#onMutation = onMutation;
		this.#defaultContext = defaultContext;
		this._internal.state = defaultValue;
	}

	withContext(ctx: Context) {
		return interceptor.intercept(this._internal, (mutation) => {
			this.#history.push(mutation);
			this.#writeQueue.add(async () => {
				return this.#onMutation?.(
					{
						...mutation,
						path: path.join(...path.split(mutation.path).slice(1)),
					},
					ctx,
				);
			});
			return interceptor.pass(); // never block, never override by default
		});
	}

	/** Exposed state wrapped in the interceptor */
	get state(): T {
		return this.withContext(extract(this.#defaultContext)).state;
	}

	set state(v: T) {
		this.withContext(extract(this.#defaultContext)).state = v;
	}

	mutate(batch: interceptor.Mutation[], ctx?: Context | null) {
		for (const mutation of batch) {
			if (this.#history.find((m) => m.id === mutation.id)) {
				continue;
			}
			const p = ["state", ...path.split(mutation.path)];
			const prop = p[p.length - 1];
			const target: any = p
				.slice(0, -1)
				.reduce((obj: any, key) => obj?.[key], this._internal);

			if (!target) continue;

			switch (mutation.type) {
				case "assign":
					//console.log("assign", target, prop, mutation.newValue);
					console.log(prop, mutation.value);
					target[prop] = mutation.value;
					break;
				case "delete":
					delete target[prop];
					break;
				case "splice":
					target[prop].splice(mutation.start, mutation.deleteCount, ...mutation.items);
			}

			this.#history.push(mutation);
			this.#writeQueue.add(async () => {
				return this.#onMutation?.(
					{ ...mutation, path: path.normalize(mutation.path) },
					ctx ?? extract(this.#defaultContext),
				);
			});
		}
		return this.#writeQueue.whenDone;
	}
}
