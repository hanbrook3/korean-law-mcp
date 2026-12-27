/**
 * 질의회신·판례 데이터베이스 파일 읽기.
 * 파일은 줄마다 한 건인 JSONL(.gz 가능)이다. 책 원문이 들어 있어 저장소·npm 묶음에 넣지 않고 쓰는 사람의 서버에만 둔다.
 * 정기 갱신이 받은 새 자료는 옆의 .new.jsonl 에 쌓이고, 읽을 때 합친다. 큰 원본을 다시 쓰지 않아 메모리가 적은 서버에서도 돈다
 */
import { readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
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

export interface QnaStore { docs: QnaDoc[]; path: string; updated: string }
export type DbKind = "qna" | "case"

const FILES: Record<DbKind, { env: string; file: string; label: string }> = {
  qna: { env: "BUILDING_QNA_DB", file: "building-qna.jsonl.gz", label: "질의회신" },
  case: { env: "BUILDING_CASE_DB", file: "building-cases.jsonl.gz", label: "판례" },
}

const key = (s: string | undefined) => nameKey(s ?? "").toLowerCase()

/** 줄바꿈으로 끊긴 낱말도 찾게 띄어쓰기를 모두 뺀다 */
export const toDoc = (rec: QnaRecord): QnaDoc => ({
  rec, title: key(`${rec.title} ${rec.section ?? ""}`), question: key(rec.question), answer: key(`${rec.answer} ${rec.reason ?? ""}`),
})

export const dbPath = (kind: DbKind): { path: string; explicit: boolean } => {
  const given = process.env[FILES[kind].env]?.trim()
  return given ? { path: given, explicit: true } : { path: join(homedir(), ".korean-law-mcp", FILES[kind].file), explicit: false }
}
/** 받아 보고 싣지 않기로 한 자료의 id 를 한 줄에 하나씩 적은 파일. 정기 갱신이 같은 것을 다시 받지 않게 한다 */
export const skipPath = (path: string): string => path.replace(/\.jsonl(?:\.gz)?$/, "") + ".skip.txt"
/** 싣지 않기로 한 id. 법제처에서 바로 찾은 자료도 여기 있으면 무관한 것으로 본다 */
export async function loadSkip(kind: DbKind): Promise<Set<string>> {
  const text = await readFile(skipPath(dbPath(kind).path), "utf8").catch(() => "")
  return new Set(text.split("\n").map(l => l.trim()).filter(Boolean))
}
/**
 * 첨부파일이 너무 커서 물을 때마다 받을 수 없는 고시의 글. 건축구조기준은 42MB 압축파일이라 주요 기준만 글로 풀어 자료 폴더에 둔다.
 * 파일 이름에 고시 일련번호가 들어 있어, 고시가 개정되면 옛 글을 현행으로 싣지 않는다
 */
export const loadRuleText = (serial: string): Promise<string> =>
  readFile(join(dirname(dbPath("qna").path), `building-rule-${serial.replace(/\D/g, "")}.txt`), "utf8").catch(() => "")
export const newPath = (path: string): string => path.replace(/\.jsonl(?:\.gz)?$/, "") + ".new.jsonl"

export function parseQna(raw: Buffer, label = "질의회신"): QnaRecord[] {
  const text = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("utf8")
  return text.split("\n").filter(l => l.trim()).map((line, i) => {
    let rec: QnaRecord
    try { rec = JSON.parse(line) } catch { throw new Error(`${label} 데이터베이스 ${i + 1}번째 줄을 읽지 못했다`) }
    if (!rec.id || !(rec.tier in TIER_LABEL) || typeof rec.answer !== "string") throw new Error(`${label} 데이터베이스 ${i + 1}번째 줄의 형식이 다르다`)
    return rec
  })
}

/** 갱신 도중 끊기면 마지막 줄이 반만 적힌다. 그 줄만 버린다. 버린 자료는 다음 갱신이 다시 받는다 */
export function parseNew(raw: Buffer, label?: string): QnaRecord[] {
  const text = raw.toString("utf8")
  return parseQna(Buffer.from(text.slice(0, text.lastIndexOf("\n") + 1)), label)
}

const cached = new Map<DbKind, { stamp: string; store: Promise<QnaStore> }>()

/** 설치되지 않았으면 null. 위치를 지정했는데 없거나 깨졌으면 던진다. 파일이 바뀌면 다시 읽는다 */
export async function loadDb(kind: DbKind): Promise<QnaStore | null> {
  const { env, label } = FILES[kind]
  const { path, explicit } = dbPath(kind)
  const extra = newPath(path)
  const [base, added] = await Promise.all([path, extra].map(p => stat(p).catch(() => null)))
  if (!base && !added) {
    if (explicit) throw new Error(`${env} 에 적힌 ${label} 데이터베이스 파일이 없다`)
    return null
  }
  const stamp = [path, base?.mtimeMs, base?.size, added?.mtimeMs, added?.size].join(":")
  const hit = cached.get(kind)
  if (hit?.stamp === stamp) return hit.store
  const read = async (): Promise<QnaStore> => {
    // 같은 id 는 다룬 쟁점이 적힌 원본을 쓰고, 무관하다고 가려 둔 id 는 새로 받은 것이어도 싣지 않는다
    const old = base ? parseQna(await readFile(path), label) : []
    const have = new Set([...old.map(r => r.id), ...(await loadSkip(kind))])
    const records = [...old, ...(added ? parseNew(await readFile(extra), label).filter(r => !have.has(r.id)) : [])]
    const updated = new Date(Math.max(base?.mtimeMs ?? 0, added?.mtimeMs ?? 0) + 9 * 3_600_000).toISOString().slice(0, 10)
    return { path, updated, docs: [...new Map(records.map(r => [r.id, r])).values()].map(toDoc) }
  }
  const store = read()
  cached.set(kind, { stamp, store })
  store.catch(() => { if (cached.get(kind)?.store === store) cached.delete(kind) })
  return store
}

export const loadQna = (): Promise<QnaStore | null> => loadDb("qna")
export const loadCases = (): Promise<QnaStore | null> => loadDb("case")
