/**
 * 고시 본문에서 물음에 맞는 조항을 고른다.
 * 낱말이 처음 나오는 몇 곳만 실으면 적용범위·정의 같은 총칙이 자리를 다 쓰고 정작 치수가 빠진다
 */
import { parseAdminRuleArticles } from "../admin-rule-articles.js"
import type { AdminRuleDoc } from "../admin-rule-doc.js"
import { splitSections } from "../admin-rule-keyword.js"
import { nameKey } from "../law-search.js"
import { excerpt } from "./words.js"

export interface Part { label: string; text: string; own: string; above: string; general: boolean; code?: CodeRank }

/** 여러 기준이 한 고시에 든 것(건축구조기준)에서만 쓴다. steps 는 윗 조항의 제목, special 은 물음에 그 말이 없으면 뒤로 미룰 특수한 구조 */
export interface CodeRank { name: string; steps: string; special: string[] }

const PART_MAX = 1_800
const GENERAL = /목적|적용\s*범위|정의|기준의\s*(?:효력|시행|특례)|경과\s*조치|재검토|다른\s*법령과의\s*관계|시행일/
export const keyOf = (s: string) => nameKey(s).toLowerCase()
/** 조문은 괄호 안 제목만 본다. 앞 60자를 제목으로 치면 "에너지절약계획서 제출대상 건축물의 건축주는…"으로 시작하는 조가 모두 제출 조항처럼 앞에 선다 */
const titleOf = (label: string) => label.match(/^제\s*\d+조(?:의\s*\d+)?\s*\(([^)]*)\)/)?.[1] ?? (/^제\s*\d+조/.test(label) ? "" : label)
export const headOf = (text: string) => text.trim().split("\n")[0].slice(0, 60)

function partsOf(doc: Pick<AdminRuleDoc, "articlesText" | "parsed">): Part[] {
  const parsed = doc.parsed ??= parseAdminRuleArticles(doc.articlesText)
  if (parsed.articles.length > 0) {
    return parsed.articles.map(a => {
      const text = a.lines.join("\n").trim()
      return { label: headOf(a.label || text), text, own: keyOf(text), above: "", general: GENERAL.test(headOf(text)) }
    })
  }
  const codes = splitCodes(doc.articlesText)
  return codes.length > 0 ? codes.flatMap(c => sectionParts(splitTagged(c.text), c.title)) : sectionParts(splitSections(doc.articlesText))
}

/** 건설기준의 글은 "KDS 41 20 00 …" 기준 여럿을 이은 것이다. 조항 번호가 기준마다 1부터 다시 시작하므로 따로 나눈다 */
const SPECIAL = ["소규모", "전통", "냉간성형", "스테인리스", "유리구조", "유리섬유", "알루미늄", "막구조", "케이블", "부유식", "문화재", "고온고압", "합성목구조"]
/** 이름으로는 못 가리는 것. 허용응력설계법 강구조(KDS 14 30)는 건축물 강구조 기준이 따르는 하중저항계수설계법 뒤에 둔다 */
const SPECIAL_CODES: Record<string, string[]> = { "KDS 14 30": ["허용응력"] }
const CODE_LINE = /^# (KDS \d\d \d\d \d\d .+)$/m
function splitCodes(body: string): { title: string; text: string }[] {
  const [, ...rest] = `\n${body}`.split(new RegExp(CODE_LINE, "m"))
  return rest.flatMap((title, i) => i % 2 === 0 ? [{ title: title.trim(), text: rest[i + 1].trim() }] : [])
}

/** 조항 제목 줄에는 "[KDS 41 20 00]"이 붙어 있다. 번호로 시작하는 표의 줄을 조항으로 읽지 않으려고 이 표시로만 나눈다 */
const splitTagged = (body: string): Section[] =>
  body.split(/\n(?=\d+(?:\.\d+)*\.? .*\[KDS \d\d \d\d \d\d\]$)/m).map(t => ({ num: t.match(/^\d+(?:\.\d+)*/)?.[0], text: t.trim() })).filter(s => s.text)

/** [기준 이름, 물음의 말]. 강구조를 물었는데 목구조의 볼트 조항이 자리를 차지하지 않게 다른 재료의 기준을 뒤로 미룬다 */
const MATERIALS: readonly (readonly [RegExp, RegExp])[] = [
  [/강구조|강합성|강-콘크리트|합성구조/, /강구조|철골|고장력볼트|용접|강재|합성보|데크/],
  [/콘크리트/, /콘크리트|철근|피복|무량판|슬래브|옹벽/],
  [/목구조/, /목구조|목재|목조|한옥/],
  [/조적/, /조적|벽돌|블록/],
]
/** 재료를 밝히지 않은 물음과 재료가 없는 기준(하중·내진·기초)은 그대로 둔다 */
function otherMaterial(code: string, asks: string): boolean {
  const asked = MATERIALS.filter(([, query]) => query.test(asks))
  return asked.length > 0 && MATERIALS.some(([name]) => name.test(code)) && !asked.some(([name]) => name.test(code))
}

type Section = ReturnType<typeof splitSections>[number]

