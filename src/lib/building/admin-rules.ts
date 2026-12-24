/** 고시(행정규칙): 정해 둔 것을 열고, 물음에 걸리는 것을 더 열고, 나머지와 새로 찾은 것은 이름을 알린다 */
import { getAdminRule } from "../../tools/admin-rule.js"
import { loadAdminRuleDoc, type AdminRuleDoc } from "../admin-rule-doc.js"
import { parseAdminRuleRows, type AdminRuleVersion } from "../admin-rule-history.js"
import { nameKey } from "../law-search.js"
import { dropRules } from "./annex-table.js"
import { bodyOf, clip, guard, type Leg, type ReviewContext, type Source } from "./leg.js"
import { RULE_CATALOG, type CatalogRule } from "./rule-catalog.js"
import type { AdminRuleRef, BuildingTopic } from "./types.js"

const RULE_MAX = 3_000
const RULE_ANNEX_MAX = 6_000
const FOUND_MAX = 15

/** 고시 별표는 본문 응답에 함께 온다. 따로 조회하지 않고 제목으로 고른다 */
function ruleAnnexLeg(name: string, doc: AdminRuleDoc, pattern: string, note: string): Leg {
  const annexes = doc.annexes ?? []
  const hit = annexes.find(a => a.content && new RegExp(pattern).test(a.title || a.content.slice(0, 100)))
  if (hit) return { title: `${name} 별표 ${hit.title}`, status: note ? "check" : "ok", text: note + clip(dropRules(hit.content), RULE_ANNEX_MAX, `「${name}」 별표`) }
  const titles = annexes.map(a => a.title || a.content.split("\n")[0].slice(0, 40)).filter(Boolean)
  return { title: `${name} 별표`, status: "check", text: `기준이 든 별표를 글로 받지 못했다. ${titles.length ? `받은 별표: ${titles.join(", ")}` : "별표가 응답에 없다"}. 고시 원본 파일을 연다` }
}

/** "공동주택의 화재안전기술기준(NFTC 608)"처럼 뒤에 코드가 붙는 이름이 있다 */
const sameRule = (rowName: string, name: string): boolean => {
  const [row, key] = [nameKey(rowName), nameKey(name)]
  return row === key || row.startsWith(`${key}(`)
}

function ruleLeg(ctx: ReviewContext, ref: AdminRuleRef, keywords: readonly string[]): Source {
  return {
    title: ref.name,
    work: () => guard(ref.name, async () => {
      const rows = parseAdminRuleRows(await ctx.api.searchAdminRule({ query: ref.name, display: 20, apiKey: ctx.apiKey }))
      const row = rows.find(r => nameKey(r.name) === nameKey(ref.name)) ?? rows.find(r => sameRule(r.name, ref.name))
      if (!row) return { title: ref.name, status: "check", text: "현행 고시에서 같은 이름을 찾지 못했다. 이름이 바뀌었거나 폐지됐는지 확인한다" }
      const doc = await loadAdminRuleDoc(ctx.api, row.serial, ctx.apiKey)
      if (!doc.hasContent && !doc.annexes?.some(a => a.content)) {
        const files = doc.attachments.map(a => a.name).join(", ")
        return { title: row.name, status: "check", text: `본문이 첨부파일로만 있어 글을 싣지 못했다${files ? `: ${files}` : ""}. 기준이 이 고시에 있으므로 원본 파일을 연다(일련번호 ${row.serial})` }
      }
      const note = ctx.date ? "⚠️ 현행 고시다. 기준일에 시행 중이던 고시는 따로 확인한다\n" : ""
      let body: Leg = { title: row.name, status: "check", text: `고시를 열었으나 '${keywords.join("', '")}'이(가) 든 곳이 없다. 일련번호 ${row.serial} 전문에서 확인한다` }
      for (const keyword of keywords) {
        const r = await getAdminRule(ctx.api, { id: row.serial, keyword, max_results: 4, apiKey: ctx.apiKey })
        if (bodyOf(r).includes("[NOT_FOUND] 본문에")) continue
        const text = clip(dropRules(bodyOf(r)), RULE_MAX, `「${row.name}」 일련번호 ${row.serial}`)
        if (r.isError) return { title: ref.name, status: "failed", text }
        body = { title: `${row.name} — '${keyword}'이(가) 든 부분`, status: ctx.date ? "check" : "ok", text: note + text }
        break
      }
      return ref.annex ? [body, ruleAnnexLeg(row.name, doc, ref.annex, note)] : body
    }),
  }
}

