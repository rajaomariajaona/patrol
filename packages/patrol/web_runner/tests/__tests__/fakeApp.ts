import * as http from "node:http"
import type { AddressInfo } from "node:net"
import { test as base } from "@playwright/test"

/** The part of Patrol's bundle that the runner talks to. Each test is tagged with its name, and logs the URL it runs on. */
const app = (testNames: string[]) => `<script>
  const tests = ${JSON.stringify(testNames)}.map(name => ({ type: "test", name, entries: [], skip: false, tags: [name] }))
  window.__patrol__onInitialised = () => {}
  window.__patrol__getTests = () => ({
    group: {
      type: "group", name: "", skip: false, tags: [],
      entries: tests.filter(({ name }) =>
        name !== window.__patrol__excludeTags && name === (window.__patrol__tags ?? name)),
    },
  })
  if (window.__patrol__tags === "a ||") {
    // What the real bundle prints for a selector that Dart cannot parse. It never lists the tests.
    delete window.__patrol__getTests
    console.log("00:00 +0 -1: patrol_test_explorer [E]")
    console.log("  Error on line 1, column 5: Expected expression.")
  }
  window.__patrol__runTest = async name => {
    console.log("ran on " + location.href)
    console.log("PATROL_LOG " + JSON.stringify({ timestamp: new Date(), type: "test", name, status: "start" }))
    if (name === "hangs") return new Promise(() => {})
    if (name === "fails") return { result: "failure", details: "Expected: true" }
    // Long enough for every worker to get a test.
    await new Promise(resolve => setTimeout(resolve, 1000))
    return { result: "success", details: null }
  }
</script>`

/** Serves the fake app at two URLs. */
export const test = base.extend<{ testNames: string[]; urls: string[] }>({
  testNames: [["one", "two", "three", "four"], { option: true }],
  urls: async ({ testNames }, use) => {
    const servers = [0, 1].map(() =>
      http.createServer((_, response) => {
        response.setHeader("content-type", "text/html")
        response.end(app(testNames))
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
