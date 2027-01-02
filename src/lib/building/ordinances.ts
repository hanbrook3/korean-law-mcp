/** 쟁점의 지자체 조례 조문과 별표 */
import { cleanHtml } from "../article-parser.js"
import { nameKey } from "../law-search.js"
import { formatDateDot } from "../schemas.js"
import { extractTag, parseSearchXML, toArray } from "../xml-parser.js"
import { clip, guard, type Leg, type ReviewContext, type Source } from "./leg.js"
import { todayKst } from "../law-lineage.js"
import { CORE_ARTICLE_RE, KIND, kindMatches, OFFICE_ARTICLE_RE, SIDE_ARTICLE_RE } from "./ordinance-kinds.js"
import { addendaLegs } from "./ordinance-addenda.js"
import { annexUnits, ordinanceAnnexLegs, type OrdinanceRow as Row } from "./ordinance-annex.js"
import { isDistrict, orgMatches, type RegionLevel, type RegionPlan } from "./region.js"
import type { OrdinanceKind, OrdinanceRef } from "./types.js"
import { excerpt, mentions } from "./words.js"

/** 서울 도시계획 조례 제51조(용적률의 완화)가 4,500자쯤이고 한시 완화가 맨 끝 호에 있다 */
const ARTICLE_MAX = 5_500
const MAX_ARTICLES = 7
/** 제목이 아니라 본문에서 찾은 조문은 쟁점과 멀 수 있어 적게 싣는다 */
const MAX_SCANNED = 4
/** 한 쟁점에 조례가 나뉘어 있는 곳이 있다(설치 조례와 사전점검 조례) */
const MAX_DEDICATED = 2
const TITLE_WEIGHT = 5
/** 본문에서만 찾은 조문은 이 글자 수마다 쟁점의 말이 한 번은 나와야 그 쟁점을 다룬 것으로 본다 */
const CHARS_PER_MENTION = 400
/** 이름 검색이 100건을 넘을 때 더 넘겨 볼 쪽 */
const MAX_PAGES = 4

interface Article { title: string; text: string }

async function searchRows(ctx: ReviewContext, level: RegionLevel, kind: OrdinanceKind, date = ctx.date): Promise<{ rows: Row[]; partial: boolean }> {
  let seen = 0
  for (let page = 1; ; page++) {
    const xml = await ctx.api.searchOrdinance({
      query: `${level[level.length - 1]} ${KIND[kind].word}`, display: 100, page, knd: "30001", apiKey: ctx.apiKey,
      // 기준일이 있으면 연혁에서 그날까지 시행된 판을 최신순으로 받는다
      ...(date ? { nw: "2" as const, efYd: `19000101~${date}`, sort: "efdes" } : {}),
    })
    const parsed = parseSearchXML(xml, "OrdinSearch", "law", c => ({
      seq: extractTag(c, "자치법규일련번호"), name: extractTag(c, "자치법규명"), org: extractTag(c, "지자체기관명"), efYd: extractTag(c, "시행일자"),
    }))
    seen += parsed.items.length
    const rows = parsed.items.filter(r => r.seq && orgMatches(r.org, level) && kindMatches(kind, nameKey(r.name)))
    const more = parsed.totalCnt > seen && parsed.items.length > 0
    // 찾았으면 더 넘기지 않는다. 못 찾았을 때만 뒤쪽까지 본다
    if (rows.length > 0 || !more || page >= MAX_PAGES) return { rows, partial: more }
  }
}

