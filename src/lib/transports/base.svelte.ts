import { createEmitter } from "../utils/events.ts";
import type { TransportStrategy } from "./common.ts";

type SocketState = "connecting" | "connected" | "reconnecting" | "closed";
export abstract class ClientTransportAdapter<
	Strategy extends TransportStrategy = TransportStrategy,
> {
	state: SocketState = $state("closed");
	isConnected = $derived(this.state === "connected");
	onConnect = createEmitter();
	onDisconnect = createEmitter<(reason: string) => void>();
	onMessage = createEmitter<(message: string) => void>();

	constructor(public strategy: Strategy) {}

	abstract send(message: string): void;
	abstract close(): Promise<void>;
	abstract connect(): Promise<void>;
}
