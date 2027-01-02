/**
 * 쟁점 하나의 자료를 층위 순서로 모은다. 글로 꾸미는 일은 render.ts 가 한다.
 * 모은 결과는 갈래마다 상태가 붙은 자료라 다른 프로그램(도면 검토·사업성 검토)도 그대로 쓸 수 있다.
 */
import type { LawApiClient } from "../api-client.js"
import { nameKey } from "../law-search.js"
import { queryWordsOf } from "../qna/search.js"
import { getRequestSignal } from "../session-state.js"
import { extractTag, parseSearchXML } from "../xml-parser.js"
import { raceDeadline, type ChainDeadline } from "../../tools/chain-deadline.js"
import { adminRuleLegs, pickCatalog } from "./admin-rules.js"
import { lawAnnexLegs } from "./annexes.js"
import { annexBudget, readBudget, rulePlan } from "./budget.js"
import { guideSources } from "./guides.js"
import { markCut, type Leg, type ReviewContext, type Source } from "./leg.js"
import { ordinanceLegs } from "./ordinances.js"
import { decisionLegs } from "./references.js"
import { caseLegs, dropRepeated } from "./case-leg.js"
import { qnaLegs } from "./qna-leg.js"
import { ambiguousRegion, needsProvince, orgMatches, provinceOnly, regionPlan, type RegionPlan } from "./region.js"
import { resolveTopic } from "./resolve.js"
import { statuteLegs } from "./statutes.js"
import type { ArticleRef, BuildingTopic, OrdinanceRef } from "./types.js"
import { tidy, topicWords, useWords } from "./words.js"

export interface ReviewInput {
  topic: BuildingTopic
  /** 물음. 건축물 용도를 읽어 긴 별표에서 그 부분을 먼저 싣는다 */
  query?: string
  region?: string
  /** YYYYMMDD */
  date?: string
  keyword?: string
  apiKey?: string
}

export interface ReviewSection { heading: string; legs: Leg[] }

const DEFAULT_ORDINANCES: readonly OrdinanceRef[] = [{ kind: "건축" }]
export const ordinancesOf = (topic: BuildingTopic): readonly OrdinanceRef[] => topic.ordinances ?? DEFAULT_ORDINANCES

/** 용도를 적지 않았으면 공동주택으로 보고 고른다. 빠진 부분은 갈래에 이름이 적힌다 */
const usesOf = (input: ReviewInput): string[] => {
  const uses = useWords(input.query ?? "")
  return uses.length > 0 ? uses : ["공동주택", "아파트"]
}

const rulesOf = (input: ReviewInput) =>
  rulePlan(input.topic, !!input.date, max => pickCatalog(input.topic, `${input.query ?? ""} ${input.keyword ?? ""}`, max).length)

/** 늘 보는 조문에 물음의 말로 걸리는 조문을 더하고 용도가 다른 기준을 뺀 목록 */
export const articlesOf = ({ topic, query, keyword, date }: ReviewInput): readonly ArticleRef[] =>
  resolveTopic(topic, query, keyword, !!date).topic.articles

/** 물음이 쟁점의 말을 품었을 때만 쟁점의 말로 호를 고른다. 물음에 없는 말까지 넣으면 고르는 뜻이 없다 */
const askedWords = ({ topic, query = "", keyword = "" }: ReviewInput) => {
  const asked = nameKey(`${query} ${keyword}`)
  return { core: topic.words.filter(w => asked.includes(nameKey(w))), query: queryWordsOf(`${query} ${keyword}`) }
}

const fixed = (leg: Leg): Source => ({ title: leg.title, work: async () => [leg] })

function districtPlanLeg(region?: string): Leg {
  return {
    title: "지구단위계획 결정조서·시행지침", status: "check",
    text: `개별 구역의 지침은 법제처 자료에 없어 이 도구로 조회하지 못한다. 구역 안이면 조례보다 먼저 본다.\n있는 곳: 토지이음(eum.go.kr) 고시정보, ${region ?? "해당 지자체"} 고시문, 사업의 결정도서`,
  }
}

/** "김포시"만 적었으면 시·도를 알아내 시·도 조례까지 볼 수 있게 한다. 못 알아내면 적은 대로 둔다 */
async function withProvince(ctx: ReviewContext, plan: RegionPlan): Promise<RegionPlan> {
  if (!needsProvince(plan) || ambiguousRegion(plan.levels)) return plan
  try {
    const xml = await ctx.api.searchOrdinance({ query: `${plan.levels[0][0]} 건축`, display: 100, knd: "30001", apiKey: ctx.apiKey })
    const orgs = parseSearchXML(xml, "OrdinSearch", "law", c => extractTag(c, "지자체기관명")).items.filter(org => orgMatches(org, plan.levels[0]))
    const [only, ...rest] = [...new Set(orgs)]
    return only && rest.length === 0 ? regionPlan(only, ctx.date) : plan
  } catch (error) {
    if (getRequestSignal()?.aborted) throw error
    return plan
  }
}

