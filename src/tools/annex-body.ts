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
