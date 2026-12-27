import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LawApiClient } from "../api-client.js"
import { caseLegs, dropRepeated } from "../building/case-leg.js"
import { ALL_TOPICS } from "../building/match.js"
import { qnaFocus } from "../building/qna-focus.js"
import { searchBuildingQna } from "../../tools/building-qna.js"
import { listCases, toCaseRecord } from "./case-harvest.js"
import { collectNew } from "./collect-new.js"
import { overturnedNotes } from "./overturned.js"
import { renderCase } from "./render.js"
import { readStatus, refreshIfDue } from "./refresh.js"
import { dbPath, loadCases, newPath, parseNew, skipPath, toDoc } from "./store.js"
import type { QnaRecord } from "./types.js"

const topic = (id: string) => ALL_TOPICS.find(t => t.id === id)!
const rec = (over: Partial<QnaRecord>): QnaRecord => ({ id: "molitCgmExpc-1", source: "s", tier: "ministry", agency: "국토교통부", docNo: "", date: "2020-01-02", title: "", question: "", answer: "답", ...over })
const ruling = (over: Partial<QnaRecord>) => rec({ id: "prec-1", tier: "court", agency: "대법원", docNo: "2018두1", ...over })

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cases-"))
  vi.stubEnv("BUILDING_QNA_DB", join(dir, "building-qna.jsonl.gz"))
  vi.stubEnv("BUILDING_CASE_DB", join(dir, "building-cases.jsonl.gz"))
})
afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }) })
const install = (records: QnaRecord[]) => writeFile(join(dir, "building-cases.jsonl.gz"), gzipSync(records.map(r => JSON.stringify(r)).join("\n")))

// 2026-12-26 부설주차장 쟁점에 실제로 섞여 나온 것들이다
describe("쟁점과 먼 회신 거르기", () => {
  const focus = (r: Partial<QnaRecord>, query?: string) => qnaFocus(topic("parking"), query)(toDoc(rec(r)))
  it("소방 회신은 부설주차장이 제목에 있어도 뺀다. 물음이 소방이면 싣는다", () => {
    const fire = { id: "nfaCgmExpc-2656997", title: "지하층의 부설주차장의 용도를 자동차 관련 시설로 보아 자동화재탐지설비 제외 가능한지?" }
    expect(focus(fire)).toBe(0)
    expect(focus(fire, "주차장 스프링클러")).toBe(2)
  })
  it("질의에 한 번 스친 것과 약국·농지 물음을 뺀다", () => {
    expect(focus({ title: "건축물의 사용승인 등 관련", question: "차단기로 부설주차장 출입에 제한이 따르는 경우 사용승인을 내줄 수 있는지" })).toBe(0)
    expect(focus({ title: "주차장을 임대한 경우 약국개설 장소 제한", question: "부설주차장" })).toBe(0)
    expect(focus({ title: "인근설치 부설주차장의 자동차관련시설 여부" })).toBe(2)
    expect(focus({ title: "용도변경 때 추가 확보", question: "주차대수를 다시 셈하는지, 주차장을 더 두는지" })).toBe(1)
  })
})

describe("뒤에 바뀐 판례", () => {
  it("전원합의체가 바꾼 판결에 어느 판결이 바꿨는지 붙인다", () => {
    const text = renderCase(ruling({ docNo: "94누9962", date: "1995-03-14", title: "담장설치신고서반려처분취소" }))
    expect(text).toContain("대법원 2010. 11. 18. 선고 2008두167 전원합의체 판결이 94누9962 판결의 견해를")
    expect(renderCase(ruling({ docNo: "2008두167", date: "2010-11-18" }))).not.toContain("뒤에 바뀐")
    expect(overturnedNotes("[1] 건축법위반\n 사건번호: 90도1219")).toHaveLength(1)
  })
})

