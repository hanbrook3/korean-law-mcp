/** 쟁점의 지자체 조례 조문과 별표 */
import { getAnnexes } from "../../tools/annex.js"
import { cleanHtml } from "../article-parser.js"
import { nameKey } from "../law-search.js"
import { formatDateDot } from "../schemas.js"
import { extractTag, parseSearchXML, toArray } from "../xml-parser.js"
import { tablesToText } from "./annex-table.js"
import { bodyOf, clip, guard, type Leg, type ReviewContext, type Source } from "./leg.js"
import { KIND, kindMatches, SIDE_ARTICLE_RE } from "./ordinance-kinds.js"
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

async function searchRows(ctx: ReviewContext, level: RegionLevel, kind: OrdinanceKind): Promise<{ rows: Row[]; partial: boolean }> {
  const xml = await ctx.api.searchOrdinance({
    query: `${level[level.length - 1]} ${KIND[kind].word}`, display: 100, knd: "30001", apiKey: ctx.apiKey,
    // 기준일이 있으면 연혁에서 그날까지 시행된 판을 최신순으로 받는다
    ...(ctx.date ? { nw: "2" as const, efYd: `19000101~${ctx.date}`, sort: "efdes" } : {}),
  })
  const parsed = parseSearchXML(xml, "OrdinSearch", "law", c => ({
    seq: extractTag(c, "자치법규일련번호"), name: extractTag(c, "자치법규명"), org: extractTag(c, "지자체기관명"), efYd: extractTag(c, "시행일자"),
  }))
  const rows = parsed.items.filter(r => r.seq && orgMatches(r.org, level) && kindMatches(kind, nameKey(r.name)))
  return { rows, partial: parsed.totalCnt > parsed.items.length }
}

async function annexLeg(ctx: ReviewContext, row: Row, titles: string[], pattern: string): Promise<Leg | undefined> {
  const hit = titles.find(t => new RegExp(pattern).test(t) && !/서식/.test(t))
  if (!hit) return undefined
  const no = hit.match(/별표\s*(?:제\s*)?(\d+)(?:호)?(?:\s*의\s*(\d+))?/)
  const annexNo = no ? `${no[1]}${no[2] ? `의${no[2]}` : ""}` : undefined
  const title = `${row.name} ${hit}`
  const r = await getAnnexes(ctx.api, { lawName: row.name, ...(annexNo ? { annexNo } : { query: hit }), ...(ctx.date ? { date: ctx.date } : {}), apiKey: ctx.apiKey })
  if (r.isError) return { title, status: "check", text: `별표 본문을 받지 못했다. 기준 수치가 여기 있으므로 원본을 연다\n${clip(bodyOf(r), 400, title)}` }
  return { title, status: "ok", text: clip(tablesToText(bodyOf(r)), ANNEX_MAX, `get_annexes(lawName="${row.name}"${annexNo ? `, annexNo="${annexNo}"` : ""})`) }
}

type Picked = { how: "title" | "whole" | "body"; articles: Article[] }

/** 제목으로 찾고, 없으면 전용 조례는 앞 조문부터, 그 밖의 조례는 본문에서 쟁점의 말로 찾는다 */
export function pickArticles(all: readonly Article[], ref: OrdinanceRef, words: readonly string[]): Picked {
  const live = all.filter(a => a.title && !/^삭제/.test(a.title))
  const wanted = (ref.titles ?? []).map(nameKey)
  const byTitle = live.filter(a => wanted.some(w => nameKey(a.title).includes(w)))
  if (byTitle.length > 0) return { how: "title", articles: byTitle }
  if (KIND[ref.kind].dedicated) return { how: "whole", articles: live.filter(a => !SIDE_ARTICLE_RE.test(nameKey(a.title))) }
  const scored = live
    .map((a, i) => ({ a, i, score: mentions(a.title, words) * TITLE_WEIGHT + mentions(a.text, words) }))
    .filter(x => x.score > 0 && !/^(?:목적|정의)$/.test(nameKey(x.a.title)))
    .sort((x, y) => y.score - x.score || x.i - y.i)
  return { how: "body", articles: scored.map(x => x.a) }
}

async function readOrdinance(ctx: ReviewContext, row: Row, ref: OrdinanceRef, words: readonly string[]): Promise<Leg[]> {
  const head = `${row.name} (${row.org}, 시행 ${formatDateDot(row.efYd)})`
  const svc = JSON.parse(await ctx.api.getOrdinance(row.seq, undefined, ctx.apiKey))?.LawService
  if (!svc) return [{ title: head, status: "failed", text: "본문이 비어 왔다" }]
  const all = toArray<{ 조제목?: unknown; 조내용?: unknown }>(svc.조문?.조)
    .map(a => ({ title: String(a.조제목 ?? "").trim(), text: cleanHtml(String(a.조내용 ?? "")) }))
  const { how, articles } = pickArticles(all, ref, words)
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
  if (ref.annex) {
    const titles = toArray<{ 별표제목?: unknown }>(svc.별표?.별표단위).map(u => String(u?.별표제목 ?? "").trim())
    const leg = await annexLeg(ctx, row, titles, ref.annex)
    if (leg) legs.push(leg)
  }
  if (legs.length > 0) return legs
  if (all.length === 0) return [{ title: head, status: "check", text: "조례는 찾았으나 조문을 읽지 못했다" }]
  return [{ title: head, status: "absent", text: `조문 ${all.length}개를 모두 훑었으나 이 쟁점의 말이 든 조문이 없다. 조례에 따로 정한 것이 없으면 상위법 기준을 적용한다` }]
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
    if (!spec.universal && !partial) return { title, status: "absent", text: `'${spec.word}'(으)로 자치법규를 모두 훑었으나 이 지자체에는 해당 조례가 없다. 상위법 기준을 적용한다` }
    return { title, status: "check", text: `이 이름의 조례를 찾지 못했다${partial ? "(검색 결과가 100건을 넘어 일부만 봤다)" : ""}. 조례가 없다는 뜻이 아니다. 이름을 바꿔 다시 찾는다` }
  }
  const distinct = rows.filter((r, i) => rows.findIndex(x => nameKey(x.name) === nameKey(r.name)) === i)
  const legs: Leg[] = []
  for (const row of distinct.slice(0, spec.dedicated ? MAX_DEDICATED : 1)) legs.push(...await readOrdinance(ctx, row, ref, words))
  return note ? legs.map(l => ({ ...l, status: l.status === "ok" ? "check" : l.status, text: note + l.text })) : legs
}

export function ordinanceLegs(ctx: ReviewContext, plan: RegionPlan, refs: readonly OrdinanceRef[], words: readonly string[]): Source[] {
  return refs.flatMap(ref => levelsFor(ref, plan).map(level => {
    const title = `${level.join(" ")} ${ref.kind} 조례`
    return { title, work: () => guard(title, () => oneLevel(ctx, title, level, plan.legacy, ref, words)) }
  }))
}
