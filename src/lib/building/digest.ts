/** 해석례·질의회신·판례·재결례의 본문을 열어 쟁점을 다룬 것만 요지로 줄인다 */
import type { LooseToolResponse } from "../types.js"
import { bodyOf, clip } from "./leg.js"
import type { ListKind } from "./relevance.js"
import { excerpt, mentions } from "./words.js"

const HEADS = "질의요지|회신내용|회답|이유|관련법령|판시사항|판결요지|참조조문|참조판례|전문|주문|청구취지|재결요지"
/** 결론이 적힌 갈래. 뒤엣것은 앞엣것이 없을 때 쓴다 */
const CORE: Record<ListKind, readonly string[]> = {
  interpretation: ["질의요지", "회신내용"], ministry: ["질의요지", "회답"], case: ["판시사항", "판결요지", "재결요지", "주문"],
}
const LONG = ["전문", "이유"]
const CORE_MAX = 900
const LONG_MAX = 700

/** "판시사항:" 처럼 줄 하나를 차지하는 갈래 이름으로 나눈다 */
export function sectionsOf(text: string): Map<string, string> {
  const map = new Map<string, string>()
  const parts = text.split(new RegExp(`^(${HEADS}):\\n`, "m"))
  for (let i = 1; i + 1 < parts.length; i += 2) if (!map.has(parts[i])) map.set(parts[i], parts[i + 1].trim())
  return map
}

export type Digest = { kind: "used"; text: string } | { kind: "unrelated" } | { kind: "unread"; reason: string }

export function digest(head: string, r: LooseToolResponse, kind: ListKind, words: readonly string[]): Digest {
  const raw = bodyOf(r)
  if (r.isError || !raw) return { kind: "unread", reason: clip(raw || "본문이 비어 왔다", 120, "다시 조회") }
  const sections = sectionsOf(raw)
  const core = CORE[kind].filter(name => sections.get(name))
  const coreText = core.map(name => sections.get(name)!).join("\n")
  // 각하는 본안을 판단하지 않은 것이라 기준의 근거가 되지 않는다
  if (kind === "case" && /각하/.test(sections.get("주문") ?? "") && !/취소|기각|인용/.test(sections.get("주문") ?? "")) return { kind: "unrelated" }
  const long = LONG.map(name => sections.get(name) ?? "").join("\n")
  // 판결 이유에 한 번 스친 말로는 그 쟁점을 다뤘다고 보지 않는다
  if (kind === "case" && mentions(coreText, words) === 0 && mentions(long, words) < 3) return { kind: "unrelated" }
  if (kind !== "case" && mentions(raw, words) === 0) return { kind: "unrelated" }
  const lines = core.map(name => `  ${name}: ${clip(sections.get(name)!, CORE_MAX, "전문")}`)
  if (kind === "case" && !core.some(n => n !== "주문")) lines.push(`  쟁점이 나온 대목(원문 발췌): ${excerpt(long, words, LONG_MAX)}`)
  if (lines.length === 0) lines.push(`  본문 발췌: ${excerpt(raw, words, LONG_MAX)}`)
  return { kind: "used", text: `${head}\n${lines.join("\n")}` }
}
