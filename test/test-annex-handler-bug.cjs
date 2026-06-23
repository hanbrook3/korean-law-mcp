#!/usr/bin/env node
/**
 * getAnnexes 핸들러 통합 테스트 (네트워크 모킹)
 *
 * 관찰된 법제처 licbyl 응답(건축법 패밀리 = 시행규칙 별표만)을 모킹하여
 * 수정 전후 동작 차이를 검증한다.
 *  - "건축법 시행령" / "건축법 시행령 별표1" → 시행규칙 별표를 시행령 별표로 제시하지 않음(정직한 안내)
 *  - "건축법 시행규칙" → 정상 목록 반환(회귀 없음)
 */

const assert = require("assert")

// 관찰된 법제처 licbyl 응답 형태: 건축법 패밀리 조회 시 시행규칙 별표만 반환
const SIHAENG_GYUCHIK_ONLY = JSON.stringify({
  licBylSearch: {
    licbyl: [
      { 별표번호: "000100", 별표명: "삭제 <2000.7.4>", 별표종류: "별표", 관련법령명: "건축법 시행규칙", 별표서식파일링크: "/x.hwp" },
      { 별표번호: "000400", 별표명: "건축허가등 수수료의 범위", 별표종류: "별표", 관련법령명: "건축법 시행규칙", 별표서식파일링크: "/y.hwp" },
    ],
  },
})

function makeMockApiClient() {
  return {
    // getAnnexes 핸들러가 호출하는 유일한 메서드 (이 시나리오 기준)
    async getAnnexes() {
      return SIHAENG_GYUCHIK_ONLY
    },
    async fetchApi() {
      return JSON.stringify({})
    },
  }
}

async function main() {
  const { getAnnexes } = await import("../build/tools/annex.js")
  const api = makeMockApiClient()

  const textOf = (res) => res.content.map((c) => c.text).join("\n")

  // ── 1. "건축법 시행령" 목록 조회 → 시행규칙 별표를 시행령 것으로 제시하지 않음 ──
  {
    const res = await getAnnexes(api, { lawName: "건축법 시행령", knd: "1" })
    const t = textOf(res)
    assert.ok(!t.includes("별표 목록 (총"), "시행령 요청에 시행규칙 목록을 그대로 제시하면 안 됨")
    assert.ok(
      t.includes("등록되어 있지 않습니다") || t.includes("데이터 없음") || res.isError,
      "정직한 미존재 안내가 나와야 함\n실제:\n" + t
    )
    assert.ok(t.includes("건축법 시행규칙"), "형제 법령(건축법 시행규칙)을 안내해야 함")
  }

  // ── 2. "건축법 시행령 별표1" 콘텐츠 조회 → 시행규칙 별표1(삭제)로 오매칭하지 않음 ──
  {
    const res = await getAnnexes(api, { lawName: "건축법 시행령 별표1" })
    const t = textOf(res)
    assert.ok(!t.includes("(파일 형식:"), "잘못된 시행규칙 별표 콘텐츠를 추출하면 안 됨\n실제:\n" + t)
    assert.ok(
      t.includes("등록되어 있지 않습니다") || res.isError,
      "별표1 요청도 정직한 미존재 안내여야 함\n실제:\n" + t
    )
  }

  // ── 3. "건축법 시행규칙" → 정상 목록 반환 (회귀 방지) ──
  {
    const res = await getAnnexes(api, { lawName: "건축법 시행규칙", knd: "1" })
    const t = textOf(res)
    assert.ok(t.includes("별표 목록 (총"), "시행규칙 정상 요청은 목록을 반환해야 함\n실제:\n" + t)
    assert.ok(t.includes("건축허가등 수수료"), "시행규칙 별표 항목이 포함되어야 함")
  }

  console.log("getAnnexes handler bug tests passed (3/3)")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
