/** 고시·해석례·질의회신·판례·행정심판 */
import { getAdminRule } from "../../tools/admin-rule.js"
import { searchAdminAppeals } from "../../tools/admin-appeals.js"
import { searchInterpretations } from "../../tools/interpretations.js"
import { searchMinistryInterpretations } from "../../tools/ministry-interpretations.js"
import { searchPrecedents } from "../../tools/precedents.js"
import { parseAdminRuleRows } from "../admin-rule-history.js"
import { ministryLabel } from "../cgm-expc-ministries.js"
import { nameKey } from "../law-search.js"
import type { LooseToolResponse } from "../types.js"
import { bodyOf, clip, guard, isNotFound, type Leg, type ReviewContext } from "./leg.js"
import type { AdminRuleRef, BuildingTopic } from "./types.js"

const RULE_MAX = 3_000
const LIST_MAX = 2_500
const DISPLAY = 5

type Source = { title: string; work: () => Promise<Leg[]> }

export function adminRuleLegs(ctx: ReviewContext, refs: readonly AdminRuleRef[]): Source[] {
  return refs.map(ref => ({
    title: ref.name,
    work: () => guard(ref.name, async () => {
      const rows = parseAdminRuleRows(await ctx.api.searchAdminRule({ query: ref.name, display: 20, apiKey: ctx.apiKey }))
      // "공동주택의 화재안전성능기준(NFPC 608)"처럼 뒤에 코드가 붙는 이름이 있다
      const key = nameKey(ref.name)
      const row = rows.find(r => nameKey(r.name) === key) ?? rows.find(r => nameKey(r.name).startsWith(`${key}(`))
      if (!row) return { title: ref.name, status: "check", text: "현행 고시에서 같은 이름을 찾지 못했다. 이름이 바뀌었거나 폐지됐는지 확인한다" }
      const r = await getAdminRule(ctx.api, { id: row.serial, keyword: ref.keyword, max_results: 4, apiKey: ctx.apiKey })
      const text = clip(bodyOf(r), RULE_MAX, `「${row.name}」 일련번호 ${row.serial}`)
      if (r.isError) return { title: ref.name, status: "failed", text }
      const note = ctx.date ? "⚠️ 현행 고시다. 기준일에 시행 중이던 고시는 따로 확인한다\n" : ""
      return { title: `${row.name} — '${ref.keyword}'이(가) 든 부분`, status: ctx.date ? "check" : "ok", text: note + text }
    }),
  }))
}

/** 목록 한 줄마다 붙는 상세링크는 상대 경로라 열리지 않는다 */
const tidy = (text: string): string => text.split("\n").filter(l => !/^\s*(?:링크|상세링크)\s*:/.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim()

function listLeg(ctx: ReviewContext, title: string, queries: readonly string[], open: string, search: (query: string) => Promise<LooseToolResponse>): Source {
  return {
    title,
    work: () => guard(title, async () => {
      for (const query of queries.slice(0, 2)) {
        const r = await search(query)
        const text = bodyOf(r)
        if (!r.isError) return { title: `${title} — 검색어 '${query}'`, status: "ok", text: `${clip(tidy(text), LIST_MAX, open)}\n본문: ${open}` }
        if (!isNotFound(text)) return { title, status: "failed", text: clip(text, 400, open) }
      }
      return { title, status: "empty", text: `검색어: ${queries.slice(0, 2).join(", ")}. 이 검색어로 0건이라는 뜻이고 사례가 없다는 뜻이 아니다` }
    }),
  }
}

export function decisionLegs(ctx: ReviewContext, topic: BuildingTopic, keyword?: string): Source[] {
  const queries = keyword ? [keyword, topic.search[0]] : topic.search
  const base = { display: DISPLAY, page: 1, apiKey: ctx.apiKey }
  return [
    listLeg(ctx, "법제처 법령해석례", queries, 'get_decision_text(domain="interpretation", id=…)',
      query => searchInterpretations(ctx.api, { ...base, query })),
    ...(topic.ministries ?? ["molit"]).map(code =>
      listLeg(ctx, `${ministryLabel(`${code}CgmExpc`)} 질의회신(1차 해석)`, queries, `get_decision_text(domain="ministry", id=…, options={ministry:"${code}"})`,
        query => searchMinistryInterpretations(ctx.api, { ...base, query, ministry: code }))),
    listLeg(ctx, "법원 판례", queries, 'get_decision_text(domain="precedent", id=…)',
      query => searchPrecedents(ctx.api, { ...base, query, search: 2 })),
    listLeg(ctx, "행정심판 재결례", queries, 'get_decision_text(domain="admin_appeal", id=…)',
      query => searchAdminAppeals(ctx.api, { ...base, query })),
  ]
}
