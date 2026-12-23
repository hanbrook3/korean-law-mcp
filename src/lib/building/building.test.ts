import { describe, expect, it } from "vitest"
import { ALL_TOPICS, matchTopics, TOPIC_IDS } from "./match.js"
import { ambiguousRegion, orgMatches, regionLevels } from "./region.js"
import { pickRelevant, splitItems } from "./relevance.js"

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

describe("시·도를 빼면 갈리는 이름", () => {
  it("광주시는 되묻고, 시·도가 있으면 묻지 않는다", () => {
    expect(ambiguousRegion(regionLevels("광주시"))).toContain("광주광역시")
    expect(ambiguousRegion(regionLevels("경기도 광주시"))).toBeUndefined()
    expect(ambiguousRegion(regionLevels("광주광역시 북구"))).toBeUndefined()
    expect(ambiguousRegion(regionLevels("김포시"))).toBeUndefined()
  })
})

// 2026-12-23 법제처 검색 결과에서 옮긴 제목이다
describe("제목으로 관련성 가리기", () => {
  const topic = (id: string) => ALL_TOPICS.find(t => t.id === id)!
  const item = (id: number, title: string, no = "2020두1") => `[${id}] ${title}\n  사건번호: ${no}`

  it("목록을 항목으로 나누고 링크·안내 줄을 뺀다", () => {
    const { total, items } = splitItems("판례 검색 결과 (총 1,234건, 1페이지):\n\n[1] 건축허가무효확인\n  사건번호: 2025두33592\n  링크: /DRF/x\n\n[2] 살인\n  사건번호: 2015도6809\n\n💡 다음: 본문")
    expect(total).toBe(1234)
    expect(items).toEqual(["[1] 건축허가무효확인\n  사건번호: 2025두33592", "[2] 살인\n  사건번호: 2015도6809"])
  })
  it("세금·부담금·형사 사건과 내용을 알 수 없는 사건명을 뺀다", () => {
    const kept = pickRelevant([
      item(1, "재산세등부과처분취소"), item(2, "살인"), item(3, "손해배상(기)"), item(4, "개발제한구역보전부담금부과처분취소"),
      item(5, "업무시설 용도로 건축허가를 받아 주택으로 공급한 경우", "서울고등법원-2019-누-30562"),
      item(6, "건축허가신청반려처분취소"), item(7, "부설주차장설치기준에따른조치이행청구"),
    ], topic("parking"), "case")
    expect(kept.map(k => k.match(/\d+/)![0])).toEqual(["7", "6"])
  })
  it("해석례는 쟁점의 법령을 물은 것만 남긴다", () => {
    const kept = pickRelevant([
      item(1, "경기도 김포시 -조경식재공사업자가 나무병원의 등록을 하지 않고 방제사업을 할 수 있는지 여부(「산림보호법」 제21조의9제1항 관련)"),
      item(2, "서울특별시 - 조경의무면적 위반 시 이행강제금의 산정 기준(「건축법 시행령」 별표 15 제3호 관련)"),
    ], topic("landscape"), "interpretation")
    expect(kept).toHaveLength(1)
    expect(kept[0]).toContain("건축법 시행령")
  })
  it("띄어쓰기를 지워 생긴 말과 사고·자격시험 사건에 걸리지 않는다", () => {
    expect(pickRelevant([
      item(1, "외벽으로부터 돌출된 캐노피가 설치되어 있는 경우(「건축법」 제58조 관련)"), item(2, "가설건축물 축조신고 의제(「건축법」 제20조 관련)"),
    ], topic("temporary"), "interpretation")[0]).toContain("축조신고")
    expect(pickRelevant([
      item(1, "건축물관리법위반·업무상과실치사·업무상과실치상·산업안전보건법위반"), item(2, "2020년도 문화재수리기능자(조경공) 자격시험 불합격처분 무효확인청구"),
      item(3, "종교단체로부터 200m 초과 시 감면대상 부설주차장 해당 여부"),
    ], topic("landscape"), "case")).toEqual([])
  })
  it("사용자가 준 검색어도 제목 대조에 쓴다", () => {
    expect(pickRelevant([item(1, "선룸 설치 가능 여부")], topic("area_calc"), "ministry", "선룸")).toHaveLength(1)
  })
})
