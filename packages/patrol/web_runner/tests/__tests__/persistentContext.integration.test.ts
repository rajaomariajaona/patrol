import { existsSync } from "node:fs"
import * as http from "node:http"
import type { AddressInfo } from "node:net"
import { chromium, test as base, expect, webkit } from "@playwright/test"
import { launchPersistent, persistentContext, profileDirOf } from "../persistentContext"

const test = base.extend<{ url: string }>({
  url: async ({}, use) => {
    const server = http.createServer((request, response) => {
      response.setHeader("content-type", "text/html")
      response.end(`<body>${request.headers["x-test"] ?? ""}</body>`)
    })
    await new Promise<void>(resolve => {
      server.listen(0, "127.0.0.1", resolve)
    })
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    server.close()
  },
})

for (const [name, type] of Object.entries({ chromium, webkit })) {
  test(`${name}: OPFS works and the profile is deleted`, async ({ url }) => {
    const { context, dispose } = await launchPersistent(type, { headless: true, locale: "fr-FR" })
    const page = await context.newPage()
    await page.goto(url)

    const languages = await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      await root.getDirectoryHandle("app", { create: true })
      return [navigator.language]
    })

    expect(languages).toEqual(["fr-FR"])
    const profile = profileDirOf(context)
    expect(existsSync(profile)).toBe(true)
    await dispose()
    expect(existsSync(profile)).toBe(false)
  })

  test(`${name}: the storage state is applied`, async ({ url }) => {
    const { context, dispose } = await launchPersistent(type, {
      headless: true,
      storageState: { cookies: [], origins: [{ origin: url, localStorage: [{ name: "key", value: "saved" }] }] },
    })
    const page = await context.newPage()
    await page.goto(url)

    expect(await page.evaluate(() => localStorage.getItem("key"))).toBe("saved")
    await dispose()
  })
}

const configured = test.extend({
  context: async ({ playwright, browserName, storageState, video }, use, testInfo) => {
    await persistentContext({ playwright, browserName, storageState, video }, use, testInfo)

    const videos = testInfo.attachments.filter(({ name }) => name === "video")
    expect(videos).toHaveLength(1)
    expect(existsSync(videos[0].path ?? "")).toBe(true)
  },
})

configured.use({ video: "on" })

configured.describe("persistentContext fixture", () => {
  configured.use({
    locale: "fr-FR",
    timezoneId: "Asia/Tokyo",
    colorScheme: "dark",
    userAgent: "patrol-test",
    viewport: { width: 500, height: 400 },
    extraHTTPHeaders: { "x-test": "header" },
    geolocation: { latitude: 1, longitude: 2 },
    permissions: ["geolocation"],
    baseURL: async ({ url }, use) => use(url),
  })

  configured("applies the options of the config", async ({ context }) => {
    const page = context.pages()[0]
    await page.goto("/")

    expect(
      await page.evaluate(async () => ({
        locale: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        dark: matchMedia("(prefers-color-scheme: dark)").matches,
        userAgent: navigator.userAgent,
        size: [innerWidth, innerHeight],
        body: document.body.textContent,
        latitude: await new Promise(resolve => {
          navigator.geolocation.getCurrentPosition(
            position => resolve(position.coords.latitude),
            error => resolve(error.message),
          )
        }),
      })),
    ).toEqual({
      locale: "fr-FR",
      timezone: "Asia/Tokyo",
      dark: true,
      userAgent: "patrol-test",
      size: [500, 400],
      body: "header",
      latitude: 1,
    })
  })
})
