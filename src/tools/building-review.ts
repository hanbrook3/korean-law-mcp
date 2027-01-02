/**
 * review_building_code — 건축 법규검토 자료 수집
 *
 * 쟁점을 알아보고 지구단위계획 → 조례 → 시행규칙 → 고시 → 시행령 → 법률 원문과 해석례·질의회신·판례를 한 번에 모은다.
 * 결론은 내지 않는다. 무엇을 원문으로 확보했고 무엇을 못 봤는지를 갈래마다 밝히는 것이 이 도구의 일이다.
 */
import { z } from "zod"
import type { LawApiClient } from "../lib/api-client.js"
import type { ToolResponse } from "../lib/types.js"
import { ALL_TOPICS, matchTopics, TOPIC_IDS } from "../lib/building/match.js"
import { collectReview } from "../lib/building/collect.js"
import { renderHeader, renderReview } from "../lib/building/render.js"
import { optionalDateSchema, truncateResponse } from "../lib/schemas.js"
import { withChainDeadline } from "./chains/deadline.js"

export const ReviewBuildingCodeSchema = z.object({
  query: z.string().max(500).describe("검토할 내용 (예: '공동주택 정북일조와 인동간격', '근생 부설주차장 대수')"),
  topic: z.enum(TOPIC_IDS).optional().describe(`쟁점을 바로 지정: ${ALL_TOPICS.map(t => `${t.id}=${t.label}`).join(", ")}`),
  region: z.string().max(60).optional().describe("대지가 있는 지자체. 시·도부터 적는다 (예: '경기도 김포시', '서울특별시 강남구'). 없으면 조례를 보지 못한다"),
  date: optionalDateSchema.describe("적용 기준일 YYYYMMDD. 허가·승인 신청일 등. 법령과 조례를 그날 시행 중이던 판으로 본다. 없으면 현행"),
  keyword: z.string().max(60).optional().describe("해석례·질의회신·판례 검색어를 바꿀 때 (예: '선룸'). 짧은 낱말일수록 잘 찾는다"),
  apiKey: z.string().optional().describe("법제처 Open API 인증키(OC). 사용자가 제공한 경우 전달"),
})

function topicList(query: string): ToolResponse {
  const lines = ALL_TOPICS.map(t => `- ${t.id}: ${t.label}`)
  return {
    content: [{ type: "text", text: `[NOT_FOUND] '${query}'에서 건축 쟁점을 알아보지 못했다. 아래에서 골라 topic 에 넣는다.\n${lines.join("\n")}\n\n목록에 없는 쟁점은 search_law 로 법령을 찾는다.` }],
    isError: true,
  }
}

export async function reviewBuildingCode(apiClient: LawApiClient, input: z.infer<typeof ReviewBuildingCodeSchema>): Promise<ToolResponse> {
  const matched = input.topic ? ALL_TOPICS.filter(t => t.id === input.topic) : matchTopics(input.query)
  const topic = matched[0]
  if (!topic) return topicList(input.query)

  const related = ALL_TOPICS.filter(t => topic.related?.includes(t.id))
  const others = [...new Set([...matched.slice(1, 4), ...related])]
  const review = { topic, query: input.query, region: input.region, date: input.date, keyword: input.keyword, apiKey: input.apiKey }
  const header = renderHeader(input.query, review, others)
  return withChainDeadline([header], async deadline => {
    const sections = await collectReview(apiClient, review, deadline)
    return { content: [{ type: "text", text: truncateResponse(renderReview(header, topic, sections)) }] }
  })
}
