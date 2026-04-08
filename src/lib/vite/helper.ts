import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import type { SourceMapInput } from "rollup";

type Matcher = RegExp | ((file: string) => boolean);

export type TransformTarget = "server" | "browser";

export interface ExportConstInfo {
	name: string;
	initializer: string;
	declaration: string;
}

export interface SvelteKitPluginOutput {
	code: string;
	map?: SourceMapInput;
	prepend?: string;
	append?: string;
}

export interface SvelteKitPluginContext {
	file: string;
	id: string;
	source: string;
	root: string;
	target: TransformTarget;
	mode: string;
	isProduction: boolean;

	/**
	 * Stable Vite-style module id for this source file.
	 * Examples:
	 *   /src/routes/test.io.ts
	 *   /@fs/D:/some/external/file.io.ts
	 */
	moduleId: string;

	/**
	 * URL-safe encoded module id.
	 * Example:
	 *   %2Fsrc%2Froutes%2Ftest.io.ts
	 */
	safeModuleId: string;

	/**
	 * Stable URL-safe id scoped to a specific export name.
	 * Example:
	 *   %2Fsrc%2Froutes%2Ftest.io.ts:test
	 */
	scopedId(name: string): string;

	warn(message: string): void;
	error(message: string): never;
	getNamedExports(): string[];
	getExportConsts(): ExportConstInfo[];
	hasExport(name: string): boolean;
}

export interface ServerRegistryConfig {
	enabled?: boolean;
	publicId?: string;
	scanDir?: string;
	hooksMatcher?: Matcher;
}

export interface CreatePluginOptions {
	name: string;
	match: Matcher;
	transformServer: (
		ctx: SvelteKitPluginContext,
	) =>
		| string
		| SvelteKitPluginOutput
		| null
		| undefined
		| Promise<string | SvelteKitPluginOutput | null | undefined>;
	transformBrowser: (
		ctx: SvelteKitPluginContext,
	) =>
		| string
		| SvelteKitPluginOutput
		| null
		| undefined
		| Promise<string | SvelteKitPluginOutput | null | undefined>;
	serverRegistry?: ServerRegistryConfig;
	enforce?: "pre" | "post";
	includeIdWithQuery?: (id: string) => boolean;
}

function normalizePath(p: string): string {
	return p.replace(/\\/g, "/");
}

function stripQueryAndHash(id: string): string {
	const i = id.search(/[?#]/);
	return i === -1 ? id : id.slice(0, i);
}

function isMatch(file: string, matcher: Matcher): boolean {
	if (matcher instanceof RegExp) return matcher.test(file);
	return matcher(file);
}

function hasSpecialAssetQuery(id: string): boolean {
	return /[?&](raw|url|worker|sharedworker)\b/.test(id);
}

function toModuleId(file: string, root: string): string {
	const normalizedFile = normalizePath(file);
	const normalizedRoot = normalizePath(root);

	if (normalizedFile.startsWith(normalizedRoot + "/")) {
		return "/" + normalizedFile.slice(normalizedRoot.length + 1);
	}

	return "/@fs/" + normalizedFile;
}

function toSafeModuleId(file: string, root: string): string {
	return encodeURIComponent(toModuleId(file, root));
}

function normalizeOutput(result: string | SvelteKitPluginOutput): SvelteKitPluginOutput {
	if (typeof result === "string") return { code: result };
	return { code: result.code, map: result.map, prepend: result.prepend, append: result.append };
}

function stripComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function splitTopLevelComma(input: string): string[] {
	const out: string[] = [];
	let depthParen = 0;
	let depthBracket = 0;
	let depthBrace = 0;
	let quote: '"' | "'" | "`" | null = null;
	let escaped = false;
	let start = 0;

	for (let i = 0; i < input.length; i++) {
		const ch = input[i];
		if (quote) {
			if (escaped) {
				escaped = false;
				continue;
			}
			if (ch === "\\") {
				escaped = true;
				continue;
			}
			if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			quote = ch;
			continue;
		}
		if (ch === "(") depthParen++;
		else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
		else if (ch === "[") depthBracket++;
		else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);
		else if (ch === "{") depthBrace++;
		else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
		else if (ch === "," && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
			out.push(input.slice(start, i).trim());
			start = i + 1;
		}
	}
	const tail = input.slice(start).trim();
	if (tail) out.push(tail);
	return out;
}

function extractNamedExports(source: string): string[] {
	const names = new Set<string>();
	const cleaned = stripComments(source);
	const directRe =
		/export\s+(?:const|let|var|function|async\s+function|class)\s+([A-Za-z_$][\w$]*)/g;

	let m: RegExpExecArray | null;
	while ((m = directRe.exec(cleaned))) names.add(m[1]);

	const listRe = /export\s*\{([^}]+)\}/g;
	while ((m = listRe.exec(cleaned))) {
		for (const raw of splitTopLevelComma(m[1])) {
			const part = raw.trim();
			if (!part) continue;
			const asMatch = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(part);
			if (asMatch) names.add(asMatch[1]);
			else if (/^[A-Za-z_$][\w$]*$/.test(part)) names.add(part);
		}
	}
	return [...names];
}

