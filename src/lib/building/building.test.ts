import { GUIDES, guideSources } from "./guides.js"
import { describe, expect, it } from "vitest"
import { ALL_TOPICS, matchTopics, TOPIC_IDS } from "./match.js"
import { ambiguousRegion, orgMatches, regionLevels, regionPlan, provinceOnly } from "./region.js"
import { fixedCalls, readBudget, ruleCalls, rulePlan } from "./budget.js"
import { ANNEX_REF_RE } from "./annexes.js"
import { tablesToText } from "./annex-table.js"
import { kindMatches } from "./ordinance-kinds.js"
import { bundleTitles, splitBundle } from "./ordinance-annex.js"
import { citedAnnexes, pickArticles } from "./ordinances.js"
import { focusExcerpt, tidy, useWords } from "./words.js"
import { nameKey } from "../law-search.js"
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
    ["BF인증 대상", "bf_certification"],
    ["장애인 화장실 유효폭", "accessibility"],
    ["장애인전용주차구역 대수", "accessible_parking"],
    ["주거약자용 주택 의무건설 비율", "accessible_housing"],
    ["교통약자 이동편의시설", "mobility"],
    ["장애인복지시설 설치기준", "welfare_facility"],
    ["교통영향평가 대상인지", "traffic_impact"],
    ["소규모 환경영향평가 면적", "environment_impact"],
    ["재해영향평가 협의 대상", "disaster_impact"],
    ["지하 굴착깊이 12m 지하안전평가", "underground_safety"],
    ["매장문화재 지표조사", "heritage_impact"],
    ["경관심의 대상 건축물", "landscape_review"],
    ["교육환경평가 대상", "education_env"],
    ["사업성검토용 영향평가 심의대상 정리", "impact_overview"],
    ["건축물 안전영향평가", "permit_approval"],
    ["건축협정 건폐율 완화", "special_district"],
    ["조경 면적", "landscape"],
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
      for (const a of t.annexes ?? []) expect(a).toMatch(ANNEX_REF_RE)
      for (const r of t.related ?? []) expect(TOPIC_IDS).toContain(r)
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
    ["제주시", [["제주특별자치도"]]],
    ["서귀포시 서귀동", [["제주특별자치도"]]],
    ["서울특별시, 강남구", [["서울특별시", "강남구"], ["서울특별시"]]],
    ["서울/강남구", [["서울특별시", "강남구"], ["서울특별시"]]],
    ["서울특별시강남구 역삼동", [["서울특별시", "강남구"], ["서울특별시"]]],
    ["서울시강남구", [["서울특별시", "강남구"], ["서울특별시"]]],
    ["경기도김포시", [["경기도", "김포시"]]],
    ["부산시부산진구", [["부산광역시", "부산진구"], ["부산광역시"]]],
    ["부산진구", [["부산진구"]]],
    ["제주도 제주시", [["제주특별자치도"]]],
    ["풍무동", []],
  ])("%s", (region, levels) => expect(regionLevels(region)).toEqual(levels))

  it("시·도만 알아봤으면 못 알아본 말을 알린다", () => {
    expect(provinceOnly("서울 강남")).toEqual({ province: "서울특별시", unread: ["강남"] })
    expect(provinceOnly("경기 성남 분당")).toEqual({ province: "경기도", unread: ["성남", "분당"] })
    expect(provinceOnly("서울특별시 역삼동 737")).toEqual({ province: "서울특별시", unread: ["역삼동"] })
    expect(provinceOnly("경기도")).toEqual({ province: "경기도", unread: [] })
    for (const ok of ["서울특별시 강남구 역삼동", "강남구", "세종특별자치시 나성동", "제주시 이도이동", ""]) expect(provinceOnly(ok)).toBeUndefined()
  })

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
  it("제목이 같으면 이 쟁점의 대표 해석례를 남긴다", () => {
    const t = "부설주차장 설치기준의 강화 또는 완화 기준(「주차장법 시행령」 제6조 관련)"
    const kept = pickRelevant([item(337035, t, "23-0695"), item(337019, t, "23-0484")], topic("parking"), "interpretation")
    expect(kept).toHaveLength(1)
    expect(kept[0]).toContain("23-0484")
  })
  it("사용자가 준 검색어도 제목 대조에 쓴다", () => {
    expect(pickRelevant([item(1, "선룸 설치 가능 여부")], topic("area_calc"), "ministry", "선룸")).toHaveLength(1)
  })
})

