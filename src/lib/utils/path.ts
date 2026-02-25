import type { Assert } from "./types.ts";

export type Path = string;

export type Params<T extends Path> = T extends `${infer _Start}:${infer Param}/${infer Rest}`
	? Params<`/${Rest}`> & { [K in Param]: string }
	: T extends `${infer _Start}:${infer Param}`
		? { [K in Param]: string }
		: {};

const testParams: Assert<Params<"/test/:id/lol">, { id: string }> = true;

export type Type<T extends Path> = T extends `${infer Start}:${infer Param}/${infer Rest}`
	? `${Start}${string}/${Type<`${Rest}`>}`
	: T extends `${infer Start}:${infer Param}`
		? `${Start}${string}`
		: T;

const testPathType: Assert<Type<"/test/:id/lol/:test">, `/test/${string}/lol/${string}`> = true;

export function join(...paths: Path[]): Path {
	return ("/" + paths.join("/")).replace(/\/+/g, "/");
}

export function split(path: Path): Path[] {
	return path.split("/").filter(Boolean);
}

export function normalize(path: Path): Path {
	return join(...split(path));
}

export function match<P extends Path>(pathDef: P, input: Path): input is Type<P> {
	const params: Record<string, string> = {};
	const pathParts = split(pathDef);
	const inputParts = split(input);

	if (pathParts.length > inputParts.length) {
		return false;
	}

	for (let i = 0; i < pathParts.length; i++) {
		if (pathParts[i] !== inputParts[i] && !pathParts[i].startsWith(":")) {
			return false;
		}
	}

	return true;
}

export function parse<P extends Path>(pathDef: P, input: Type<P>): Params<P> {
	const params: Record<string, string> = {};
	const pathParts = split(pathDef);
	const inputParts = split(input);

	if (pathParts.length > inputParts.length) {
		//return null;
		throw new Error(`Path mismatch: ${pathDef} !== ${input}`);
	}

	for (let i = 0; i < pathParts.length; i++) {
		const part = pathParts[i];
		if (part.startsWith(":")) {
			params[part.slice(1)] = inputParts[i];
		} else if (part !== inputParts[i]) {
			//return null;
			throw new Error(`Path mismatch: ${pathDef} !== ${input}`);
		}
	}

	return params as Params<P>;
}