function extractExportConsts(source: string): ExportConstInfo[] {
	const out: ExportConstInfo[] = [];
	const cleaned = stripComments(source);
	const re = /export\s+const\s+([\s\S]*?)(?=;|\n\s*export\b|$)/g;

	let m: RegExpExecArray | null;
	while ((m = re.exec(cleaned))) {
		const declaration = m[0].trim();
		for (const part of splitTopLevelComma(m[1])) {
			const parsed = /^([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*([\s\S]+)$/.exec(part.trim());
			if (!parsed) continue;
			out.push({
				name: parsed[1],
				initializer: parsed[2].trim(),
				declaration,
			});
		}
	}
	return out;
}

async function scanMatchedFiles(rootDir: string, matcher: Matcher): Promise<string[]> {
	const out: string[] = [];
	const ignored = new Set(["node_modules", ".git", ".svelte-kit", "dist", "build"]);

	async function walk(dir: string): Promise<void> {
		const entries = await readdir(dir, { withFileTypes: true });
		for (const entry of entries) {
			const abs = resolve(dir, entry.name);

			if (entry.isDirectory()) {
				if (ignored.has(entry.name)) continue;
				await walk(abs);
				continue;
			}

			const clean = normalizePath(abs);
			if (isMatch(clean, matcher)) out.push(clean);
		}
	}

	await walk(rootDir);
	return out;
}

export function createSveltteKitPlugin(options: CreatePluginOptions): Plugin {
	const {
		name,
		match,
		transformServer,
		transformBrowser,
		enforce,
		includeIdWithQuery,
		serverRegistry = {},
	} = options;

	const registryEnabled = !!serverRegistry.enabled;
	const registryPublicId = serverRegistry.publicId ?? `virtual:${name}/server-registry`;
	const registryInternalId = `\0${name}:registry`;
	const hookMatcher = serverRegistry.hooksMatcher ?? /(?:^|\/)src\/hooks\.server\.[jt]s$/;

	let root = process.cwd();
	let scanRoot = "";
	let mode = "development";
	let isProduction = false;

	return {
		name,
		enforce,

		configResolved(config) {
			mode = config.mode;
			isProduction = config.isProduction;
			root = config.root;
			scanRoot = resolve(root, serverRegistry.scanDir ?? "src");
		},

		resolveId(source) {
			if (source === registryPublicId) return registryInternalId;
			return null;
		},

		async load(id) {
			if (id !== registryInternalId) return null;
			if (!registryEnabled) return "export {};\n";

			const files = await scanMatchedFiles(scanRoot, match);
			const imports = files
				.map((file) => `import ${JSON.stringify(toModuleId(file, root))};`)
				.join("\n");
			return `${imports}\nexport {};\n`;
		},

		async transform(code, id, options) {
			const clean = normalizePath(stripQueryAndHash(id));

			if (
				registryEnabled &&
				isMatch(clean, hookMatcher) &&
				!code.includes(registryPublicId)
			) {
				return {
					code: `import ${JSON.stringify(registryPublicId)};\n${code}`,
					map: null,
				};
			}

			if (includeIdWithQuery) {
				if (!includeIdWithQuery(id)) return null;
			} else {
				if (hasSpecialAssetQuery(id)) return null;
			}

			if (!isMatch(clean, match)) return null;

			let namesCache: string[] | null = null;
			let constsCache: ExportConstInfo[] | null = null;

			const environmentName =
				"environment" in this && this.environment ? this.environment.name : undefined;

			const target = !!options?.ssr ? "server" : "browser";
			const moduleId = toModuleId(clean, root);
			const safeModuleId = moduleId.slice(1).replaceAll("/", ".");

			const ctx: SvelteKitPluginContext = {
				file: clean,
				id,
				source: code,
				root,
				mode,
				isProduction,
				target,
				moduleId,
				safeModuleId,
				scopedId: (exportName: string) => `${safeModuleId}:${exportName}`,
				warn: (message) => this.warn(`[${name}] ${message}`),
				error: (message) => this.error(`[${name}] ${message}`),
				getNamedExports: () => {
					if (!namesCache) namesCache = extractNamedExports(ctx.source);
					return namesCache;
				},
				getExportConsts: () => {
					if (!constsCache) constsCache = extractExportConsts(ctx.source);
					return constsCache;
				},
				hasExport: (exportName: string) => {
					if (!namesCache) namesCache = extractNamedExports(ctx.source);
					return namesCache.includes(exportName);
				},
			};

			const raw =
				target === "server" ? await transformServer(ctx) : await transformBrowser(ctx);
			if (raw == null) return null;

			const normalized = normalizeOutput(raw);
			return {
				code: `${normalized.prepend ?? ""}${normalized.code}${normalized.append ?? ""}`,
				map: normalized.map ?? null,
			};
		},

		configureServer(server) {
			if (!registryEnabled) return;

			const invalidateRegistry = () => {
				const mod = server.moduleGraph.getModuleById(registryInternalId);
				if (mod) server.moduleGraph.invalidateModule(mod);
			};

			for (const event of ["add", "unlink"] as const) {
				server.watcher.on(event, (file) => {
					const clean = normalizePath(stripQueryAndHash(file));
					if (!isMatch(clean, match)) return;
					invalidateRegistry();
					server.ws.send({ type: "full-reload" });
				});
			}
		},

		handleHotUpdate({ file, server }) {
			if (!registryEnabled) return;

			const clean = normalizePath(stripQueryAndHash(file));
			if (!isMatch(clean, match)) return;

			const mod = server.moduleGraph.getModuleById(registryInternalId);
			if (mod) server.moduleGraph.invalidateModule(mod);
		},
	};
}