/** 별표 앞에 다른 법령이나 고시의 이름이 바로 온다: "영 별표 1", "「…기준」(이하 …) 별표 5" */
const OTHER_LAW = /(?:[」영칙법령]|」\s*\([^)]{0,60}\))(?:의)?\s*$/
/** "영 제3조의5 및 별표 1"은 영의 별표 1 이다. 조례 자신의 별표가 아니다(서울시 건축 조례 제3조의2) */
const OTHER_ARTICLE = /(?:^|[\s(,」ㆍ·]|같은\s?)(?:영|규칙|법|시행령|시행규칙|[가-힣]{2,}법)\s*제\d+조(?:의\d+)?(?:제\d+[항호](?:의\d+)?)*(?:[가-힣]목)?\s*(?:및|또는|과|와|,|ㆍ|·)\s*$/

/** 조문이 따르라고 한 이 조례의 별표 번호. 다른 법령과 고시의 별표는 뺀다. 고시는 줄인 이름(이하 "대가기준"이라 한다)으로도 부른다 */
export const citedAnnexes = (articles: readonly Article[]): string[] => {
  const short = articles.flatMap(a => [...a.text.matchAll(/이하\s*["“”'‘’]([^"“”'‘’]{2,20})["“”'‘’]/g)].map(m => m[1])).filter(name => !name.endsWith("조례"))
  const isOther = (before: string) => OTHER_LAW.test(before) || OTHER_ARTICLE.test(before) || short.some(name => before.replace(/의?\s*$/, "").endsWith(name))
  return [...new Set(articles.flatMap(a => [...a.text.matchAll(/별표\s*(?:제\s*)?(\d+)(?:\s*의\s*(\d+))?/g)]
    .filter(m => !isOther(a.text.slice(Math.max(0, m.index - 90), m.index)))
    .map(m => m[2] ? `${m[1]}의${m[2]}` : m[1])))]
}

export interface Picked {
  how: "title" | "whole" | "body"
  articles: Article[]
  /** 쟁점의 말이 스쳤을 뿐이라 싣지 않은 조문 */
  passing?: string[]
}

/** 제목으로 찾고, 없으면 전용 조례는 앞 조문부터, 그 밖의 조례는 본문에서 쟁점의 말로 찾는다 */
export function pickArticles(all: readonly Article[], ref: OrdinanceRef, words: readonly string[], broad = false): Picked {
  const live = all.filter(a => a.title && !/^삭제/.test(a.title))
  const wanted = (ref.titles ?? []).map(nameKey)
  // 앞에 적은 제목이 먼저다. 조문이 많은 조례에서 정작 용적률 조문이 뒤로 밀려 빠지지 않게 한다
  const rankOf = (a: Article) => wanted.findIndex(w => nameKey(a.title).includes(w))
  const byTitle = live.filter(a => rankOf(a) >= 0).map((a, i) => ({ a, i })).sort((x, y) => rankOf(x.a) - rankOf(y.a) || x.i - y.i).map(x => x.a)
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
  const isAbout = (a: Article) => mentions(a.title, scan) > 0 || mentions(a.text, scan) * CHARS_PER_MENTION >= a.text.length
  const passing = scored.filter(x => !isAbout(x.a)).map(x => x.a.title)
  return { how: "body", articles: scored.filter(x => isAbout(x.a)).map(x => x.a), ...(passing.length > 0 ? { passing } : {}) }
}

async function readOrdinance(ctx: ReviewContext, row: Row, ref: OrdinanceRef, words: readonly string[], query: string): Promise<Leg[]> {
  const head = `${row.name} (${row.org}, 시행 ${formatDateDot(row.efYd)})`
  const svc = JSON.parse(await ctx.api.getOrdinance(row.seq, undefined, ctx.apiKey))?.LawService
  if (!svc) return [{ title: head, status: "failed", text: "본문이 비어 왔다" }]
  const all = toArray<{ 조제목?: unknown; 조내용?: unknown }>(svc.조문?.조)
    .map(a => ({ title: String(a.조제목 ?? "").trim(), text: cleanHtml(String(a.조내용 ?? "")) }))
  const { how, articles, passing } = pickArticles(all, ref, words, KIND[ref.kind].broad?.test(nameKey(row.name)))
  const max = how === "body" ? MAX_SCANNED : MAX_ARTICLES
  const legs: Leg[] = articles.slice(0, max).map(a => ({
    title: `${head} ${a.title}${how === "body" ? " (본문에서 찾은 조문)" : ""}`, status: "ok",
    text: how === "body" && a.text.length > ARTICLE_MAX
      ? `${excerpt(a.text, words, ARTICLE_MAX)}\n✂️ 쟁점의 말이 든 대목만 실었다`
      : clip(a.text, ARTICLE_MAX, `${row.name} ${a.title}`),
  }))
  if (articles.length > max) {
    legs.push({ title: `${head} 싣지 않은 조문`, status: "note", text: `제목이나 본문에 쟁점의 말이 든 조문이 더 있다: ${articles.slice(max, max + 20).map(a => a.title).join(", ")}` })
  }
  legs.push(...addendaLegs(head, svc.부칙, articles, ctx.date ?? todayKst()))
  legs.push(...await ordinanceAnnexLegs(ctx, row, annexUnits(svc), { pattern: ref.annex, cited: citedAnnexes(articles.slice(0, max)), words, query }))
  if (legs.length > 0) return legs
  if (all.length === 0) return [{ title: head, status: "check", text: "조례는 찾았으나 조문을 읽지 못했다" }]
  return [{ title: head, status: "absent", text: `조문 ${all.length}개를 모두 훑었으나 이 쟁점을 정한 조문이 없다. 조례에 따로 정한 것이 없으므로 상위법 기준을 적용한다${passing ? `. 다른 일을 정하면서 쟁점의 말만 나온 조문: ${passing.slice(0, 10).join(", ")}` : ""}` }]
}

/** 목록이 시행 전인 개정본만 줄 때가 있다. 오늘 시행 중인 판을 연혁에서 찾아 읽고, 개정이 예정됐다고 알린다 */
async function readInForce(ctx: ReviewContext, level: RegionLevel, row: Row, ref: OrdinanceRef, words: readonly string[], query: string): Promise<Leg[]> {
  const today = todayKst()
  if (ctx.date || row.efYd <= today) return readOrdinance(ctx, row, ref, words, query)
  const { rows } = await searchRows(ctx, level, ref.kind, today)
  const now = rows.find(r => nameKey(r.name) === nameKey(row.name) && r.efYd <= today)
  const when = formatDateDot(row.efYd)
  if (!now) return (await readOrdinance(ctx, row, ref, words, query)).map(l => ({ ...l, status: l.status === "failed" ? l.status : "check", text: `⚠️ ${when}부터 시행하는 판이다. 지금 시행 중인 판은 찾지 못했다\n${l.text}` }))
  return [...await readOrdinance(ctx, now, ref, words, query), { title: `${row.name} 시행 예정 개정`, status: "note", text: `${when}부터 개정본이 시행된다. 신청 시기가 그 뒤면 region 은 그대로 두고 date 에 그날을 넣어 다시 본다` }]
}

function levelsFor(ref: OrdinanceRef, plan: RegionPlan): RegionLevel[] {
  // 용도지역 건폐율·용적률은 광역시 조례가 정한다. 자치구에는 도시계획 조례가 없다
  if (ref.kind === "도시계획") return plan.levels.slice(-1)
  const top = plan.levels[plan.levels.length - 1]
  return (KIND[ref.kind].upper || ref.upper) && top.length > 1 ? [...plan.levels, [top[0]]] : [...plan.levels]
}

async function oneLevel(ctx: ReviewContext, title: string, level: RegionLevel, legacy: readonly string[], ref: OrdinanceRef, words: readonly string[], query: string): Promise<Leg | Leg[]> {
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
    if (!partial && ref.kind !== "주차장" && isDistrict(level)) return { title, status: "absent", text: `'${spec.word}'(으)로 이 자치구의 자치법규를 모두 훑었으나 ${ref.kind} 조례를 따로 두지 않았다. 함께 실은 ${level[0]} 조례를 적용한다` }
    if (!spec.universal && !partial) return { title, status: "absent", text: `'${spec.word}'(으)로 자치법규를 모두 훑었으나 이 지자체에는 이런 이름의 조례가 없다. 다른 조례로 합쳐진 것이 없으면 상위법 기준을 적용한다` }
    return { title, status: "check", text: `이 이름의 조례를 찾지 못했다${partial ? "(검색 결과가 많아 일부만 봤다)" : ""}. 조례가 없다는 뜻이 아니다. 이름을 바꿔 다시 찾는다` }
  }
  const named = rows.filter((r, i) => rows.findIndex(x => nameKey(x.name) === nameKey(r.name)) === i)
  const narrow = named.filter(r => !spec.broad?.test(nameKey(r.name)))
  const distinct = narrow.length > 0 ? narrow : named
  const legs: Leg[] = []
  for (const row of distinct.slice(0, spec.dedicated ? MAX_DEDICATED : 1)) legs.push(...await readInForce(ctx, level, row, ref, words, query))
  return note ? legs.map(l => ({ ...l, status: l.status === "ok" ? "check" : l.status, text: note + l.text })) : legs
}

export function ordinanceLegs(ctx: ReviewContext, plan: RegionPlan, refs: readonly OrdinanceRef[], words: readonly string[], query = ""): Source[] {
  return refs.flatMap(ref => levelsFor(ref, plan).map(level => {
    const title = `${level.join(" ")} ${ref.kind} 조례`
    return { title, work: () => guard(title, () => oneLevel(ctx, title, level, plan.legacy, ref, words, query)) }
  }))
}
