#!/usr/bin/env node
/**
 * annex-body-source 단위 테스트 — 본문 별표 폴백 데이터 계층
 */
const assert = require("assert")

async function main() {
  const mod = await import("../build/lib/annex-body-source.js")
  const { parseAnnexNumber, cleanAnnexContent, matchBodyAnnex, mapBodyAnnexUnits } = mod

  // ── parseAnnexNumber: 다양한 표기 → 주(主) 별표번호 ──
  assert.strictEqual(parseAnnexNumber("1"), 1, "'1' → 1")
  assert.strictEqual(parseAnnexNumber("별표1"), 1, "'별표1' → 1")
  assert.strictEqual(parseAnnexNumber("000100"), 1, "licbyl 6자리 '000100' → 1")
  assert.strictEqual(parseAnnexNumber("0001"), 1, "본문 4자리 '0001' → 1")
  assert.strictEqual(parseAnnexNumber("4"), 4, "'4' → 4")
  assert.strictEqual(parseAnnexNumber("abc"), null, "숫자 없음 → null")

  // ── cleanAnnexContent: 배열 join + HTML 제거 + 공백 정리 ──
  {
    const out = cleanAnnexContent(["<b>가</b>   나", "다"])
    assert.ok(!/[<>]/.test(out), "HTML 태그 제거")
    assert.ok(out.includes("가 나"), "연속 공백 1칸으로 정리")
    assert.ok(out.includes("다"), "배열 원소 모두 포함")
  }
  assert.strictEqual(cleanAnnexContent(undefined), "", "undefined → 빈 문자열")
  assert.strictEqual(cleanAnnexContent("단일문자열"), "단일문자열", "문자열 입력도 처리")
  {
    // 실 법제처 별표내용 형태: [[line1, line2, ...]] (중첩 배열) — Array.toString 쉼표 join 방지
    const out = cleanAnnexContent([["1. 단독주택", "가. 단독주택", "나. 다중주택"]])
    assert.ok(!out.includes(","), "중첩 배열이 쉼표로 합쳐지면 안 됨 (줄바꿈 분리)\n실제:\n" + out)
    assert.ok(out.includes("1. 단독주택\n가. 단독주택"), "중첩 배열 원소를 줄바꿈으로 join")
  }

  // ── mapBodyAnnexUnits: 법령.별표.별표단위 파싱(배열/단일객체) ──
  {
    const jsonText = JSON.stringify({
      법령: { 별표: { 별표단위: [
        { 별표번호: "0001", 별표가지번호: "00", 별표구분: "별표",
          별표제목문자열: "용도별 건축물의 종류(제3조의5 관련)",
          별표내용: ["■ 건축법 시행령 [별표 1] 용도별 건축물의 종류 1. 단독주택"],
          별표서식파일링크: "/LSW/flDownload.do?flSeq=1",
          별표서식PDF파일링크: "/LSW/flDownload.do?flSeq=2" },
      ] } }
    })
    const units = mapBodyAnnexUnits(jsonText)
    assert.strictEqual(units.length, 1, "별표단위 1건 매핑")
    assert.strictEqual(units[0].번호, 1, "별표번호 정수화")
    assert.strictEqual(units[0].구분, "별표", "별표구분 매핑")
    assert.ok(units[0].내용.includes("용도별 건축물의 종류"), "내용 정리 포함")
    assert.strictEqual(units[0].파일링크, "/LSW/flDownload.do?flSeq=1", "HWP 링크 매핑")
  }
  {
    const jsonText = JSON.stringify({
      법령: { 별표: { 별표단위:
        { 별표번호: "0003", 별표가지번호: "00", 별표구분: "서식", 별표제목문자열: "X", 별표내용: [] }
      } }
    })
    const units = mapBodyAnnexUnits(jsonText)
    assert.strictEqual(units.length, 1, "단일 객체 → 배열 정규화")
    assert.strictEqual(units[0].내용, "", "빈 별표내용 → 빈 문자열")
  }
  assert.deepStrictEqual(mapBodyAnnexUnits(JSON.stringify({ 법령: {} })), [], "별표 없음 → []")

  // ── matchBodyAnnex: 번호 + 별표구분(knd) 매칭 ──
  {
    const units = [
      { 번호: 1, 가지: "00", 구분: "별표", 제목: "T1표", 내용: "a" },
      { 번호: 1, 가지: "00", 구분: "서식", 제목: "T1식", 내용: "b" },
      { 번호: 3, 가지: "00", 구분: "별표", 제목: "T3", 내용: "c" },
    ]
    assert.strictEqual(matchBodyAnnex(units, 1, "1").구분, "별표", "knd=1 → 별표")
    assert.strictEqual(matchBodyAnnex(units, 1, "2").구분, "서식", "knd=2 → 서식")
    assert.strictEqual(matchBodyAnnex(units, 1).구분, "별표", "미지정 → 별표 우선")
    assert.strictEqual(matchBodyAnnex(units, 9), undefined, "없는 번호 → undefined")
  }

  // ── resolveLawIds: lawSearch JSON에서 정확·현행 매칭 ──
  {
    const { resolveLawIds, fetchBodyAnnexUnits } = mod
    const searchJson = JSON.stringify({ LawSearch: { law: [
      { 법령일련번호: "273503", 현행연혁코드: "현행", 법령명한글: "건축법 시행령", 법령ID: "002118" },
      { 법령일련번호: "285225", 현행연혁코드: "현행", 법령명한글: "녹색건축물 조성 지원법 시행령", 법령ID: "011768" },
    ] } })
    const api = {
      async fetchApi() { return searchJson },
      async getLawText() {
        return JSON.stringify({ 법령: { 별표: { 별표단위: [
          { 별표번호: "0001", 별표가지번호: "00", 별표구분: "별표", 별표제목문자열: "용도별 건축물의 종류", 별표내용: ["내용X"] },
        ] } } })
      },
    }
    const ids = await resolveLawIds(api, "건축법 시행령")
    assert.ok(ids, "정확 일치 → ids 반환")
    assert.strictEqual(ids.mst, "273503", "건축법 시행령 MST 선택")

    const none = await resolveLawIds(api, "존재하지않는법 시행령")
    assert.strictEqual(none, null, "정확 일치 없음 → null")

    const units = await fetchBodyAnnexUnits(api, { mst: "273503" })
    assert.strictEqual(units.length, 1, "본문 별표단위 1건")
    assert.strictEqual(units[0].번호, 1, "번호 정수화")
  }

  console.log("annex-body-source unit tests passed")
}

main().catch((e) => { console.error(e); process.exit(1) })
