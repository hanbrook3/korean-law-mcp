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
import { LEG_MARK, type Leg, type ReviewContext } from "../lib/building/leg.js"
import { ordinanceLegs } from "../lib/building/ordinances.js"
import { adminRuleLegs, decisionLegs } from "../lib/building/references.js"
import { ambiguousRegion, regionLevels } from "../lib/building/region.js"
import { statuteLegs } from "../lib/building/statutes.js"
import type { BuildingTopic } from "../lib/building/types.js"
import { todayKst } from "../lib/law-lineage.js"
import { formatDateDot, optionalDateSchema, truncateSections } from "../lib/schemas.js"
import { raceDeadline } from "./chain-deadline.js"
import { withChainDeadline } from "./chains/deadline.js"

export const ReviewBuildingCodeSchema = z.object({
  query: z.string().max(500).describe("검토할 내용 (예: '공동주택 정북일조와 인동간격', '근생 부설주차장 대수')"),
  topic: z.enum(TOPIC_IDS).optional().describe(`쟁점을 바로 지정: ${ALL_TOPICS.map(t => `${t.id}=${t.label}`).join(", ")}`),
  region: z.string().max(60).optional().describe("대지가 있는 지자체. 시·도부터 적는다 (예: '경기도 김포시', '서울특별시 강남구'). 없으면 조례를 보지 못한다"),
  date: optionalDateSchema.describe("적용 기준일 YYYYMMDD. 허가·승인 신청일 등. 법령과 조례를 그날 시행 중이던 판으로 본다. 없으면 현행"),
  keyword: z.string().max(60).optional().describe("해석례·질의회신·판례 검색어를 바꿀 때 (예: '선룸'). 짧은 낱말일수록 잘 찾는다"),
  apiKey: z.string().optional().describe("법제처 Open API 인증키(OC). 사용자가 제공한 경우 전달"),
})

type Section = { heading: string; sources: Array<{ title: string; work: () => Promise<Leg[]> }> }

const fixed = (leg: Leg) => ({ title: leg.title, work: async () => [leg] })

function districtPlanLeg(region?: string): Leg {
  return {
    title: "지구단위계획 결정조서·시행지침", status: "check",
    text: `개별 구역의 지침은 법제처 자료에 없어 이 도구로 조회하지 못한다. 구역 안이면 조례보다 먼저 본다.\n확인할 곳: 토지이음(eum.go.kr) 고시정보, ${region ?? "해당 지자체"} 고시문, 사업의 결정도서`,
  }
}

function buildSections(ctx: ReviewContext, topic: BuildingTopic, region?: string, keyword?: string): Section[] {
  const statutes = statuteLegs(ctx, topic.articles)
  const tier = (name: string) => statutes.filter(s => s.tier === name)
  const levels = region ? regionLevels(region) : []
  const ambiguous = ambiguousRegion(levels)
  const ordinances = !topic.ordinances
    ? [fixed({ title: "지자체 조례", status: "check", text: "이 쟁점은 자동 조회할 조례를 정해 두지 않았다. 아래 상위법 원문에 '조례로 정하는'이 있으면 그 조례를 따로 찾는다" })]
    : ambiguous
      ? [fixed({ title: "지자체 조례", status: "check", text: `'${region}'만으로는 어느 지자체인지 알 수 없다: ${ambiguous}. region 에 시·도까지 적어 다시 조회한다` })]
    : levels.length > 0
      ? ordinanceLegs(ctx, levels, topic.ordinances)
      : [fixed({ title: "지자체 조례", status: "check", text: `${region ? `'${region}'에서 지자체 이름을 알아보지 못했다` : "대지 위치(region)가 없어 조회하지 않았다"}. 실제 적용값은 조례에 있으므로 시·도와 시·군·구를 넣어 다시 조회한다` })]
  const all: Section[] = [
    { heading: "1. 지구단위계획", sources: [fixed(districtPlanLeg(region))] },
    { heading: "2. 지자체 조례", sources: ordinances },
    { heading: "3. 시행규칙", sources: tier("시행규칙") },
    { heading: "4. 고시(행정규칙)", sources: adminRuleLegs(ctx, topic.adminRules ?? []) },
    { heading: "5. 시행령", sources: tier("시행령") },
    { heading: "6. 법률", sources: tier("법률") },
    { heading: "7. 해석례·질의회신·판례", sources: decisionLegs(ctx, topic, keyword) },
  ]
  return all.filter(s => s.sources.length > 0)
}

