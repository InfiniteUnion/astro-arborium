async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return true
  }

  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.setAttribute("readonly", "")
  textarea.style.position = "fixed"
  textarea.style.top = "-1000px"
  textarea.style.left = "-1000px"
  document.body.appendChild(textarea)
  textarea.select()

  try {
    return document.execCommand("copy")
  } finally {
    textarea.remove()
  }
}

function restoreAttribute(element: Element, name: string, value: string | null): void {
  if (value === null) {
    element.removeAttribute(name)
  } else {
    element.setAttribute(name, value)
  }
}

function init(): void {
  const copyButtons = document.querySelectorAll("[data-code-copy]")

  for (const button of copyButtons) {
    if (!(button instanceof HTMLButtonElement)) continue
    if (button.dataset.codeCopyBound === "true") continue

    button.dataset.codeCopyBound = "true"
    // Read here, not on click: a second click would capture the temporary feedback text.
    const initialLabel = button.getAttribute("aria-label")
    const initialTitle = button.getAttribute("title")

    button.addEventListener("click", async () => {
      const targetId = button.dataset.codeCopyTarget
      const code =
        targetId === undefined
          ? button.closest(".code-frame")?.querySelector("pre code")
          : document.getElementById(targetId)
      // Fail visibly: copying the default block instead would put the wrong code on the clipboard.
      const targetMissing = targetId !== undefined && !code
      const source = code?.textContent ?? ""
      if (!source && !targetMissing) return

      const resetButton = (): void => {
        button.dataset.copied = "false"
        button.dataset.copyError = "false"
        restoreAttribute(button, "aria-label", initialLabel)
        restoreAttribute(button, "title", initialTitle)
      }

      try {
        if (targetMissing) throw new Error("Copy target does not exist")

        const copied = await copyToClipboard(source)
        if (!copied) throw new Error("Clipboard copy was rejected")

        button.dataset.copied = "true"
        button.dataset.copyError = "false"
        button.setAttribute("aria-label", "Copied code to clipboard")
        button.setAttribute("title", "Copied code to clipboard")

        window.setTimeout(resetButton, 1400)
      } catch {
        button.dataset.copyError = "true"
        button.setAttribute("aria-label", "Failed to copy code")
        button.setAttribute("title", "Failed to copy code")
        window.setTimeout(resetButton, 1400)
      }
    })
  }
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true })
  } else {
    init()
  }

  document.addEventListener("astro:page-load", init)
}

export {}
