/** 쟁점의 말이 글에 나오는지 보고, 긴 글에서 그 말이 든 대목만 추린다 */
import { cleanHtml } from "../article-parser.js"
import { nameKey } from "../law-search.js"
import type { BuildingTopic } from "./types.js"

export const topicWords = (topic: BuildingTopic, keyword?: string): string[] =>
  [...topic.words, ...(keyword ? [nameKey(keyword).toLowerCase()] : [])]

/** 두 글자 말은 띄어쓰기를 지우고 찾으면 "캐노피가 설치되어"가 "가설"에 걸린다 */
const textFor = (text: string, word: string): string => (word.length <= 2 ? text : nameKey(text)).toLowerCase()

/** 글의 띄어쓰기를 지우고 견주므로 찾는 말의 띄어쓰기도 지운다 */
export function mentions(text: string, words: readonly string[]): number {
  return words.reduce((sum, w) => sum + (textFor(text, w).split(textFor(w, w)).length - 1), 0)
}

/** 물음에 든 건축물 용도. 긴 별표에서 그 용도의 부분을 먼저 싣는 데 쓴다 */
const USES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/아파트|공동주택|세대|연립|다세대|주상복합/, ["공동주택", "아파트"]],
  [/근생|근린생활/, ["근린생활시설"]], [/오피스텔/, ["오피스텔", "업무시설"]], [/업무시설|사무소|사무실/, ["업무시설"]],
  [/기숙사/, ["기숙사"]], [/판매시설|상가|백화점|마트/, ["판매시설"]], [/숙박|호텔/, ["숙박시설"]], [/병원|의료시설/, ["의료시설"]],
  [/노유자|어린이집|경로당|복지시설/, ["노유자시설"]], [/학교|유치원|교육연구/, ["교육연구시설"]], [/공장/, ["공장"]], [/종교|교회/, ["종교시설"]],
  [/공중화장실/, ["공중화장실"]], [/공원/, ["공원"]],
]
export const useWords = (query: string): string[] => [...new Set(USES.flatMap(([re, words]) => re.test(query) ? words : []))]

/**
 * 말이 든 줄과 그 앞뒤 한 줄. 표의 머리 줄을 알 수 있게 첫 줄은 늘 싣는다.
 * 자리가 모자라면 first 의 말이 든 줄부터 채운다: 앞에서부터 채우면 뒤쪽 용도의 기준이 통째로 빠진다
 */
export function excerpt(text: string, words: readonly string[], max: number, first: readonly string[] = []): string {
  const t = text.trim()
  if (t.length <= max) return t
  const lines = t.split("\n").map(l => l.length > 600 ? `${l.slice(0, 600)}…` : l)
  const keep = new Set<number>([0])
  let size = lines[0].length
  for (const group of [first, words]) {
    if (group.length === 0) continue
    lines.forEach((line, i) => {
      if (mentions(line, group) === 0) return
      for (const j of [i, i - 1, i + 1]) {
        if (keep.has(j) || lines[j] === undefined || size + lines[j].length + 1 > max) continue
        keep.add(j)
        size += lines[j].length + 1
      }
    })
  }
  const order = [...keep].sort((a, b) => a - b)
  return order.flatMap((i, k) => k > 0 && i > order[k - 1] + 1 ? ["…", lines[i]] : [lines[i]]).join("\n")
}

/**
 * "1. … 2. …"로 나뉜 긴 별표. 물은 용도의 부분을 통째로 먼저 싣고 남는 자리에 다른 부분을 추린다.
 * 싣지 못한 부분은 이름을 밝힌다
 */
export function focusExcerpt(text: string, words: readonly string[], uses: readonly string[], max: number): { text: string; omitted: string[]; cut: string[] } {
  const parts = text.trim().split(/\n(?=\d{1,2}\.\s)/)
  if (parts.length < 3) return { text: excerpt(text, words, max, uses), omitted: [], cut: [] }
  const headOf = (part: string) => part.split("\n")[0].slice(0, 40)
  const rank = (part: string) => mentions(headOf(part), uses) > 0 ? 3 : mentions(part, uses) > 0 ? 2 : mentions(part, words) > 0 ? 1 : 0
  const order = parts.map((part, i) => ({ part, i, score: i === 0 ? 4 : rank(part) })).sort((a, b) => b.score - a.score || a.i - b.i)
  const out = new Map<number, string>()
  const cut: string[] = []
  let left = max
  for (const { part, i, score } of order) {
    if (score === 0 || left < Math.min(part.length, 300)) continue
    const share = i === 0 && part.length > max / 4 ? Math.floor(max / 4) : left
    const shown = part.length <= share ? part : excerpt(part, words, share, uses)
    if (shown !== part) cut.push(headOf(part))
    out.set(i, shown)
    left -= shown.length
  }
  return {
    text: [...out].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join("\n"),
    cut,
    omitted: parts.flatMap((part, i) => out.has(i) || /^\d+\.\s*삭제/.test(part) ? [] : [headOf(part)]),
  }
}

const decodeRefs = (t: string): string => t.replace(/&(?:amp;)?#(\d{2,6});/g, (_, d) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
/** 남은 꾸밈 태그와 기호 코드를 지운다. 태그가 이중으로 감싸여 오는 자료가 있어 두 번 푼다 */
export const tidy = (text: string): string => cleanHtml(cleanHtml(decodeRefs(text.replace(/<br\s*\/?>/gi, " "))))
