<p align="center">
  <img src="./logo.png" alt="@infiniteunion/astro-arborium logo" width="480">
</p>

# astro-arborium

An Astro integration for [Arborium](https://github.com/bearcove/arborium) syntax highlighting.

astro-arborium highlights code in Markdown, MDX, and anywhere else you render code blocks in Astro. Each highlighted block gets a code frame, a language label, and a copy button.

Requires Astro 7.

## Install

```sh
pnpm add @infiniteunion/astro-arborium
```

`@infiniteunion/astro-arborium` bundles the default languages. If you enable any other language, install its grammar package separately:

```sh
pnpm add @arborium/python @arborium/go @arborium/json
```

## Features

The integration performs the following tasks:

- Highlights fenced code blocks with the WebAssembly-backed tree-sitter grammars from Arborium.
- Wraps each block in a code frame with a language label and a copy button.
- Injects the theme CSS.
- Loads the copy-button client script.

For code that does not flow through Markdown—for example, raw `<pre><code>` blocks in `.astro` components, custom HTML, or CMS content—you can use the building blocks individually. See [Standalone usage](#standalone-usage) and [Direct usage](#direct-usage).

## Usage as an Astro integration

For Markdown and MDX, add the integration and disable Astro's built-in syntax highlighting.

```js
// astro.config.mjs
import { defineConfig } from "astro/config"
import arborium from "@infiniteunion/astro-arborium"

export default defineConfig({
  markdown: {
    syntaxHighlight: false,
  },
  integrations: [arborium()],
})
```

The integration highlights fenced code blocks in `.md` and `.mdx` files automatically. MDX works the same way because MDX content flows through Astro's Markdown processor.

## Standalone usage

If you render code through your own unified or rehype pipeline—for example, a custom MDX configuration or a hand-built processor—use the rehype plugins directly from the `@infiniteunion/astro-arborium/rehype` subpath:

```js
import { unified } from "unified"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { rehypeHighlight, rehypeCodeFrame } from "@infiniteunion/astro-arborium/rehype"

const processor = unified()
  .use(remarkParse)
  .use(remarkRehype)
  .use(rehypeHighlight, { languages: ["rust", "typescript"] })
  .use(rehypeCodeFrame)
```

You can also use `rehypeHighlight` and `rehypeCodeFrame` individually: highlight without the frame, or frame pre-highlighted markup. The default export, `rehypeArborium`, runs both in sequence.

> [!NOTE]
> Outside the Astro integration, the copy-button script and the theme CSS are not injected for you. Add them in a layout: import the CSS, and include the client script in a `<script>` tag so it runs in the browser.
>
> ```astro
> ---
> import "@infiniteunion/astro-arborium/style.css" // default One Dark theme
> ---
> <script>
>   import "@infiniteunion/astro-arborium/client" // copy-button behavior
> </script>
> ```

## Direct usage

For code blocks that you write directly inside `.astro` components, use the `<Code>` component. Code blocks in components do not enter the rehype pipeline.

```astro
---
import Code from "@infiniteunion/astro-arborium/components"
import "@infiniteunion/astro-arborium/style.css" // theme CSS (or use the integration / your own)
---

<Code language="typescript" src={`const answer: number = 42`} />
```

The component highlights the source and renders the same code frame, language label, and copy button as Markdown code blocks. It bundles the copy-button client script, so you only need to provide the CSS—via the integration, the `@infiniteunion/astro-arborium/style.css` file (default One Dark theme), or your own Arborium theme CSS.

For lower-level control—for example, emitting highlighted HTML into your own markup—call `highlightCode()` directly:

```astro
---
import { highlightCode } from "@infiniteunion/astro-arborium"

const html = await highlightCode("rust", "fn main() {}")
---
<pre><code set:html={html} /></pre>
```

If Arborium can't load its WebAssembly host, or the grammar for the language is missing or fails to load, `highlightCode()` rejects with an `Error`, so the build fails instead of publishing unhighlighted code. The original failure is available as the error's `cause`.

To work with individual lines or tokens—for example, to number lines or mark a range—call `highlightTokens()`. It returns one array of tokens per line. Each token has its unescaped `text` and the Arborium `tags` around it, outermost first. `tokensToHtml()` turns the lines back into HTML in which no tag spans a line break, so you can wrap each line in your own element:

```astro
---
import { highlightTokens, tokensToHtml } from "@infiniteunion/astro-arborium"

const lines = await highlightTokens("rust", "/* one\n   two */\nfn main() {}")
// lines[0] is [{ tags: ["a-c"], text: "/* one" }]
---
<pre><code>{lines.map((line) => <span class="line" set:html={`${tokensToHtml([line])}\n`} />)}</code></pre>
```

`highlightCode()` returns an HTML string of highlighted spans only—no frame, copy button, or CSS. Use the `<Code>` component when you want the full code frame, or `createCodeFrame()` from the `@infiniteunion/astro-arborium/rehype` subpath to build the frame markup yourself. The copy-button script targets the `[data-code-copy]` selector, so if you build the frame yourself, add `import "@infiniteunion/astro-arborium/client"` in a `<script>` tag.

By default, the button copies the first `pre code` in its closest `.code-frame`. To copy something else, set `data-code-copy-target` to the `id` of any element on the page, and the script copies that element's `textContent`:

```html
<figure class="code-frame">
  <button type="button" data-code-copy data-code-copy-target="second-block">Copy</button>
  <pre><code>first</code></pre>
  <pre><code id="second-block">second</code></pre>
</figure>
```

If no element has that `id`, nothing is copied and the button briefly shows its error state (`data-copy-error="true"`). To copy source that is not displayed, put it in a `<pre hidden>` element. A `<template>` does not work because its `textContent` is empty.

> [!CAUTION]
> The `<Code>` component, `highlightCode()`, and `highlightTokens()` load Arborium at render time, so `@infiniteunion/astro-arborium` must stay out of the server bundle. The integration handles this for you. If you use any of them without the integration, add the package to `vite.ssr.external` yourself:
>
> ```js
> // astro.config.mjs
> import { defineConfig } from "astro/config"
>
> export default defineConfig({
>   vite: { ssr: { external: ["@infiniteunion/astro-arborium"] } },
> })
> ```
>
> When the package is bundled, it looks for the `@arborium/*` packages from your site instead of from its own dependencies, and pnpm does not expose transitive dependencies there. The rehype plugins are not affected when you use them in your Astro config, because that file is not part of the bundle. If you import them in a page or component instead, the same requirement applies.
>
> The Cloudflare adapter (`@astrojs/cloudflare`) ignores `vite.ssr.external`, so `<Code>`, `highlightCode()`, and `highlightTokens()` do not work with it, with or without the integration. Markdown and MDX highlighting is not affected.

## Configuration

Pass a `languages` array to control which code blocks are highlighted. The default is the original seven languages.

```js
import arborium, { ALL_LANGUAGES } from "@infiniteunion/astro-arborium"

// Highlight every language Arborium supports.
const languages = ALL_LANGUAGES

// Or replace the line above with a custom subset:
// const languages = ["rust", "typescript"]

export default defineConfig({
  markdown: { syntaxHighlight: false },
  integrations: [arborium({ languages })],
})
```

Language identifiers match the Arborium package names (for example, `c-sharp`, `cpp`, and `typescript`).

## Themes

Pass a `theme` option to select one of the themes bundled with Arborium. The default is `"one-dark"`.

```js
import arborium from "@infiniteunion/astro-arborium"

// Use different themes for light and dark mode.
const theme = { light: "github-light", dark: "one-dark" }

// Or replace the line above with a single theme, or no bundled theme styles:
// const theme = "tokyo-night"
// const theme = false

export default defineConfig({
  markdown: { syntaxHighlight: false },
  integrations: [arborium({ theme })],
})
```

`THEMES` exports all 33 bundled theme names.

When `theme: false`, no styles are bundled automatically. You can still import the `@infiniteunion/astro-arborium/style.css` file for the original One Dark look, or provide your own Arborium theme CSS.

## Supported languages

All 113 Arborium grammars are supported. For the complete list, see [`ALL_LANGUAGES`](./src/rehype.ts). Install the matching `@arborium/<lang>` package for any language you enable.

The default languages are:

- Bash
- C++
- Java
- Markdown
- Rust
- TypeScript
- YAML

## Exports

The package exposes the following subpaths:

| Subpath | Description |
| --- | --- |
| `@infiniteunion/astro-arborium` | Astro integration (default export) and helpers (`highlightCode`, `highlightTokens`, `tokensToHtml`, configuration) |
| `@infiniteunion/astro-arborium/rehype` | `rehypeHighlight`, `rehypeCodeFrame`, `rehypeArborium`, and `createCodeFrame` |
| `@infiniteunion/astro-arborium/highlight` | `highlightCode`, `highlightTokens`, `tokensToHtml`, `arboriumConfig`, and `createArboriumConfig` |
| `@infiniteunion/astro-arborium/labels` | `getLanguageLabel` and `LANGUAGE_LABELS` |
| `@infiniteunion/astro-arborium/components` | The `<Code>` Astro component |
| `@infiniteunion/astro-arborium/client` | Copy-button client script (imported automatically by the integration) |
| `@infiniteunion/astro-arborium/style.css` | Default One Dark theme CSS |

## Example

For a demo landing page, see the `website/` directory in this repository.

## License

Licensed under either of:

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or http://www.apache.org/licenses/LICENSE-2.0)
- MIT License ([LICENSE-MIT](LICENSE-MIT) or http://opensource.org/licenses/MIT)

at your option.
