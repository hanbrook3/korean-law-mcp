#!/usr/bin/env node
/**
 * validateRequestedLawLevel 단위 테스트
 *
 * 버그: get_annexes({ lawName: "건축법 시행령" }) 가 법제처 licbyl에서
 *       "건축법 시행규칙" 별표/서식만 받아 그것을 시행령 별표인 양 제시 →
 *       findMatchingAnnex가 "시행규칙 별표1(삭제)"를 "시행령 별표1"로 오매칭.
 *
 * 수정: 요청 법령명이 시행령/시행규칙으로 특정 레벨을 지정하면 관련법령명이
 *       정확히 일치하는 항목만 통과. 불일치 시 형제 법령명 반환(ok:false).
 */

const assert = require("assert")

async function main() {
  const { validateRequestedLawLevel } = await import("../build/tools/annex.js")

  // ── 1. 버그 재현: 건축법 시행령 요청에 시행규칙 항목만 → ok:false ──
  {
    const onlySihaengGyuChik = [
      { 별표번호: "000100", 별표명: "삭제 <2000.7.4>", 별표종류: "별표", 관련법령명: "건축법 시행규칙" },
      { 별표번호: "000400", 별표명: "건축허가등 수수료의 범위", 별표종류: "별표", 관련법령명: "건축법 시행규칙" },
    ]
    const r = validateRequestedLawLevel(onlySihaengGyuChik, "건축법 시행령")
    assert.strictEqual(r.ok, false, "건축법 시행령 요청에 시행규칙만 있으면 ok:false 여야 함")
    assert.ok(r.siblingLaws.includes("건축법 시행규칙"), "형제 법령으로 '건축법 시행규칙' 안내")
    assert.strictEqual(r.siblingLaws.length, 1, "형제 법령명 중복 제거")
  }

  // ── 2. 정상 케이스(회귀 방지): 관세법 시행령 → 그대로 통과 ──
  {
    const gwanseSihaengRyeong = [
      { 별표번호: "000100", 별표명: "간이세율", 별표종류: "별표", 관련법령명: "관세법 시행령" },
      { 별표번호: "000200", 별표명: "과태료 부과기준", 별표종류: "별표", 관련법령명: "관세법 시행령" },
    ]
    const r = validateRequestedLawLevel(gwanseSihaengRyeong, "관세법 시행령")
    assert.strictEqual(r.ok, true, "관세법 시행령은 통과해야 함")
    assert.strictEqual(r.list.length, 2, "일치 항목 모두 유지")
  }

  // ── 3. 모법(법률)만 지정: 기존 패밀리 목록 동작 유지 ──
  {
    const family = [
      { 별표번호: "000400", 별표명: "건축허가 수수료", 별표종류: "별표", 관련법령명: "건축법 시행규칙" },
      { 별표번호: "000600", 별표명: "옹벽 기술기준", 별표종류: "별표", 관련법령명: "건축법 시행규칙" },
    ]
    const r = validateRequestedLawLevel(family, "건축법")
    assert.strictEqual(r.ok, true, "모법만 지정 시 엄격 검증 미적용")
    assert.strictEqual(r.list.length, 2, "패밀리 목록 그대로 유지")
  }

  // ── 4. 혼합 목록: 시행령 요청 시 시행령 항목만 필터 ──
  {
    const mixed = [
      { 별표번호: "000100", 별표명: "용도별 건축물의 종류", 별표종류: "별표", 관련법령명: "건축법 시행령" },
      { 별표번호: "000400", 별표명: "건축허가 수수료", 별표종류: "별표", 관련법령명: "건축법 시행규칙" },
      { 별표번호: "000200", 별표명: "기준용적률", 별표종류: "별표", 관련법령명: "건축법 시행령" },
    ]
    const r = validateRequestedLawLevel(mixed, "건축법 시행령")
    assert.strictEqual(r.ok, true, "시행령 일치 항목이 있으면 통과")
    assert.strictEqual(r.list.length, 2, "시행령 항목만 남아야 함")
    assert.ok(r.list.every((a) => a.관련법령명 === "건축법 시행령"), "시행규칙 항목 제거 확인")
  }

  // ── 5. 관련법령명에 HTML 태그가 섞여도 정확 매칭 ──
  {
    const withTags = [
      { 별표번호: "000100", 별표명: "별표1", 별표종류: "별표", 관련법령명: "<span>국세기본법 시행령</span>" },
    ]
    const r = validateRequestedLawLevel(withTags, "국세기본법 시행령")
    assert.strictEqual(r.ok, true, "HTML 태그 제거 후 매칭되어야 함")
    assert.strictEqual(r.list.length, 1, "태그 제거 후 1건 일치")
  }

  console.log("validateRequestedLawLevel tests passed (5/5)")
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