describe("한 번에 조회하는 양", () => {
  it.each(ALL_TOPICS.map(t => [t.id, t] as const))("%s: 본문 열기까지 합쳐 한도 48 안", (_, t) => {
    for (const [dated, cap] of [[false, 46], [true, 48]] as const) {
      const plan = rulePlan(t, dated, max => max)
      expect(fixedCalls(t, dated) + ruleCalls(plan) + readBudget(t, dated, plan)).toBeLessThanOrEqual(cap)
    }
  })
})

describe("2026. 7. 1. 광주·전남 통합", () => {
  it("현행은 통합 이름으로, 통합 전 기준일은 옛 이름으로 찾는다", () => {
    expect(regionPlan("전남 강진군")).toEqual({ levels: [["전남광주통합특별시", "강진군"]], legacy: ["전라남도"] })
    expect(regionPlan("광주시 광산구")).toEqual({ levels: [["전남광주통합특별시", "광산구"], ["전남광주통합특별시"]], legacy: ["광주광역시"] })
    expect(regionPlan("광주광역시", "20250601")).toEqual({ levels: [["광주광역시"]], legacy: [] })
    expect(regionPlan("경기도 광주시").legacy).toEqual([])
  })
  it("이름이 바뀌어도 같은 지자체로 알아본다", () => {
    expect(orgMatches("전남광주통합특별시 광산구", ["광주광역시", "광산구"])).toBe(true)
    expect(orgMatches("(구)광주광역시", ["광주광역시"])).toBe(true)
    expect(orgMatches("전남광주통합특별시 광산구", ["전남광주통합특별시"])).toBe(false)
  })
})

// 2026-12-23 법제처 자치법규 이름에서 옮겼다
describe("조례 이름 가리기", () => {
  it.each([
    ["편의시설", "김포시 장애인 등의 편의시설 설치 사전점검에 관한 조례", true],
    ["편의시설", "경기도 청각장애인 편의시설 설치 조례", false],
    ["편의시설", "김포시 교통약자 이동편의시설의 사전ㆍ사후 점검에 관한 조례", false],
    ["이동편의", "김포시 교통약자 이동편의시설의 사전ㆍ사후 점검에 관한 조례", true],
    ["BF인증", "경기도 장애물 없는 생활환경 인증에 관한 조례", true],
    ["장애인주차", "김포시 장애인전용주차구역 관리에 관한 조례", true],
    ["건축", "김포시 녹색건축 조례", false],
    ["유니버설디자인", "김포시 공공디자인 조례", true],
    ["편의시설", "경기도 장애인 편의시설 설치 도민촉진단 지원 조례", false],
    ["주택", "서울특별시 주택 조례", true],
    ["경관", "김포시 경관 조례", true],
    ["경관", "서울특별시동작구 경관(도시디자인)조례", true],
    ["경관", "김포시 자연경관 보전을 위한 조례", false],
    ["경관", "서울특별시 성동구 건축물 옥상 공공성 강화를 위한 경관 지원 조례", false],
    ["교통영향평가", "경기도 교통영향평가 대상사업 및 범위에 관한 조례", true],
    ["환경영향평가", "경기도 환경영향평가 조례", true],
  ] as const)("%s: %s", (kind, name, ok) => expect(kindMatches(kind, nameKey(name))).toBe(ok))
})

describe("긴 별표에서 먼저 실을 부분", () => {
  it("띄어 쓴 법령 이름으로도 부분을 고른다", () => {
    const part = (n: number, head: string) => `${n}. ${head}\n${"기준 ".repeat(200)}`
    const text = ["머리", part(1, "「국토의 계획 및 이용에 관한 법률」 적용지역"), part(2, "「산지관리법」 적용지역"), part(3, "「수도법」 공동주택")].join("\n")
    const { text: shown, omitted } = focusExcerpt(text, [], ["국토의 계획 및 이용에 관한 법률"], 900)
    expect(shown).toContain("1. 「국토의")
    expect(omitted.join()).toContain("산지관리법")
  })
})

