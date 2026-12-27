/**
 * 조례 별표. 조례 본문 응답에 별표 목록이 함께 온다: 서울 등 법제처에 바로 올리는 곳은 내용까지, 그 밖의 곳은 파일 주소만.
 * 목록이 놓인 자리도 둘이다(별표.별표단위 와 별표단위). 한쪽만 보면 서울 주차장 조례 별표 2를 "없다"고 적는다(2026-12-27 실측)
 */
import { getAnnexes } from "../../tools/annex.js"
import { nameKey } from "../law-search.js"
import { toArray } from "../xml-parser.js"
import { dropRules, tablesToText } from "./annex-table.js"
import { lawFileText } from "./file-text.js"
import { bodyOf, clip, type Leg, type ReviewContext } from "./leg.js"
import { mentions } from "./words.js"

const MAIN_MAX = 7_000
const EXTRA_MAX = 3_500
/** 조문 하나가 별표를 열 개 넘게 가리키는 조례가 있다(용도지역마다 하나) */
const MAX_OPEN = 3
const NO_RE = /별표\s*(?:제\s*)?(\d+)(?:호)?(?:\s*의\s*(\d+))?/
const ZONE_RE = /((?:제?[123]종)?(?:전용|일반|준)주거|(?:중심|일반|근린|유통)상업|(?:전용|일반|준)공업|(?:보전|생산|자연)녹지|(?:보전|생산|계획)관리|농림|자연환경보전)지역/

export interface OrdinanceRow { seq: string; name: string; org: string; efYd: string }

export interface AnnexUnit {
  /** "2", "1의2". 번호 없는 별표는 빈 글 */
  no: string
  title: string
  text: string
  link: string
  /** 별표가 모두 든 파일 하나를 올린 것 */
  bundle: boolean
}

const noOf = (m: RegExpMatchArray | null): string => m ? (m[2] ? `${m[1]}의${m[2]}` : m[1]) : ""
const flat = (v: unknown): string[] => Array.isArray(v) ? v.flatMap(flat) : v == null ? [] : [String(v)]

