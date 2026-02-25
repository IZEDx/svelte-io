import { z } from "zod";
import type { MaybeGetter, SerializedObject, SerializedValue } from "./types.ts";
import type { MaybePromise } from "bun";

export function resolveGetter<T>(value: MaybeGetter<T>): T;
export function resolveGetter<T>(value: MaybeGetter<T | undefined>, defaultValue: T): T;
export function resolveGetter<T>(value: MaybeGetter<T | undefined>, defaultValue?: T): T {
	return (value instanceof Function ? value() : value) ?? (defaultValue as T);
}

export function randomElement<T>(arr: T[]): T {
	return arr[randomBetween(0, arr.length)];
}

export function randomBetween(a: number, b: number, floored = true) {
	const min = Math.min(a, b);
	const max = Math.max(a, b);
	const result = min + Math.random() * (max - min);
	return floored ? Math.floor(result) : result;
}

export function getZodDefaults<Schema extends z.ZodObject>(schema: Schema): z.infer<Schema> {
	return Object.fromEntries(
		Object.entries(schema.shape).map(([key, value]) => {
			if (value instanceof z.ZodObject) return [key, getZodDefaults(value)];
			if (value instanceof z.ZodDefault) return [key, value.def.defaultValue];
			return [key, undefined];
		}),
	) as any;
}

export function getZodType<Z extends abstract new (...args: any[]) => z.ZodTypeAny>(
	type: Z,
	schema: any,
	i = 10,
): InstanceType<Z> | null {
	if (!type || !schema || i === 0) return null;
	const name = type.name.slice(1);

	if (schema._def.typeName === name) {
		return schema;
	}

	return (
		getZodType(type, schema._def?.schema, i - 1) ||
		getZodType(type, schema._def?.innerType, i - 1)
	);
}

export function isZodType<Z extends abstract new (...args: any[]) => z.ZodTypeAny>(
	args: {
		schema: any;
		value: any;
	},
	type: Z,
): args is { schema: InstanceType<Z>; value: z.infer<InstanceType<Z>> } {
	const found = getZodType(type, args.schema);
	//args.schema = found || args.schema;
	return found !== null;
}

const isoDateRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export function reviveDates<T>(obj: T): T {
	if (obj === null || obj === undefined) return obj;

	if (typeof obj === "string" && isoDateRegex.test(obj)) {
		return new Date(obj) as T;
	}

	if (Array.isArray(obj)) {
		return obj.map(reviveDates) as T;
	}

	if (typeof obj === "object") {
		const out: any = {};
		for (const [k, v] of Object.entries(obj)) {
			out[k] = reviveDates(v);
		}
		return out;
	}

	return obj;
}

export function timeUntil(date?: Date | number | null) {
	const _d = new Date(date ?? Date.now()).valueOf();
	return _d - Date.now();
}

export function timestamp(date = new Date(), locale = "en-US") {
	return date.toLocaleTimeString(locale, {
		year: "numeric",
		month: "long",
		day: "2-digit",
		weekday: "long",
		hour: "2-digit",
		minute: "2-digit",
	});
}

export type TimeStringType = "full" | "abbreviated" | "short";
/**
 * Formats a date relative to the current time.
 * @param date The date to format.
 * @param type The type of time string to format.
 * @param now The reference date for the relative time.
 * @returns A string representing the relative time.
 */
export function relativeTimeString(
	date: Date | number,
	type: TimeStringType = "full",
	now: Date = new Date(),
): string {
	const units: [Intl.RelativeTimeFormatUnit, number, string][] = [
		["year", 1000 * 60 * 60 * 24 * 365, "y"],
		["month", 1000 * 60 * 60 * 24 * 30, "mo"],
		["week", 1000 * 60 * 60 * 24 * 7, "w"],
		["day", 1000 * 60 * 60 * 24, "d"],
		["hour", 1000 * 60 * 60, "h"],
		["minute", 1000 * 60, "m"],
		["second", 1000, "s"],
	];

	const diff = (typeof date === "number" ? date : date.getTime()) - now.getTime();
	const absDiff = Math.abs(diff);

	// Return 'just now' for anything under 60 seconds
	if (absDiff < 60_000) {
		return "just now";
	}

	const parts: string[] = [];
	let remaining = absDiff;
	let count = 0;

	for (const [unit, ms, abbr] of units) {
		const value = Math.floor(remaining / ms);
		if (value > 0 || parts.length > 0) {
			parts.push(
				type === "abbreviated"
					? `${value}${abbr}`
					: `${value} ${unit}${value !== 1 ? "s" : ""}`,
			);
			remaining -= value * ms;
			count++;
		}
		if (count === 2) break;
	}

	switch (type) {
		case "full":
			return diff < 0 ? `${parts.join(" and ")} ago` : `in ${parts.join(" and ")}`;
		case "abbreviated":
			return diff < 0 ? `${parts.join(" ")} ago` : `in ${parts.join(" ")}`;
		case "short":
			return diff < 0 ? `${parts[0]} ago` : `in ${parts[0]}`;
	}
}

