/** search_building_qna — 모아 둔 건축 관련 질의회신·해석례 찾기. 법제처에 물어보지 않아 업스트림 한도를 쓰지 않는다 */
import { z } from "zod"
import type { LawApiClient } from "../lib/api-client.js"
import { formatToolError } from "../lib/errors.js"
import { CASE_RULE, QNA_RULE, renderCase, renderQna } from "../lib/qna/render.js"
import { searchQna } from "../lib/qna/search.js"
import { readStatus } from "../lib/qna/refresh.js"
import { loadDb } from "../lib/qna/store.js"
import { TIER_LABEL } from "../lib/qna/types.js"
import { truncateResponse } from "../lib/schemas.js"
import type { ToolResponse } from "../lib/types.js"

export const SearchBuildingQnaSchema = z.object({
  query: z.string().max(300).optional().describe("찾을 내용 (예: '필로티 주차장 바닥면적 산입')"),
  id: z.string().max(80).optional().describe("검색 결과의 [번호]. 주면 그 회신의 전문을 돌려준다"),
  kind: z.enum(["qna", "case"]).default("qna").describe("qna=질의회신·해석례(기본), case=모아 둔 법원 판례"),
  agency: z.string().max(40).optional().describe("회신 기관·책 이름·법원명에 든 말로 좁힌다 (예: '국토교통부', '소방청', '서울특별시')"),
  limit: z.number().int().min(1).max(20).default(8).describe("결과 수 (기본 8)"),
})

const text = (body: string, isError = false): ToolResponse => ({ content: [{ type: "text", text: truncateResponse(body) }], ...(isError ? { isError } : {}) })

export async function searchBuildingQna(_api: LawApiClient, input: z.infer<typeof SearchBuildingQnaSchema>): Promise<ToolResponse> {
  try {
    if (!input.id && !input.query?.trim()) return text("[INVALID_ARGUMENT] query 나 id 가운데 하나를 넣는다", true)
    const isCase = input.kind === "case" || !!input.id?.startsWith("prec-")
    const store = await loadDb(isCase ? "case" : "qna")
    const [name, rule, render] = isCase ? ["판례", CASE_RULE, renderCase] as const : ["질의회신", QNA_RULE, renderQna] as const
    if (!store) return text(`[NOT_CONFIGURED] 이 서버에는 ${name} 데이터베이스가 설치되지 않았다. search_decisions(domain="${isCase ? "precedent" : "interpretation"}")로 법제처 자료를 찾는다`, true)
    if (input.id) {
      const doc = store.docs.find(d => d.rec.id === input.id)
      return doc ? text(`${render(doc.rec, true)}\n\n${rule}`) : text(`[NOT_FOUND] '${input.id}' 번호의 자료가 없다`, true)
    }
    const last = (await readStatus()).result
    const { total, hits } = searchQna(store.docs, { text: input.query!, agency: input.agency, limit: input.limit })
    const size = `모아 둔 ${store.docs.length.toLocaleString("en-US")}건(${store.updated}까지 갱신${last ? `. 정기 갱신: ${last}` : ""})`
    if (total === 0) return text(`[NOT_FOUND] ${size}에서 '${input.query}'에 맞는 것을 찾지 못했다. 짧은 낱말로 다시 찾는다. 사례가 없다는 뜻이 아니다`, true)
    const kinds = [...new Set(hits.map(h => TIER_LABEL[h.doc.rec.tier]))].join(", ")
    return text([`${name} 검색: '${input.query}' — ${size} 가운데 ${total}건, 앞의 ${hits.length}건 (${kinds})`, rule, ...hits.map(h => render(h.doc.rec))].join("\n\n"))
  } catch (error) {
    return formatToolError(error, "search_building_qna")
  }
}
