import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type {
  BrowserContext,
  BrowserContextOptions,
  BrowserType,
  LaunchOptions,
  Page,
  PlaywrightTestArgs,
  PlaywrightTestOptions,
  PlaywrightWorkerArgs,
  PlaywrightWorkerOptions,
  TestInfo,
} from "@playwright/test"

const profiles = new WeakMap<BrowserContext, string>()

export function profileDirOf(context: BrowserContext): string {
  const dir = profiles.get(context)
  if (!dir) {
    throw new Error("The context was not created by launchPersistent")
  }
  return dir
}

/** Launches a browser on a new profile, which `dispose` deletes. WebKit has no OPFS in an ephemeral context. */
export async function launchPersistent(
  browserType: BrowserType,
  { storageState, ...options }: BrowserContextOptions & LaunchOptions,
): Promise<{ context: BrowserContext; dispose(): Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), "patrol-web-"))
  const deleteProfile = () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 })

  let context: BrowserContext | undefined
  try {
    context = await browserType.launchPersistentContext(dir, options)
    // launchPersistentContext ignores the storageState option.
    if (storageState) {
      await context.setStorageState(storageState)
    }
  } catch (error) {
    await context?.close()
    deleteProfile()
    throw error
  }

  profiles.set(context, dir)

  return {
    context,
    dispose: async () => {
      try {
        await context.close()
      } finally {
        deleteProfile()
      }
    },
  }
}

type FixtureArgs = Pick<PlaywrightTestArgs & PlaywrightTestOptions, "storageState"> &
  Pick<PlaywrightWorkerArgs & PlaywrightWorkerOptions, "browserName" | "playwright" | "video">

/**
 * Replaces Playwright's `context` fixture. Playwright adds the launch and context options of the config to every
 * context created in a test, except the storage state of a persistent one and the video.
 */
export async function persistentContext(
  { playwright, browserName, storageState, video }: FixtureArgs,
  use: (context: BrowserContext) => Promise<void>,
  testInfo: TestInfo,
) {
  const videoMode = typeof video === "string" ? video : video.mode
  const recordsVideo =
    videoMode === "on" || videoMode === "retain-on-failure" || (videoMode === "on-first-retry" && testInfo.retry === 1)

  const { context, dispose } = await launchPersistent(playwright[browserName], {
    storageState,
    ...(recordsVideo && { recordVideo: { dir: testInfo.outputPath("videos") } }),
  })
  const pages: Page[] = context.pages()
  context.on("page", page => pages.push(page))

  await use(context)
  await dispose()

  if (!recordsVideo) {
    return
  }
  const keepsVideo = videoMode !== "retain-on-failure" || testInfo.status !== testInfo.expectedStatus
  for (const page of pages) {
    const path = await page.video()?.path()
    if (path && keepsVideo) {
      testInfo.attachments.push({ name: "video", path, contentType: "video/webm" })
    }
  }
  if (!keepsVideo) {
    rmSync(testInfo.outputPath("videos"), { recursive: true, force: true })
  }
}