const textKey = (s: string) => nameKey(s).toLowerCase()

/** 물음에 걸리는 고시. 걸린 말이 길수록 앞에 둔다("간이스프링클러"가 "스프링클러"보다 먼저) */
export function pickCatalog(topic: BuildingTopic, query: string, max: number): Array<{ rule: CatalogRule; keywords: string[] }> {
  const q = textKey(query)
  return (RULE_CATALOG[topic.id] ?? [])
    .map(rule => ({ rule, hits: rule.words.filter(w => q.includes(textKey(w))).sort((a, b) => b.length - a.length) }))
    .filter(r => r.hits.length > 0)
    .sort((a, b) => b.hits[0].length - a.hits[0].length)
    .slice(0, max)
    .map(({ rule, hits }) => ({ rule, keywords: [...new Set([...hits, rule.keyword])] }))
}

/** 기관 안 주차장 운영규정처럼 설계 기준이 아닌 것이 제목 검색에 많이 걸린다 */
const DESIGN_ORG = /국토교통부|소방청|국립소방연구원|보건복지부|기후에너지환경부|산업통상부|행정안전부|과학기술정보통신부/
const NOT_DESIGN = /기준시가|가격|표준계약서|인증기관|시험기관|위탁기관|지정 고시|지정고시|통계|수수료|운영세칙|선정지침|회계|임대료|공모|성능인증 및 제품검사|형식승인|우수품질인증/

export const designRules = (rows: readonly AdminRuleVersion[]): AdminRuleVersion[] =>
  rows.filter(r => DESIGN_ORG.test(r.org) && !NOT_DESIGN.test(r.name))

/** 목록에 없는 고시도 제목으로 찾는다. 열지 않은 것을 숨기지 않는다 */
function othersLeg(ctx: ReviewContext, topic: BuildingTopic, opened: readonly string[], search: string | undefined): Source {
  const title = "이 쟁점에 걸릴 수 있는 다른 고시"
  return {
    title,
    work: () => guard(title, async () => {
      const isOpened = (name: string) => opened.some(o => sameRule(name, o))
      const known = (RULE_CATALOG[topic.id] ?? []).map(r => r.name).filter(name => !isOpened(name))
      const lines = known.length ? [`정해 둔 목록 가운데 열지 않은 것: ${known.join(" / ")}`] : []
      if (search) {
        const xml = await ctx.api.searchAdminRule({ query: search, display: 100, apiKey: ctx.apiKey })
        const found = designRules(parseAdminRuleRows(xml)).filter(r => !isOpened(r.name) && !known.some(k => sameRule(r.name, k)))
        lines.push(found.length
          ? `제목에 '${search}'이(가) 든 현행 고시: ${found.slice(0, FOUND_MAX).map(r => `${r.name}(${r.org}, 일련번호 ${r.serial})`).join(" / ")}${found.length > FOUND_MAX ? ` 외 ${found.length - FOUND_MAX}건` : ""}`
          : `제목에 '${search}'이(가) 든 다른 설계 관련 고시는 찾지 못했다`)
      } else {
        lines.push("조회 한도 때문에 제목 검색은 하지 않았다")
      }
      const pending = known.length > 0 || !search || lines.some(l => l.includes("일련번호"))
      return {
        title: pending ? `${title}(열지 않음)` : title, status: pending ? "check" : "empty",
        text: [...lines, ...(pending ? ["물음과 관련된 것은 execute_tool(tool_name=\"search_admin_rule\", params={query})로 찾아 get_admin_rule 로 연다"] : [])].join("\n"),
      }
    }),
  }
}

export interface RulePlan { extras: number; search: boolean }

export function adminRuleLegs(ctx: ReviewContext, topic: BuildingTopic, plan: RulePlan, query = "", keyword?: string): Source[] {
  const fixed = topic.adminRules ?? []
  const extras = pickCatalog(topic, `${query} ${keyword ?? ""}`, plan.extras)
  const asked = topic.words.find(w => textKey(query).includes(textKey(w)))
  const opened = [...fixed.map(r => r.name), ...extras.map(e => e.rule.name)]
  return [
    ...fixed.map(ref => ruleLeg(ctx, ref, keyword ? [keyword, ref.keyword] : [ref.keyword])),
    ...extras.map(e => ruleLeg(ctx, e.rule, e.keywords)),
    othersLeg(ctx, topic, opened, plan.search ? keyword ?? asked ?? topic.words[0] : undefined),
  ]
}
