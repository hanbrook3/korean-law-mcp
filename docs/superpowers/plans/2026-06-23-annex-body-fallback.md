# 본문 내장 별표 폴백 (annex body fallback) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development (recommended) or executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `get_annexes`가 licbyl(별표서식 파일 DB)에 없는 별표(예: 건축법 시행령 별표1 "용도별 건축물의 종류")의 실제 내용을 법령 상세 API의 별표 섹션에서 폴백 조회하도록 한다.

**Architecture:** licbyl 우선, 못 주면(`validateRequestedLawLevel` ok:false 또는 licbyl 빈 결과) `lawService.do?target=eflaw`의 `법령.별표.별표단위`에서 추출. 순수 데이터 계층(`annex-body-source.ts`)과 도구 오케스트레이터(`annex-body.ts`)로 분리하고 `annex.ts`엔 얇은 분기만 추가.

**Tech Stack:** TypeScript, 법제처 Open API(JSON), 기존 `parseAnnexFile`(kordoc), `cleanHtml`, `fetchWithRetry`, `truncateResponse`. 테스트는 프레임워크 없이 `node test/*.cjs`(build/에서 import).

> **커밋 정책:** 사용자가 이 기능에 대해 커밋 보류 중. 각 Task의 "Checkpoint"는 빌드·테스트 통과 확인이며, git 커밋은 사용자 결정 후 별도 브랜치에서 일괄 수행(선행 Fix B와 별개 논리 변경).

---

## File Structure

- **Create `src/lib/annex-body-source.ts`** — 순수 데이터 계층(네트워크는 apiClient 경유만, 포맷팅 없음): `parseAnnexNumber`, `cleanAnnexContent`, `mapBodyAnnexUnits`, `matchBodyAnnex`, `resolveLawIds`, `fetchBodyAnnexUnits`, `BodyAnnexUnit`.
- **Create `src/tools/annex-body.ts`** — 도구 오케스트레이터: `getAnnexFromLawBody()` (텍스트/목록/이미지전용 파일 분기 + tool response 포맷).
- **Modify `src/tools/annex.ts`** — §130(빈 licbyl)·§153(ok:false) 두 지점에 본문 폴백 분기 추가, import 추가.
- **Create `test/test-annex-body-source.cjs`** — 데이터 계층 단위 테스트.
- **Create `test/test-annex-body-fallback.cjs`** — 핸들러 통합 테스트(모킹).

---

## Task 1: 데이터 계층 — 순수 함수 (parseAnnexNumber, cleanAnnexContent, matchBodyAnnex, mapBodyAnnexUnits)

**Files:**
- Create: `src/lib/annex-body-source.ts`
- Test: `test/test-annex-body-source.cjs`

- [ ] **Step 1: Write the failing test (순수 함수 부분)**

`test/test-annex-body-source.cjs`:
```js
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
    // 단일 객체(배열 아님) 정규화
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

  console.log("annex-body-source unit tests passed")
}

main().catch((e) => { console.error(e); process.exit(1) })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test/test-annex-body-source.cjs`
Expected: FAIL — `Cannot find module '../build/lib/annex-body-source.js'` (아직 미작성).

- [ ] **Step 3: Write minimal implementation (순수 함수 부분)**