function ordinanceSources(ctx: ReviewContext, input: ReviewInput, plan: RegionPlan, words: readonly string[]): Source[] {
  if (ordinancesOf(input.topic).length === 0) return []
  const check = (text: string) => [fixed({ title: "지자체 조례", status: "check", text })]
  if (!input.region) return check("대지 위치(region)가 없어 조회하지 않았다. 실제 적용값은 조례에 있으므로 시·도와 시·군·구를 넣어 다시 조회한다")
  if (plan.levels.length === 0) return check(`'${input.region}'에서 지자체 이름을 알아보지 못했다. 시·도와 시·군·구를 넣어 다시 조회한다`)
  const ambiguous = ambiguousRegion(plan.levels)
  if (ambiguous) return check(`'${input.region}'만으로는 어느 지자체인지 알 수 없다: ${ambiguous}. region 에 시·도까지 적어 다시 조회한다`)
  const wide = provinceOnly(input.region)
  const missed = !wide ? [] : [fixed({
    title: wide.unread.length > 0 ? "시·군·구를 알아보지 못함" : "시·군·구가 없음", status: "check",
    text: `${wide.province} 조례만 찾았다${wide.unread.length > 0 ? `. '${wide.unread.join(" ")}'에서 시·군·구 이름을 알아보지 못했다` : ""}. 시·군·구 조례가 따로 있을 수 있으니 region 을 '${wide.province} ○○구(시·군)'처럼 적어 다시 조회한다`,
  })]
  return [...missed, ...ordinanceLegs(ctx, plan, ordinancesOf(input.topic), words, `${input.query ?? ""} ${input.keyword ?? ""}`)]
}

function sectionSources(ctx: ReviewContext, input: ReviewInput, plan: RegionPlan, notes: readonly Leg[]): Array<{ heading: string; sources: Source[] }> {
  const { topic, keyword } = input
  const words = topicWords(topic, keyword)
  const statutes = [...statuteLegs(ctx, topic.articles, askedWords(input)), ...lawAnnexLegs(ctx, topic, words, usesOf(input))]
  const tier = (name: string) => statutes.filter(s => s.tier === name)
  return [
    { heading: "1. 지구단위계획", sources: [fixed(districtPlanLeg(input.region))] },
    { heading: "2. 지자체 조례", sources: ordinanceSources(ctx, input, plan, words) },
    { heading: "3. 시행규칙", sources: tier("시행규칙") },
    { heading: "4. 고시(행정규칙)", sources: adminRuleLegs(ctx, topic, rulesOf(input), input.query, keyword) },
    { heading: "5. 시행령", sources: tier("시행령") },
    { heading: "6. 법률", sources: tier("법률") },
    { heading: "7. 해석례·질의회신·판례", sources: [...decisionLegs(ctx, topic, keyword, input.query), ...qnaLegs(topic, input.query, keyword), ...caseLegs(topic, input.query, keyword)] },
    { heading: "8. 협회·기관 자료(법령 아님)", sources: guideSources(topic.id) },
    { heading: "9. 조회 범위", sources: notes.map(fixed) },
  ].filter(s => s.sources.length > 0)
}

export async function collectReview(api: LawApiClient, asked: ReviewInput, deadline: ChainDeadline): Promise<ReviewSection[]> {
  const { topic, notes } = resolveTopic(asked.topic, asked.query, asked.keyword, !!asked.date)
  const input = { ...asked, topic }
  const rules = rulesOf(input)
  const ctx: ReviewContext = {
    api, apiKey: input.apiKey, date: input.date,
    reads: { left: readBudget(topic, !!input.date, rules) }, annexReads: { left: annexBudget(topic, !!input.date, rules) },
  }
  const typed = regionPlan(input.region ?? "", input.date)
  const found = await raceDeadline(deadline, withProvince(ctx, typed))
  const sections = sectionSources(ctx, input, found.ok ? found.value : typed, notes)
  return Promise.all(sections.map(async s => ({
    heading: s.heading,
    legs: dropRepeated((await Promise.all(s.sources.map(async src => {
      const r = await raceDeadline(deadline, src.work())
      return r.ok ? r.value : [{ title: src.title, status: "failed" as const, text: "시간 한도 안에 받지 못했다" }]
    }))).flat().map(leg => markCut({ ...leg, text: tidy(leg.text) }))),
  })))
}
