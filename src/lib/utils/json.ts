export function stringify(value: any, space?: string | number): string {
	const original = Date.prototype.toJSON;

	Date.prototype.toJSON = function () {
		return ("__date:" + this.toISOString()) as any;
	};

	const result = JSON.stringify(value, null, space);

	Date.prototype.toJSON = original;
	return result;
}

export function parse<T>(json: string): T {
	return JSON.parse(json, (key, val) => {
		if (val && typeof val === "object" && "__date" in val) {
			return new Date(val.__date);
		}
		if (val && typeof val === "string" && val.startsWith("__date:")) {
			return new Date(val.slice(7));
		}
		return val;
	});
}