/** Clamps a value between a minimum and maximum value.
 * @param value The value to clamp.
 * @param min The minimum value.
 * @param max The maximum value.
 * @returns The clamped value.
 */
export function clamp(value: number, min: number, max: number) {
	if (value < min) return min;
	if (value > max) return max;
	return value;
}

/**
 * Sleeps for the specified number of milliseconds.
 * @param ms The number of milliseconds to sleep.
 * @returns A promise that resolves after the specified number of milliseconds.
 */
export function sleep(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Shallowly compares two values for equality.
 * @param a The first value to compare.
 * @param b The second value to compare.
 * @returns True if the values are equal, false otherwise.
 */
export function shallowEqual(a: any, b: any): boolean {
	if (a === b) return true;
	if (typeof a !== typeof b) return false;
	if (Array.isArray(a) && Array.isArray(b)) {
		for (const v of a) {
			if (!b.includes(v)) return false;
		}
		for (const v of b) {
			if (!a.includes(v)) return false;
		}
		return true;
	}
	if (a && b && typeof a === "object" && typeof b === "object") {
		for (const k in a) {
			if (a[k] !== b[k]) return false;
		}
		for (const k in b) {
			if (a[k] !== b[k]) return false;
		}
		return true;
	}
	return false;
}

/**
 * Deeply compares two values for equality.
 * @param a The first value to compare.
 * @param b The second value to compare.
 * @returns True if the values are equal, false otherwise.
 */
export function deepEqual(a: SerializedValue, b: SerializedValue): boolean {
	if (a === b) return true;

	if (typeof a !== typeof b) return false;

	if (Array.isArray(a) && Array.isArray(b)) {
		if (a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (!deepEqual(a[i], b[i])) return false;
		}
		return true;
	}

	if (a && b && typeof a === "object" && typeof b === "object") {
		const aKeys = Object.keys(a);
		const bKeys = Object.keys(b);
		if (aKeys.length !== bKeys.length) return false;
		for (const key of aKeys) {
			if (!deepEqual((a as any)[key], (b as any)[key])) return false;
		}
		return true;
	}

	return false;
}

/**
 * Deeply copies a value.
 * @param value The value to copy.
 * @returns A deep copy of the value.
 */
export function deepCopy<T>(value: T): T {
	if (value === null || typeof value !== "object") {
		return value;
	}

	if (Array.isArray(value)) {
		return value.map(deepCopy) as any;
	}

	const result: any = {};
	for (const key in value) {
		result[key] = deepCopy((value as any)[key]);
	}
	return result;
}

/**
 * Deeply merges two objects.
 * @param target The target object to merge into.
 * @param source The source object to merge from.
 * @returns A deep copy of the merged object.
 */
export function deepMerge<T>(target: T, source: Partial<T>): T {
	if (typeof target !== "object" || target === null) {
		return source as T;
	}

	if (Array.isArray(target) && Array.isArray(source)) {
		// Replace arrays entirely
		return source as T;
	}

	const result: any = Array.isArray(target) ? [] : { ...target };

	for (const key in source) {
		const srcVal = (source as any)[key];
		const tgtVal = (target as any)[key];

		if (
			srcVal &&
			typeof srcVal === "object" &&
			!Array.isArray(srcVal) &&
			tgtVal &&
			typeof tgtVal === "object" &&
			!Array.isArray(tgtVal)
		) {
			result[key] = deepMerge(tgtVal, srcVal);
		} else {
			result[key] = deepCopy(srcVal);
		}
	}

	return result;
}

/**
 * Creates a loop that runs a function at a specified interval.
 * @param pauseMs The interval in milliseconds.
 * @param fn The function to run.
 * @returns A function that stops the loop.
 */
export function createLoop(pauseMs: number, fn: () => Promise<number | void> | number | void) {
	let handle: any;
	let stopped = false;
	const run = async () => {
		let result = null;
		try {
			result = await fn();
		} catch (e) {
			console.log("Error in loop", e);
		}
		if (!stopped) {
			handle = setTimeout(run, result ?? pauseMs);
		}
	};
	handle = setTimeout(run, pauseMs);
	return () => {
		stopped = true;
		clearTimeout(handle);
	};
}