function topicList(query: string): ToolResponse {
  const lines = ALL_TOPICS.map(t => `- ${t.id}: ${t.label}`)
  return {
    content: [{ type: "text", text: `[NOT_FOUND] '${query}'에서 건축 쟁점을 알아보지 못했다. 아래에서 골라 topic 에 넣는다.\n${lines.join("\n")}\n\n목록에 없는 쟁점은 search_law 로 법령을 찾는다.` }],
    isError: true,
  }
}

function footer(topic: BuildingTopic): string {
  const list = (items: readonly string[]) => items.map(i => `- ${i}`).join("\n")
  return [
    `▶ 판정에 필요한 사업 정보\n${list(topic.needs)}`,
    `▶ 놓치기 쉬운 점 (검토 노하우, 법령 원문 아님)\n${list(topic.cautions)}`,
    topic.annexes ? `▶ 함께 열어 볼 별표\n${list(topic.annexes.map(a => `${a} → get_annexes(lawName="${a}")`))}` : "",
    topic.cases ? `▶ 자주 찾는 법제처 해석례 번호\n${topic.cases.join(", ")}\n번호만 적어 둔 것이다. 본문과 회신일자를 확인하기 전에는 근거로 쓰지 않는다. 회신 뒤 법령이 바뀌었는지도 본다` : "",
  ].filter(Boolean).join("\n\n")
}

const RULES = [
  "▶ 답변 작성 규칙",
  "- 확인은 위 순서(지구단위계획 → 조례 → 시행규칙 → 시행령 → 법률)로 하고, 서로 어긋나면 위임 범위와 상위법을 함께 밝힌다",
  "- 원문은 그대로 인용하고 요약·해설은 따로 표시한다. 법령 사실과 주관적 의견을 나눈다",
  "- 📄 항목은 제목만 본 것이다. ⚠️·❌ 항목은 '확인필요'로 적는다. 0건을 '사례 없음'으로 바꿔 쓰지 않는다",
  "- 해석례·판례는 본문을 연 것만 번호, 회신·선고일자, 요지와 함께 인용한다. 목록에 나온 것만으로 관련 있다고 하지 않는다",
].join("\n")

export async function reviewBuildingCode(apiClient: LawApiClient, input: z.infer<typeof ReviewBuildingCodeSchema>): Promise<ToolResponse> {
  const matched = input.topic ? ALL_TOPICS.filter(t => t.id === input.topic) : matchTopics(input.query)
  const topic = matched[0]
  if (!topic) return topicList(input.query)

  const others = matched.slice(1, 4)
  const header = [
    `═══ 건축 법규검토 자료: ${topic.label} ═══`,
    `질문: ${input.query}`,
    `대지 위치: ${input.region ?? "미입력"} / 적용 기준일: ${input.date ? formatDateDot(input.date) : `현행(조회일 ${formatDateDot(todayKst())})`}`,
    ...(input.date ? [] : ["진행 중인 사업이면 허가·승인 신청일의 법령이 적용될 수 있다. 그날을 date 에 넣어 다시 본다"]),
    ...(others.length ? [`함께 걸린 쟁점: ${others.map(t => `${t.label}(topic="${t.id}")`).join(", ")} — 따로 조회한다`] : []),
  ].join("\n")

  return withChainDeadline([header], async deadline => {
    const ctx: ReviewContext = { api: apiClient, apiKey: input.apiKey, date: input.date }
    const sections = buildSections(ctx, topic, input.region, input.keyword)
    const done = await Promise.all(sections.map(async s => ({
      heading: s.heading,
      legs: (await Promise.all(s.sources.map(async src => {
        const r = await raceDeadline(deadline, src.work())
        return r.ok ? r.value : [{ title: src.title, status: "failed" as const, text: "시간 한도 안에 받지 못했다" }]
      }))).flat(),
    })))
    const summary = done.flatMap(s => s.legs.map(l => `- [${s.heading.replace(/^\d+\. /, "")}] ${l.title}: ${LEG_MARK[l.status]}`))
    const body = done.flatMap(s => s.legs.map(l => `▶ ${s.heading} | ${l.title}\n${LEG_MARK[l.status]}\n${l.text}`))
    const text = [header, `▶ 수집 현황\n${summary.join("\n")}`, footer(topic), RULES, ...body].join("\n\n")
    return { content: [{ type: "text", text: truncateSections(text) }] }
  })
}
