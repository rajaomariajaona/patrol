import { chromium, expect, Page, test, webkit } from "@playwright/test"
import { uploadFile } from "../actions/uploadFile"
import { nextFileChooser, trackFileChoosers } from "../fileChoosers"
import { PageManager } from "../pageManager"

const file = { name: "a.json", mimeType: "application/json", base64Data: Buffer.from("{}").toString("base64") }

/** Clicks the input from the page itself, as Dart's simulated taps do. */
async function clickAfter(page: Page, delay: number) {
  await page.evaluate(delay => {
    setTimeout(() => document.querySelector("input")?.click(), delay)
  }, delay)
}

const fileNames = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelector("input")?.files ?? [], ({ name }) => name))

const firedEvents = (page: Page) => page.evaluate(() => (window as unknown as { fired: string[] }).fired)

for (const [name, type] of Object.entries({ chromium, webkit })) {
  test.describe(name, () => {
    let page: Page
    let pageManager: PageManager
    let close: () => Promise<void>

    test.beforeEach(async () => {
      const browser = await type.launch()
      close = () => browser.close()
      const context = await browser.newContext()
      page = await context.newPage()
      pageManager = new PageManager(context, page)
      await page.setContent(`
        <input type="file" />
        <script>
          window.fired = []
          for (const type of ["change", "cancel"]) {
            document.querySelector("input").addEventListener(type, () => window.fired.push(type))
          }
        </script>
      `)
    })

    test.afterEach(() => close())

    test("a chooser opened before uploadFile is still answered", async () => {
      const stop = trackFileChoosers(page)
      await clickAfter(page, 7000)
      await new Promise(resolve => {
        setTimeout(resolve, 8000)
      })

      await uploadFile({ pageManager, params: { files: [file] } })

      expect(await fileNames(page)).toEqual(["a.json"])
      stop()
    })

    test("choosers opened after uploadFile are answered in order", async () => {
      const stop = trackFileChoosers(page)

      for (const name of ["a.json", "b.json"]) {
        const upload = uploadFile({ pageManager, params: { files: [{ ...file, name }] } })
        await clickAfter(page, 100)
        await upload

        expect(await fileNames(page)).toEqual([name])
      }
      stop()
    })

    test("overlapping calls get a chooser each", async () => {
      const stop = trackFileChoosers(page)
      const calls = Promise.all([nextFileChooser(page), nextFileChooser(page)])
      await clickAfter(page, 0)
      await clickAfter(page, 300)

      const [first, second] = await calls

      expect(second).not.toBe(first)
      await expect(nextFileChooser(page, 200)).rejects.toThrow("No file chooser opened within 200 ms")
      stop()
    })

    test("a page that is not tracked is still answered", async () => {
      const upload = uploadFile({ pageManager, params: { files: [file] } })
      await clickAfter(page, 100)
      await upload

      expect(await fileNames(page)).toEqual(["a.json"])
    })

    test("an empty list leaves the input empty and fires an event", async () => {
      const stop = trackFileChoosers(page)
      await clickAfter(page, 0)

      await uploadFile({ pageManager, params: { files: [] } })

      expect(await fileNames(page)).toEqual([])
      expect(await firedEvents(page)).toHaveLength(1)
      stop()
    })

    test("no chooser: the error says so", async () => {
      const stop = trackFileChoosers(page)

      await expect(nextFileChooser(page, 200)).rejects.toThrow("No file chooser opened within 200 ms")
      stop()
    })
  })
}