/** 서식과 지운 별표는 뺀다 */
export function annexUnits(svc: Record<string, any>): AnnexUnit[] {
  return toArray<Record<string, unknown>>(svc.별표?.별표단위 ?? svc.별표단위).flatMap((u): AnnexUnit[] => {
    const title = String(u?.별표제목 ?? "").trim()
    const kind = String(u?.별표구분 ?? "")
    const text = dropRules(tablesToText(flat(u?.별표내용).join("\n"))).trim()
    if (!title || /서식|별지/.test(title) || /삭제/.test(title) || (kind === "서식" && text)) return []
    const written = noOf(title.match(NO_RE))
    const branch = Number(u?.별표가지번호 || 0)
    const no = written || (kind === "별표" && Number(u?.별표번호) > 0 ? `${Number(u.별표번호)}${branch ? `의${branch}` : ""}` : "")
    return [{ no, title, text, link: String(u?.별표첨부파일명 ?? "").trim(), bundle: !no && !text && /^[[〔(]?\s*별표/.test(title) }]
  })
}

/** 별표 전부가 파일 하나에 든 조례가 있다. "〔별표 2〕" 머리에서 나눈다 */
export function splitBundle(text: string): Array<{ no: string; text: string }> {
  return `\n${text}`.split(/\n(?=[ \t#>*-]*[[〔【<〈(]\s*별\s*표\s*(?:제\s*)?\d)/).flatMap(part => {
    const m = part.match(/^[ \t#>*-]*[[〔【<〈(]\s*별\s*표\s*(?:제\s*)?(\d+)(?:호)?(?:\s*의\s*(\d+))?/)
    return m ? [{ no: noOf(m), text: part.trim() }] : []
  })
}

/** 별표마다 번호와 제목 한 줄. 표와 개정 표기는 제목이 아니다 */
export function bundleTitles(parts: readonly { no: string; text: string }[]): string[] {
  return parts.map(p => {
    const lines = p.text.split("\n").map(l => l.replace(/^[ \t#>*-]*[[〔【<〈(]\s*별\s*표[^\]〕】>〉)]*[\]〕】>〉)]/, "").replace(/[<〈][^>〉]*[>〉]/g, "").replace(/[#*]/g, "").trim())
    const name = lines.find(l => /[가-힣]{2}/.test(l) && !l.includes("|") && !/^[(（]/.test(l))
    return `별표 ${p.no}${name ? ` ${name.slice(0, 50)}` : ""}`
  })
}

const zoneKey = (s: string): string => nameKey(s).replace(/제(?=[123]종)/g, "")
const zoneOf = (title: string): string | undefined => nameKey(title).match(ZONE_RE)?.[1]

export interface AnnexAsk {
  /** 쟁점의 기준표 제목 */
  pattern?: string
  /** 고른 조문이 따르라고 한 번호 */
  cited: readonly string[]
  words: readonly string[]
  query: string
}

export interface AnnexChoice { open: AnnexUnit[]; rest: AnnexUnit[]; needsZone: boolean }

/** 기준표를 먼저, 그다음 조문이 가리킨 것을 쟁점의 말이 제목에 든 순서로. 용도지역마다 나뉜 별표는 물음의 용도지역 것만 연다 */
export function chooseAnnexes(units: readonly AnnexUnit[], ask: AnnexAsk): AnnexChoice {
  const re = ask.pattern ? new RegExp(ask.pattern) : undefined
  const isMain = (u: AnnexUnit) => !!re?.test(u.title)
  const isCited = (u: AnnexUnit) => !!u.no && ask.cited.includes(u.no)
  const all = units.filter(u => !u.bundle && (isMain(u) || isCited(u)))
  const zoned = all.filter(u => zoneOf(u.title))
  const asked = zoneKey(ask.query)
  const byZone = zoned.length >= 3
  const pool = byZone ? all.filter(u => { const z = zoneOf(u.title); return !z || asked.includes(zoneKey(z)) }) : all
  const score = (u: AnnexUnit) => (isMain(u) ? 100 : 0) + (isCited(u) ? 10 : 0) + (byZone && zoneOf(u.title) ? 50 : 0) + mentions(u.title, ask.words)
  const ranked = pool.map((u, i) => ({ u, i })).sort((a, b) => score(b.u) - score(a.u) || a.i - b.i).map(x => x.u)
  return { open: ranked.slice(0, MAX_OPEN), rest: ranked.slice(MAX_OPEN), needsZone: byZone && !zoned.some(u => pool.includes(u)) }
}

const nameOf = (u: AnnexUnit): string => u.no && !NO_RE.test(u.title) ? `별표 ${u.no} ${u.title}` : u.title

async function readUnit(ctx: ReviewContext, row: OrdinanceRow, u: AnnexUnit): Promise<{ text: string } | { reason: string }> {
  if (u.text) return { text: u.text }
  if (u.link) return lawFileText(u.link)
  const pick = u.bundle ? { bylSeq: "000100" } : u.no ? { annexNo: u.no } : { query: u.title }
  const r = await getAnnexes(ctx.api, { lawName: row.name, ...pick, ...(ctx.date ? { date: ctx.date } : {}), apiKey: ctx.apiKey })
  return r.isError ? { reason: clip(bodyOf(r), 300, row.name) } : { text: tablesToText(bodyOf(r)) }
}

async function openLeg(ctx: ReviewContext, row: OrdinanceRow, u: AnnexUnit, max: number): Promise<Leg> {
  const title = `${row.name} ${nameOf(u)}`
  const how = `get_annexes(lawName="${row.name}"${u.no ? `, annexNo="${u.no}"` : ""})`
  const r = await readUnit(ctx, row, u)
  return "text" in r
    ? { title, status: "ok", text: clip(r.text, max, how) }
    : { title, status: "check", text: `별표 본문을 받지 못했다: ${r.reason}. 기준 수치가 여기 있으므로 원본을 연다${u.link ? `: ${u.link}` : ""}` }
}

/** 파일 하나에 묶인 별표에서 기준표와 조문이 가리킨 것을 꺼낸다 */
async function bundleLegs(ctx: ReviewContext, row: OrdinanceRow, u: AnnexUnit, ask: AnnexAsk): Promise<Leg[]> {
  const r = await readUnit(ctx, row, u)
  const title = `${row.name} ${u.title}`
  if ("reason" in r) return [{ title, status: "check", text: `별표 본문을 받지 못했다: ${r.reason}${u.link ? `. 원본: ${u.link}` : ""}` }]
  const parts = splitBundle(r.text)
  const re = ask.pattern ? new RegExp(ask.pattern) : undefined
  const isMain = (p: { text: string }) => !!re?.test(p.text.slice(0, 600))
  const wanted = parts.filter(p => isMain(p) || ask.cited.includes(p.no)).sort((a, b) => Number(isMain(b)) - Number(isMain(a))).slice(0, MAX_OPEN)
  const how = `get_annexes(lawName="${row.name}")`
  if (wanted.length > 0) return wanted.map((p, i) => ({ title: `${row.name} 별표 ${p.no}`, status: "ok" as const, text: clip(p.text, i === 0 ? MAIN_MAX : EXTRA_MAX, how) }))
  // 다른 쟁점의 표(주차요금표 등)를 기준처럼 싣지 않고 이름만 알린다
  if (parts.length > 0) return [{ title, status: "check", text: `이 조례의 별표에서 이 쟁점의 기준표를 찾지 못했다. 파일에 든 별표: ${bundleTitles(parts).join(", ")}. 자치구 조례에 기준표가 없으면 시 조례의 별표를 본다. 이 가운데 필요한 것이 있으면 ${how}` }]
  return [{ title, status: "check", text: `별표 파일에서 해당 기준을 가려내지 못했다. 앞부분만 싣는다\n${clip(r.text, 1_500, how)}` }]
}

/** 별표 내용이 본문 응답에 함께 온 것은 조회 수가 들지 않는다. 파일은 첫 기준표 하나만 셈에 들어 있고 나머지는 떼어 둔 몫을 쓴다 */
export async function ordinanceAnnexLegs(ctx: ReviewContext, row: OrdinanceRow, units: readonly AnnexUnit[], ask: AnnexAsk): Promise<Leg[]> {
  if (!ask.pattern && ask.cited.length === 0) return []
  const { open, rest, needsZone } = chooseAnnexes(units, ask)
  const legs: Leg[] = []
  const late: AnnexUnit[] = [...rest]
  let prepaid = ask.pattern ? 1 : 0
  for (const u of open) {
    const free = !!u.text
    if (!free && prepaid > 0) prepaid--
    else if (!free && ctx.annexReads.left > 0) ctx.annexReads.left--
    else if (!free) { late.push(u); continue }
    legs.push(await openLeg(ctx, row, u, legs.length === 0 ? MAIN_MAX : EXTRA_MAX))
  }
  const bundle = units.find(u => u.bundle)
  const missing = ask.cited.filter(no => !units.some(u => u.no === no))
  if (bundle && legs.length === 0 && (missing.length > 0 || ask.pattern)) {
    const canOpen = prepaid > 0 || ctx.annexReads.left > 0
    if (canOpen && prepaid === 0) ctx.annexReads.left--
    if (canOpen) legs.push(...await bundleLegs(ctx, row, bundle, ask))
    else late.push(bundle)
  } else if (missing.length > 0 && !bundle) {
    legs.push({ title: `${row.name} 별표 ${missing.join("·")}`, status: "check", text: `조문이 이 별표를 따르게 하지만 조례 원문의 별표 목록에 없다. 받은 별표: ${units.map(nameOf).join(", ") || "없음"}. 자치법규정보시스템(elis.go.kr)의 원본에서 본다` })
  }
  if (needsZone) {
    legs.push({ title: `${row.name} 용도지역별 별표`, status: "note", text: `용도지역마다 별표가 따로 있다. 물음에 용도지역(예: 제2종일반주거지역)을 적으면 그 별표를 연다: ${units.filter(u => zoneOf(u.title)).map(nameOf).join(" / ")}` })
  }
  if (late.length > 0) {
    legs.push({ title: `${row.name} 더 있는 별표`, status: "check", text: `위 조문이 가리키지만 조회 한도로 열지 않았다. 물음과 관련되면 이어서 연다: ${late.map(u => `${nameOf(u)}${u.no ? ` → get_annexes(lawName="${row.name}", annexNo="${u.no}")` : ""}`).join(" / ")}` })
  }
  return legs
}
