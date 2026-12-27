import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { loadRuleText } from "./store.js"

describe("loadRuleText", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("질의회신 데이터베이스 옆의 글을 일련번호로 찾고, 개정돼 일련번호가 다르면 옛 글을 주지 않는다", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rule-"))
    vi.stubEnv("BUILDING_QNA_DB", join(dir, "building-qna.jsonl.gz"))
    await writeFile(join(dir, "building-rule-2100000251146.txt"), "3.1 중요도(특)")
    expect(await loadRuleText("2100000251146")).toBe("3.1 중요도(특)")
    expect(await loadRuleText("2100000299999")).toBe("")
    await rm(dir, { recursive: true })
  })
})