describe("판례 모으기", () => {
  const list = (items: Array<[string, string, string]>, total = items.length) =>
    `<PrecSearch><totalCnt>${total}</totalCnt>${items.map(([id, name, no]) => `<prec id="1"><판례일련번호>${id}</판례일련번호><사건명>${name}</사건명><사건번호>${no}</사건번호></prec>`).join("")}</PrecSearch>`
  it("세금·형사 사건을 빼고, 본문 낱말로 찾은 것은 사건명까지 본다", async () => {
    const api = { fetchApi: async () => list([["1", "건축허가신청반려처분취소", "2018두1"], ["2", "취득세부과처분취소", "2018두2"], ["3", "손해배상(기)", "2018다3"], ["4", "건축허가", "서울고등법원-2019-누-3"]]) } as unknown as LawApiClient
    expect((await listCases(api, { law: "건축법" })).ids).toEqual(["1", "3"])
    expect((await listCases(api, { word: "일조권" })).ids).toEqual(["1"])
  })
  it("판시사항·요지를 그대로 옮기고, 없으면 이유의 앞부분이라고 알린다", () => {
    const json = (over: object) => JSON.stringify({ PrecService: { 사건명: "건축허가취소", 사건번호: "2018두1", 법원명: "대법원", 선고일자: "20190307", ...over } })
    expect(toCaseRecord(json({ 판시사항: "[1] 일조<br/>기준", 판결요지: "요지", 참조조문: "건축법 제61조" }), "9")).toMatchObject({ id: "prec-9", date: "2019-03-07", question: "[1] 일조 기준", answer: "요지", laws: "건축법 제61조" })
    const bare = toCaseRecord(json({ 판례내용: "【주문】 기각 【이 유】 상고이유를 본다" }), "9")
    expect(bare.answer).toBe("【이 유】 상고이유를 본다")
    expect(bare.note).toContain("전문을 열어")
    expect(() => toCaseRecord(json({}), "9")).toThrow("비어 있다")
    expect(() => toCaseRecord("{}", "9")).toThrow("본문이 없는")
  })
  it("없는 것만 받아 덧붙이고, 다시 돌리면 받지 않는다", async () => {
    await install([ruling({ id: "prec-1" })])
    const opened: string[] = []
    const api = { fetchApi: async (p: { endpoint: string; extraParams: Record<string, string> }) => {
      if (p.endpoint === "lawSearch.do") return p.extraParams.JO === "건축법" ? list([["1", "건축허가취소", "2018두1"], ["2", "건축신고수리", "2020두2"]]) : list([])
      opened.push(p.extraParams.ID)
      return JSON.stringify({ PrecService: { 사건명: "건축신고수리", 사건번호: "2020두2", 판시사항: "가" } })
    } } as unknown as LawApiClient
    expect(await collectNew(api, "case", { pauseMs: 0 })).toMatchObject({ listed: 2, added: 1, failures: [] })
    expect((await loadCases())!.docs.map(d => d.rec.id)).toEqual(["prec-1", "prec-2"])
    expect(await collectNew(api, "case", { pauseMs: 0 })).toMatchObject({ added: 0 })
    expect(opened).toEqual(["2"])
  })
  it("싣지 않기로 적어 둔 것은 다시 받지 않는다", async () => {
    await install([ruling({ id: "prec-1" })])
    await writeFile(skipPath(dbPath("case").path), "prec-2\nprec-3\n")
    const api = { fetchApi: async (p: { endpoint: string; extraParams: Record<string, string> }) => {
      if (p.endpoint !== "lawSearch.do") throw new Error("받으면 안 된다")
      return p.extraParams.JO === "건축법" ? list([["2", "건축신고수리", "2020두2"]]) : list([])
    } } as unknown as LawApiClient
    expect(await collectNew(api, "case", { pauseMs: 0 })).toMatchObject({ listed: 1, added: 0, failures: [] })
  })
  it("본 글의 목록이 있으면 회신은 목록 전체와 견주고, 건축과 무관한 글은 적어 두어 다시 받지 않는다", async () => {
    await writeFile(join(dir, "building-qna.jsonl.gz"), gzipSync(JSON.stringify(rec({ id: "expc-1", tier: "moleg" }))))
    await writeFile(skipPath(dbPath("qna").path), "expc-2")
    const queries = new Set<string>()
    const opened: string[] = []
    const text: Record<string, string> = { 3: "방화지구 안 창문의 설치기준", 4: "공무원 연금의 지급 정지" }
    const api = { fetchApi: async (p: { endpoint: string; target: string; extraParams: Record<string, string> }) => {
      if (p.endpoint === "lawSearch.do") {
        queries.add(p.extraParams.query)
        const ids = p.target === "expc" ? [1, 2, 3, 4] : []
        return `<Expc><totalCnt>${ids.length}</totalCnt>${ids.map(i => `<expc id="1"><법령해석례일련번호>${i}</법령해석례일련번호></expc>`).join("")}</Expc>`
      }
      opened.push(p.extraParams.ID)
      return JSON.stringify({ ExpcService: { 안건명: text[p.extraParams.ID], 질의요지: "가", 회답: "나" } })
    } } as unknown as LawApiClient
    expect(await collectNew(api, "qna", { pauseMs: 0 })).toMatchObject({ added: 1, failures: [] })
    expect([...queries]).toEqual(["*"])
    expect((await readFile(skipPath(dbPath("qna").path), "utf8")).split(/\s+/)).toEqual(["expc-2", "expc-4"])
    expect(await collectNew(api, "qna", { pauseMs: 0 })).toMatchObject({ added: 0 })
    expect(opened).toEqual(["3", "4"])
  })
  it("연달아 실패하면 멈추고, 끊긴 마지막 줄은 버린다", async () => {
    const api = { fetchApi: async () => { throw new Error("막힘") } } as unknown as LawApiClient
    await expect(collectNew(api, "case", { pauseMs: 0 })).rejects.toThrow("연달아")
    expect(parseNew(Buffer.from(`${JSON.stringify(ruling({}))}\n{"id":"prec-2","ti`))).toHaveLength(1)
  })
})

