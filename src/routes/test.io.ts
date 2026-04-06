import { io } from "$lib/server/svelteio.js";

console.log("test");

export const test = io.state({
	query(testParam: string) {
		return {
			testParam,
			foo: "bar",
		};
	},
});

console.log(test("eeee").state);
