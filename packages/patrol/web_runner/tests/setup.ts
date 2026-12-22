import { chromium, firefox, webkit, type FullConfig } from "@playwright/test"
import { initialise } from "./initialise"
import { writePatrolLog } from "./patrolLog"
import { DartTestEntry, PatrolTestEntry } from "./types"

async function setup(config: FullConfig) {
  try {
    if (process.env.PATROL_TESTS === undefined) {
      await listTests(config)
    } else {
      checkGivenTests(process.env.PATROL_TESTS)
    }
  } catch (error) {
    // Playwright's own output is not shown by patrol_cli.
    writePatrolLog({ type: "error", message: error instanceof Error ? error.message : String(error) })
    throw error
  }
}

function checkGivenTests(given: string) {
  let tests: unknown
  try {
    tests = JSON.parse(given)
  } catch {}

  if (!Array.isArray(tests) || tests.length === 0) {
    throw new Error(`PATROL_TESTS must be a JSON array of at least one test, got "${given}"`)
  }
}

async function listTests(config: FullConfig) {
  const { baseURL, browserName, channel, launchOptions, locale, ignoreHTTPSErrors } = config.projects[0].use

  const browserType = { chromium, firefox, webkit }[browserName ?? "chromium"]
  if (!browserType) {
    throw new Error(`Unknown PATROL_WEB_BROWSER "${browserName}", expected chromium, firefox or webkit`)
  }
  const browser = await browserType.launch({ ...launchOptions, channel })

  const page = await browser.newPage({ locale, ignoreHTTPSErrors })

  if (!baseURL) {
    throw new Error("baseURL is not set")
  }

  const setupPageErrorPromise = new Promise<never>((_, reject) => {
    page.on("pageerror", error => {
      error.message = `Page error during setup: ${error.message}`
      // eslint-disable-next-line no-console
      console.error(error.stack ?? error.message)
      reject(error)
    })
  })

  const tags = process.env.PATROL_WEB_TAGS
  const excludeTags = process.env.PATROL_WEB_EXCLUDE_TAGS
  const selection =
    (tags ? ` the tags "${tags}"` : "") + (excludeTags ? ` without the excluded tags "${excludeTags}"` : "")

  // When the Dart test that lists the others fails, the list never comes. The next message is the reason.
  const listingFailurePromise = new Promise<never>((_, reject) => {
    let failed = false
    page.on("console", message => {
      if (failed) {
        reject(new Error(`Failed to list the tests${selection && ` that match${selection}`}: ${message.text().trim()}`))
      }
      failed ||= message.text().includes("patrol_test_explorer [E]")
    })
  })
  // It can fail before the race below starts.
  listingFailurePromise.catch(() => {})

  await page.addInitScript(
    ([tags, excludeTags]) => {
      window.__patrol__tags = tags
      window.__patrol__excludeTags = excludeTags
    },
    [tags, excludeTags],
  )

  await page.goto(baseURL)

  await initialise(page)

  try {
    const testEntriesResponse = (await Promise.race([
      page
        .waitForFunction(
          () => {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            return window.__patrol__getTests?.()!
          },
          undefined,
          { timeout: 120000 },
        )
        .then(v => v.jsonValue()),
      setupPageErrorPromise,
      listingFailurePromise,
    ])) as { group: DartTestEntry }

    const patrolTests = mapEntry(testEntriesResponse.group)
    if (patrolTests.length === 0 && selection) {
      throw new Error(`No test matches${selection}`)
    }
    process.env.PATROL_TESTS = JSON.stringify(patrolTests)
    // eslint-disable-next-line no-console
    console.log(`PATROL_TESTS ${process.env.PATROL_TESTS}`)
  } finally {
    await browser.close()
  }
}

function mapEntry(entry: DartTestEntry, parentName?: string, skip = false, tags = new Set<string>()) {
  const fullEntryName = parentName ? `${parentName} ${entry.name}` : entry.name
  const fullEntrySkip = skip || entry.skip
  const fullEntryTags = new Set([...tags, ...entry.tags.map(tag => `@${tag}`)])

  const tests: PatrolTestEntry[] = []

  if (entry.type === "test") {
    tests.push({
      name: fullEntryName,
      skip: fullEntrySkip,
      tags: [...fullEntryTags],
    })
  }

  tests.push(...entry.entries.flatMap(e => mapEntry(e, fullEntryName, fullEntrySkip, fullEntryTags)))

  return tests
}

export default setup
