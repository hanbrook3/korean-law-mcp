import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LawApiClient } from "../api-client.js"
import { qnaLegs } from "../building/qna-leg.js"
import { ALL_TOPICS } from "../building/match.js"
import { searchBuildingQna } from "../../tools/building-qna.js"
import { listAll, toRecord } from "./harvest.js"
import { renderQna } from "./render.js"
import { queryWordsOf, searchQna } from "./search.js"
import { citedArticles, staleNotes } from "./stale.js"
import { parseQna, toDoc } from "./store.js"
import type { QnaRecord } from "./types.js"

const rec = (over: Partial<QnaRecord>): QnaRecord => ({
  id: "x-1", source: "시험 질의회신집", tier: "collection", agency: "국토교통부", docNo: "", date: "2020-01-02", title: "", question: "", answer: "답", ...over,
})
const SAMPLE = [
  rec({ id: "a", title: "1층 필로티 주차장 바닥면적의 포함 여부", question: "필로티를 주차장으로 쓰면 바닥면\n적에 드는지", answer: "「건축법 시행령」 제119조제1항에 따라 산입하지 아니함" }),
  rec({ id: "b", title: "창고 용도변경", question: "창고를 바꾸는 경우", answer: "주차장을 확보한다" }),
  rec({ id: "c", agency: "소방청", date: "", published: "2023", title: "스프링클러 면제", question: "필로티 주차장의 스프링클러", answer: "설치한다" }),
]
const api = {} as LawApiClient
const out = (r: { content: Array<{ text: string }> }) => r.content[0].text

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "qna-")) })
afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }) })
async function install(records: QnaRecord[], name = "db.jsonl.gz"): Promise<string> {
  const path = join(dir, name)
  await writeFile(path, gzipSync(records.map(r => JSON.stringify(r)).join("\n")))
  vi.stubEnv("BUILDING_QNA_DB", path)
  return path
}

describe("질의회신 찾기", () => {
  it("조사를 떼고 흔한 말을 뺀다", () => {
    expect(queryWordsOf("필로티 주차장의 바닥면적 산입 여부")).toEqual(["필로티", "주차장", "바닥면적", "산입"])
  })
  it("제목·질의에 맞는 것이 앞에 서고 줄이 끊긴 낱말도 찾는다", () => {
    const r = searchQna(SAMPLE.map(toDoc), { text: "필로티 주차장 바닥면적" })
    expect(r.hits.map(h => h.doc.rec.id)[0]).toBe("a")
    expect(r.hits.some(h => h.doc.rec.id === "b")).toBe(false)
  })
  it("같은 답이 두 번 실린 것과 같은 안건번호는 하나만 남긴다", () => {
    const docs = [rec({ id: "1", title: "다락 층고", answer: "가" }), rec({ id: "2", title: "다락 층고", answer: "가" }),
      rec({ id: "3", tier: "moleg", docNo: "10-0182", title: "다락 층고", answer: "나" }), rec({ id: "4", docNo: "10-0182", title: "다락 층고", answer: "다" })].map(toDoc)
    expect(searchQna(docs, { text: "다락 층고", limit: 9 }).hits.map(h => h.doc.rec.id)).toEqual(["3", "1"])
  })
  it("기관으로 좁힌다", () => {
    expect(searchQna(SAMPLE.map(toDoc), { text: "필로티 주차장", agency: "소방청" }).hits.map(h => h.doc.rec.id)).toEqual(["c"])
  })
})

describe("법규검토의 모아 둔 질의회신 갈래", () => {
  it("다른 분야의 편의시설은 빼고, 부처 회신이 적으면 법제처 해석례로 채운다", async () => {
    await install([
      rec({ id: "park", tier: "ministry", title: "경관녹지 내 편의시설 설치 가능 여부", question: "편의시설을 둘 수 있는지" }),
      rec({ id: "law", tier: "moleg", title: "편의시설을 설치해야 하는 대상시설", question: "「장애인ㆍ노인ㆍ임산부 등의 편의증진 보장에 관한 법률」의 편의시설" }),
    ])
    const topic = ALL_TOPICS.find(t => t.id === "accessibility")!
    const text = JSON.stringify(await qnaLegs(topic, "편의시설")[0].work())
    expect(text).toContain("[law]")
    expect(text).not.toContain("[park]")
  })
})

describe("국민신문고 공개 답변", () => {
  it("부처 회신으로 다 차면 싣지 않고, 실을 때는 해석례가 아니라고 적는다", async () => {
    const topic = ALL_TOPICS.find(t => t.id === "accessibility")!
    const reply = (id: string, tier: "ministry" | "public_reply") => rec({ id, tier, title: `편의시설 설치 대상 ${id}`, question: "편의증진법의 편의시설을 두는지", answer: `답 ${id}` })
    await install([reply("gu", "public_reply"), reply("m1", "ministry")])
    const few = JSON.stringify(await qnaLegs(topic, "편의시설")[0].work())
    expect(few.indexOf("[m1]")).toBeLessThan(few.indexOf("[gu]"))
    expect(few).toContain("법제처 해석례 아님")
    await install([reply("gu", "public_reply"), ...["m1", "m2", "m3", "m4", "m5"].map(id => reply(id, "ministry"))])
    expect(JSON.stringify(await qnaLegs(topic, "편의시설")[0].work())).not.toContain("[gu]")
  })
})

