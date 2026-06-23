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
  // 법제처 별표내용은 [[line, line, ...]] 중첩 배열로 오는 경우가 있어 깊게 평탄화한다.
  // (평탄화 없이 String()하면 내부 배열이 Array.toString의 쉼표로 join되어 줄바꿈이 깨진다)
  const joined = Array.isArray(raw)
    ? raw.flat(Infinity).map((x) => String(x)).join("\n")
    : String(raw)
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
