export type MaybePromise<T> = T | Promise<T>;

export type Getter<T> = () => T;
export type MaybeGetter<T> = T | Getter<T>;

export type Assert<A, B> = A extends B ? true : false;

// Helper to turn a union into an intersection of functions

export type UnionToIntersection<U> = (U extends any ? (x: U) => void : never) extends (
	x: infer I,
) => void
	? I
	: never;

type Test1 = UnionToIntersection<{ a: 1 } | { b: 2 } | { c: 3 }>;

// Helper to turn a union into an intersection of functions
type UnionToIntersectionFn<U> = (U extends any ? (k: () => U) => void : never) extends (
	k: infer I,
) => void
	? I
	: never;

// Extract the last item of a union
type LastOf<T> = UnionToIntersectionFn<T> extends () => infer R ? R : never;

// Push the last item to the end of the tuple recursively
export type UnionToTuple<T, R extends any[] = []> = [T] extends [never]
	? R
	: UnionToTuple<Exclude<T, LastOf<T>>, [LastOf<T>, ...R]>;

export type SerializedValue =
	| undefined
	| string
	| number
	| boolean
	| Date
	| SerializedObject
	| [...SerializedValue[]]
	| SerializedValue[];

export interface SerializedObject {
	[key: string]: SerializedValue;
}

export type Widen<T> = T extends string
	? string
	: T extends number
		? number
		: T extends boolean
			? boolean
			: T extends Array<infer U>
				? Widen<U>[]
				: T extends object
					? { [K in keyof T]: Widen<T[K]> }
					: T;
