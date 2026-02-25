import type { Mutation } from "./utils/interceptor.ts";
import type { SerializedValue } from "./utils/types.ts";

export namespace IOEvents {
	export type S2C = {
		version: (version: string) => void;
		io_mutate: (path: string, batch: Mutation[]) => void;
	};
	export type C2S = {
		io_subscribe: (path: string) => void;
		io_unsubscribe: (path: string) => void;
		io_mutate: (path: string, batch: Mutation[]) => void;
	};
}

export namespace IOPackets {
	export type S2C<K extends keyof IOEvents.S2C = keyof IOEvents.S2C> =
		| {
				type: "event";
				id: string;
				event: K;
				args: Parameters<IOEvents.S2C[K]>;
		  }
		| {
				type: "ack";
				id: string;
				result: SerializedValue;
		  };

	export type C2S<K extends keyof IOEvents.C2S = keyof IOEvents.C2S> =
		| {
				type: "event";
				id: string;
				event: K;
				args: Parameters<IOEvents.C2S[K]>;
		  }
		| {
				type: "ack";
				id: string;
				result: SerializedValue;
		  };
}
