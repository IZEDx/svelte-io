import type { WebSocket } from "uWebSockets.js";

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
