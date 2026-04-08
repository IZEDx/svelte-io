import { io } from "$lib/server/index.js";

export const test = io.state({
	query(testParam: string) {
		//console.log("query test", testParam, this);
		return {
			testParam,
			foo: "bar",
			counter: 0,
		};
	},
});
