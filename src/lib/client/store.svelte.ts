import { type interceptor, Store, json } from "../utils/index.ts";
import { io } from "./io.svelte.ts";
import { extract, type MaybeGetter } from "runed";

export type ClientStoreContext = {
	fromServer: boolean;
};

export class ClientStore<P extends string[], T> extends Store<T, ClientStoreContext> {
	params = [] as any as P;
	#internal = $state({ state: undefined as T });

	constructor(name: MaybeGetter<string>, params: MaybeGetter<P>) {
		super({} as any, { fromServer: false }, (m, ctx) => {
			if (ctx.fromServer) return;
			io.publish(this.name, "mutate", [m]);
		});
		this._internal = this.#internal;
		this.params = extract(params);
		this.name = [extract(name), ...this.params.map(encodeURIComponent)].join("/");
		$effect(() => {
			this.params = extract(params);
			this.name = [extract(name), ...this.params.map(encodeURIComponent)].join("/");
			return io.on(this.name, "mutate").subscribe((e) => {
				if (!e) return;
				const batch: interceptor.Mutation[] =
					typeof e.data === "string" ? json.parse(e.data) : (e.data as any);
				if (!batch) return;
				this.mutate(batch, { fromServer: true });
			});
		});
	}
}
