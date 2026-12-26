import { highlight, normalizeLanguage } from "@arborium/arborium"
import type { ArboriumConfig } from "@arborium/arborium"
import { readFile } from "node:fs/promises"

/**
 * Last error logged under each Arborium message. Arborium logs why a host or
 * grammar failed to load instead of throwing it, and logs a failed host load
 * only once, through the config of whichever call came first.
 */
const loggedErrors = new Map<unknown, unknown>()

/**
 * Factory for an `ArboriumConfig` wired to resolve `@arborium/<lang>` grammar
 * packages (and the host runtime) from the host's `node_modules`. This is the
 * same resolver setup the Astro integration uses internally.
 *
 * Use it when you call Arborium's `highlight()` directly and want the same
 * behavior, or when you build your own rehype pipeline.
 */
export function createArboriumConfig(): ArboriumConfig {
  return {
    logger: {
      debug() {},
      warn: console.warn,
      error(...args: unknown[]) {
        loggedErrors.set(args[0], args[1])
        console.error(...args)
      },
    },
    resolveHostJs: () => import("@arborium/arborium/arborium_host.js"),
    resolveHostWasm: () =>
      readFile(
        new URL(import.meta.resolve("@arborium/arborium/arborium_host_bg.wasm"))
      ),
    resolveJs: ({ language }) => import(`@arborium/${language}/grammar.js`),
    resolveWasm: ({ language }) =>
      readFile(
        new URL(import.meta.resolve(`@arborium/${language}/grammar_bg.wasm`))
      ),
  }
}

/**
 * Shared default config used by the integration, the rehype plugins, and the
 * `highlightCode` helper. Mutating it is not recommended — call
 * `createArboriumConfig()` for a fresh, customizable copy.
 */
export const arboriumConfig: ArboriumConfig = createArboriumConfig()

/**
 * Config for calls made once the host is loaded, when Arborium only uses the
 * logger: it logs an error thrown by the host, then falls back to the escaped
 * source. Throwing from the logger makes `highlight()` reject instead.
 */
const strictConfig: ArboriumConfig = {
  logger: {
    debug() {},
    warn: console.warn,
    error(_message: unknown, error: unknown) {
      throw error
    },
  },
}

let hostLoaded: Promise<boolean> | undefined

/**
 * Whether Arborium has a host. The answer is final, because Arborium keeps a
 * loaded host and never retries a failed load.
 *
 * Without a host, `highlight()` resolves for any language; with one, it rejects
 * an unknown language. `loggedErrors` can't answer this: the load may have gone
 * through a custom config, or through another copy of this module: without
 * `vite.ssr.external`, Astro bundles one into pages, next to the one loaded from
 * the Astro config.
 */
function isHostLoaded(): Promise<boolean> {
  hostLoaded ??= highlight("astro-arborium-probe", "", arboriumConfig).then(
    () => false,
    () => true
  )
  return hostLoaded
}

/**
 * Highlight `source` as `language` and return an HTML string of spans.
 *
 * This is the lowest-level entry point: it does not add a code frame, copy
 * button, or any CSS. Use the `<Code>` component (from `@infiniteunion/astro-arborium/components`)
 * for the full chrome, or the rehype plugins for Markdown/MDX pipelines.
 *
 * Rejects with an `Error` when Arborium can't load its host or the grammar for
 * `language`, with the original failure as `cause`. A missing grammar for a
 * language embedded in `source` is not an error: that part stays plain text.
 *
 * @param language Arborium language identifier (e.g. `"typescript"`, `"c-sharp"`).
 * @param source   Raw source code to highlight.
 */
export async function highlightCode(
  language: string,
  source: string
): Promise<string> {
  const normalized = normalizeLanguage(language)

  if (!(await isHostLoaded())) {
    throw new Error("Arborium failed to load its host", {
      cause: loggedErrors.get("[arborium] Failed to load host:"),
    })
  }

  try {
    return await highlight(normalized, source, strictConfig)
  } catch (error) {
    // The host rejects with a bare "unsupported language" string, even when the
    // grammar exists but failed to load. Only the log has the reason for that.
    const loadError = loggedErrors.get(
      `[arborium] Failed to load grammar '${normalized}':`
    )
    throw new Error(`Arborium failed to highlight language "${language}"`, {
      cause: error instanceof Error ? error : (loadError ?? error),
    })
  }
}