`src/lib/annex-body-source.ts`:
```ts
/**
 * 본문 내장 별표 폴백 — 데이터 계층
 * 법령 상세 API(lawService.do?target=eflaw)의 법령.별표.별표단위에서 별표를 추출한다.
 * licbyl(별표서식 파일 DB)에 없는 시행령 별표(예: 건축법 시행령 별표1)를 위한 폴백.
 */
import type { LawApiClient } from "./api-client.js"
import { cleanHtml } from "./article-parser.js"

export interface BodyAnnexUnit {
  번호: number          // 별표번호 정수 (예: "0001" → 1)
  가지: string          // 별표가지번호
  구분: string          // 별표구분 ("별표"/"서식")
  제목: string          // 별표제목문자열
  내용: string          // 별표내용 정리본 ("" 가능)
  파일링크?: string     // 별표서식파일링크 (HWP)
  PDF링크?: string      // 별표서식PDF파일링크
}

/** 별표 선택값 → 주(主) 별표번호. licbyl 6자리(000100)/본문 4자리(0001)/평문(1) 모두 1로 정규화 */
export function parseAnnexNumber(selector: string): number | null {
  const m = String(selector || "").match(/(\d{1,6})/)
  if (!m) return null
  const raw = m[1]
  const n = parseInt(raw, 10)
  if (Number.isNaN(n)) return null
  // licbyl 관행: 6자리 & 100단위 → /100 (000100 → 1)
  if (raw.length === 6 && n % 100 === 0) return n / 100
  return n
}

/** 별표내용(배열|문자열) → HTML 제거 + 공백 정리 텍스트 */
export function cleanAnnexContent(raw: unknown): string {
  if (raw == null) return ""
  const joined = Array.isArray(raw) ? raw.map((x) => String(x)).join("\n") : String(raw)
  return cleanHtml(joined)
    .replace(/[ \t]{2,}/g, " ")        // 연속 공백/탭 → 1칸
    .replace(/\n{3,}/g, "\n\n")        // 3줄 이상 빈 줄 → 2줄
    .replace(/[ \t]+\n/g, "\n")        // 줄끝 공백 제거
    .trim()
}

/** 법령 상세 JSON → BodyAnnexUnit[] */
export function mapBodyAnnexUnits(lawJsonText: string): BodyAnnexUnit[] {
  let json: any
  try { json = JSON.parse(lawJsonText) } catch { return [] }
  const raw = json?.법령?.별표?.별표단위
  if (raw == null) return []
  const arr = Array.isArray(raw) ? raw : [raw]
  return arr.map((u: any) => ({
    번호: parseInt(String(u.별표번호 || "0"), 10) || 0,
    가지: String(u.별표가지번호 || "00"),
    구분: String(u.별표구분 || "별표"),
    제목: String(u.별표제목문자열 || u.별표제목 || "제목 없음"),
    내용: cleanAnnexContent(u.별표내용),
    파일링크: u.별표서식파일링크 ? String(u.별표서식파일링크) : undefined,
    PDF링크: u.별표서식PDF파일링크 ? String(u.별표서식PDF파일링크) : undefined,
  }))
}

/** 번호 + 별표구분(knd)으로 별표단위 매칭. knd 1/3=별표, 2/4=서식, 미지정/5=별표 우선 */
export function matchBodyAnnex(
  units: BodyAnnexUnit[], annexNumber: number, knd?: string
): BodyAnnexUnit | undefined {
  const matches = units.filter((u) => u.번호 === annexNumber)
  if (matches.length === 0) return undefined
  if (matches.length === 1) return matches[0]
  const isForm = (u: BodyAnnexUnit) => /서식/.test(u.구분)
  const isTable = (u: BodyAnnexUnit) => /별표/.test(u.구분)
  if (knd === "2" || knd === "4") return matches.find(isForm) || matches[0]
  if (knd === "1" || knd === "3") return matches.find(isTable) || matches[0]
  return matches.find(isTable) || matches[0]
}
```

- [ ] **Step 4: Build, then run test to verify it passes**

Run: `npm run build` (expected: exit 0)
Run: `node test/test-annex-body-source.cjs`
Expected: PASS — `annex-body-source unit tests passed` (단, resolveLawIds/fetchBodyAnnexUnits는 Task 2에서 추가하므로 import는 존재해야 함 — 이 단계 테스트엔 미사용)

- [ ] **Step 5: Checkpoint** — 빌드 0 에러 + 위 단위 테스트 통과 확인. (커밋 보류)

---

## Task 2: 데이터 계층 — apiClient 의존 함수 (resolveLawIds, fetchBodyAnnexUnits)

**Files:**
- Modify: `src/lib/annex-body-source.ts` (함수 추가)
- Test: `test/test-annex-body-source.cjs` (케이스 추가)

- [ ] **Step 1: Write the failing test (resolveLawIds / fetchBodyAnnexUnits 추가)**

`test/test-annex-body-source.cjs`의 `console.log(...)` 직전에 추가:
```js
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

    // ── fetchBodyAnnexUnits: getLawText → 별표단위 ──
    const units = await fetchBodyAnnexUnits(api, { mst: "273503" })
    assert.strictEqual(units.length, 1, "본문 별표단위 1건")
    assert.strictEqual(units[0].번호, 1, "번호 정수화")
  }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test/test-annex-body-source.cjs`
