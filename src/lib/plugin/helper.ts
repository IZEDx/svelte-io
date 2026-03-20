import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import type { Plugin } from "vite";
import type { SourceMapInput } from "rollup";

type MaybePromise<T> = T | Promise<T>;
type FileMatcher = RegExp | ((file: string) => boolean);
type HookMatcher = RegExp | ((file: string) => boolean);

export type TransformTarget = "server" | "ssr" | "browser";
export type ClientTypesMode = "none" | "reference" | "inject";
export type ClientTypesApplyTo = "browser" | "ssr" | "both";

export interface ExportConstInfo {
	name: string;
	initializer: string;
	declaration: string;
}

export interface TripleTransformOutput {
	code: string;
	map?: SourceMapInput;
	prepend?: string;
	append?: string;
}

export interface TripleTransformContext {
	file: string;
	id: string;
	source: string;
	root: string;
	target: TransformTarget;
	ssr: boolean;
	serverImportId: string;
	typeImportAlias: string;
	warn(message: string): void;
	error(message: string): never;
	getNamedExports(): string[];
	getExportConsts(): ExportConstInfo[];
	hasExport(name: string): boolean;
}

export interface ClientTypesConfig {
	mode?: ClientTypesMode;
	alias?: string;
	applyTo?: ClientTypesApplyTo;
	inject?: (ctx: TripleTransformContext) => MaybePromise<string>;
}

export interface ServerRegistryConfig {
	enabled?: boolean;
	publicId?: string;
	scanDir?: string;
	hooksMatcher?: HookMatcher;
}

export interface CreateTripleTransformPluginOptions {
	name: string;
	match: FileMatcher;
	transformServer: (
		ctx: TripleTransformContext,
	) => MaybePromise<string | TripleTransformOutput | null | undefined>;
	transformSsr: (
		ctx: TripleTransformContext,
	) => MaybePromise<string | TripleTransformOutput | null | undefined>;
	transformBrowser: (
		ctx: TripleTransformContext,
	) => MaybePromise<string | TripleTransformOutput | null | undefined>;
	clientTypes?: ClientTypesConfig;
	serverRegistry?: ServerRegistryConfig;
	enforce?: "pre" | "post";
	virtualPrefix?: string;
	includeIdWithQuery?: (id: string) => boolean;
	classifyTarget?: (input: {
		importer?: string;
		ssr: boolean;
		resolvedFile: string;
	}) => TransformTarget;
}

function normalizePath(p: string): string {
	return p.replace(/\\/g, "/");
}