describe("조례 조문 고르기", () => {
  const all = [
    { title: "목적", text: "승강기 등을 정한다" }, { title: "건축위원회의 구성", text: "위원회" },
    { title: "건축물의 설비", text: "승강기는 다음과 같이 설치한다" }, { title: "승강기의 완화", text: "완화한다" },
  ]
  it("제목이 없으면 본문에서 찾고, 제목에 든 것을 앞에 둔다", () => {
    expect(pickArticles(all, { kind: "건축" }, ["승강기"])).toEqual({ how: "body", articles: [all[3], all[2]] })
    expect(pickArticles(all, { kind: "건축" }, ["지하층"]).articles).toEqual([])
  })
  it("전용 조례는 절차 조문을 빼고 설계 기준 조문을 앞세운다", () => {
    expect(pickArticles(all, { kind: "편의시설" }, []).articles).toEqual([all[3], all[2]])
  })
})

describe("별표의 표 풀기", () => {
  it("의무·권장 표는 대상마다 시설 이름을 붙인다", () => {
    const heads = ["주출입구 접근로", "장애인전용주차구역", "승강기", "대변기", "욕실", "점자블록"]
    const html = `앞글<table><tr><td rowspan="2">대상시설</td><td colspan="3">매개시설</td><td colspan="3">위생시설</td></tr><tr>${heads.map(h => `<td>${h}</td>`).join("")}</tr>
      <tr><td>아파트</td><td>의무</td><td>의무</td><td>의무</td><td>권장</td><td>권장</td><td></td></tr></table>뒷글`
    const text = tablesToText(html)
    expect(text).toContain("아파트 → 의무: 매개시설 주출입구 접근로, 매개시설 장애인전용주차구역, 매개시설 승강기 / 권장: 위생시설 대변기, 위생시설 욕실")
    expect(text).not.toMatch(/<t/)
    expect(text).toMatch(/^앞글[\s\S]*뒷글$/)
  })
  it("합쳐진 짧은 칸은 걸친 줄마다 다시 적는다", () => {
    expect(tablesToText('<table><tr><td rowspan="2">근생</td><td>1종</td></tr><tr><td>2종</td></tr></table>')).toContain("근생 | 1종\n근생 | 2종")
  })
  it("한 표에 이어 붙은 여러 표는 각자의 머리글을 쓰고, 한 글자씩 끊은 말을 붙인다", () => {
    const row = (name: string, marks: string[]) => `<tr><td>${name}</td>${marks.map(m => `<td>${m}</td>`).join("")}</tr>`
    const text = tablesToText(`<table><tr><td colspan="7">3. 공공건물</td></tr>${row("대상", ["접근로", "주차", "문", "복도", "계단", "욕실"])}${row("공연장", ["의무", "의무", "", "", "", "의<br>무"])}
      <tr><td colspan="7">4. 공동주택</td></tr>${row("대상", ["출입구", "승강기", "대변기", "세면대", "침실", "휴<br>게<br>실"])}${row("아파트", ["의무", "", "", "", "", "권장"])}</table>`)
    expect(text).toContain("공연장 → 의무: 접근로, 주차, 욕실")
    expect(text).toContain("아파트 → 의무: 출입구 / 권장: 휴게실")
  })
  it("닫히지 않은 표는 그대로 둔다", () => expect(tablesToText("<table><tr>")).toBe("<table><tr>"))
})

describe("긴 별표에서 고르기", () => {
  // 편의증진법 시행령 별표 2의 짜임: 공동주택은 맨 뒤쪽 제4호에 있다
  const long = ["대상시설별 편의시설", "2. 공원", "편의시설 줄 ".repeat(400), "3. 공공건물 및 공중이용시설", ...Array.from({ length: 100 }, (_, i) => `편의시설 ${i} 근린생활시설의 승강기 기준`), "4. 공동주택 가. 일반 사항", "아파트는 승강기를 설치하여야 한다", "아파트 → 의무: 복도", "5. 삭제 <2006.1.19>", "6. 통신시설", "공중전화 편의시설 ".repeat(200)].join("\n")
  it("물은 용도의 부분을 통째로 싣고, 빠진 부분의 이름을 밝힌다", () => {
    const { text, omitted, cut } = focusExcerpt(long, ["편의시설"], useWords("아파트 편의시설"), 1_000)
    expect(text).toContain("4. 공동주택 가. 일반 사항\n아파트는 승강기를 설치하여야 한다\n아파트 → 의무: 복도")
    expect(text.length).toBeLessThanOrEqual(1_100)
    expect([text, ...omitted].join("\n")).toContain("6. 통신시설")
    expect([...cut, ...omitted].join()).toContain("3. 공공건물")
    expect(omitted.join()).not.toContain("삭제")
  })
  it("용도마다 다른 부분을 고른다", () => {
    expect(focusExcerpt(long, ["편의시설"], useWords("근생 편의시설"), 1_000).text).toContain("근린생활시설의 승강기")
  })
  it("남은 꾸밈 태그와 기호 코드를 지우고 개정 표기는 남긴다", () => {
    expect(tidy("&lt;u&gt;폭&lt;/u&gt; 1.2&#8231;1.5 <개정 2026. 1. 1.>")).toBe("폭 1.2‧1.5 <개정 2026. 1. 1.>")
  })
})

