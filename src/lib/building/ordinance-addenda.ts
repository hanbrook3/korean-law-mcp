/** 조례 부칙의 유효기간. 한시 완화는 조문만 보면 기한이 있는 줄 알 수 없다 */
import { cleanHtml } from "../article-parser.js"
import { formatDateDot } from "../schemas.js"
import { toArray } from "../xml-parser.js"
import type { Leg } from "./leg.js"

interface Article { title: string; text: string }
interface Addendum { no: string; ymd: string; text: string }

const TERM_RE = /유효기간|존속기한|존속기간/
const UNTIL_RE = /(\d{4})\s*[년.]\s*(\d{1,2})\s*[월.]\s*(\d{1,2})\s*[일.]\s*까지/
const WHOLE_RE = /이\s*(?:조례|규칙)(?:는|의)/
const CITE_RE = /(제\d+조(?:의\d+)?)((?:제\d+항)?)((?:제\d+호(?:의\d+)?)?)((?:[가-힣]목)?)/g
/** 인용한 호를 옮길 때의 글자 수 */
const ITEM_MAX = 900

const flatten = (node: unknown): string =>
  node === null || node === undefined ? ""
    : Array.isArray(node) ? node.map(flatten).join("\n")
    : typeof node === "object" ? Object.values(node).map(flatten).join("\n")
    : cleanHtml(String(node))

/** 부칙단위 배열, 단일 객체, 필드마다 배열로 온 것을 모두 읽는다. 알 수 없는 짜임이면 글만 모은다 */
function addendaOf(node: unknown): Addendum[] {
  if (Array.isArray(node)) {
    const units = node.filter(n => typeof n === "object" && n !== null)
    const loose = node.filter(n => typeof n !== "object").map(flatten).join("\n")
    return [...units.flatMap(addendaOf), ...(loose ? [{ no: "", ymd: "", text: loose }] : [])]
  }
  if (typeof node !== "object" || node === null) return node ? [{ no: "", ymd: "", text: flatten(node) }] : []
  const o = node as Record<string, unknown>
  if (!("부칙내용" in o)) return Object.values(o).flatMap(addendaOf)
  const nos = toArray(o.부칙공포번호 as string), dates = toArray(o.부칙공포일자 as string)
  const split = nos.length > 1 && Array.isArray(o.부칙내용) && o.부칙내용.length === nos.length
  const texts = split ? (o.부칙내용 as unknown[]) : [o.부칙내용]
  return texts.map((t, i) => ({ no: String(Number(nos[i]) || ""), ymd: String(dates[i] ?? ""), text: flatten(t) }))
}

/** 부칙의 조마다. 조로 나뉘지 않은 부칙은 통째로 한 덩이 */
const clauses = (text: string): string[] =>
  text.replace(/[ \t\u00a0]+/g, " ").split(/(?<=^|\n ?|[.>] ?)(?=제\d+조(?:의\d+)? ?\()/).map(c => c.trim().replace(/\n\s*부\s*칙[\s\S]*$/, "")).filter(Boolean)

/** 인용한 항·호의 원문. 호까지 적지 않았거나 찾지 못하면 빈 글 */
function citedItem(text: string, para: string, item: string, sub: string): string {
  if (!item) return ""
  const mark = para ? String.fromCharCode(0x245f + Number(para.match(/\d+/)![0])) : ""
  const from = mark ? text.indexOf(mark) : 0
  if (from < 0) return ""
  const next = mark ? text.indexOf(String.fromCharCode(mark.charCodeAt(0) + 1), from) : -1
  const body = text.slice(from, next < 0 ? undefined : next).split("\n")
  const no = item.replace(/^제(\d+)호/, "$1")
  const at = body.findIndex(l => l.trim().startsWith(`${no}.`))
  if (at < 0) return ""
  const end = body.findIndex((l, i) => i > at && /^\s*\d+(?:의\d+)?\.\s/.test(l))
  const whole = body.slice(at, end < 0 ? undefined : end).map(l => l.trim()).filter(Boolean)
  // 목까지 적었으면 호의 첫 줄과 그 목만 옮긴다
  const first = sub ? whole.findIndex(l => l.startsWith(`${sub[0]}.`)) : -1
  const last = whole.findIndex((l, i) => i > first && /^[가-힣]\./.test(l))
  const found = (first > 0 ? [whole[0], ...whole.slice(first, last < 0 ? undefined : last)] : whole).join("\n")
  return found.length > ITEM_MAX ? `${found.slice(0, ITEM_MAX)}…` : found
}

/** 실은 조문의 적용 기한을 정한 부칙. today 는 기준일(없으면 오늘) */
export function addendaLegs(head: string, addenda: unknown, articles: readonly Article[], today: string): Leg[] {
  const byJo = new Map(articles.flatMap(a => {
    const jo = a.text.match(/^\s*(제\d+조(?:의\d+)?)/)
    return jo ? [[jo[1], a] as const] : []
  }))
  const found = addendaOf(addenda).flatMap(unit => clauses(unit.text).flatMap(text => {
    const until = text.match(UNTIL_RE)
    if (!TERM_RE.test(text) || !until) return []
    const cites = [...text.replace(/^제\d+조(?:의\d+)?/, "").matchAll(CITE_RE)].filter(m => byJo.has(m[1]))
    if (cites.length === 0 && !WHOLE_RE.test(text)) return []
    const [, y, m, d] = until
    return [{ unit, text, cites, key: cites.map(c => c[0]).join() || "전체", end: `${y}${m.padStart(2, "0")}${d.padStart(2, "0")}`, shown: `${y}. ${Number(m)}. ${Number(d)}.` }]
  })).sort((a, b) => b.unit.ymd.localeCompare(a.unit.ymd) || b.end.localeCompare(a.end))

  return found.filter((f, i) => found.findIndex(x => x.key === f.key) === i).map(f => {
    const name = (u: Addendum) => u.no ? `부칙 <제${u.no}호, ${formatDateDot(u.ymd)}>` : "부칙"
    const earlier = found.filter(x => x !== f && x.key === f.key)
    const quotes = f.cites.map(c => citedItem(byJo.get(c[1])!.text, c[2], c[3], c[4])).filter(Boolean)
    const over = today > f.end
    return {
      title: `${head} 부칙의 유효기간`, status: over ? "check" : "ok",
      text: [
        `${name(f.unit)}\n${f.text}`,
        ...quotes.map(q => `[기한이 걸린 조항]\n${q}`),
        over ? `⚠️ 적힌 기한은 ${f.shown}까지였다. 기준일에는 지났으므로 기한을 늘린 개정이 없는지 확인하고, 없으면 이 조항을 쓰지 않는다` : "",
        earlier.length > 0 ? `같은 조항의 기한을 먼저 정한 부칙도 있다: ${earlier.map(x => `${name(x.unit)} ${x.shown}까지`).join(", ")}` : "",
      ].filter(Boolean).join("\n"),
    }
  })
}
