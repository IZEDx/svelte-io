import { join, type Path } from "./path.ts";
import { init } from "@paralleldrive/cuid2";

export const createId = init({
	// A custom random function with the same API as Math.random.
	// You can use this to pass a cryptographically secure random function.
	random: Math.random,
	// the length of the id
	length: 10,
	// A custom fingerprint for the host environment. This is used to help
	// prevent collisions when generating ids in a distributed system.
	fingerprint: "mutation-sdh27dcs",
});

export type Mutation =
	| {
			id: string;
			type: "assign";
			path: Path;
			value: unknown;
	  }
	| {
			id: string;
			type: "delete";
			path: Path;
	  }
	| {
			id: string;
			type: "splice";
			path: Path;
			start: number;
			deleteCount: number;
			items: unknown[];
	  };

export function pass() {
	return { type: "pass" } as const;
}
export function block() {
	return { type: "block" } as const;
}
export function override(value: unknown) {
	return { type: "override", value } as const;
}

type InterceptionResult =
	| ReturnType<typeof pass>
	| ReturnType<typeof block>
	| ReturnType<typeof override>;

type WriteInterceptor = (e: Mutation) => InterceptionResult;

const ARRAY_MUTATORS = new Set(["push", "pop", "shift", "unshift", "splice"]);

export function intercept<T extends object>(value: T, onMutation: WriteInterceptor, path = "/"): T {
	if (!value || typeof value !== "object") return value;

	return new Proxy(value, {
		get(target, prop, receiver) {
			const v = Reflect.get(target, prop, receiver);
			if (typeof prop === "symbol" || (target as any)?.[prop] instanceof Date) return v;

			// ---- ARRAY SPECIAL CASE ----
			if (Array.isArray(target) && typeof prop === "string" && ARRAY_MUTATORS.has(prop)) {
				return (...args: any[]) => {
					const arr = target as unknown[]; // raw array
					let start = 0;
					let deleteCount = 0;
					let items: unknown[] = [];

					switch (prop) {
						case "push":
							start = arr.length;
							deleteCount = 0;
							items = args;
							break;

						case "pop":
							if (arr.length === 0) return undefined;
							start = arr.length - 1;
							deleteCount = 1;
							items = [];
							break;

						case "shift":
							if (arr.length === 0) return undefined;
							start = 0;
							deleteCount = 1;
							items = [];
							break;

						case "unshift":
							start = 0;
							deleteCount = 0;
							items = args;
							break;

						case "splice":
							start = args[0];
							deleteCount = args[1] ?? arr.length - start;
							items = args.slice(2);
							break;
					}

					const result = onMutation({
						id: createId(),
						type: "splice",
						path,
						start,
						deleteCount,
						items,
					});

					if (result.type === "block") return undefined;

					if (result.type === "override") {
						// override replaces *items*
						items = Array.isArray(result.value) ? result.value : [];
					}

					return Array.prototype.splice.apply(arr, [start, deleteCount, ...items]);
				};
			}

			// ---- NORMAL OBJECT / ARRAY ACCESS ----
			if (v && typeof v === "object") {
				if (Array.isArray(target)) {
					try {
						return intercept(v, onMutation, join(path, prop));
					} catch {}
				}
				return intercept(v, onMutation, join(path, prop));
			}

			return v;
		},

		set(target, prop, value, receiver) {
			if (typeof prop !== "symbol") {
				const result = onMutation({
					id: createId(),
					type: "assign",
					path: join(path, prop),
					value,
				});

				if (result.type === "block") return false;
				if (result.type === "override") value = result.value;
			}
			return Reflect.set(target, prop, value, receiver);
		},

		deleteProperty(target, prop) {
			if (typeof prop !== "symbol") {
				const result = onMutation({
					id: createId(),
					type: "delete",
					path: join(path, prop),
				});

				if (result.type === "block") return false;
			}
			return Reflect.deleteProperty(target, prop);
		},
	});
}