describe("조례 별표 찾기", () => {
  it("조문이 따르라고 한 자기 별표만 센다", () => {
    expect(citedAnnexes([{ title: "설치기준", text: "설치기준은 별표 2와 같다. 영 별표 1과 「주차장법 시행령」 별표 1을 따른다. 별표 3의2를 본다" }])).toEqual(["2", "3의2"])
  })
  it("영의 조문과 이어 적은 별표, 고시의 별표는 조례의 별표가 아니다", () => {
    const cited = (text: string) => citedAnnexes([{ title: "", text }])
    expect(cited("영 제3조의5 및 별표 1 제4호거목에 따른 다중생활시설의 건축기준은 별표 6과 같다")).toEqual(["6"])
    expect(cited('「공공발주사업에 대한 건축사의 업무범위와 대가기준」(이하 "대가기준"이라 한다) 별표 5의 요율. 종별 구분은 대가기준의 별표 3에 따른다. 대가기준 별표 5')).toEqual([])
    expect(cited("영 제6조제1항에 따른 부설주차장의 설치기준은 별표 2와 같다. 띄어야 하는 거리는 별표 3과 같다. 1. 별표 4에 따른다")).toEqual(["2", "3", "4"])
  })
  it("파일 하나에 든 별표를 나눈다", () => {
    const parts = splitBundle("조례 - 별표\n\n〔별표 1〕 〈개정 96.8.1〉\n요금표\n비고 별표 1을 본다\n〔별표2〕<개정 98.1.15>\n부설주차장설치의 대상시설물 종류 및 설치기준")
    expect(parts.map(p => p.no)).toEqual(["1", "2"])
    expect(parts[1].text).toContain("부설주차장설치의")
    expect(parts[0].text).not.toContain("부설주차장설치의")
  })

  it("이 쟁점의 기준표가 없을 때 요금표 내용 대신 별표 이름을 알린다", () => {
    const parts = splitBundle("〔별표 1〕<개정 2020.7.17., 2023. 12. 22.>\n\n# 공영주차장 주차요금표\n\n*(제5조제1항 관련)*\n구분 | 노상주차장\n〔별표 2〕 급지구분표\n1급지 | 종로")
    expect(bundleTitles(parts)).toEqual(["별표 1 공영주차장 주차요금표", "별표 2 급지구분표"])
  })
})

describe("협회·기관 자료", () => {
  it("장애인 쟁점에만 붙고 펴낸 곳·때와 지금 법령과 다른 곳을 밝힌다", async () => {
    const legs = (await Promise.all(guideSources("accessible_parking").map(s => s.work()))).flat()
    expect(legs).toHaveLength(2)
    for (const leg of legs) {
      expect(leg.status).toBe("check")
      expect(leg.text).toContain("펴낸 곳:")
      expect(leg.text).toContain("지금 법령과 다른 곳:")
    }
    expect(legs[0].text).toContain("44쪽")
    expect(legs[0].text).not.toContain("52쪽")
    expect(guideSources("coverage")).toEqual([])
  })
  it("적힌 쟁점 id 가 모두 있다", () => {
    const ids = new Set(ALL_TOPICS.map(t => t.id))
    expect(GUIDES.flatMap(g => [...g.topics, ...g.tips.flatMap(([t]) => t.split(" "))]).filter(id => !ids.has(id))).toEqual([])
  })
})
