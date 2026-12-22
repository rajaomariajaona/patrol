import { errors, type FileChooser, type Page } from "playwright"

const openedChoosers = new WeakMap<Page, FileChooser[]>()

/** Keeps the file choosers that `page` opens, so that one opened before `uploadFile` runs is not missed. */
export function trackFileChoosers(page: Page): () => void {
  const choosers: FileChooser[] = []
  const onFileChooser = (chooser: FileChooser) => {
    choosers.push(chooser)
  }
  openedChoosers.set(page, choosers)
  page.on("filechooser", onFileChooser)

  // Chromium opens a chooser only within about 5 s of a user gesture. Dart's simulated taps are not one, but
  // Playwright's evaluate is.
  const gestures = setInterval(() => {
    page.evaluate(() => {}).catch(() => {})
  }, 1000)

  return () => {
    clearInterval(gestures)
    page.off("filechooser", onFileChooser)
    openedChoosers.delete(page)
  }
}

export async function nextFileChooser(page: Page, timeout = 30000): Promise<FileChooser> {
  const choosers = openedChoosers.get(page) ?? []

  const chooser =
    choosers.at(0) ??
    (await page.waitForEvent("filechooser", { timeout }).catch((error: unknown) => {
      throw error instanceof errors.TimeoutError ? new Error(`No file chooser opened within ${timeout} ms`) : error
    }))
  choosers.splice(choosers.indexOf(chooser), 1)

  return chooser
}
