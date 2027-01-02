import { fixedCalls } from "./budget.js"
import { resolveTopic } from "./resolve.js"
import { describe, expect, it } from "vitest"
import type { AdminRuleDoc } from "../admin-rule-doc.js"
import { queryWordsOf } from "../qna/search.js"
import { articlesOf } from "./collect.js"
import { ALL_TOPICS } from "./match.js"
import { annexExcerpt } from "./rule-annex.js"

const docOf = (...annexes: Array<{ title: string; content: string }>) => ({ annexes }) as unknown as AdminRuleDoc
const pick = (doc: AdminRuleDoc, query: string, usual: string[]) => annexExcerpt(doc, { asked: queryWordsOf(query), usual }, 4_000)

const PARKING = docOf({
  title: "사용검사 기준(제15조제1항 관련)",
  content: `사용검사 기준\n\n1. 일반기준 및 방법\n 가. 기계식주차장의 사용검사는 서류 확인 등에 의하여 시행하여야 한다.\n\n2. 용어의 정의\n 가. 작동중접근시정지장치\n  기계식주차장치 출입구로 사람이 접근할 경우 멈추게 하는 장치\n\n3. 세부 사용검사 기준
├───┼──────┼──┤
│가. 출입구    │1) 기계식주차장치 출입구의 크기는 너비 2.4미터 이상, 높이 1.9미터 이상        │          │
│              │으로 할 것. 다만, 자동이송주차장치 출입구의 크기는 너비 3미터 이상            │          │
├───┼──────┼──┤
│나. 통로      │통로의 크기는 너비 50센티미터 이상일 것 ${"그 밖의 말 ".repeat(300)}│`,
})
const DEW = docOf(
  { title: "주요 부위별 결로 방지 성능기준", content: "[별표 1]\n1. 지역을 고려한 결로 방지 성능기준\n│대상부위│TDR값│\n│문짝 │0.30 │0.33 │0.38 │\n2. 제1호의 지역은 다음과 같이 구분한다.\n│중부1 │강원도│-20℃│" },
  { title: "공동주택 결로방지 성능평가 신청서", content: "공동주택 결로 방지 온도차이비율 TDR" },
)

describe("고시 별표에서 물음에 맞는 부분 고르기", () => {
  it("긴 별표에서 물음에 답하는 칸을 싣고 뺀 부분을 센다", () => {
    const hit = pick(PARKING, "기계식 주차장 출입구 크기", ["출입문", "기계식"])!
    expect(hit.text).toContain("너비 2.4미터 이상, 높이 1.9미터 이상")
    expect(hit.text).toContain("너비 3미터 이상")
    expect(hit.omitted).toBeGreaterThan(0)
  })
  it.each(["공동주택 결로 방지 기준", "결로 TDR"])("짧은 기준표는 지역 구분까지 통째로 싣고 서식은 뺀다: %s", query => {
    const hit = pick(DEW, query, ["온도차이비율", "tdr"])!
    expect(hit.titles).toEqual(["주요 부위별 결로 방지 성능기준"])
    expect(hit.text).toMatch(/0\.30[^]*강원도/)
    expect(hit.omitted).toBe(0)
  })
  it("물음과 한 마디만 겹치는 별표는 싣지 않는다", () => {
    expect(pick(DEW, "공동주택 완강기 하향식 피난구", [])).toBeNull()
  })
})

describe("물음에 걸릴 때만 싣는 조문", () => {
  const jo = (id: string, query: string) => articlesOf({ topic: ALL_TOPICS.find(t => t.id === id)!, query }).map(a => a[1])
  it("기계식·안전영향평가 물음에 위임 조문을 더한다", () => {
    expect(jo("parking", "기계식 주차장 출입구 크기")).toContain("제16조의5")
    expect(jo("parking", "부설주차장 대수")).not.toContain("제16조의5")
    expect(jo("permit_approval", "안전영향평가 대상")).toContain("제10조의3")
  })
  it("모두 걸려도 조회 한도를 넘지 않는다", () => {
    for (const t of ALL_TOPICS) {
      const all = (t.articlesWhen ?? []).flatMap(w => w.words).join(" ")
      for (const dated of [false, true]) {
        const base = fixedCalls(t, dated)
        expect(fixedCalls(resolveTopic(t, all, "", dated).topic, dated), t.id).toBeLessThanOrEqual(Math.max(base, 43))
      }
    }
  })
})
