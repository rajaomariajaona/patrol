import { execFile } from "node:child_process"
import { join } from "node:path"
import { expect } from "@playwright/test"
import { test } from "./fakeApp"

/** Runs the web runner as patrol_cli does. */
async function run(env: Record<string, string>, outputDir: string, args: string[] = []) {
  // The variables that Playwright sets for this test must not reach the inner run.
  const inherited = Object.entries(process.env).filter(([name]) => !/^(TEST_|PW_|PLAYWRIGHT_|PATROL_)/.test(name))

  return new Promise<{ code: number; output: string }>(resolve => {
    execFile(
      "npx",
      ["playwright", "test", "tests/test.spec.ts", ...args],
      {
        cwd: join(__dirname, "../.."),
        env: {
          ...Object.fromEntries(inherited),
          PATROL_WEB_HEADLESS: "true",
          PATROL_TEST_RESULTS_DIR: join(outputDir, "results"),
          PATROL_TEST_REPORT_DIR: join(outputDir, "report"),
          ...env,
        },
      },
      (error, stdout, stderr) => resolve({ code: Number(error?.code ?? 0), output: stdout + stderr }),
    )
  })
}

/** The logs that patrol_cli reads, without the timestamps. */
const patrolLogs = (output: string) =>
  [...output.matchAll(/PATROL_LOG (.*)/g)].map(([, json]) => {
    const { timestamp, ...entry } = JSON.parse(json)
    expect(timestamp).toEqual(expect.any(String))
    return entry
  })

test("each worker opens exactly its own URL", async ({ urls }, testInfo) => {
  const appUrls = urls.map((url, index) => `${url}/app?n=${index}`)
  const { code, output } = await run(
    { BASE_URL: appUrls[0], PATROL_WEB_URLS: appUrls.join(","), PATROL_WEB_WORKERS: "2" },
    testInfo.outputPath(),
  )

  expect(code, output).toBe(0)
  const opened = [...output.matchAll(/ran on (\S+)/g)].map(([, url]) => url)
  expect(new Set(opened)).toEqual(new Set(appUrls))
})

test.describe("failures", () => {
  test.use({ testNames: ["hangs", "fails"] })

  test("a failure that Dart did not report is logged for the CLI", async ({ urls }, testInfo) => {
    const { code, output } = await run({ BASE_URL: urls[0], PATROL_WEB_TIMEOUT: "3000" }, testInfo.outputPath())

    expect(code, output).toBe(1)
    // The Dart side logs the failure of "fails" itself.
    expect(patrolLogs(output)).toEqual([
      { type: "test", name: "hangs", status: "start" },
      {
        type: "test",
        name: "hangs",
        status: "failure",
        error: expect.stringContaining("Test timeout of 3000ms exceeded"),
      },
      { type: "test", name: "fails", status: "start" },
    ])
  })
})

test.describe("a page that does not load", () => {
  test.use({ testNames: ["one", "two"] })

  test("the start of each test is logged too, so that the CLI counts it", async ({ urls }, testInfo) => {
    // The tests are listed at the first URL, then nothing answers.
    const { code, output } = await run(
      { BASE_URL: urls[0], PATROL_WEB_URLS: "http://127.0.0.1:1" },
      testInfo.outputPath(),
    )

    expect(code, output).toBe(1)
    const error = expect.stringMatching(/127\.0\.0\.1:1/)
    expect(patrolLogs(output)).toEqual([
      { type: "test", name: "one", status: "start" },
      { type: "test", name: "one", status: "failure", error },
      { type: "test", name: "two", status: "start" },
      { type: "test", name: "two", status: "failure", error },
    ])
  })
})

test("tags that match no test fail the run and are logged for the CLI", async ({ urls }, testInfo) => {
  const { code, output } = await run({ BASE_URL: urls[0], PATROL_WEB_TAGS: "nope" }, testInfo.outputPath())

  expect(code, output).toBe(1)
  expect(output).toMatch(/PATROL_LOG .*"type":"error","message":"No test matches the tags \\"nope\\""/)
})

test("the tests given are run without listing", async ({ urls }, testInfo) => {
  const { code, output } = await run(
    { BASE_URL: urls[0], PATROL_TESTS: JSON.stringify([{ name: "two", skip: false, tags: [] }]) },
    testInfo.outputPath(),
  )

  expect(code, output).toBe(0)
  expect(patrolLogs(output).map(({ name }) => name)).toEqual(["two"])
  expect(output).not.toContain("PATROL_TESTS ")
})

test("the list is printed, and can be asked alone", async ({ urls }, testInfo) => {
  const { code, output } = await run({ BASE_URL: urls[0] }, testInfo.outputPath(), [
    "--grep-invert",
    ".",
    "--pass-with-no-tests",
  ])

  expect(code, output).toBe(0)
  const list = JSON.parse(/^PATROL_TESTS (.*)$/m.exec(output)?.[1] ?? "[]")
  expect(list[0]).toEqual({ name: "one", skip: false, tags: ["@one"] })
  expect(list).toHaveLength(4)
  expect(output).not.toContain("ran on")
})

for (const given of ["", "[]", "{}", "not json"]) {
  test(`the given tests "${given}" fail the run and are logged for the CLI`, async ({ urls }, testInfo) => {
    const { code, output } = await run({ BASE_URL: urls[0], PATROL_TESTS: given }, testInfo.outputPath())

    expect(code, output).toBe(1)
    expect(patrolLogs(output)).toEqual([
      { type: "error", message: `PATROL_TESTS must be a JSON array of at least one test, got "${given}"` },
    ])
  })
}
