import { highlight, normalizeLanguage } from "@arborium/arborium"
import type { ArboriumConfig } from "@arborium/arborium"
import type { RootContent } from "hast"
import { fromHtml } from "hast-util-from-html"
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
 * Every line break in the result is a `\n`, also when `source` uses `\r\n` or
 * `\r`. Arborium drops line breaks at the end of `source`.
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

  // Grammars can end a token between `\r` and `\n`. An HTML parser would read
  // the pair as two line breaks once a tag separates it.
  const normalizedSource = source.replace(/\r\n?/g, "\n")

  try {
    return await highlight(normalized, normalizedSource, strictConfig)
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

/** A run of text with the same highlighting, within a single line. */
export interface Token {
  /**
   * Arborium tags around the text, as element names such as `"a-k"`, outermost
   * first. Empty for plain text.
   */
  tags: readonly string[]
  /** Unescaped text. Never empty, and never contains a line break. */
  text: string
}

/**
 * Highlight `source` as `language` and return one array of tokens per line.
 *
 * A token that spans several lines, such as a block comment, is split at each
 * line break and keeps its tags on every line. Adjacent runs with the same tags
 * are merged into one token.
 *
 * A blank line is an empty array, so an empty `source` returns `[[]]`. Line
 * breaks at the end of `source` add no lines; those at the start do. `\r\n` and
 * `\r` count as line breaks too.
 *
 * Rejects under the same conditions as `highlightCode`.
 *
 * @param language Arborium language identifier (e.g. `"typescript"`, `"c-sharp"`).
 * @param source   Raw source code to highlight.
 */
export async function highlightTokens(
  language: string,
  source: string
): Promise<Token[][]> {
  const html = await highlightCode(language, source)
  const lines: Token[][] = [[]]
  appendTokens(lines, fromHtml(html, { fragment: true }).children, [])
  return lines
}

function appendTokens(
  lines: Token[][],
  nodes: RootContent[],
  tags: readonly string[]
): void {
  for (const node of nodes) {
    if (node.type === "element") {
      appendTokens(lines, node.children, [...tags, node.tagName])
    } else if (node.type === "text") {
      for (const [index, text] of node.value.split("\n").entries()) {
        if (index > 0) lines.push([])
        if (text) appendText(lines[lines.length - 1], text, tags)
      }
    }
  }
}

function appendText(line: Token[], text: string, tags: readonly string[]): void {
  const previous = line.at(-1)
  if (
    previous?.tags.length === tags.length &&
    previous.tags.every((tag, index) => tag === tags[index])
  ) {
    previous.text += text
  } else {
    line.push({ tags, text })
  }
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

/**
 * Turn the lines returned by `highlightTokens` back into an HTML string.
 *
 * Text is escaped, and every token is wrapped in its own tags. No tag spans a
 * line break, so each line of the result is valid HTML by itself. Lines are
 * joined with `\n`. Pass a single line as `[line]` to render it separately.
 *
 * @param lines Tokens per line. Tag names are written to the HTML unchecked.
 */
export function tokensToHtml(lines: readonly (readonly Token[])[]): string {
  return lines
    .map((line) =>
      line
        .map(({ tags, text }) =>
          tags.reduceRight(
            (html, tag) => `<${tag}>${html}</${tag}>`,
            text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
          )
        )
        .join("")
    )
    .join("\n")
}
