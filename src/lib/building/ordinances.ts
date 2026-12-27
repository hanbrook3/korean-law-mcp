/** 쟁점의 지자체 조례 조문과 별표 */
import { getAnnexes } from "../../tools/annex.js"
import { cleanHtml } from "../article-parser.js"
import { nameKey } from "../law-search.js"
import { formatDateDot } from "../schemas.js"
import { extractTag, parseSearchXML, toArray } from "../xml-parser.js"
import { tablesToText } from "./annex-table.js"
import { bodyOf, clip, guard, type Leg, type ReviewContext, type Source } from "./leg.js"
import { todayKst } from "../law-lineage.js"
import { CORE_ARTICLE_RE, KIND, kindMatches, OFFICE_ARTICLE_RE, SIDE_ARTICLE_RE } from "./ordinance-kinds.js"
import { orgMatches, type RegionLevel, type RegionPlan } from "./region.js"
import type { OrdinanceKind, OrdinanceRef } from "./types.js"
import { excerpt, mentions } from "./words.js"

const ARTICLE_MAX = 3_500
const ANNEX_MAX = 7_000
const MAX_ARTICLES = 5
/** 제목이 아니라 본문에서 찾은 조문은 쟁점과 멀 수 있어 적게 싣는다 */
const MAX_SCANNED = 4
/** 한 쟁점에 조례가 나뉘어 있는 곳이 있다(설치 조례와 사전점검 조례) */
const MAX_DEDICATED = 2
const TITLE_WEIGHT = 5

interface Row { seq: string; name: string; org: string; efYd: string }
interface Article { title: string; text: string }

async function searchRows(ctx: ReviewContext, level: RegionLevel, kind: OrdinanceKind, date = ctx.date): Promise<{ rows: Row[]; partial: boolean }> {
  const xml = await ctx.api.searchOrdinance({
    query: `${level[level.length - 1]} ${KIND[kind].word}`, display: 100, knd: "30001", apiKey: ctx.apiKey,
    // 기준일이 있으면 연혁에서 그날까지 시행된 판을 최신순으로 받는다
    ...(date ? { nw: "2" as const, efYd: `19000101~${date}`, sort: "efdes" } : {}),
  })
  const parsed = parseSearchXML(xml, "OrdinSearch", "law", c => ({
    seq: extractTag(c, "자치법규일련번호"), name: extractTag(c, "자치법규명"), org: extractTag(c, "지자체기관명"), efYd: extractTag(c, "시행일자"),
  }))
  const rows = parsed.items.filter(r => r.seq && orgMatches(r.org, level) && kindMatches(kind, nameKey(r.name)))
  return { rows, partial: parsed.totalCnt > parsed.items.length }
}

/** 조문이 따르라고 한 이 조례의 별표 번호. "영 별표 1"처럼 다른 법령의 별표는 뺀다 */
export const citedAnnexes = (articles: readonly Article[]): string[] =>
  [...new Set(articles.flatMap(a => [...a.text.matchAll(/(?<![영칙법령」]\s?)별표\s*(?:제\s*)?(\d+)(?:\s*의\s*(\d+))?/g)].map(m => m[2] ? `${m[1]}의${m[2]}` : m[1])))]

