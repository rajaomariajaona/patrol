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
  const choosers = openedChoosers.get(page)
  const deadline = Date.now() + timeout

  try {
    for (;;) {
      const queued = choosers?.shift()
      if (queued) {
        return queued
      }

      // Playwright takes a timeout of 0 for none.
      const opened = await page.waitForEvent("filechooser", { timeout: Math.max(1, deadline - Date.now()) })
      // On a tracked page it is in the queue, where an overlapping call may take it first.
      if (!choosers) {
        return opened
      }
    }
  } catch (error) {
    throw error instanceof errors.TimeoutError ? new Error(`No file chooser opened within ${timeout} ms`) : error
  }
}
