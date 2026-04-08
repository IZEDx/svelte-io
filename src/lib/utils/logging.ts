import chalk from "chalk";
import { deepMerge } from "./misc.ts";

export enum LogLevel {
	NONE,
	ERROR,
	WARNING,
	INFO,
	DEBUG,
}

const defaultLogOptions = {
	prefix: "",
	indent: 0,
	indentWith: "  ",
	write: false,
	replace: (output: string) => output,
	logLevel: LogLevel.DEBUG,
	mode: LogLevel.NONE,
};

const stripStyling = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
export type LogOptions = typeof defaultLogOptions;
export type TaskResult = Promise<string | void> | string | void;
export type TaskFn = () => TaskResult;

export class Logger {
	readonly options: LogOptions = defaultLogOptions;

	constructor(options?: Partial<LogOptions>) {
		this.options = deepMerge(this.options, options ?? {});
	}

	inherit(options: Partial<LogOptions> = {}) {
		return new Logger(deepMerge(this.options, options ?? {}));
	}

	tag(tag: string) {
		return new Logger({ ...this.options, prefix: this.options.prefix + tag + " " });
	}

	indent<T = void>(indented?: (logger: Logger) => T): T {
		if (indented) return indented(this.inherit({ indent: this.options.indent + 1 }));
		this.options.indent++;
		return undefined as any;
	}

	unindent() {
		this.options.indent = Math.max(this.options.indent - 1, 0);
	}

	error(...args: any[]) {
		const logger = this.inherit({ mode: LogLevel.ERROR });
		if (args.length > 0) {
			logger.log(...args);
		}
		return logger;
	}

	warn(...args: any[]) {
		const logger = this.inherit({ mode: LogLevel.WARNING });
		if (args.length > 0) {
			logger.log(...args);
		}
		return logger;
	}

	info(...args: any[]) {
		const logger = this.inherit({ mode: LogLevel.INFO });
		if (args.length > 0) {
			logger.log(...args);
		}
		return logger;
	}

	debug(...args: any[]) {
		const logger = this.inherit({ mode: LogLevel.DEBUG });
		if (args.length > 0) {
			logger.log(...args);
		}
		return logger;
	}

	log(...args: any[]) {
		if (this.options.mode > this.options.logLevel) return;

		const now = new Date();
		const time =
			("" + now.getHours()).padStart(2, "0") +
			":" +
			("" + now.getMinutes()).padStart(2, "0") +
			":" +
			("" + now.getSeconds()).padStart(2, "0");

		let output = chalk.dim(time) + " ";
		output += chalk.gray.dim(this.options.indentWith.repeat(this.options.indent));

		switch (this.options.mode) {
			case LogLevel.ERROR:
				output = chalk.red(output) + chalk.red.bold("x") + " ";
				break;
			case LogLevel.WARNING:
				output += chalk.yellow.bold("!") + " ";
				break;
			case LogLevel.INFO:
				output += chalk.cyan.bold("i") + " ";
				break;
			case LogLevel.DEBUG:
				output += chalk.green.bold("?") + " ";
				break;
		}

		if (this.options.prefix.trim()) output += this.options.prefix.trim() + " ";
		output += args.map((a) => `${a}`).join(" ");
		output = this.options.replace(output);

		if (this.options.write) {
			process.stdout.write(output);
		} else {
			console.log(output);
		}
	}

	task<F extends TaskFn | undefined = undefined>(
		task: string,
		fn?: F,
	): F extends TaskFn ? Promise<void> : (reason?: string) => void {
		const stopwatch = Stopwatch.start();

		if (LogLevel.DEBUG <= this.options.logLevel) {
			this.log(`${chalk.cyan.bold("{")} start ${fmt.task(task)}...`);
			this.indent();
		}

		const end = (reason?: string) => {
			stopwatch.stop();
			if (LogLevel.DEBUG <= this.options.logLevel) {
				this.unindent();
				this.log(
					`${chalk.magenta.bold("}")} finish ${fmt.task(task)} after ${fmt.duration(stopwatch.elapsed)}`,
					reason ? `reason ${reason}` : "",
				);
			}
		};

		if (fn) {
			return new Promise<void>(async (res, rej) => {
				try {
					const reason = await fn();
					end(reason as any);
					res();
				} catch (e) {
					end("error");
					rej(e);
				}
			}) as any;
		} else {
			return end as any;
		}
	}

	hr() {
		this.inherit({
			replace: (out: string) => {
				const cleanOut = out.replace(stripStyling, "");
				return (
					out +
					" " +
					chalk.gray.dim("─".repeat(process.stdout.columns - cleanOut.length - 1))
				);
			},
		}).log();
	}
}

export const logger = new Logger();

export const fmt = {
	task: (task: string) => chalk.cyan("'" + task + "'"),
	duration: (dt: number) => {
		const ndt = Math.abs(dt);

		return chalk.magenta(
			ndt < 1000
				? Math.floor(dt) + " ms"
				: ndt < 60 * 1000
					? Math.floor(dt / 1000) + " s"
					: Math.floor((dt / 1000 / 60) * 100) / 100 + " min",
		);
	},
	cmd: (cmd: string, ...args: string[]) => {
		return (
			chalk.magenta("$") +
			" " +
			chalk.rgb(150, 150, 150).bold(cmd) +
			(args.length > 0 ? chalk.gray(" " + args.join(" ")) : "")
		);
	},
	terminalLine: (line: string) =>
		chalk.bgRgb(22, 22, 22).gray.dim(line.startsWith(" ") ? line : " " + line),
};

export { chalk };

export class Stopwatch {
	#isRunning = false;
	#total = 0;
	#startTime = Date.now();

	constructor() {}

	get isRunning() {
		return this.#isRunning;
	}

	get elapsed() {
		if (this.#isRunning) {
			const now = Date.now();
			this.#total += now - this.#startTime;
			this.#startTime = now;
		}
		return this.#total;
	}

	reset() {
		this.#total = 0;
		this.#startTime = Date.now();
		return this;
	}

	start() {
		if (!this.#isRunning) {
			this.#startTime = Date.now();
			this.#isRunning = true;
		}
		return this;
	}

	stop() {
		const value = this.elapsed;
		this.#isRunning = false;
		return this;
	}

	static start() {
		return new Stopwatch().start();
	}
}
