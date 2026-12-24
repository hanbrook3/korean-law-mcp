import { describe, expect, it } from "vitest"
import type { AdminRuleDoc } from "../admin-rule-doc.js"
import type { LawApiClient } from "../api-client.js"
import { adminRuleLegs, pickCatalog } from "./admin-rules.js"
import { markCut, type ReviewContext } from "./leg.js"
import { ALL_TOPICS } from "./match.js"
import { isNoticeOnly } from "./rule-excerpt.js"
import { RULE_CATALOG } from "./rule-catalog.js"

const topicOf = (id: string) => ALL_TOPICS.find(t => t.id === id)!
const names = (id: string, q: string, max = 3) => pickCatalog(topicOf(id), q, max).map(r => r.name)

let serial = 9_000
const row = (name: string, org = "소방청") =>
  `<admrul id="1"><행정규칙일련번호>${++serial}</행정규칙일련번호><행정규칙ID>1</행정규칙ID><행정규칙명>${name}</행정규칙명><소관부처명>${org}</소관부처명></admrul>`
const doc = (name: string, body: string) => `<AdmRulService><행정규칙명>${name}</행정규칙명><조문형식여부>N</조문형식여부><조문내용><![CDATA[${body}]]></조문내용></AdmRulService>`

function ctxOf(found: Record<string, string[]>, body = ""): ReviewContext {
  const api = {
    searchAdminRule: async ({ query }: { query: string }) => `<AdmRulSearch>${(found[query] ?? []).join("")}</AdmRulSearch>`,
    getAdminRule: async () => doc("피난기구의 화재안전기술기준(NFTC 301)", body),
  } as unknown as LawApiClient
  return { api, reads: { left: 0 } }
}
const run = async (ctx: ReviewContext, id: string, query: string, plan = { extras: 3, search: true }) =>
  (await Promise.all(adminRuleLegs(ctx, topicOf(id), plan, query).map(s => s.work()))).flat()

describe("물음에 걸리는 고시 고르기", () => {
  it("모든 목록은 있는 쟁점에 붙어 있다", () => {
    expect(Object.keys(RULE_CATALOG).filter(id => !topicOf(id))).toEqual([])
  })
  it("물음의 말로 설비 기준을 고르고, 더 긴 말에 걸린 것을 앞에 둔다", () => {
    expect(names("fire_facility", "아파트 완강기 설치 개수")[0]).toBe("피난기구의 화재안전기술기준")
    expect(names("fire_facility", "간이스프링클러 대상")[0]).toBe("간이스프링클러설비의 화재안전기술기준")
    expect(names("use_change", "생활숙박시설을 오피스텔로 용도변경")).toHaveLength(2)
    expect(names("parking", "부설주차장 대수")).toEqual([])
  })
})

describe("고시 갈래", () => {
  const NAME = "피난기구의 화재안전기술기준"
  const found = { [NAME]: [row(`${NAME}(NFTC 301)`)] }
  const NFTC = [
    "1. 일반사항", "1.1 적용범위", "1.1.1 이 기준은 피난기구와 완강기의 설치 및 관리에 대해 적용한다.", "1.8 용어의 정의", "1.8.1.1 \"완강기\"란 내려올 수 있는 기구를 말한다.",
    "2. 기술기준", "2.1 적응성 및 설치개수 등", "2.1.2 피난기구는 다음의 기준에 따른 개수 이상을 설치해야 한다.", "2.1.2.1 층마다 설치하되, 계단실형 아파트에 있어서는 각 세대마다 1개 이상 설치할 것",
    `2.1.3.5 완강기는 ${"로프 길이를 맞출 것 ".repeat(120)}`, `2.2 설치제외 ${"무관한 문장이다 ".repeat(900)}`,
  ].join("\n\n")
  it("총칙보다 물음에 맞는 기준 조항을 싣고, 뺀 조항이 있으면 일부라고 밝힌다", async () => {
    const legs = await run(ctxOf(found, NFTC), "fire_facility", "아파트 완강기 설치 개수")
    const hit = legs.find(l => l.title.includes("NFTC 301"))!
    expect(hit.text).toContain("각 세대마다 1개 이상")
    expect(hit.text).toMatch(/✂️[^]*2\.2 설치제외/)
    expect(markCut(hit).status).toBe("partial")
  })
  it("열었으나 말이 없으면 조회 실패나 원문 확보로 적지 않는다", async () => {
    found[NAME] = [row(`${NAME}(NFTC 301)`)] // 문서 캐시를 피하려고 일련번호를 바꾼다
    const legs = await run(ctxOf(found, "1.1 적용범위"), "fire_facility", "완강기")
    expect(legs.find(l => l.title.includes("NFTC 301"))).toMatchObject({ status: "check", text: expect.stringContaining("든 조항이 없다") })
  })
  it("첨부파일을 보라는 안내문뿐이면 원문 확보로 적지 않는다", () => {
    const base = { hasContent: true, articlesText: "건축구조기준은 첨부파일을 참조한다", annexes: null, attachments: [{ name: "기준.pdf", link: "" }] }
    expect(isNoticeOnly(base as unknown as AdminRuleDoc)).toBe(true)
    expect(isNoticeOnly({ ...base, attachments: [] } as unknown as AdminRuleDoc)).toBe(false)
  })
  it("열지 않은 고시와 새로 찾은 고시를 알리고, 설계와 무관한 것은 뺀다", async () => {
    const legs = await run(ctxOf({ 주차: [row("기계식주차장치의 안전기준 및 검사기준 등에 관한 규정", "국토교통부"), row("새 주차 설계기준", "국토교통부"), row("국립국악원 주차장 관리규정", "국립국악원")] }), "parking", "부설주차장 대수")
    const others = legs.at(-1)!
    expect(others.status).toBe("check")
    expect(others.text).toMatch(/열지 않은 것: 기계식주차장치/)
    expect(others.text).toContain("새 주차 설계기준")
    expect(others.text).not.toContain("국악원")
  })
  it("목록도 검색 결과도 없으면 0건으로 적는다", async () => {
    expect((await run(ctxOf({}), "temporary", "가설건축물 존치기간")).at(-1)!.status).toBe("empty")
  })
})
