import { test as base } from "@playwright/test"
import { startCoverage, stopAndSaveCoverage } from "./coverage"
import { trackFileChoosers } from "./fileChoosers"
import { initialise } from "./initialise"
import { logger } from "./logger"
import { PageManager } from "./pageManager"
import { writePatrolLog } from "./patrolLog"
import { exposePatrolPlatformHandler } from "./patrolPlatformHandler"
import { persistentContext } from "./persistentContext"
import { PatrolTestEntry } from "./types"

const tests: PatrolTestEntry[] = process.env.PATROL_TESTS ? JSON.parse(process.env.PATROL_TESTS) : []
if (tests.length === 0) {
  logger.error("PATROL_TESTS env is empty")
}

// Set by `patrol test --web-url`: where the app is served, one URL per worker.
const urls = process.env.PATROL_WEB_URLS?.split(",") ?? []

export const patrolTest = base.extend({
  baseURL: async ({ baseURL }, use, testInfo) => use(urls[testInfo.parallelIndex] ?? baseURL),
  context: persistentContext,
  page: async ({ context, baseURL }, use, testInfo) => {
    // A persistent context opens with one page.
    const page = context.pages()[0] ?? (await context.newPage())

    page.on("console", message => {
      const text = message.text()
      if (text.startsWith("PATROL_LOG")) {
        startedInDart ||= /"type":"test"/.test(text) && /"status":"start"/.test(text)
        // eslint-disable-next-line no-console
        console.log(text)
        return
      }

      // eslint-disable-next-line no-console
      console.log(`Playwright: ${text}`)
    })

    const stopTrackingFileChoosers = trackFileChoosers(page)
    try {
      await startCoverage(page)

      // The same URL that setup.ts lists the tests from.
      await page.goto(baseURL ?? "/", { waitUntil: "load" })

      const pageManager = new PageManager(context, page)
      await exposePatrolPlatformHandler(context, pageManager)

      await initialise(page)

      await use(page)
    } finally {
      stopTrackingFileChoosers()
    }

    await stopAndSaveCoverage(page, testInfo)

    // Teardown: close all secondary pages (not the initial one)
    for (const p of context.pages()) {
      if (p !== page && !p.isClosed()) {
        await p.close().catch(() => {})
      }
    }
  },
})

// Dart logs the failures that it reports. The others, like a timeout or a crashed page, are logged here.
let failedInDart: string | undefined
let startedInDart = false

patrolTest.afterEach(({}, { title, status, expectedStatus, error }) => {
  if (status !== expectedStatus && title !== failedInDart) {
    // patrol_cli counts the tests that start.
    if (!startedInDart) {
      writePatrolLog({ type: "test", name: title, status: "start" })
    }
    writePatrolLog({ type: "test", name: title, status: "failure", error: error?.message })
  }
  startedInDart = false
})

for (const { name, skip, tags } of tests) {
  patrolTest(name, { tag: tags }, async ({ page }) => {
    patrolTest.skip(skip)

    await page.waitForFunction(() => window.__patrol__runTest, undefined, {
      timeout: 300000,
    })

    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const result = await page.evaluate(async name => await window.__patrol__runTest!(name), name)
    if (result?.result === "failure") {
      failedInDart = name
      throw new Error(result.details ?? `Test "${name}" failed`)
    }
  })
}
