import { createEmitter } from "./events.ts";
import { chalk, fmt, logger } from "./logging.ts";
import { sleep } from "./misc.ts";

export type Teardown<T extends any[] = any[]> =
	| void
	| undefined
	| AsyncDisposable
	| Disposable
	| ((...args: T) => Teardown<T> | Promise<Teardown<T>>)
	| Teardown<T>[];

const taskLogger = logger;

export abstract class Resource implements AsyncDisposable {
	public __resourceOptions = {
		autoInit: false,
		propagate: true,
		name: "",
		color: chalk.dim.bold,
	};

	#isInitializing = false;
	#isInitialized = false;
	#isDisposing = false;
	#isDisposed = false;
	#teardowns = [] as Teardown[];
	#initResolvers = [] as Function[];
	#disposeResolvers = [] as Function[];

	get logger() {
		return logger.tag(this.__resourceOptions.color(`[${this.__resourceOptions.name}]`));
	}

	onInit = createEmitter<() => Promise<Teardown>>();
	onDispose = createEmitter<() => Promise<Teardown>>();

	constructor(options?: Partial<typeof this.__resourceOptions>) {
		this.__resourceOptions = { ...this.__resourceOptions, ...options };
		if (!this.__resourceOptions.name) {
			this.__resourceOptions.name = this.constructor.name;
		}
		if (this.__resourceOptions.autoInit) {
			this.init();
		}
	}

	static findChildren(res: unknown, depth = 10): Resource[] {
		if (depth === 0) return [];
		const nodes: unknown[] = (res = Array.isArray(res) ? res : [res]);
		return nodes.flatMap((node) => {
			if (!node || typeof node !== "object") return [];
			return Object.values(node).flatMap((v) => {
				if (v instanceof Resource) return [v];
				if (v instanceof Map) return this.findChildren(v.values(), depth - 1);
				return this.findChildren(v, depth - 1);
			});
		});
	}

	static scaffold<T extends any[] = any[]>(teardown?: Teardown<T>, ...args: T) {
		return () => Resource.teardown(teardown, ...args);
	}

	static async teardown<T extends any[] = any[]>(teardown?: Teardown<T>, ...args: T) {
		if (!teardown) return;

		const tasks: Teardown[] = Array.isArray(teardown) ? teardown : [teardown];

		await Promise.all(
			tasks
				.flat()
				.filter((t) => !!t)
				.map(async (task) => {
					if (Symbol.asyncDispose in task || Symbol.dispose in task) {
						await Resource.teardown(
							[
								(task as any)[Symbol.asyncDispose]?.bind(task),
								(task as any)[Symbol.dispose]?.bind(task),
							],
							...args,
						);
					} else if (typeof task === "function") {
						await Resource.teardown(await task(...args), ...args);
					}
				}),
		);
	}

	async init() {
		if (this.isInitialized || this.#isInitializing) return this.whenInitialized;
		this.#isInitializing = true;
		await sleep(0);
		await taskLogger.task(`initializing ${this.__resourceOptions.name}`, async () => {
			this.#teardowns.push(...(await this.onInit.emit()));
			if (this.__resourceOptions.propagate) {
				for (const child of Resource.findChildren(this)) {
					await child.init();
				}
			}
			this.#isInitialized = true;
		});
		this.#initResolvers.forEach((res) => res());
	}

	get whenInitialized() {
		if (this.isInitialized) return Promise.resolve();
		return new Promise((res) => this.#initResolvers.push(res));
	}

	get whenDisposed() {
		if (this.isDisposed) return Promise.resolve();
		return new Promise((res) => this.#disposeResolvers.push(res));
	}

	get isAlive() {
		return this.#isInitialized && !this.#isDisposed;
	}

	get isInitialized() {
		return this.#isInitialized;
	}

	get isDisposed() {
		return this.#isDisposed;
	}

	async [Symbol.asyncDispose]() {
		await this.dispose();
	}

	async dispose() {
		if (this.isDisposed || this.#isDisposing) return this.whenDisposed;
		this.#isDisposing = true;
		await taskLogger.task(`disposing ${this.__resourceOptions.name}`, async () => {
			if (this.__resourceOptions.propagate)
				await Resource.teardown(Resource.findChildren(this));
			await Resource.teardown([...this.#teardowns, await this.onDispose.emit()]);
			this.#teardowns = [];
			this.#isDisposed = true;
		});
		this.#disposeResolvers.forEach((res) => res());
	}

	useResource<T extends Teardown>(resource: Teardown): Promise<T>;
	useResource<P extends Teardown[]>(...resources: P): Promise<P>;
	async useResource(head: Teardown, ...tail: Teardown[]) {
		if (this.isDisposed) {
			Resource.teardown([head, ...tail]);
		} else {
			this.#teardowns.push(head, ...tail);
			for (const r of [head, ...tail]) {
				if (r instanceof Resource) {
					if (this.isAlive) {
						await r.init();
					} else if (!this.isInitialized) {
						this.onInit.once(async () => {
							await r.init();
						});
					}
				}
			}
		}
		return tail.length > 0 ? [head, ...tail] : head;
	}
}

export abstract class Singleton extends Resource {
	private static _globalKey: symbol;
	private static _currentInstance: any; // module-level cache

	static async get<This extends new (...args: any[]) => Singleton>(
		this: This,
		...args: Partial<ConstructorParameters<typeof this>>
	): Promise<InstanceType<This>> {
		// Module-level cache first
		let instance = (this as any)._currentInstance as InstanceType<This> | undefined;
		if (instance) return instance;

		// Check global HMR cache
		const _key = ((this as any)._globalKey ??= Symbol.for(this.name));
		const extendedGlobal = globalThis as typeof globalThis & Record<symbol, InstanceType<This>>;
		instance = extendedGlobal[_key];
		if (instance) {
			await instance.dispose();
		}

		// Create new instance with arguments
		instance = new this(...args) as InstanceType<This>;
		extendedGlobal[_key] = instance;
		(this as any)._currentInstance = instance;

		await instance.init();
		return instance;
	}
}