function stripQueryAndHash(id: string): string {
	const i = id.search(/[?#]/);
	return i === -1 ? id : id.slice(0, i);
}

function isMatch(file: string, matcher: FileMatcher): boolean {
	if (matcher instanceof RegExp) return matcher.test(file);
	return matcher(file);
}

function isHookMatch(file: string, matcher: HookMatcher): boolean {
	if (matcher instanceof RegExp) return matcher.test(file);
	return matcher(file);
}

function hasSpecialAssetQuery(id: string): boolean {
	return /[?&](raw|url|worker|sharedworker)\b/.test(id);
}

function toViteImportId(absFile: string, root: string): string {
	const rel = normalizePath(relative(root, absFile));
	if (!rel.startsWith("..")) return "/" + rel;
	return "/@fs/" + normalizePath(absFile);
}

function toVirtualModuleId(prefix: string, target: TransformTarget, absFile: string): string {
	return `${prefix}${target}:${encodeURIComponent(normalizePath(absFile))}`;
}

function fromVirtualModuleId(
	prefix: string,
	id: string,
): { target: TransformTarget; file: string } | null {
	if (!id.startsWith(prefix)) return null;
	const payload = id.slice(prefix.length);
	const sep = payload.indexOf(":");
	if (sep === -1) return null;
	const target = payload.slice(0, sep);
	if (target !== "server" && target !== "ssr" && target !== "browser") return null;
	try {
		const file = decodeURIComponent(payload.slice(sep + 1));
		return { target, file };
	} catch {
		return null;
	}
}

function normalizeOutput(result: string | TripleTransformOutput): TripleTransformOutput {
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

export function extractNamedExports(source: string): string[] {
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

export function extractExportConsts(source: string): ExportConstInfo[] {
	const out: ExportConstInfo[] = [];
	const cleaned = stripComments(source);
	const re = /export\s+const\s+([\s\S]*?)(?=;|\n\s*export\b|$)/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(cleaned))) {
		const declaration = m[0].trim();
		for (const part of splitTopLevelComma(m[1])) {
			const parsed = /^([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*([\s\S]+)$/.exec(part.trim());
			if (!parsed) continue;
			out.push({ name: parsed[1], initializer: parsed[2].trim(), declaration });
		}
	}
	return out;
}

function isServerOnlyImporter(importer?: string): boolean {
	if (!importer) return false;
	const p = normalizePath(stripQueryAndHash(importer));
	if (p.includes("/src/lib/server/")) return true;
	return /(?:^|\/)(?:hooks\.server|\+server|\+page\.server|\+layout\.server)\.[jt]s$/.test(p);
}

function defaultClassifyTarget(input: { importer?: string; ssr: boolean }): TransformTarget {
	if (!input.ssr) return "browser";
	if (isServerOnlyImporter(input.importer)) return "server";
	return "ssr";
}

async function scanMatchedFiles(rootDir: string, matcher: FileMatcher): Promise<string[]> {
	const out: string[] = [];
	const ignored = new Set(["node_modules", ".git", ".svelte-kit", "dist", "build"]);

	async function walk(dir: string): Promise<void> {
		const entries = await readdir(dir, { withFileTypes: true });
		for (const entry of entries) {
			if (entry.isDirectory()) {
				if (ignored.has(entry.name)) continue;
				await walk(resolve(dir, entry.name));
				continue;
			}
			const abs = normalizePath(resolve(dir, entry.name));
			if (isMatch(abs, matcher)) out.push(abs);
		}
	}

	await walk(rootDir);
	return out;
}

export function createSvelteKitTripleTransformPlugin(
	options: CreateTripleTransformPluginOptions,
): Plugin {
	const {
		name,
		match,
		transformServer,
		transformSsr,
		transformBrowser,
		enforce,
		virtualPrefix = "\0triple-transform:",
		includeIdWithQuery,
		clientTypes = {},
		classifyTarget = defaultClassifyTarget,
		serverRegistry = {},
	} = options;

	const registryPublicId = serverRegistry.publicId ?? "virtual:triple-transform/server-registry";
	const registryInternalId = `${virtualPrefix}registry`;
	const hookMatcher = serverRegistry.hooksMatcher ?? /(?:^|\/)src\/hooks\.server\.[jt]s$/;
	const registryEnabled = !!serverRegistry.enabled;

	let root = process.cwd();
	let scanRoot = "";
	const typeAlias = clientTypes.alias ?? "__ServerTypes";
	const typeMode = clientTypes.mode ?? "none";
	const typeApplyTo = clientTypes.applyTo ?? "browser";

	function shouldApplyTypes(target: TransformTarget): boolean {
		if (typeMode === "none") return false;
		if (typeApplyTo === "both") return target === "browser" || target === "ssr";
		return target === typeApplyTo;
	}

	function invalidateRegistryModule(server: import("vite").ViteDevServer) {
		const mod = server.moduleGraph.getModuleById(registryInternalId);
		if (mod) server.moduleGraph.invalidateModule(mod);
	}

	return {
		name,
		enforce,

		configResolved(config) {
			root = config.root;
			scanRoot = resolve(root, serverRegistry.scanDir ?? "src");
		},

		async resolveId(source, importer, resolveOptions) {
			if (source === registryPublicId) return registryInternalId;
			if (source.startsWith(virtualPrefix)) return source;
			if (includeIdWithQuery && !includeIdWithQuery(source)) return null;
			if (!includeIdWithQuery && hasSpecialAssetQuery(source)) return null;

			const resolved = await this.resolve(source, importer, {
				...resolveOptions,
				skipSelf: true,
			});
			if (!resolved) return null;

			const clean = normalizePath(stripQueryAndHash(resolved.id));
			if (!isMatch(clean, match)) return null;

			const target = classifyTarget({
				importer: importer ? normalizePath(stripQueryAndHash(importer)) : undefined,
				ssr: !!resolveOptions?.ssr,
				resolvedFile: clean,
			});

			return toVirtualModuleId(virtualPrefix, target, clean);
		},

		async load(id) {
			if (id === registryInternalId) {
				if (!registryEnabled) return "export {};\n";
				const files = await scanMatchedFiles(scanRoot, match);
				const imports = files
					.map((file) => `import '${toVirtualModuleId(virtualPrefix, "server", file)}';`)
					.join("\n");
				return `${imports}\nexport {};\n`;
			}

			const parsed = fromVirtualModuleId(virtualPrefix, id);
			if (!parsed) return null;

			const { file, target } = parsed;
			const source = await readFile(file, "utf8");
			const serverImportId = toViteImportId(file, root);
			let namesCache: string[] | null = null;
			let constsCache: ExportConstInfo[] | null = null;

			const ctx: TripleTransformContext = {
				file,
				id,
				source,
				root,
				target,
				ssr: target !== "browser",
				serverImportId,
				typeImportAlias: typeAlias,
				warn: (message) => this.warn(`[${name}] ${message}`),
				error: (message) => this.error(`[${name}] ${message}`),
				getNamedExports: () => {
					if (!namesCache) namesCache = extractNamedExports(source);
					return namesCache;
				},
				getExportConsts: () => {
					if (!constsCache) constsCache = extractExportConsts(source);
					return constsCache;
				},
				hasExport: (exportName: string) => {
					if (!namesCache) namesCache = extractNamedExports(source);
					return namesCache.includes(exportName);
				},
			};

			const raw =
				target === "server"
					? await transformServer(ctx)
					: target === "ssr"
						? await transformSsr(ctx)
						: await transformBrowser(ctx);

			const normalized = normalizeOutput(raw ?? source);
			let code = (normalized.prepend ?? "") + normalized.code + (normalized.append ?? "");

			if (shouldApplyTypes(target)) {
				if (typeMode === "reference") {
					code = `import type * as ${typeAlias} from '${serverImportId}';\n` + code;
				} else if (typeMode === "inject" && clientTypes.inject) {
					const injected = await clientTypes.inject(ctx);
					if (injected) code = `${injected}\n${code}`;
				}
			}

			return { code, map: normalized.map ?? null };
		},

		transform(code, id) {
			if (!registryEnabled) return null;
			const clean = normalizePath(stripQueryAndHash(id));
			if (!isHookMatch(clean, hookMatcher)) return null;
			if (code.includes(registryPublicId)) return null;
			return {
				code: `import '${registryPublicId}';\n${code}`,
				map: null,
			};
		},

		configureServer(server) {
			if (!registryEnabled) return;
			for (const event of ["add", "unlink"] as const) {
				server.watcher.on(event, (file) => {
					const clean = normalizePath(stripQueryAndHash(file));
					if (!isMatch(clean, match)) return;
					invalidateRegistryModule(server);
					server.ws.send({ type: "full-reload" });
				});
			}
		},

		handleHotUpdate({ file, server }) {
			const clean = normalizePath(stripQueryAndHash(file));
			if (registryEnabled) invalidateRegistryModule(server);
			if (!isMatch(clean, match)) return;

			const affected = [
				toVirtualModuleId(virtualPrefix, "server", clean),
				toVirtualModuleId(virtualPrefix, "ssr", clean),
				toVirtualModuleId(virtualPrefix, "browser", clean),
			];
			const mods = affected
				.map((id2) => server.moduleGraph.getModuleById(id2))
				.filter((m): m is NonNullable<typeof m> => !!m);

			for (const mod of mods) server.moduleGraph.invalidateModule(mod);
			return mods.length > 0 ? mods : undefined;
		},
	};
}