Expected: FAIL — `resolveLawIds is not a function` (미구현).

- [ ] **Step 3: Write minimal implementation (annex-body-source.ts 끝에 추가)**

```ts
/** lawName → {mst, lawId}. 법령명한글 정확 일치 + [현행] 선택. 없으면 null */
export async function resolveLawIds(
  apiClient: LawApiClient, lawName: string
): Promise<{ mst?: string, lawId?: string } | null> {
  let text: string
  try {
    text = await apiClient.fetchApi({
      endpoint: "lawSearch.do", target: "law", type: "JSON",
      extraParams: { query: lawName, display: "20" },
    })
  } catch { return null }
  let json: any
  try { json = JSON.parse(text) } catch { return null }
  const raw = json?.LawSearch?.law
  if (raw == null) return null
  const laws = Array.isArray(raw) ? raw : [raw]
  const exact = laws.filter((l: any) => String(l.법령명한글 || "").trim() === lawName.trim())
  const current = exact.find((l: any) => /현행/.test(String(l.현행연혁코드 || ""))) || exact[0]
  if (!current) return null
  return {
    mst: current.법령일련번호 ? String(current.법령일련번호) : undefined,
    lawId: current.법령ID ? String(current.법령ID) : undefined,
  }
}

/** {mst|lawId} → 법령 상세 조회 → BodyAnnexUnit[] */
export async function fetchBodyAnnexUnits(
  apiClient: LawApiClient, ids: { mst?: string, lawId?: string }
): Promise<BodyAnnexUnit[]> {
  let text: string
  try {
    text = await apiClient.getLawText({ mst: ids.mst, lawId: ids.lawId })
  } catch { return [] }
  return mapBodyAnnexUnits(text)
}
```

- [ ] **Step 4: Build, then run test to verify it passes**

Run: `npm run build` (expected: exit 0)
Run: `node test/test-annex-body-source.cjs`
Expected: PASS — `annex-body-source unit tests passed`

- [ ] **Step 5: Checkpoint** — 빌드 0 에러 + 단위 테스트 전체 통과. (커밋 보류)

---

## Task 3: 도구 오케스트레이터 (getAnnexFromLawBody)

**Files:**
- Create: `src/tools/annex-body.ts`
- Test: (Task 4의 통합 테스트에서 커버 — 본 Task는 빌드 통과까지)

- [ ] **Step 1: Write implementation**

