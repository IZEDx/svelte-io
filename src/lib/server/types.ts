import type { interceptor, MaybePromise, Store } from "../utils/index.ts";
import type { WebSocket } from "svelte-adapter-uws";
import type { ServerStore } from "./store.server.ts";

export type BoundMethods<T, This> = T extends {}
	? {
			[K in keyof T]: T[K] extends (...args: infer P) => infer R
				? (this: This, ...args: P) => R
				: T[K];
		}
	: never;

export type TopicMessage<T = any> = {
	topic: string;
	event: string;
	data: T;
};

export type UserData = App.Locals & {
	_ioid: string;
};
export type WS = WebSocket<UserData>;

export type ServerStateFactory<O extends StateOptions<any, any> = StateOptions<any, any>> = ((
	...args: StateParams<O>
) => ServerStore<StateParams<O>, StateType<O>>) & {
	_name: string;
	_options: O;
};

export type StateFactory<O extends StateOptions<any, any> = StateOptions<any, any>> = ((
	...args: StateParams<O>
) => Store<StateType<O>, any>) & {
	_name: string;
};

export type Permission = "none" | "read" | "write" | "all";

export type ServerStoreContext<P extends string[] = string[], T = unknown> = {
	store: ServerStore<P, T>;
	socket?: WS | null;
	locals?: UserData;
	isLoad?: boolean;
};

export type StateOptions<P extends string[], T> = {
	default?: T;
	keepAlive?: number;
	authorize?(sender: WS, params: P): Permission;
	query: (this: ServerStoreContext<P, T>, ...params: P) => MaybePromise<T>;
	mutate?(this: ServerStoreContext<P, T>, mutation: interceptor.Mutation): MaybePromise<void>;
};
export type StateParams<O extends StateOptions<any, any>> = Parameters<O["query"]>; //extends [any, ...infer P] ? P & string[] : never;
export type StateType<O extends StateOptions<any, any>> = Awaited<ReturnType<O["query"]>>;
