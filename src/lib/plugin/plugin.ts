import { createSvelteKitTripleTransformPlugin, type TripleTransformContext } from "./helper.ts";

function injectExportNames(ctx: TripleTransformContext) {
	for (const name of ctx.getNamedExports()) {
		ctx.source = ctx.source.replace(
			`export const ${name} = io.state(`,
			`export const ${name} = io.state("${name}", `,
		);
	}
}

export const svelteIO = () =>
	createSvelteKitTripleTransformPlugin({
		name: "svelte.io",
		match: /\.io\.ts$/,
		serverRegistry: { enabled: true },
		transformServer: (ctx) => {
			console.log("trnsform server", ctx.getNamedExports());
			injectExportNames(ctx);
			return ctx.source;
		},
		transformSsr: (ctx) => {
			// SSR shortcut path
			console.log("trnsform ssr");
			injectExportNames(ctx);
			return ctx.source; //`export * from '${ctx.serverImportId}';`;
		},
		transformBrowser: (ctx) => {
			// browser stub path
			console.log("trnsform browser");
			injectExportNames(ctx);

			// TODO: implement browser transformation
			return ctx.source; //`export const stub = () => null;`;
		},
	});
