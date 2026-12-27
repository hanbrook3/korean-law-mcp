import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { loadQna } from "./store.js"

const line = (id: string) => `${JSON.stringify({ id, source: "국민신문고", tier: "public_reply", title: id, question: "물음", answer: "답" })}\n`

describe("정기 갱신이 받은 새 자료", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("가려 둔 id 는 새로 받은 것이어도 싣지 않는다", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qna-"))
    vi.stubEnv("BUILDING_QNA_DB", join(dir, "building-qna.jsonl"))
    await writeFile(join(dir, "building-qna.jsonl"), line("epeople-1"))
    await writeFile(join(dir, "building-qna.new.jsonl"), line("epeople-2") + line("epeople-3"))
    await writeFile(join(dir, "building-qna.skip.txt"), "epeople-3\n")
    expect((await loadQna())?.docs.map(d => d.rec.id)).toEqual(["epeople-1", "epeople-2"])
    await rm(dir, { recursive: true })
  })
})
