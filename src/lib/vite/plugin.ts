import chalk from "chalk";
import { createSveltteKitPlugin, type SvelteKitPluginContext } from "./helper.ts";
import { logger } from "../utils/logging.ts";
const log = logger.tag(chalk.cyan(`[svelte-io-adapter]`));

export const svelteIO = () =>
	createSveltteKitPlugin({
		name: "svelte.io",
		match: /\.io\.[jt]s$/,
		serverRegistry: {
			enabled: true,
			// hooksMatcher: /(?:^|\/)src\/hooks\.ws\.[jt]s$/
		},
		transformServer: (ctx) => {
			log.info(chalk.yellow("transform server"), chalk.magenta(ctx.safeModuleId));
			for (const name of ctx.getNamedExports()) {
				ctx.source = ctx.source.replace(
					`export const ${name} = io.state(`,
					`export const ${name} = io.state("${ctx.scopedId(name)}", `,
				);
			}
			return ctx.source;
		},
		transformBrowser: (ctx) => {
			log.info(chalk.yellow("transform browser"), chalk.magenta(ctx.safeModuleId));
			let output = `import {io} from "svelte-io/client";\n`;
			for (const name of ctx.getNamedExports()) {
				output += `export const ${name} = io.state("${ctx.scopedId(name)}");\n`;
			}
			return output;
		},
	});
