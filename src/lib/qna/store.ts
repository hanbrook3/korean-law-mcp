/**
 * 질의회신 데이터베이스 파일 읽기.
 * 파일은 줄마다 한 건인 JSONL(.gz 가능)이다. 책 원문이 들어 있어 저장소·npm 묶음에 넣지 않고 쓰는 사람의 서버에만 둔다.
 */
import { readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"
import { nameKey } from "../law-search.js"
import { TIER_LABEL, type QnaRecord } from "./types.js"

export interface QnaDoc {
  rec: QnaRecord
  /** 띄어쓰기를 뺀 글. 찾을 때마다 만들면 느리다 */
  title: string
  question: string
  answer: string
}

export interface QnaStore { docs: QnaDoc[]; path: string }

const key = (s: string | undefined) => nameKey(s ?? "").toLowerCase()

/** 줄바꿈으로 끊긴 낱말도 찾게 띄어쓰기를 모두 뺀다 */
export const toDoc = (rec: QnaRecord): QnaDoc => ({
  rec, title: key(`${rec.title} ${rec.section ?? ""}`), question: key(rec.question), answer: key(`${rec.answer} ${rec.reason ?? ""}`),
})

export const qnaPath = (): { path: string; explicit: boolean } => {
  const given = process.env.BUILDING_QNA_DB?.trim()
  return given ? { path: given, explicit: true } : { path: join(homedir(), ".korean-law-mcp", "building-qna.jsonl.gz"), explicit: false }
}

export function parseQna(raw: Buffer): QnaRecord[] {
  const text = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8")
  return text.split("\n").filter(l => l.trim()).map((line, i) => {
    let rec: QnaRecord
    try { rec = JSON.parse(line) } catch { throw new Error(`질의회신 데이터베이스 ${i + 1}번째 줄을 읽지 못했다`) }
    if (!rec.id || !(rec.tier in TIER_LABEL) || typeof rec.answer !== "string") throw new Error(`질의회신 데이터베이스 ${i + 1}번째 줄의 형식이 다르다`)
    return rec
  })
}

let cached: { stamp: string; store: Promise<QnaStore> } | undefined

/** 설치되지 않았으면 null. 위치를 지정했는데 없거나 깨졌으면 던진다. 파일이 바뀌면 다시 읽는다 */
export async function loadQna(): Promise<QnaStore | null> {
  const { path, explicit } = qnaPath()
  const info = await stat(path).catch(() => null)
  if (!info) {
    if (explicit) throw new Error("BUILDING_QNA_DB 에 적힌 질의회신 데이터베이스 파일이 없다")
    return null
  }
  const stamp = `${path}:${info.mtimeMs}:${info.size}`
  if (cached?.stamp !== stamp) {
    const store = readFile(path).then(raw => ({ path, docs: parseQna(raw).map(toDoc) }))
    cached = { stamp, store }
    store.catch(() => { if (cached?.store === store) cached = undefined })
  }
  return cached.store
}
