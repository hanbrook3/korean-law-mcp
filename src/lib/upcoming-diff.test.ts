import { describe, expect, it } from "vitest"
import { annexChanges, effectiveClause } from "./upcoming-diff.js"

// 도시교통정비 촉진법 시행령 제36683호 부칙(법제처 원문, 2027-01-02)
const LAW = { 법령: { 부칙: { 부칙단위: [
  { 부칙공포번호: "36424", 부칙내용: [["부칙 <제36424호,2026.6.23>", "제1조(시행일) 이 영은 2026년 7월 1일부터 시행한다. <단서 생략>"]] },
  { 부칙공포번호: "36683", 부칙내용: [["부칙 <제36683호,2026.9.15>",
    "제1조(시행일) 이 영은 공포한 날부터 시행한다. 다만, 별표 4 제1호나목 및 마목의 개정규정은 2027년 8월 1일부터 시행한다.",
    "제2조(부담금 경감에 관한 적용례 등) ① 별표 4 제3호바목의 개정규정은 …"]] },
] } } }

describe("effectiveClause: 그 공포본 부칙의 시행일 조항", () => {
  it("단서까지 원문 그대로 꺼내고 다음 조는 뺀다", () => {
    const c = effectiveClause(LAW, "36683")
    expect(c).toBe("제1조(시행일) 이 영은 공포한 날부터 시행한다. 다만, 별표 4 제1호나목 및 마목의 개정규정은 2027년 8월 1일부터 시행한다.")
  })
  it("단서가 각 호로 이어지면 호까지 싣는다", () => {
    const law = { 법령: { 부칙: { 부칙단위: { 부칙공포번호: "00100", 부칙내용: "제1조(시행일) 이 법은 공포 후 6개월이 경과한 날부터 시행한다. 다만, 다음 각 호의 개정규정은 그 구분에 따른 날부터 시행한다.\n1. 제5조: 2027년 8월 1일\n제2조(적용례) 생략" } } } }
    expect(effectiveClause(law, "100")).toMatch(/\n1\. 제5조: 2027년 8월 1일$/)
  })
  it("조가 없는 부칙과 ① 로 나뉜 부칙도 읽는다", () => {
    const one = (t: string) => ({ 법령: { 부칙: { 부칙단위: [{ 부칙공포번호: "7", 부칙내용: t }] } } })
    expect(effectiveClause(one("부칙 <제7호>\n이 영은 공포한 날부터 시행한다."), "7")).toBe("이 영은 공포한 날부터 시행한다.")
    expect(effectiveClause(one("①(시행일) 이 영은 공포한 날부터 시행한다.\n②(적용례) 생략"), "7")).toBe("①(시행일) 이 영은 공포한 날부터 시행한다.")
  })
  it("그 공포번호의 부칙이 없으면 빈 글", () => {
    expect(effectiveClause(LAW, "99999")).toBe("")
    expect(effectiveClause(LAW, "")).toBe("")
  })
})

const withAnnex = (...units: unknown[]) => ({ 법령: { 별표: { 별표단위: units } } })
const unit = (no: string, title: string, text: unknown, extra = {}) => ({ 별표번호: no, 별표가지번호: "00", 별표구분: "별표", 별표제목: title, 별표내용: text, ...extra })

describe("annexChanges: 별표 대조", () => {
  it("바뀐 줄만 내고 개정일 표시와 칸 맞춤 빈칸만 다른 것은 뺀다", () => {
    const r = annexChanges(
      withAnnex(unit("0004", "경감률", [["■ 시행령 [별표 4] <개정 2026. 9. 15.>", "가. 승용차  10%", "나. 주차장 5%"]]), unit("0005", "과태료", "가.  같다")),
      withAnnex(unit("0004", "경감률", [["■ 시행령 [별표 4] <개정 2027. 8. 1.>", "가. 승용차 10%", "나. 주차장 7%"]]), unit("0005", "과태료", "가. 같다")),
    )
    expect(r.changes).toHaveLength(1)
    expect(r.changes[0]).toBe("별표 4(경감률)\n- 나. 주차장 5%\n+ 나. 주차장 7%")
  })
  it("새로 생긴 별표·없어진 별표·가지번호·서식을 가린다", () => {
    const r = annexChanges(
      withAnnex(unit("0001", "옛 표", "가")),
      withAnnex(unit("0002", "새 표", "나", { 별표가지번호: "02" }), unit("0003", "신청서", "다", { 별표구분: "서식" })),
    )
    expect(r.changes).toEqual(["별표 1(옛 표) 삭제", "별표 2의2(새 표) 신설", "별지 제3호서식(신청서) 신설"])
  })
  it("그림뿐이라 글이 없는 별표는 견주지 못했다고 센다", () => {
    const r = annexChanges(withAnnex(unit("0001", "도면", "")), withAnnex(unit("0001", "도면", undefined)))
    expect(r.changes).toEqual([])
    expect(r.unreadable).toEqual(["별표 1(도면)"])
  })
  it("줄이 많이 바뀐 별표는 일부만 싣고 남은 줄 수를 적는다", () => {
    const many = (x: string) => Array.from({ length: 30 }, (_, i) => `${i}. ${x}`).join("\n")
    const r = annexChanges(withAnnex(unit("0001", "표", many("전"))), withAnnex(unit("0001", "표", many("후"))))
    expect(r.changes[0]).toMatch(/… 외 \d+줄/)
  })
})