`src/tools/annex-body.ts`:
```ts
/**
 * 본문 내장 별표 폴백 — 도구 오케스트레이터
 * licbyl이 요청 레벨 별표를 못 줄 때 법령 상세 API의 별표 섹션에서 조회한다.
 */
import type { LawApiClient } from "../lib/api-client.js"
import {
  resolveLawIds, fetchBodyAnnexUnits, matchBodyAnnex, parseAnnexNumber,
  type BodyAnnexUnit,
} from "../lib/annex-body-source.js"
import { parseAnnexFile } from "../lib/annex-file-parser.js"
import { fetchWithRetry } from "../lib/fetch-with-retry.js"
import { getLawSiteBaseUrl } from "../lib/law-url-config.js"
import { truncateResponse, MAX_RESPONSE_SIZE } from "../lib/schemas.js"

type ToolResponse = { content: Array<{ type: string, text: string }>, isError?: boolean }
const LAW_BASE_URL = getLawSiteBaseUrl()

/**
 * 본문 폴백 진입점.
 * - 반환 ToolResponse: 본문에서 내용/목록을 찾아 응답 생성
 * - 반환 null: 본문에도 없음 → 호출부가 기존 notFound 처리
 */
export async function getAnnexFromLawBody(
  apiClient: LawApiClient,
  normalizedLawName: string,
  annexSelector: string,
  knd?: string
): Promise<ToolResponse | null> {
  const ids = await resolveLawIds(apiClient, normalizedLawName)
  if (!ids) return null
  const units = await fetchBodyAnnexUnits(apiClient, ids)
  if (units.length === 0) return null

  const num = annexSelector ? parseAnnexNumber(annexSelector) : null

  // 별표 지정 → 단건 내용/파일
  if (num != null) {
    const matched = matchBodyAnnex(units, num, knd)
    if (!matched) return null
    if (matched.내용 && matched.내용.trim()) {
      const text = `${normalizedLawName} - ${matched.제목}\n(출처: 법령 본문 별표)\n\n${matched.내용}`
      return { content: [{ type: "text", text: truncateResponse(text, MAX_RESPONSE_SIZE) }] }
    }
    return await extractBodyAnnexFile(matched, normalizedLawName)
  }

  // 미지정 → 목록
  return formatBodyAnnexList(units, normalizedLawName)
}

/** 별표내용이 빈 이미지전용 별표 → 파일(HWP/PDF) 다운로드·파싱 */
async function extractBodyAnnexFile(
  matched: BodyAnnexUnit, normalizedLawName: string
): Promise<ToolResponse | null> {
  const fileLink = matched.파일링크 || matched.PDF링크 || ""
  if (!fileLink) return null

  const downloadUrl = `${LAW_BASE_URL}${fileLink}`
  const response = await fetchWithRetry(downloadUrl, { timeout: 30000 })
  if (!response.ok) {
    return {
      content: [{ type: "text", text: `"${matched.제목}" 파일 다운로드 실패: HTTP ${response.status}\nURL: ${downloadUrl}` }],
      isError: true,
    }
  }
  const buffer = await response.arrayBuffer()
  const result = await parseAnnexFile(buffer)

  if (result.fileType === "pdf" && result.isImageBased) {
    const pdfLink = matched.PDF링크 || fileLink
    return { content: [{ type: "text",
      text: `${matched.제목}\n\n이미지 기반 PDF입니다 (${result.pageCount || "?"}페이지). 텍스트 추출 불가.\n다운로드: ${LAW_BASE_URL}${pdfLink}` }] }
  }
  if (!result.success || !result.markdown) {
    const fallbackLink = matched.PDF링크 || fileLink
    return { content: [{ type: "text",
      text: `"${matched.제목}" 텍스트 추출 실패: ${result.error || "알 수 없는 오류"}\n파일 링크: ${LAW_BASE_URL}${fallbackLink}` }], isError: true }
  }
  const header = `${normalizedLawName} - ${matched.제목}\n(출처: 법령 본문 별표 파일, ${result.fileType.toUpperCase()})\n\n`
  return { content: [{ type: "text", text: truncateResponse(header + result.markdown, MAX_RESPONSE_SIZE) }] }
}

/** 본문 별표 목록 포맷 */
function formatBodyAnnexList(units: BodyAnnexUnit[], normalizedLawName: string): ToolResponse {
  let text = `법령명: ${normalizedLawName}\n별표/서식 목록 (본문 기준, 총 ${units.length}건):\n\n`
  units.forEach((u, i) => {
    text += `${i + 1}. [별표 ${u.번호}${u.가지 !== "00" ? `의${parseInt(u.가지, 10)}` : ""}] ${u.제목} (${u.구분})\n`
  })
  text += `\n[주의] 내용을 보려면: get_annexes({ lawName: "${normalizedLawName} 별표${units[0]?.번호 || 1}" })`
  return { content: [{ type: "text", text: truncateResponse(text, MAX_RESPONSE_SIZE) }] }
}
```

- [ ] **Step 2: Build to verify it compiles**

Run: `npm run build`
Expected: exit 0, 에러 0.

- [ ] **Step 3: Checkpoint** — 빌드 0 에러. (커밋 보류)

---

## Task 4: annex.ts 통합 (두 폴백 지점)

**Files:**
- Modify: `src/tools/annex.ts` (import 추가; §130 빈 licbyl, §153 ok:false)
- Test: `test/test-annex-body-fallback.cjs`

- [ ] **Step 1: Write the failing integration test**

`test/test-annex-body-fallback.cjs`:
```js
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test/test-annex-body-fallback.cjs`
Expected: FAIL — 케이스 1/2에서 "등록되어 있지 않습니다"(현재 notFound) 반환 → assert 실패.

- [ ] **Step 3: Add import to `src/tools/annex.ts`**

`import { getLawSiteBaseUrl } from "../lib/law-url-config.js"` 줄 아래에 추가:
```ts
import { getAnnexFromLawBody } from "./annex-body.js"
```

- [ ] **Step 4: Wire fallback at §130 (빈 licbyl)**

