/** 쟁점의 말이 글에 나오는지 보고, 긴 글에서 그 말이 든 대목만 추린다 */
import { nameKey } from "../law-search.js"
import type { BuildingTopic } from "./types.js"

export const topicWords = (topic: BuildingTopic, keyword?: string): string[] =>
  [...topic.words, ...(keyword ? [nameKey(keyword).toLowerCase()] : [])]

/** 두 글자 말은 띄어쓰기를 지우고 찾으면 "캐노피가 설치되어"가 "가설"에 걸린다 */
const textFor = (text: string, word: string): string => (word.length <= 2 ? text : nameKey(text)).toLowerCase()

export function mentions(text: string, words: readonly string[]): number {
  return words.reduce((sum, w) => sum + (textFor(text, w).split(w).length - 1), 0)
}

/** 말이 든 줄과 그 앞뒤 한 줄. 표의 머리 줄을 알 수 있게 첫 줄은 늘 싣는다 */
export function excerpt(text: string, words: readonly string[], max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  const lines = t.split("\n")
  const keep = new Set<number>([0])
  lines.forEach((line, i) => { if (mentions(line, words) > 0) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < lines.length) keep.add(j) })
  const out: string[] = []
  let size = 0
  let last = -1
  for (const i of [...keep].sort((a, b) => a - b)) {
    const line = lines[i].length > 600 ? `${lines[i].slice(0, 600)}…` : lines[i]
    if (size + line.length > max) break
    if (last >= 0 && i > last + 1) out.push("…")
    out.push(line)
    size += line.length + 1
    last = i
  }
  return out.join("\n")
}
