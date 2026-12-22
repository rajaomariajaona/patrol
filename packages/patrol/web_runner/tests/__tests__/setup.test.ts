import { expect, type FullConfig } from "@playwright/test"
import setup from "../setup"
import type { PatrolTestEntry } from "../types"
import { test } from "./fakeApp"

const listTests = async (baseURL: string) => {
  await setup({ projects: [{ use: { baseURL } }] } as FullConfig)

  return (JSON.parse(process.env.PATROL_TESTS ?? "") as PatrolTestEntry[]).map(({ name }) => name)
}

test.use({ testNames: ["one", "two", "three"] })

test.afterEach(() => {
  delete process.env.PATROL_TESTS
  delete process.env.PATROL_WEB_TAGS
  delete process.env.PATROL_WEB_EXCLUDE_TAGS
})

test("setup - lists every test without tags", async ({ urls }) => {
  expect(await listTests(urls[0])).toEqual(["one", "two", "three"])
})

test("setup - gives the tags to the page before it lists the tests", async ({ urls }) => {
  process.env.PATROL_WEB_TAGS = "two"
  expect(await listTests(urls[0])).toEqual(["two"])
})

test("setup - gives the excluded tags to the page before it lists the tests", async ({ urls }) => {
  process.env.PATROL_WEB_EXCLUDE_TAGS = "two"
  expect(await listTests(urls[0])).toEqual(["one", "three"])
})

test("setup - rejects tags that match no test", async ({ urls }) => {
  process.env.PATROL_WEB_TAGS = "nope"
  await expect(listTests(urls[0])).rejects.toThrow('No test matches the tags "nope"')
})

test("setup - names the excluded tags when no test is left", async ({ urls }) => {
  process.env.PATROL_WEB_TAGS = "two"
  process.env.PATROL_WEB_EXCLUDE_TAGS = "two"
  await expect(listTests(urls[0])).rejects.toThrow('No test matches the tags "two" without the excluded tags "two"')
})

test("setup - names a selector that Dart cannot parse, without waiting for the timeout", async ({ urls }) => {
  process.env.PATROL_WEB_TAGS = "a ||"
  await expect(listTests(urls[0])).rejects.toThrow(
    'Failed to list the tests that match the tags "a ||": Error on line 1, column 5: Expected expression.',
  )
})