`src/tools/annex.ts`의 다음 블록을:
```ts
    if (annexList.length === 0) {
      return notFoundResponse(
        `"${normalizedLawName}"에 대한 별표/서식이 법제처 DB에 없습니다.`,
```
아래로 교체(앞에 폴백 분기 삽입):
```ts
    if (annexList.length === 0) {
      if (lawType === "law") {
        const fb = await getAnnexFromLawBody(apiClient, normalizedLawName, annexSelector, input.knd)
        if (fb) return fb
      }
      return notFoundResponse(
        `"${normalizedLawName}"에 대한 별표/서식이 법제처 DB에 없습니다.`,
```

- [ ] **Step 5: Wire fallback at §153 (ok:false)**

`src/tools/annex.ts`의 다음 블록을:
```ts
      if (!levelCheck.ok) {
        const siblings = levelCheck.siblingLaws.length > 0
```
아래로 교체(앞에 폴백 분기 삽입):
```ts
      if (!levelCheck.ok) {
        const fb = await getAnnexFromLawBody(apiClient, normalizedLawName, annexSelector, input.knd)
        if (fb) return fb
        const siblings = levelCheck.siblingLaws.length > 0
```

- [ ] **Step 6: Build, then run test to verify it passes**

Run: `npm run build` (expected: exit 0)
Run: `node test/test-annex-body-fallback.cjs`
Expected: PASS — `get_annexes body fallback integration tests passed (3/3)`

- [ ] **Step 7: Run full regression of new annex tests**

Run: `node test/test-annex-law-level.cjs` → PASS (5/5)
Run: `node test/test-annex-handler-bug.cjs` → PASS (3/3)
Run: `node test/test-annex-body-source.cjs` → PASS
Run: `node test/test-annex-body-fallback.cjs` → PASS (3/3)

- [ ] **Step 8: Checkpoint** — 빌드 0 에러 + 위 4개 테스트 모두 통과. (커밋 보류)

---

## Task 5: 라이브 검증 (사람 확인 후) + 커넥터 재시작

**Files:** 없음(검증 단계).

- [ ] **Step 1: 재빌드 확인**

Run: `npm run build` (expected: exit 0)

- [ ] **Step 2: 사용자에게 커넥터 재시작 요청**

`korean-law-local` 서버는 세션 시작 시점 코드를 메모리에 들고 있으므로 Claude Desktop 재시작(또는 커넥터 재연결) 필요. (외부 API 호출 검증은 사람 확인 후 진행.)

- [ ] **Step 3: 라이브 수용 기준 검증 (재시작 후)**

- `get_annexes({ lawName: "건축법 시행령 별표1" })` → "용도별 건축물의 종류" 표 내용 실제 반환 ✅
- `get_annexes({ lawName: "건축법 시행령" })` → 본문 별표 목록 표시 ✅
- `get_annexes({ lawName: "관세법 시행령" })` → 별표 7건 정상(회귀 없음) ✅
- (이미지전용 별표 사례가 있으면) 파일 다운로드·파싱 동작 확인.

- [ ] **Step 4: 최종 보고** — 빌드·모킹·라이브 결과를 사실 기반으로 보고. git 커밋/브랜치/PR은 사용자 결정.

---

## Self-Review (작성자 점검 결과)

- **Spec coverage:** §4.1 데이터 계층 → Task 1·2; §4.2 통합 → Task 4; §5 데이터 흐름(텍스트/목록/이미지전용) → Task 3; §7 테스트(단위/통합/라이브) → Task 1·2·4·5. 모든 스펙 섹션이 태스크에 매핑됨.
- **Placeholder scan:** TBD/TODO 없음. 모든 코드 단계에 실제 코드 포함.
- **Type consistency:** `BodyAnnexUnit`(번호:number, 가지/구분/제목/내용:string, 파일링크?/PDF링크?), `getAnnexFromLawBody(apiClient, normalizedLawName, annexSelector, knd)`, `parseAnnexNumber`/`matchBodyAnnex` 시그니처가 Task 1~4에서 일관됨.
- **알려진 한계(스펙 명시):** 별표 "1의2"(가지번호) 정밀 매칭은 주번호 기준(현 selector 파서 한계). 이미지전용 파일 경로는 라이브 검증으로 커버(모킹 단위 테스트는 텍스트/목록/회귀 중심).