/** 별표 전부가 파일 하나에 든 조례가 있다. "〔별표 2〕" 머리에서 나눈다 */
export function splitBundle(text: string): Array<{ no: string; text: string }> {
  return text.split(/\n(?=[ \t#]*[[〔【<〈]\s*별표\s*(?:제\s*)?\d)/).flatMap(part => {
    const m = part.match(/^[ \t#]*[[〔【<〈]\s*별표\s*(?:제\s*)?(\d+)(?:호)?(?:\s*의\s*(\d+))?/)
    return m ? [{ no: m[2] ? `${m[1]}의${m[2]}` : m[1], text: part.trim() }] : []
  })
}

async function annexLeg(ctx: ReviewContext, row: Row, titles: string[], pattern: string, cited: readonly string[]): Promise<Leg | undefined> {
  const forms = titles.filter(t => !/서식|별지/.test(t))
  const re = new RegExp(pattern)
  const numberOf = (t: string) => { const m = t.match(/별표\s*(?:제\s*)?(\d+)(?:호)?(?:\s*의\s*(\d+))?/); return m && (m[2] ? `${m[1]}의${m[2]}` : m[1]) }
  const hit = forms.find(t => re.test(t)) ?? forms.find(t => cited.includes(numberOf(t) ?? ""))
  const bundled = !hit && forms.some(t => /^[[〔]?\s*별표\s*[\]〕]?$/.test(t))
  if (!hit && !bundled) {
    return cited.length === 0 ? undefined : { title: `${row.name} 별표 ${cited.join("·")}`, status: "check", text: `조문이 이 별표를 따르게 하지만 별표를 찾지 못했다. 기준 수치가 여기 있으므로 원본을 연다. 받은 별표: ${titles.join(", ") || "없음"}` }
  }
  const annexNo = hit && numberOf(hit)
  const title = `${row.name} ${hit ?? "별표"}`
  const pick = bundled ? { bylSeq: "000100" } : annexNo ? { annexNo } : { query: hit }
  const r = await getAnnexes(ctx.api, { lawName: row.name, ...pick, ...(ctx.date ? { date: ctx.date } : {}), apiKey: ctx.apiKey })
  if (r.isError) return { title, status: "check", text: `별표 본문을 받지 못했다. 기준 수치가 여기 있으므로 원본을 연다\n${clip(bodyOf(r), 400, title)}` }
  const text = tablesToText(bodyOf(r))
  const how = `get_annexes(lawName="${row.name}"${annexNo ? `, annexNo="${annexNo}"` : ""})`
  if (!bundled) return { title, status: "ok", text: clip(text, ANNEX_MAX, how) }
  const parts = splitBundle(text)
  const part = parts.find(p => re.test(p.text.slice(0, 600))) ?? parts.find(p => cited.includes(p.no))
  if (part) return { title: `${title} ${part.no}`, status: "ok", text: clip(part.text, ANNEX_MAX, how) }
  return { title, status: "check", text: `별표 파일에서 해당 기준을 가려내지 못했다. 앞부분만 싣는다\n${clip(text, 1_500, how)}` }
}

/** 조문이 따르라고 한 별표 가운데 연 것을 뺀다 */
export const unopenedAnnexes = (cited: readonly string[], opened: string): string[] =>
  cited.filter(no => !new RegExp(`(?:별표[^\\d]*|·|\\s)${no}(?!\\d|의)`).test(opened))

const citedLeg = (row: Row, head: string, nos: readonly string[]): Leg => ({
  title: `${head} 별표 ${nos.join("·")}`, status: "check",
  text: `위 조문이 이 별표를 따르게 한다. 아직 열지 않았다: ${nos.map(no => `get_annexes(lawName="${row.name}", annexNo="${no}")`).join(", ")}`,
})

type Picked = { how: "title" | "whole" | "body"; articles: Article[] }

/** 제목으로 찾고, 없으면 전용 조례는 앞 조문부터, 그 밖의 조례는 본문에서 쟁점의 말로 찾는다 */
export function pickArticles(all: readonly Article[], ref: OrdinanceRef, words: readonly string[], broad = false): Picked {
  const live = all.filter(a => a.title && !/^삭제/.test(a.title))
  const wanted = (ref.titles ?? []).map(nameKey)
  const byTitle = live.filter(a => wanted.some(w => nameKey(a.title).includes(w)))
  if (byTitle.length > 0) return { how: "title", articles: byTitle }
  if (KIND[ref.kind].dedicated && !broad) {
    const useful = live.filter(a => !SIDE_ARTICLE_RE.test(nameKey(a.title)))
    const isCore = (a: Article) => CORE_ARTICLE_RE.test(a.title)
    return { how: "whole", articles: [...useful.filter(isCore), ...useful.filter(a => !isCore(a))] }
  }
  const scan = broad ? KIND[ref.kind].broadWords ?? words : words
  const scored = live
    .map((a, i) => ({ a, i, score: mentions(a.title, scan) * TITLE_WEIGHT + mentions(a.text, scan) }))
    .filter(x => x.score > 0 && !/^(?:목적|정의|.*책무)$/.test(nameKey(x.a.title)))
    // 쟁점의 말이 제목에 없는 행정 절차 조문은 규모를 적느라 그 말을 스쳤을 뿐이다
    .filter(x => mentions(x.a.title, scan) > 0 || !OFFICE_ARTICLE_RE.test(nameKey(x.a.title)))
    .sort((x, y) => y.score - x.score || x.i - y.i)
  return { how: "body", articles: scored.map(x => x.a) }
}

async function readOrdinance(ctx: ReviewContext, row: Row, ref: OrdinanceRef, words: readonly string[]): Promise<Leg[]> {
  const head = `${row.name} (${row.org}, 시행 ${formatDateDot(row.efYd)})`
  const svc = JSON.parse(await ctx.api.getOrdinance(row.seq, undefined, ctx.apiKey))?.LawService
  if (!svc) return [{ title: head, status: "failed", text: "본문이 비어 왔다" }]
  const all = toArray<{ 조제목?: unknown; 조내용?: unknown }>(svc.조문?.조)
    .map(a => ({ title: String(a.조제목 ?? "").trim(), text: cleanHtml(String(a.조내용 ?? "")) }))
  const { how, articles } = pickArticles(all, ref, words, KIND[ref.kind].broad?.test(nameKey(row.name)))
  const max = how === "body" ? MAX_SCANNED : MAX_ARTICLES
  const legs: Leg[] = articles.slice(0, max).map(a => ({
    title: `${head} ${a.title}${how === "body" ? " (본문에서 찾은 조문)" : ""}`, status: "ok",
    text: how === "body" && a.text.length > ARTICLE_MAX
      ? `${excerpt(a.text, words, ARTICLE_MAX)}\n✂️ 쟁점의 말이 든 대목만 실었다`
      : clip(a.text, ARTICLE_MAX, `${row.name} ${a.title}`),
  }))
  if (articles.length > max) {
    legs.push({ title: `${head} 싣지 않은 조문`, status: "check", text: `관련될 수 있는 조문이 더 있다: ${articles.slice(max, max + 20).map(a => a.title).join(", ")}` })
  }
  const cited = citedAnnexes(articles.slice(0, max))
  if (ref.annex) {
    const titles = toArray<{ 별표제목?: unknown }>(svc.별표?.별표단위).map(u => String(u?.별표제목 ?? "").trim())
    const leg = await annexLeg(ctx, row, titles, ref.annex, cited)
    if (leg) legs.push(leg)
    const rest = leg ? unopenedAnnexes(cited, leg.title) : []
    if (rest.length > 0) legs.push(citedLeg(row, head, rest))
  } else if (cited.length > 0) legs.push(citedLeg(row, head, cited))
  if (legs.length > 0) return legs
  if (all.length === 0) return [{ title: head, status: "check", text: "조례는 찾았으나 조문을 읽지 못했다" }]
  return [{ title: head, status: "absent", text: `조문 ${all.length}개를 모두 훑었으나 이 쟁점의 말이 든 조문이 없다. 조례에 따로 정한 것이 없으면 상위법 기준을 적용한다` }]
}

/** 목록이 시행 전인 개정본만 줄 때가 있다. 오늘 시행 중인 판을 연혁에서 찾아 읽고, 개정이 예정됐다고 알린다 */
async function readInForce(ctx: ReviewContext, level: RegionLevel, row: Row, ref: OrdinanceRef, words: readonly string[]): Promise<Leg[]> {
  const today = todayKst()
  if (ctx.date || row.efYd <= today) return readOrdinance(ctx, row, ref, words)
  const { rows } = await searchRows(ctx, level, ref.kind, today)
  const now = rows.find(r => nameKey(r.name) === nameKey(row.name) && r.efYd <= today)
  const when = formatDateDot(row.efYd)
  if (!now) return (await readOrdinance(ctx, row, ref, words)).map(l => ({ ...l, status: l.status === "failed" ? l.status : "check", text: `⚠️ ${when}부터 시행하는 판이다. 지금 시행 중인 판은 찾지 못했다\n${l.text}` }))
  return [...await readOrdinance(ctx, now, ref, words), { title: `${row.name} 시행 예정 개정`, status: "check", text: `${when}부터 개정본이 시행된다. 신청 시기가 그 뒤면 region 은 그대로 두고 date 에 그날을 넣어 다시 본다` }]
}

function levelsFor(ref: OrdinanceRef, plan: RegionPlan): RegionLevel[] {
  // 용도지역 건폐율·용적률은 광역시 조례가 정한다. 자치구에는 도시계획 조례가 없다
  if (ref.kind === "도시계획") return plan.levels.slice(-1)
  const top = plan.levels[plan.levels.length - 1]
  return (KIND[ref.kind].upper || ref.upper) && top.length > 1 ? [...plan.levels, [top[0]]] : [...plan.levels]
}

async function oneLevel(ctx: ReviewContext, title: string, level: RegionLevel, legacy: readonly string[], ref: OrdinanceRef, words: readonly string[]): Promise<Leg | Leg[]> {
  const spec = KIND[ref.kind]
  let { rows, partial } = await searchRows(ctx, level, ref.kind)
  let note = ""
  for (const old of level.length === 1 ? legacy : []) {
    if (rows.length > 0) break
    const before = await searchRows(ctx, [old], ref.kind)
    rows = before.rows
    partial ||= before.partial
    if (rows.length > 0) note = `⚠️ 통합 전 ${old}의 조례다. 통합 뒤에도 적용되는지 경과조치를 확인한다\n`
  }
  const orgs = [...new Set(rows.map(r => r.org))]
  if (orgs.length > 1 && level.length === 1) return { title, status: "check", text: `같은 이름의 지자체가 여럿이다: ${orgs.join(", ")}. region 에 시·도까지 적어 다시 조회한다` }
  if (rows.length === 0) {
    if (!spec.universal && !partial) return { title, status: "absent", text: `'${spec.word}'(으)로 자치법규를 모두 훑었으나 이 지자체에는 이런 이름의 조례가 없다. 다른 조례로 합쳐진 것이 없으면 상위법 기준을 적용한다` }
    return { title, status: "check", text: `이 이름의 조례를 찾지 못했다${partial ? "(검색 결과가 100건을 넘어 일부만 봤다)" : ""}. 조례가 없다는 뜻이 아니다. 이름을 바꿔 다시 찾는다` }
  }
  const named = rows.filter((r, i) => rows.findIndex(x => nameKey(x.name) === nameKey(r.name)) === i)
  const narrow = named.filter(r => !spec.broad?.test(nameKey(r.name)))
  const distinct = narrow.length > 0 ? narrow : named
  const legs: Leg[] = []
  for (const row of distinct.slice(0, spec.dedicated ? MAX_DEDICATED : 1)) legs.push(...await readInForce(ctx, level, row, ref, words))
  return note ? legs.map(l => ({ ...l, status: l.status === "ok" ? "check" : l.status, text: note + l.text })) : legs
}

export function ordinanceLegs(ctx: ReviewContext, plan: RegionPlan, refs: readonly OrdinanceRef[], words: readonly string[]): Source[] {
  return refs.flatMap(ref => levelsFor(ref, plan).map(level => {
    const title = `${level.join(" ")} ${ref.kind} 조례`
    return { title, work: () => guard(title, () => oneLevel(ctx, title, level, plan.legacy, ref, words)) }
  }))
}
