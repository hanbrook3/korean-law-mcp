import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { LawApiClient } from "../api-client.js"
import type { ReviewContext } from "./leg.js"
import { ALL_TOPICS } from "./match.js"
import { decisionLegs } from "./references.js"

const topic = ALL_TOPICS.find(t => t.id === "accessibility")!

/** 해석례만 느리게 답하게 해, 먼저 끝난 갈래가 몫을 다 쓰는 상황을 만든다 */
function ctxOf(left: number, slow: string): ReviewContext {
  const api = {
    fetchApi: async ({ target, endpoint, extraParams }: { target: string; endpoint: string; extraParams?: { ID?: string } }) => {
      if (target === slow) await new Promise(r => setTimeout(r, 20))
      if (endpoint === "lawSearch.do" && target === "expc")
        return `<Expc><totalCnt>2</totalCnt>${[1, 2].map(i => `<expc id="${i}"><법령해석례일련번호>${i}</법령해석례일련번호><안건명>장애인 편의시설 설치 ${i}</안건명><안건번호>20-000${i}</안건번호></expc>`).join("")}</Expc>`
      if (endpoint === "lawSearch.do" && target === "prec")
        return `<PrecSearch><totalCnt>2</totalCnt>${[8, 9].map(i => `<prec id="${i}"><판례일련번호>${i}</판례일련번호><사건명>장애인 편의시설 설치 ${i}</사건명><사건번호>2020두${i}</사건번호></prec>`).join("")}</PrecSearch>`
      if (endpoint === "lawSearch.do") return "<X><totalCnt>0</totalCnt></X>"
      opened.add(`${target} ${extraParams?.ID}`) // 빈 본문은 같은 번호를 다시 부른다
      return "{}"
    },
  } as unknown as LawApiClient
  return { api, reads: { left } }
}
let opened = new Set<string>()

describe("해석례·판례를 여는 몫 나누기", () => {
  it.each(["expc", "prec"])("%s 가 늦게 답해도 해석례와 판례를 한 건씩 연다", async slow => {
    opened = new Set()
    await Promise.all(decisionLegs(ctxOf(2, slow), topic).map(s => s.work()))
    expect([...opened].sort()).toEqual(["expc 1", "prec 8"])
  })
  it("한도로 열지 못한 것을 '찾지 못했다'로 적지 않는다", async () => {
    const legs = (await Promise.all(decisionLegs(ctxOf(0, ""), topic).map(s => s.work()))).flat()
    const cases = legs.find(l => l.title.startsWith("법원 판례"))!
    expect(cases).toMatchObject({ status: "check", title: expect.stringContaining("한도로 열지 못함") })
    expect(cases.text).toContain("다룬 것이 없다는 뜻이 아니다")
    expect(cases.text).not.toContain("찾지 못했다")
  })
  it("쓰지 않은 몫은 돌려준다", async () => {
    const ctx = ctxOf(5, "")
    await Promise.all(decisionLegs(ctx, { ...topic, search: ["없는말"], words: ["없는말"], core: ["없는말"] }).map(s => s.work()))
    expect(ctx.reads.left).toBe(5)
  })
})

describe("모아 둔 해석례로 앞세우기", () => {
  afterEach(() => vi.unstubAllEnvs())
  it("물음의 낱말이 가장 많이 맞는 해석례를 법제처 목록보다 먼저 연다", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "qna-")), "qna.jsonl")
    const rec = (id: string, title: string) => JSON.stringify({ id, source: "", tier: "moleg", agency: "법제처", docNo: "17-0041", date: "2017-03-31", title, question: title, answer: "답" })
    writeFileSync(path, `${rec("expc-77", "근린생활시설 장애인 편의시설 출입구 기준")}\n${rec("expc-78", "농지전용 신고")}\n`)
    vi.stubEnv("BUILDING_QNA_DB", path)
    opened = new Set()
    await decisionLegs(ctxOf(1, ""), topic, undefined, "근린생활시설 출입구 편의시설")[0].work()
    expect([...opened]).toEqual(["expc 77"])
  })
})