describe("정기 갱신", () => {
  const empty = { fetchApi: async () => "<PrecSearch><totalCnt>0</totalCnt></PrecSearch>" } as unknown as LawApiClient
  it("설정 파일이 있을 때만 돌고, 정한 날이 지나기 전에는 다시 돌지 않는다", async () => {
    expect(await refreshIfDue(empty, Date.now(), 0)).toBe(false)
    await writeFile(join(dir, "refresh.json"), '{"days":7}')
    expect(await refreshIfDue(empty, Date.now(), 0)).toBe(true)
    expect((await readStatus()).result).toContain("판례 새로 0건")
    expect(await refreshIfDue(empty, Date.now() + 6 * 86_400_000, 0)).toBe(false)
    expect(await refreshIfDue(empty, Date.now() + 8 * 86_400_000, 0)).toBe(true)
  })
  it("다른 서버가 갱신 중이면 돌지 않고, 실패하면 까닭을 남기고 하루 뒤에 다시 한다", async () => {
    await writeFile(join(dir, "refresh.json"), '{"days":7}')
    await writeFile(join(dir, "refresh.lock"), "1")
    expect(await refreshIfDue(empty, Date.now(), 0)).toBe(false)
    await rm(join(dir, "refresh.lock"))
    const broken = { fetchApi: async () => { throw new Error("https://www.law.go.kr/DRF/lawSearch.do?OC=secret1 실패") } } as unknown as LawApiClient
    expect(await refreshIfDue(broken, Date.now(), 0)).toBe(true)
    const status = await readFile(join(dir, "refresh-status.json"), "utf8")
    expect(status).toContain("중단")
    expect(status).not.toContain("secret1")
    expect(await refreshIfDue(empty, Date.now(), 0)).toBe(false)
    expect(await refreshIfDue(empty, Date.now() + 25 * 3_600_000, 0)).toBe(true)
  })
})

describe("법규검토의 모아 둔 판례 갈래", () => {
  it("쟁점을 다룬 판례만 사건번호·선고일과 함께 싣고, 실시간으로 연 것과 겹치면 뺀다", async () => {
    await install([
      ruling({ id: "prec-1", title: "건축허가취소", question: "일조 등의 확보를 위한 높이제한의 기준", answer: "정북방향" }),
      ruling({ id: "prec-2", title: "손해배상(기)", question: "하자보수보증금의 범위", answer: "일조라는 말이 한 번" }),
    ])
    const legs = await caseLegs(topic("sunlight"), "일조 높이제한")[0].work()
    expect(legs[0].text).toContain("대법원 2018두1 / 선고일: 2020.01.02")
    expect(legs[0].text).not.toContain("prec-2")
    const live = { title: "법원 판례 — 검색어 '일조'", status: "read" as const, text: "[1] 건축허가취소\n  판시사항: 가" }
    expect(dropRepeated([live, ...legs])).toEqual([live])
    expect(dropRepeated(legs)).toEqual(legs)
  })
  it("데이터베이스가 없으면 조회 실패로, 도구에서는 kind 로 찾는다", async () => {
    expect((await caseLegs(topic("sunlight"), "일조")[0].work())[0].status).toBe("failed")
    await install([ruling({ title: "건축허가취소", question: "일조 높이제한" })])
    const r = await searchBuildingQna({} as LawApiClient, { query: "일조", kind: "case", limit: 5 })
    expect(r.content[0].text).toContain("판례 검색: '일조'")
    expect(newPath("/a/building-cases.jsonl.gz")).toBe("/a/building-cases.new.jsonl")
  })
})
