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
import { pickRelevant, splitItems, type ListKind } from "./relevance.js"
import type { AdminRuleRef, BuildingTopic } from "./types.js"

const RULE_MAX = 3_000
const LIST_MAX = 2_500
/** 싣는 건수와, 관련된 것을 고르려고 받아 오는 건수 */
const DISPLAY = 5
const FETCH = 100
const MAX_QUERIES = 3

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

interface ListSpec {
  title: string
  kind: ListKind
  queries: readonly string[]
  open: string
  search: (query: string) => Promise<LooseToolResponse>
}

/** 제목이 쟁점과 맞는 것이 나올 때까지 검색어를 바꿔 본다. 끝내 없으면 받은 건수를 밝히고 확인필요로 둔다 */
function listLeg(ctx: ReviewContext, topic: BuildingTopic, keyword: string | undefined, spec: ListSpec): Source {
  const { title, kind, open } = spec
  const queries = [...new Set(spec.queries)].slice(0, MAX_QUERIES)
  return {
    title,
    work: () => guard(title, async () => {
      const unrelated: string[] = []
      let failure: string | undefined
      for (const query of queries) {
        const r = await spec.search(query)
        const text = bodyOf(r)
        if (r.isError) {
          if (!isNotFound(text)) failure = text
          continue
        }
        const { total, items } = splitItems(text)
        const picked = pickRelevant(items, topic, kind, keyword)
        if (picked.length === 0) {
          unrelated.push(`'${query}' ${total}건`)
          continue
        }
        const scope = total > items.length ? `총 ${total}건 가운데 앞 ${items.length}건을 봤고` : `총 ${total}건`
        const head = `${scope}, 제목이 쟁점과 맞는 ${picked.length}건 중 ${Math.min(picked.length, DISPLAY)}건을 싣는다. 제목으로만 골랐으므로 본문을 열어 확인한다${kind === "case" ? ". 사건명만으로는 이 쟁점을 다뤘는지 알 수 없는 건축 분쟁도 섞여 있다" : ""}`
        return { title: `${title} — 검색어 '${query}'`, status: "list", text: `${head}\n\n${clip(picked.slice(0, DISPLAY).join("\n\n"), LIST_MAX, open)}\n\n본문: ${open}` }
      }
      if (failure) return { title, status: "failed", text: clip(failure, 400, open) }
      if (unrelated.length > 0) {
        return { title, status: "check", text: `검색에는 걸렸으나(${unrelated.join(", ")}) 제목만으로는 이 쟁점의 것을 가리지 못했다. keyword 에 다른 낱말을 넣어 다시 찾는다` }
      }
      return { title, status: "empty", text: `검색어: ${queries.join(", ")}. 이 검색어로 0건이라는 뜻이고 사례가 없다는 뜻이 아니다` }
    }),
  }
}

export function decisionLegs(ctx: ReviewContext, topic: BuildingTopic, keyword?: string): Source[] {
  const lead = keyword ? [keyword] : []
  const queries = [...lead, ...topic.search]
  const caseQueries = [...lead, ...(topic.caseSearch ?? topic.search)]
  const base = { display: FETCH, page: 1, apiKey: ctx.apiKey }
  const leg = (spec: ListSpec) => listLeg(ctx, topic, keyword, spec)
  return [
    leg({
      title: "법제처 법령해석례", kind: "interpretation", queries, open: 'get_decision_text(domain="interpretation", id=…)',
      search: query => searchInterpretations(ctx.api, { ...base, query }),
    }),
    ...(topic.ministries ?? ["molit"]).map(code => leg({
      title: `${ministryLabel(`${code}CgmExpc`)} 질의회신(1차 해석)`, kind: "ministry", queries,
      open: `get_decision_text(domain="ministry", id=…, options={ministry:"${code}"})`,
      search: query => searchMinistryInterpretations(ctx.api, { ...base, query, ministry: code }),
    })),
    leg({
      title: "법원 판례", kind: "case", queries: caseQueries, open: 'get_decision_text(domain="precedent", id=…)',
      search: query => searchPrecedents(ctx.api, { ...base, query, search: 2 }),
    }),
    leg({
      title: "행정심판 재결례", kind: "case", queries: caseQueries, open: 'get_decision_text(domain="admin_appeal", id=…)',
      search: query => searchAdminAppeals(ctx.api, { ...base, query }),
    }),
  ]
}
