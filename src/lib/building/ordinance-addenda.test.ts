import { describe, expect, it } from "vitest"
import { addendaLegs } from "./ordinance-addenda.js"
import { pickArticles } from "./ordinances.js"
import { ALL_TOPICS } from "./match.js"

// 서울특별시 도시계획 조례(시행 2026. 7. 13., 조례 제10139호) 원문에서 옮겼다
const ARTICLE = {
  title: "용적률의 완화",
  text: `제51조(용적률의 완화) ① 제48조 규정에도 불구하고 영 제85조에 따라 조례로 정하는 사항은 다음 각 호와 같다.
 3. 준주거지역에 관한 호가 아닌 첫째 항의 호
 ② 그 밖의 완화는 다음과 같다.
 3. 준주거지역 및 상업지역의 완화
 9. 제48조제4호 및 제5호의 지역에서 다음 각 목의 어느 하나에 해당하는 경우 영 제85조제1항의 해당 용도지역별 용적률 최대한도의 범위까지 완화할 수 있으며, 세부 운영기준에 관한 사항은 시장이 별도로 정한다.
가.「건축법」 제11조에 따른 건축허가 및 제14조에 따른 건축신고
나.소규모 주택정비법 제2조제1항제3호에 따른 자율주택정비사업, 소규모재건축사업 및 소규모재개발사업`,
}
const OLD3 = "제2조(준주거지역의 용적률 변경에 관한 규정의 유효기간) 제51조제2항제3호와 별표 16 제1호가목 규정은 2025년 3월 27일까지 건축허가를 신청하는 경우까지 적용한다."
const NEW3 = OLD3.replace("2025년", "2028년")
const NINE = "제1조(시행일) 이 조례는 공포한 날부터 시행한다.\n제2조(제2종일반주거지역 및 제3종일반주거지역의 용적률 완화에 관한 규정의 유효기간) 제51조제2항제9호 규정은 2028년 5월 18일까지 건축허가(건축신고 포함) 및 소규모주택정비사업 사업시행계획인가를 신청하는 경우까지 적용한다."
const unit = (no: string, ymd: string, text: unknown) => ({ 부칙공포번호: no, 부칙공포일자: ymd, 부칙내용: text })
const units = [unit("9001", "20220303", OLD3), unit("9562", "20250327", [[NEW3]]), unit("9644", "20250519", NINE)]
const legs = (addenda: unknown, today = "20270102") => addendaLegs("서울특별시 도시계획 조례", addenda, [ARTICLE], today)

describe("조례 부칙의 유효기간", () => {
  it("완화 조항과 적용 기한을 원문으로 함께 싣는다", () => {
    const [leg] = legs({ 부칙단위: units }).filter(l => l.text.includes("제9호"))
    expect(leg.status).toBe("ok")
    expect(leg.text).toContain("부칙 <제9644호, 2025.05.19")
    expect(leg.text).toContain("2028년 5월 18일까지 건축허가(건축신고 포함)")
    expect(leg.text).toContain("9. 제48조제4호 및 제5호의 지역에서")
    expect(leg.text).toContain("나.소규모 주택정비법")
    expect(leg.text).not.toContain("이 조례는 공포한 날부터")
  })
  it("기한이 지났으면 확인필요로 적는다", () => {
    const [leg] = legs({ 부칙단위: units }, "20280519").filter(l => l.text.includes("제9644호"))
    expect(leg.status).toBe("check")
    expect(leg.text).toContain("2028. 5. 18.까지였다")
    expect(legs({ 부칙단위: units }, "20280518").find(l => l.text.includes("제9644호"))!.status).toBe("ok")
  })
  it("같은 조항의 기한을 뒤 부칙이 다시 정했으면 뒤의 것만 싣고 앞의 것이 있다고 알린다", () => {
    const three = legs({ 부칙단위: units }).filter(l => l.text.includes("제51조제2항제3호"))
    expect(three).toHaveLength(1)
    expect(three[0].text).toContain("2028년 3월 27일까지")
    expect(three[0].text).toContain("제9001호")
    expect(three[0].text).toContain("3. 준주거지역 및 상업지역의 완화")
    expect(three[0].text).not.toContain("첫째 항의 호")
  })
  it.each([
    ["배열로 온 필드", { 부칙공포번호: ["9001", "9644"], 부칙공포일자: ["20220303", "20250519"], 부칙내용: [OLD3, NINE] }],
    ["줄바꿈 없는 글", { 부칙단위: unit("9644", "20250519", NINE.replace("\n", " ")) }],
    ["단일 객체", { 부칙단위: unit("9644", "20250519", NINE) }],
    ["공포 정보 없는 글", ["부칙 <제9644호,2025.5.19>", NINE]],
  ])("짜임이 달라도 읽는다: %s", (_, addenda) => {
    expect(legs(addenda).some(l => l.text.includes("2028년 5월 18일까지"))).toBe(true)
    expect(legs(addenda).every(l => !l.text.includes("이 조례는 공포한 날부터"))).toBe(true)
  })
  it("목까지 적은 기한은 그 목만 옮긴다", () => {
    const [leg] = legs({ 부칙단위: unit("1", "20260105", "제2조(유효기간) 제51조제2항제9호나목 규정은 2029년 1월 4일까지 적용한다.") })
    expect(leg.text).toContain("나.소규모")
    expect(leg.text).not.toContain("가.「건축법」")
  })
  it("보여 준 조문과 무관한 기한, 종전 조례를 쓰는 경과조치는 싣지 않는다", () => {
    const other = unit("1", "20200101", "제2조(유효기간) 제20조 규정은 2028년 1월 1일까지 적용한다.\n제3조(경과조치) 제51조는 2030년 1월 1일까지 종전 조례를 적용한다.")
    expect(legs({ 부칙단위: other })).toEqual([])
    expect(legs(undefined)).toEqual([])
  })
  it("조례 전체의 유효기간은 조문과 상관없이 싣는다", () => {
    expect(legs({ 부칙단위: unit("1", "20200101", "제2조(유효기간) 이 조례는 2028년 1월 1일까지 효력을 가진다.") })).toHaveLength(1)
  })
})

describe("건폐율·용적률 조례 조문 고르기", () => {
  it("완화 조문이 다른 건폐율 조문에 밀려 빠지지 않는다", () => {
    const ref = ALL_TOPICS.find(t => t.id === "coverage_far")!.ordinances![0]
    const titles = ["용도지역안에서의 건폐율", "그 밖의 용도지구·구역 등의 건폐율", "건폐율의 강화", "건폐율의 완화", "방화지구안에서의 건폐율", "자연녹지지역의 건폐율", "생산녹지지역의 건폐율", "용도지역안에서의 용적률", "그 밖의 구역 안에서의 용적률", "공원에 접한 대지의 용적률", "용적률의 완화"]
    const picked = pickArticles(titles.map(title => ({ title, text: "" })), ref, []).articles.map(a => a.title)
    expect(picked.slice(0, 4)).toEqual(["용도지역안에서의 건폐율", "용도지역안에서의 용적률", "용적률의 완화", "건폐율의 완화"])
  })
})
