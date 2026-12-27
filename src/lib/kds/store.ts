/**
 * 건설기준(KDS)의 글. 국가건설기준센터(kcsc.re.kr)의 한글 원문을 풀어 자료 폴더에 두고 읽는다.
 * 법제처에는 고친 기준만 붙거나(콘크리트) 전문이 아예 없는(강구조) 것이 있고, 첨부파일이 수십 MB 라 물을 때마다 받을 수 없다
 */
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { dbPath } from "../qna/store.js"

export interface KdsFamily {
  id: string
  /** 이 말로 시작하는 고시 이름은 이 묶음의 글로 답한다 */
  rule: string
  codes: RegExp
  /** 국가건설기준센터 목록의 묶음 번호 */
  groups: readonly string[]
  /** 법제처에 전문이 없다. 고시 검색 없이 이 글만 싣는다 */
  outside?: string
}

export const KDS_FAMILIES: readonly KdsFamily[] = [
  { id: "41", rule: "건축구조기준", codes: /^KDS 4[123] /, groups: ["102041", "102042", "102043"] },
  { id: "14-20", rule: "KDS 14 20 00", codes: /^KDS 14 20 /, groups: ["10101420"] },
  { id: "14-31", rule: "KDS 14 31 00", codes: /^KDS 14 3[01] /, groups: ["10101430", "10101431"], outside: "국토교통부고시 제2024-223호(2024-05-03). 이 고시의 전문은 법제처에 없다" },
]

export interface KdsCode { name: string; ymd: string; id: number }
export interface KdsIndex {
  /** 센터의 현행 목록과 마지막으로 견준 때 */
  checkedAt: string
  codes: Record<string, KdsCode>
  /** 목록에서는 바뀌었는데 글을 새로 싣지 못한 기준과 까닭 */
  pending: Record<string, string>
}

const STALE_MS = 30 * 24 * 3_600_000

export const kdsFile = (name: string): string => join(dirname(dbPath("qna").path), name)
export const familyFile = (family: KdsFamily): string => kdsFile(`kds-${family.id}.txt`)
export const indexFile = (): string => kdsFile("kds-index.json")
export const familyOf = (ruleName: string): KdsFamily | undefined => KDS_FAMILIES.find(f => ruleName.startsWith(f.rule))

export const readIndex = async (): Promise<KdsIndex | undefined> => {
  try { return JSON.parse(await readFile(indexFile(), "utf8")) as KdsIndex } catch { return undefined }
}

/** 자료 폴더에 글이나 목록이 없으면 undefined. 언제 견준 것인지 모르는 글을 현행으로 싣지 않는다 */
export async function loadKds(family: KdsFamily): Promise<{ text: string; index: KdsIndex; missing: string[] } | undefined> {
  const [text, index] = await Promise.all([readFile(familyFile(family), "utf8").catch(() => ""), readIndex()])
  if (!text || !index) return undefined
  return { text, index, missing: Object.keys(index.pending).filter(c => family.codes.test(c) && !text.includes(`# ${c} `)) }
}

/** 실은 기준의 개정일과 현행 여부. codes 는 "KDS 14 31 25 …" 꼴의 이름, missing 은 글이 아예 없는 기준 */
export function kdsNote(index: KdsIndex, codes: readonly string[], missing: readonly string[] = [], now = Date.now()): { text: string; stale: boolean } {
  const keys = [...new Set(codes.map(c => c.slice(0, 12)))].sort()
  const late = [...keys.filter(k => index.pending[k]), ...missing]
  const old = !(now - Date.parse(index.checkedAt) < STALE_MS)
  const day = index.checkedAt.slice(0, 10)
  return {
    stale: late.length > 0 || old,
    text: [
      `원문: 국가건설기준센터(kcsc.re.kr) 한글 파일, ${day}에 현행 목록과 대조${keys.length ? `. 실은 기준의 개정일: ${keys.map(k => `${k} ${index.codes[k]?.ymd ?? "모름"}`).join(", ")}` : ""}. 그림은 글로 옮기지 못했다`,
      ...late.map(k => `⚠️ ${k}: ${index.pending[k]}. 센터에서 현행 원문을 연다`),
      ...(old ? [`⚠️ 현행 목록과 견준 지 30일이 넘었다. 그 뒤 개정됐는지 확인한다`] : []),
    ].join("\n"),
  }
}
