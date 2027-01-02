/** 물음에 맞는 자료를 먼저 싣는지 본다. 2026-12-27 "다세대주택 1층 필로티 층수 산정"에서 찾은 결점들 */
import { describe, expect, it } from "vitest"
import { toDoc } from "../qna/store.js"
import type { QnaRecord } from "../qna/types.js"
import { articleExcerpt } from "./article-excerpt.js"
import { focusTopic } from "./facets.js"
import { ALL_TOPICS } from "./match.js"
import { pickArticles } from "./ordinances.js"
import { qnaFocus } from "./qna-focus.js"

const area = ALL_TOPICS.find(t => t.id === "area_calc")!
const QUERY = "다세대주택 1층 필로티 층수 산정"

describe("쟁점 안의 갈래", () => {
  it("층수를 물으면 층수로 찾고 용도별 층수 기준이 있는 별표 1도 연다", () => {
    const t = focusTopic(area, QUERY)
    expect(t.search.slice(0, 2)).toEqual(["층수 산정", "필로티"])
    expect(t.core).toEqual(["층수", "필로티"])
    expect(t.annexes).toContain("건축법 시행령 별표 1")
  })
  it("갈래의 말이 없으면 쟁점 그대로다", () => {
    expect(focusTopic(area, "면적 산정")).toBe(area)
    const parking = ALL_TOPICS.find(t => t.id === "parking")!
    expect(focusTopic(parking, QUERY)).toBe(parking)
  })
  it("면적 산정은 조례에 맡긴 것이 없어 조례를 훑지 않는다", () => expect(area.ordinances).toEqual([]))
})

describe("긴 조문", () => {
  const filler = (n: number) => "가. 층마다 다르게 정한 셈법이다.\n".repeat(n).trim()
  const article = [
    "제119조(면적 등의 산정방법)", "① 건축물의 면적ㆍ높이 및 층수는 다음 각 호와 같다.",
    `1. 대지면적: 수평투영면적으로 한다.\n${filler(60)}`, `2. 건축면적: 외벽의 중심선으로 한다.\n${filler(60)}`,
    `3. 바닥면적: 각 층의 면적으로 한다.\n${filler(30)}\n다. 필로티 부분은 바닥면적에 산입하지 아니한다.\n${filler(30)}`,
    "9. 층수: 지하층은 층수에 산입하지 않는다.\n나. 지하층", "② 지표면에 고저차가 있으면 층수를 산정할 때 가중평균한다.", "③ 심의를 거쳐 뺄 수 있다.\n1. 용도\n2. 구조",
  ].join("\n")

  it("뒤에 있어도 물은 호를 싣고, 뺀 호는 이름을 밝힌다", () => {
    const out = articleExcerpt(article, ["층수", "필로티"], ["산정"], 1_200)!
    expect(out).toContain("9. 층수: 지하층은 층수에 산입하지 않는다.\n나. 지하층")
    expect(out).toContain("① 건축물의 면적")
    expect(out).toContain("다. 필로티 부분은")
    expect(out).toContain("② 지표면에 고저차가")
    expect(out).toMatch(/✂️ 원문 .*싣지 않은 것: .*①제1호 대지면적/)
    expect(out.indexOf("3. 바닥면적")).toBeLessThan(out.indexOf("9. 층수"))
    expect(out.length).toBeLessThan(1_600)
  })
  it("자리가 남으면 다 싣고 뺐다고 적지 않는다", () => {
    expect(articleExcerpt(article, ["층수"], [], 50_000)).toBe(article)
  })
  it("물음의 말이 없거나 호로 나뉘지 않으면 앞에서부터 자르게 맡긴다", () => {
    expect(articleExcerpt(article, [], ["승강기"], 1_200)).toBeNull()
    expect(articleExcerpt("제1조(목적)\n이 법은 층수를 정한다.", ["층수"], [], 10)).toBeNull()
  })
})

describe("모아 둔 판례", () => {
  const rec = (over: Partial<QnaRecord>): QnaRecord => ({ id: "prec-1", source: "", tier: "court", agency: "대법원", docNo: "", date: "", title: "건축법위반", question: "", answer: "", ...over })
  const score = (over: Partial<QnaRecord>, query = QUERY, keyword?: string) =>
    qnaFocus(focusTopic(area, query, keyword), query, keyword)(toDoc(rec(over)))

  it("다룬 쟁점이 가려진 것은 그 쟁점에만 싣는다", () => {
    const question = "지하층을 층수에 산입하는지 여부"
    expect(score({ question, topics: ["area_calc"] })).toBe(2)
    expect(score({ question, topics: [] })).toBe(0)
    expect(score({ question })).toBe(2)
  })
  it("층수가 스치기만 한 판례는 싣지 않는다", () => {
    expect(score({ question: "그보다 층수가 많고 높이가 높은 교회건물을 축조하는 행위가 증축인지", topics: ["area_calc"] })).toBe(0)
  })
  it("검색어를 직접 주면 가려 둔 쟁점에 막히지 않는다", () => {
    expect(score({ question: "옥탑방의 의미", topics: [] }, "", "옥탑방")).toBe(2)
  })
})

it("건축 조례 본문에서 찾을 때 예치금·대행 조문은 싣지 않는다", () => {
  const all = [
    { title: "건축공사현장 안전관리예치금", text: "연면적 1천제곱미터 이상" }, { title: "현장조사ㆍ검사 및 확인업무의 대행", text: "연면적 2천제곱미터" },
    { title: "이행강제금의 산정", text: "감리" }, { title: "공사감리의 세부기준", text: "연면적의 합계" },
  ]
  expect(pickArticles(all, { kind: "건축" }, ["연면적"]).articles.map(a => a.title)).toEqual(["공사감리의 세부기준"])
  expect(pickArticles(all, { kind: "건축" }, ["이행강제금"]).articles.map(a => a.title)).toEqual(["이행강제금의 산정"])
})
