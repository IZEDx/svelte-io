import { misc, events } from "../utils/index.ts";
import { ClientTransportAdapter } from "./base.svelte.ts";
import type { WebsocketStrategy } from "./common.ts";

export class WebsocketClientTransport extends ClientTransportAdapter<WebsocketStrategy> {
	socket?: WebSocket;

	send(message: string) {
		this.socket?.send(message);
	}

	async close() {
		this.socket?.close();
		this.state = "closed";
	}

	async connect() {
		this.socket?.close();
		if (this.state !== "closed") return;
		this.state = "connecting";

		/*
        try {
            const result = await fetch("/svelte.io/strategy");
            strategy = await result.text();
        } catch (e) {
            console.error("Error getting svelte.io strategy", e);
            await sleep(10_000);
            return this.connect();
        }
        */

		this.socket = new WebSocket(this.strategy.url);

		// Handle connection open
		this.socket.onopen = () => {
			this.state = "connected";
			this.onConnect.emit();
		};

		// Handle messages from server
		this.socket.onmessage = ({ data }) => {
			if (typeof data !== "string") return;
			this.onMessage.emit(data);
		};

		// Handle connection close
		this.socket.onclose = async ({ reason }) => {
			console.log("Disconnected from WebSocket server");
			this.onDisconnect.emit(reason);
			if (this.state !== "closed") {
				this.state = "reconnecting";
				console.log("Attempting to reconnect in 5 seconds...");
				await misc.sleep(5000);
				if (this.state === "reconnecting") {
					this.connect();
				}
			}
		};

		// Handle errors
		this.socket.onerror = async (event) => {
			console.error("WebSocket error:", event);
			this.state = "reconnecting";
			console.log("Attempting to reconnect in 5 seconds...");
			await misc.sleep(5000);
			if (this.state === "reconnecting") {
				this.connect();
			}
		};
	}
}
