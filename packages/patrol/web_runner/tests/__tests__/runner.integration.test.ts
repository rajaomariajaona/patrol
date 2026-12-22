import { execFile } from "node:child_process"
import { join } from "node:path"
import { expect } from "@playwright/test"
import { test } from "./fakeApp"

/** Runs the web runner as patrol_cli does. */
async function run(env: Record<string, string>, outputDir: string) {
  // The variables that Playwright sets for this test must not reach the inner run.
  const inherited = Object.entries(process.env).filter(([name]) => !/^(TEST_|PW_|PLAYWRIGHT_|PATROL_)/.test(name))

  return new Promise<{ code: number; output: string }>(resolve => {
    execFile(
      "npx",
      ["playwright", "test", "tests/test.spec.ts"],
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

test("each worker opens its own URL", async ({ urls }, testInfo) => {
  const { code, output } = await run(
    { BASE_URL: urls[0], PATROL_WEB_URLS: urls.join(","), PATROL_WEB_WORKERS: "2" },
    testInfo.outputPath(),
  )

  expect(code, output).toBe(0)
  for (const url of urls) {
    expect(output).toContain(`ran on ${new URL(url).port}`)
  }
})

test.describe("failures", () => {
  test.use({ testNames: ["hangs", "fails"] })

  test("a failure that Dart did not report is logged for the CLI", async ({ urls }, testInfo) => {
    const { code, output } = await run({ BASE_URL: urls[0], PATROL_WEB_TIMEOUT: "3000" }, testInfo.outputPath())

    expect(code, output).toBe(1)
    // One line only: the Dart side logs the failure of "fails" itself.
    const logs = [...output.matchAll(/PATROL_LOG (.*)/g)].map(([, json]) => JSON.parse(json))
    expect(logs).toEqual([
      {
        type: "test",
        name: "hangs",
        status: "failure",
        timestamp: expect.any(String),
        error: expect.stringContaining("Test timeout of 3000ms exceeded"),
      },
    ])
  })
})

test("tags that match no test fail the run and are logged for the CLI", async ({ urls }, testInfo) => {
  const { code, output } = await run({ BASE_URL: urls[0], PATROL_WEB_TAGS: "nope" }, testInfo.outputPath())

  expect(code, output).toBe(1)
  expect(output).toMatch(/PATROL_LOG .*"type":"error","message":"No test matches the tags \\"nope\\""/)
})
