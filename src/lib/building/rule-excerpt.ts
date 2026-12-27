/**
 * 고시 본문에서 물음에 맞는 조항을 고른다.
 * 낱말이 처음 나오는 몇 곳만 실으면 적용범위·정의 같은 총칙이 자리를 다 쓰고 정작 치수가 빠진다
 */
import { parseAdminRuleArticles } from "../admin-rule-articles.js"
import type { AdminRuleDoc } from "../admin-rule-doc.js"
import { splitSections } from "../admin-rule-keyword.js"
import { nameKey } from "../law-search.js"
import { excerpt } from "./words.js"

export interface Part { label: string; text: string; own: string; above: string; general: boolean }

const PART_MAX = 1_800
const GENERAL = /목적|적용\s*범위|정의|기준의\s*(?:효력|시행|특례)|경과\s*조치|재검토|다른\s*법령과의\s*관계|시행일/
export const keyOf = (s: string) => nameKey(s).toLowerCase()
/** 조문은 괄호 안 제목만 본다. 앞 60자를 제목으로 치면 "에너지절약계획서 제출대상 건축물의 건축주는…"으로 시작하는 조가 모두 제출 조항처럼 앞에 선다 */
const titleOf = (label: string) => label.match(/^제\s*\d+조(?:의\s*\d+)?\s*\(([^)]*)\)/)?.[1] ?? (/^제\s*\d+조/.test(label) ? "" : label)
export const headOf = (text: string) => text.trim().split("\n")[0].slice(0, 60)

function partsOf(doc: AdminRuleDoc): Part[] {
  const parsed = doc.parsed ??= parseAdminRuleArticles(doc.articlesText)
  if (parsed.articles.length > 0) {
    return parsed.articles.map(a => {
      const text = a.lines.join("\n").trim()
      return { label: headOf(a.label || text), text, own: keyOf(text), above: "", general: GENERAL.test(headOf(text)) }
    })
  }
  const sections = splitSections(doc.articlesText)
  const byNum = new Map(sections.flatMap(s => s.num ? [[s.num, s.text] as const] : []))
  return sections.map(s => {
    const steps = s.num?.split(".") ?? []
    const parents = steps.slice(1).map((_, i) => byNum.get(steps.slice(0, i + 1).join(".")) ?? "").map(headOf)
    // 화재안전기술기준의 1장은 총칙이고 기준은 2장부터다
    const general = [...parents, headOf(s.text)].some(h => GENERAL.test(h) || /^1\.?\s*일반\s*사항/.test(h))
    return { label: headOf(s.text), text: s.text, own: keyOf(s.text), above: keyOf(parents.join(" ")), general }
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
export const ruleExcerpt = (doc: AdminRuleDoc, terms: RuleTerms, max: number): RuleExcerpt | null => pickParts(partsOf(doc), terms, max)

/** floor 를 주면 가장 잘 맞는 조항의 그 비율에 못 미치는 것은 자리가 남아도 싣지 않는다 */
export function pickParts(parts: readonly Part[], terms: RuleTerms, max: number, floor = 0): RuleExcerpt | null {
  const weight = new Map([...terms.usual.map(w => [keyOf(w), 1] as const), ...terms.asked.map(w => [keyOf(w), 2] as const)].filter(([w]) => w))
  const words = [...weight.keys()]
  // 모든 조항에 나오는 말은 가르는 힘이 없다
  const rare = new Map(words.map(w => [w, Math.log(1 + parts.length / (1 + parts.filter(p => p.own.includes(w)).length))]))
  const scored = parts.map((part, i) => {
    const score = words.reduce((sum, w) => sum + weight.get(w)! * rare.get(w)! * (part.own.includes(w) ? (keyOf(titleOf(part.label)).includes(w) ? 2 : 1) : part.above.includes(w) ? 0.6 : 0), 0)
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
  return {
    shown: new Map([...shown].map(([i, t]) => [parts[i], t])),
    text: [...shown].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join("\n\n"),
    matched: words.filter(w => [...shown.keys()].some(i => parts[i].own.includes(w))),
    omitted: parts.filter((p, i) => !shown.has(i) && !p.general).map(p => p.label),
  }
}

/** "첨부파일 참조" 한 줄뿐인 본문을 기준으로 읽지 않는다 */
export const isNoticeOnly = (doc: AdminRuleDoc): boolean =>
  !doc.annexes?.some(a => a.content.trim()) && (!doc.hasContent || (doc.attachments.length > 0 && doc.articlesText.trim().length < 300))