function sectionParts(sections: readonly Section[], code = ""): Part[] {
  const special = [...SPECIAL.filter(w => code.includes(w)), ...(SPECIAL_CODES[code.slice(0, 9)] ?? [])]
  const byNum = new Map(sections.flatMap(s => s.num ? [[s.num, s.text] as const] : []))
  return sections.map(s => {
    const steps = s.num?.split(".") ?? []
    const parents = steps.slice(1).map((_, i) => byNum.get(steps.slice(0, i + 1).join(".")) ?? "").map(headOf)
    // 화재안전기술기준의 1장은 총칙이고 기준은 2장부터다
    const general = [...parents, headOf(s.text)].some(h => GENERAL.test(h) || /^1\.?\s*일반\s*사항/.test(h))
    return { label: headOf(s.text), text: s.text, own: keyOf(s.text), above: keyOf([code, ...parents].join(" ")), general, ...(code ? { code: { name: code, steps: keyOf(parents.join(" ")), special } } : {}) }
  })
}

export interface RuleTerms {
  /** 물음에서 온 말 */
  asked: readonly string[]
  /** 이 고시에서 늘 함께 볼 말 */
  usual: readonly string[]
}

export interface RuleExcerpt { text: string; matched: string[]; omitted: string[]; shown: ReadonlyMap<Part, string> }

/** 맞는 조항이 하나도 없으면 null. */
export const ruleExcerpt = (doc: Pick<AdminRuleDoc, "articlesText" | "parsed">, terms: RuleTerms, max: number): RuleExcerpt | null => pickParts(partsOf(doc), terms, max)

/** 낱말이 제목에 있으면 2, 본문에만 있으면 1. "4.3 최소 피복 두께" 아래의 4.3.1 처럼 윗 조항 제목이 그 말이면 본문에 스친 조항보다 앞에 둔다 */
function fit(part: Part, word: string): number {
  const own = part.own.includes(word)
  if (own && keyOf(titleOf(part.label)).includes(word)) return 2
  if (part.code?.steps.includes(word)) return own ? 1.9 : 1.5
  return own ? 1 : part.above.includes(word) ? 0.6 : 0
}

/** floor 를 주면 가장 잘 맞는 조항의 그 비율에 못 미치는 것은 자리가 남아도 싣지 않는다 */
export function pickParts(parts: readonly Part[], terms: RuleTerms, max: number, floor = 0): RuleExcerpt | null {
  const weight = new Map([...terms.usual.map(w => [keyOf(w), 1] as const), ...terms.asked.map(w => [keyOf(w), 2] as const)].filter(([w]) => w))
  const words = [...weight.keys()]
  // 모든 조항에 나오는 말은 가르는 힘이 없다
  const rare = new Map(words.map(w => [w, Math.log(1 + parts.length / (1 + parts.filter(p => p.own.includes(w)).length))]))
  const asks = keyOf(terms.asked.join(" "))
  const scored = parts.map((part, i) => {
    const apart = part.code && ((part.code.special.length > 0 && !part.code.special.some(w => asks.includes(w))) || otherMaterial(part.code.name, asks))
    const score = (apart ? 0.3 : 1) * words.reduce((sum, w) => sum + weight.get(w)! * rare.get(w)! * fit(part, w), 0)
    return { part, i, score: part.general ? score * 0.2 : score }
  }).filter(s => s.score > 0)
  if (scored.length === 0) return null
  const least = Math.max(...scored.map(s => s.score)) * floor
  const shown = new Map<number, string>()
  let left = max
  for (const { part, i } of scored.filter(s => s.score >= least).sort((a, b) => b.score - a.score || a.i - b.i)) {
    const text = excerpt(part.text, words, PART_MAX)
    if (text.length > left) continue
    shown.set(i, text === part.text.trim() ? text : `${text}\n✂️ 이 조항은 물음의 말이 든 줄만 추렸다`)
    left -= text.length
  }
  // 기준이 여럿이면 실은 조항과 같은 기준의 조항 이름부터 알린다
  const codes = new Set([...shown.keys()].map(i => parts[i].code?.name))
  const omitted = parts.filter((p, i) => !shown.has(i) && !p.general)
  return {
    shown: new Map([...shown].map(([i, t]) => [parts[i], t])),
    text: [...shown].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join("\n\n"),
    matched: words.filter(w => [...shown.keys()].some(i => parts[i].own.includes(w))),
    omitted: [...omitted.filter(p => codes.has(p.code?.name)), ...omitted.filter(p => !codes.has(p.code?.name))].map(p => p.label),
  }
}

const OMITTED_MAX = 12
export const omittedNote = (omitted: readonly string[], how: string): string => omitted.length
  ? `\n✂️ 물음에 맞는 조항부터 골라 실었다. 싣지 않은 조항 ${omitted.length}곳: ${omitted.slice(0, OMITTED_MAX).join(" / ")}${omitted.length > OMITTED_MAX ? " 등" : ""}. 나머지를 보려면: ${how}`
  : ""

/** "첨부파일 참조" 한 줄뿐인 본문을 기준으로 읽지 않는다 */
export const isNoticeOnly = (doc: AdminRuleDoc): boolean =>
  !doc.annexes?.some(a => a.content.trim()) && (!doc.hasContent || (doc.attachments.length > 0 && doc.articlesText.trim().length < 300))