describe("옛 회신 알림", () => {
  it("전부개정 전 건축법 회신은 조 번호가 다르다고 알린다", () => {
    expect(staleNotes(rec({ date: "2007-05-11", answer: "「건축법」 제14조" })).join()).toContain("조 번호가 지금과 다르다")
    expect(staleNotes(rec({ date: "2012-05-11", answer: "「건축법」 제14조" }))).toEqual([])
  })
  it("정북일조 기준이 옮겨지기 전의 회신을 알리고, 회신일을 모르면 확인필요로 둔다", () => {
    expect(staleNotes(rec({ date: "2025-05-26", answer: "영 제86조제1항" })).join()).toContain("제61조제1항으로 옮겨")
    // 학교 일조, 다른 법의 제86조, 소방시설·편의시설이라는 낱말만으로는 붙이지 않는다
    for (const answer of ["교사의 일조시간 확보", "「국토의 계획 및 이용에 관한 법률」 제86조제7항", "소방시설에 해당한다", "고객편의시설"])
      expect(staleNotes(rec({ date: "2021-05-26", answer }))).toEqual([])
    expect(staleNotes(rec({ date: "", published: "2023" }))[0]).toBe("회신일 확인필요")
  })
  it("줄이 끊긴 조문 인용도 읽는다", () => {
    expect(citedArticles(rec({ answer: "「건축법\n시행령」 제119조제1항에 따라" }))).toEqual(["「건축법시행령」 제119조제1항"])
  })
})

describe("search_building_qna", () => {
  it("설치되지 않은 서버에서는 그렇다고 답하고 법규검토 갈래는 만들지 않는다", async () => {
    vi.stubEnv("BUILDING_QNA_DB", "")
    vi.stubEnv("HOME", dir)
    expect(out(await searchBuildingQna(api, { query: "다락", limit: 5, kind: "qna" }))).toContain("[NOT_CONFIGURED]")
    expect(await qnaLegs(ALL_TOPICS[0], "건폐율")[0].work()).toEqual([])
  })
  it("출처·기관·회신일과 참고자료라는 표시를 싣고, id 로 전문을 연다", async () => {
    await install(SAMPLE)
    const list = out(await searchBuildingQna(api, { query: "필로티 주차장 바닥면적", limit: 5, kind: "qna" }))
    expect(list).toContain("국토교통부 / 2020.01.02")
    expect(list).toContain("질의회신집(참고자료, 법령 아님)")
    expect(out(await searchBuildingQna(api, { id: "a", limit: 5, kind: "qna" }))).toContain("산입하지 아니함")
    expect(out(await searchBuildingQna(api, { query: "없는낱말뿐", limit: 5, kind: "qna" }))).toContain("사례가 없다는 뜻이 아니다")
  })
  it("지정한 파일이 없거나 깨졌으면 조회 실패로 남긴다", async () => {
    vi.stubEnv("BUILDING_QNA_DB", join(dir, "none.gz"))
    expect((await qnaLegs(ALL_TOPICS[0], "건폐율")[0].work())[0].status).toBe("failed")
    expect(() => parseQna(Buffer.from('{"id":"1"}'))).toThrow("형식이 다르다")
  })
  it("파일이 바뀌면 다시 읽는다", async () => {
    const path = await install([SAMPLE[0]])
    expect((await searchBuildingQna(api, { id: "b", limit: 5, kind: "qna" })).isError).toBe(true)
    await install(SAMPLE)
    await utimes(path, new Date(), new Date(Date.now() + 5_000))
    expect((await searchBuildingQna(api, { id: "b", limit: 5, kind: "qna" })).isError).toBeUndefined()
  })
})

describe("법제처 자료 모으기", () => {
  const src = { target: "molitCgmExpc", name: "국토교통부 1차 해석" }
  it("본문을 기록으로 바꾸고, 회답 칸만 비면 알림을 붙이고, 둘 다 비면 던진다", () => {
    const body = (회답: string, 질의요지 = "가능한지") => JSON.stringify({ CgmExpcService: { 안건명: "발코니 &#8228; 확장", 해석일자: "20240301", 해석기관명: "국토교통부", 질의요지, 회답, 관련법령: "건축법 제2조" } })
    expect(toRecord(body("가능하다"), src, "7")).toMatchObject({ id: "molitCgmExpc-7", tier: "ministry", date: "2024-03-01", answer: "가능하다", laws: "건축법 제2조" })
    const mixed = toRecord(body(""), src, "7")
    expect(mixed.note).toContain("확인필요")
    expect(renderQna(mixed)).toMatch(/원문에 따로 적혀 있지 않다[^]*관련법령: 건축법 제2조/)
    expect(() => toRecord(body("", ""), src, "7")).toThrow("비어 있다")
    expect(() => toRecord("{}", src, "7")).toThrow("본문이 없는")
  })
  it("목록을 끝까지 넘기고, 중간 쪽이 비면 다 받은 것으로 치지 않는다", async () => {
    const page = (n: number, from: number, total: number) =>
      `<CgmExpc><totalCnt>${total}</totalCnt>${Array.from({ length: n }, (_, i) => `<cgmExpc id="${i}"><법령해석일련번호>${from + i}</법령해석일련번호></cgmExpc>`).join("")}</CgmExpc>`
    const client = (second: string) => ({ fetchApi: async ({ extraParams }: { extraParams: Record<string, string> }) => extraParams.page === "1" ? page(100, 1, 130) : second }) as unknown as LawApiClient
    expect((await listAll(client(page(30, 101, 130)), src.target, "건축법")).ids).toHaveLength(130)
    await expect(listAll(client(page(0, 0, 130)), src.target, "건축법")).rejects.toThrow("비어 왔다")
  })
})
