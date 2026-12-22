import { execFile } from "node:child_process"
import * as http from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import { test as base, expect } from "@playwright/test"

/** The part of Patrol's bundle that the runner talks to. Each test logs the port it runs on. */
const app = `<script>
  const test = (name, tags) => ({ type: "test", name, entries: [], skip: false, tags })
  window.__patrol__onInitialised = () => {}
  window.__patrol__getTests = () => ({
    group: {
      type: "group", name: "", skip: false, tags: [],
      entries: ["one", "two", "three", "four"].map(name => test(name, [])),
    },
  })
  window.__patrol__runTest = async name => {
    console.log("ran on " + location.port)
    // Long enough for every worker to get a test.
    await new Promise(resolve => setTimeout(resolve, 1000))
    return { result: "success", details: null }
  }
</script>`

const test = base.extend<{ urls: string[] }>({
  urls: async ({}, use) => {
    const servers = [0, 1].map(() =>
      http.createServer((_, response) => {
        response.setHeader("content-type", "text/html")
        response.end(app)
      }),
    )
    const urls = await Promise.all(
      servers.map(
        server =>
          new Promise<string>(resolve => {
            server.listen(0, "127.0.0.1", () => {
              resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
            })
          }),
      ),
    )
    await use(urls)
    servers.forEach(server => server.close())
  },
})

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
