#!/usr/bin/env node
/**
 * get_annexes 본문 폴백 통합 테스트 (네트워크 모킹)
 */
const assert = require("assert")

// licbyl: 건축법 패밀리 = 시행규칙 별표만 (시행령 별표 미등록)
const LICBYL_GYUCHIK_ONLY = JSON.stringify({ licBylSearch: { licbyl: [
  { 별표번호: "000100", 별표명: "삭제 <2000.7.4>", 별표종류: "별표", 관련법령명: "건축법 시행규칙", 별표서식파일링크: "/x.hwp" },
] } })
// licbyl: 관세법 시행령 = 정상 (회귀 케이스)
const LICBYL_GWANSE_OK = JSON.stringify({ licBylSearch: { licbyl: [
  { 별표번호: "000200", 별표명: "간이세율", 별표종류: "별표", 관련법령명: "관세법 시행령", 별표서식파일링크: "/g.hwp" },
] } })
// lawSearch: 건축법 시행령 MST
const SEARCH_SIHAENGRYEONG = JSON.stringify({ LawSearch: { law: [
  { 법령일련번호: "273503", 현행연혁코드: "현행", 법령명한글: "건축법 시행령", 법령ID: "002118" },
] } })
// 법령 상세: 건축법 시행령 별표1 = 용도별 건축물의 종류 (내용 있음)
const LAWBODY_SIHAENGRYEONG = JSON.stringify({ 법령: { 별표: { 별표단위: [
  { 별표번호: "0001", 별표가지번호: "00", 별표구분: "별표",
    별표제목문자열: "용도별 건축물의 종류(제3조의5 관련)",
    별표내용: ["■ 건축법 시행령 [별표 1] 용도별 건축물의 종류(제3조의5 관련) 1. 단독주택"] },
] } } })

function makeApi(licbylText, opts = {}) {
  return {
    async getAnnexes() { return licbylText },
    async fetchApi(p) {
      if (opts.failSearch) throw new Error("search should not be called")
      return SEARCH_SIHAENGRYEONG
    },
    async getLawText() {
      if (opts.failBody) throw new Error("getLawText should not be called (회귀)")
      return LAWBODY_SIHAENGRYEONG
    },
  }
}

async function main() {
  const { getAnnexes } = await import("../build/tools/annex.js")
  const textOf = (res) => res.content.map((c) => c.text).join("\n")

  // ── 1. 건축법 시행령 별표1 → 본문 폴백으로 실제 내용 반환 ──
  {
    const res = await getAnnexes(makeApi(LICBYL_GYUCHIK_ONLY), { lawName: "건축법 시행령 별표1" })
    const t = textOf(res)
    assert.ok(t.includes("용도별 건축물의 종류"), "본문 별표1 내용 반환\n실제:\n" + t)
    assert.ok(!t.includes("등록되어 있지 않습니다"), "notFound 아닌 실제 내용이어야 함")
  }

  // ── 2. 건축법 시행령 (선택값 없음) → 본문 별표 목록 ──
  {
    const res = await getAnnexes(makeApi(LICBYL_GYUCHIK_ONLY), { lawName: "건축법 시행령" })
    const t = textOf(res)
    assert.ok(t.includes("용도별 건축물의 종류"), "본문 별표 목록에 항목 포함\n실제:\n" + t)
  }

  // ── 3. 관세법 시행령 → licbyl 정상 경로 유지(본문 폴백 미호출, 회귀 없음) ──
  {
    const res = await getAnnexes(makeApi(LICBYL_GWANSE_OK, { failBody: true, failSearch: true }), { lawName: "관세법 시행령" })
    const t = textOf(res)
    assert.ok(t.includes("간이세율"), "licbyl 정상 목록 반환\n실제:\n" + t)
  }

  console.log("get_annexes body fallback integration tests passed (3/3)")
}

main().catch((e) => { console.error(e); process.exit(1) })
