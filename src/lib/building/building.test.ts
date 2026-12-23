import { describe, expect, it } from "vitest"
import { ALL_TOPICS, matchTopics, TOPIC_IDS } from "./match.js"
import { orgMatches, regionLevels } from "./region.js"

describe("쟁점 알아보기", () => {
  it.each([
    ["공동주택 정북일조 사선 기준", "sunlight"],
    ["아파트 동간거리", "sunlight"],
    ["근생 부설주차장 대수 산정", "parking"],
    ["지하 주차장 램프 폭", "parking"],
    ["전기차 충전시설 몇 대", "ev"],
    ["방화구획 완화", "fire_compartment"],
    ["비상용 승강기 승강장 면적", "elevator"],
    ["사업계획승인 후 경미한 변경", "design_change"],
    ["대지 안의 공지 이격거리", "setback"],
    ["공개 공지 면적", "open_space"],
    ["특별피난계단 부속실", "egress_stairs"],
    ["BF인증 대상", "accessibility"],
    ["용도지역이 둘 이상 걸치는 대지 건폐율", "zone_split"],
  ])("%s → %s", (query, id) => {
    expect(matchTopics(query)[0]?.id).toBe(id)
  })
  it("건축과 무관한 질문은 고르지 않는다", () => expect(matchTopics("상속세 신고 기한")).toEqual([]))
  it("식별자가 겹치지 않고 조문이 비지 않는다", () => {
    expect(new Set(TOPIC_IDS).size).toBe(TOPIC_IDS.length)
    for (const t of ALL_TOPICS) {
      expect(t.articles.length, t.id).toBeGreaterThan(0)
      for (const [, jo] of t.articles) expect(jo).toMatch(/^제\d+조(?:의\d+)?$/)
      if (t.ordinances) for (const o of t.ordinances) if (o.annex) expect(() => new RegExp(o.annex!)).not.toThrow()
    }
  })
})

describe("대지 위치 → 지자체", () => {
  it.each([
    ["경기도 김포시 풍무동 123", [["경기도", "김포시"]]],
    ["서울시 강남구", [["서울특별시", "강남구"], ["서울특별시"]]],
    ["경기도 성남시 분당구", [["경기도", "성남시"]]],
    ["대구 군위군", [["대구광역시", "군위군"], ["대구광역시"]]],
    ["제주시", [["제주시"]]],
    ["제주도 제주시", [["제주특별자치도"]]],
    ["풍무동", []],
  ])("%s", (region, levels) => expect(regionLevels(region)).toEqual(levels))

  it("경기도 광주시와 광주광역시를 섞지 않는다", () => {
    expect(orgMatches("경기도 광주시", ["경기도", "광주시"])).toBe(true)
    expect(orgMatches("광주광역시", ["경기도", "광주시"])).toBe(false)
  })
  it("시·도 단계에 자치구·교육청 조례가 걸리지 않는다", () => {
    expect(orgMatches("서울특별시", ["서울특별시"])).toBe(true)
    expect(orgMatches("서울특별시 강남구", ["서울특별시"])).toBe(false)
    expect(orgMatches("서울특별시교육청", ["서울특별시"])).toBe(false)
  })
})
