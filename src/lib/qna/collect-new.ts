/** 법제처 목록과 견줘 아직 없는 회신·판례만 받아 .new.jsonl 에 덧붙인다. 한 건씩 적으므로 끊겨도 받은 데까지 남는다 */
import { appendFile, mkdir, readFile } from "node:fs/promises"
import { dirname } from "node:path"
import type { LawApiClient } from "../api-client.js"
import { maskKeysInText, maskSensitiveUrl, sleep } from "../fetch-with-retry.js"
import { CASE_QUERIES, fetchCase, listCases } from "./case-harvest.js"
import { fetchReply, listReplies } from "./epeople.js"
import { fetchRecord, HARVEST_QUERIES, HARVEST_SOURCES, isBuildingRecord, listAll, WHOLE_LIST } from "./harvest.js"
import { dbPath, loadDb, newPath, skipPath, type DbKind } from "./store.js"
import type { QnaRecord } from "./types.js"

export interface CollectOptions {
  /** 요청 사이에 쉬는 시간. 법제처 서버에 부담을 주지 않는다 */
  pauseMs: number
  signal?: AbortSignal
  /** 공공데이터포털 인증키. 있을 때만 국민신문고 답변도 받는다 */
  portalKey?: string
  say?: (line: string) => void
}
export interface CollectResult { kind: DbKind; listed: number; added: number; failures: string[] }

interface Job { name: string; list: () => Promise<string[]>; idOf: (id: string) => string; /** 싣지 않기로 한 글이면 null */ fetch: (id: string) => Promise<QnaRecord | null> }

const replyJob = (key: string): Job => ({ name: "국민신문고 답변", list: () => listReplies(key), idOf: id => `epeople-${id}`, fetch: id => fetchReply(key, id) })

/** 이미 본 글의 목록(skip)이 있으면 낱말로 찾지 않고 목록 전체와 견준다. 낱말 검색은 새 회신을 놓친다(2026-12-27 대조에서 441건) */
const jobsOf = (api: LawApiClient, kind: DbKind, whole: boolean, portalKey?: string): Job[] => kind === "case"
  ? CASE_QUERIES.map(q => ({
    name: `판례 ${q.law ? `참조조문 '${q.law}'` : `본문 '${q.word}'`}`, list: async () => (await listCases(api, q)).ids, idOf: (id: string) => `prec-${id}`, fetch: (id: string) => fetchCase(api, id),
  }))
  : [...HARVEST_SOURCES.flatMap(src => (whole ? [WHOLE_LIST] : HARVEST_QUERIES).map(query => ({
    name: `${src.name} '${query}'`, list: async () => (await listAll(api, src.target, query)).ids, idOf: (id: string) => `${src.target}-${id}`, fetch: async (id: string) => {
      const rec = await fetchRecord(api, src, id)
      return !whole || isBuildingRecord(rec) ? rec : null
    },
  }))), ...(portalKey ? [replyJob(portalKey)] : [])]

/** 연달아 이만큼 실패하면 법제처가 막혔거나 인증이 안 되는 것이라 멈춘다 */
const MAX_STREAK = 8

export const reasonOf = (e: unknown): string => maskKeysInText(maskSensitiveUrl(e instanceof Error ? e.message : String(e)), [process.env.LAW_OC]).slice(0, 160)

export async function collectNew(api: LawApiClient, kind: DbKind, { pauseMs, signal, say, portalKey }: CollectOptions): Promise<CollectResult> {
  const out = newPath(dbPath(kind).path)
  await mkdir(dirname(out), { recursive: true })
  const have = new Set((await loadDb(kind).catch(e => { if (/파일이 없다/.test(String(e))) return null; throw e }))?.docs.map(d => d.rec.id))
  const skipFile = skipPath(dbPath(kind).path)
  const skipped = (await readFile(skipFile, "utf8").catch(() => "")).split(/\s+/).filter(Boolean)
  skipped.forEach(id => have.add(id))
  const seen = new Set<string>()
  const result: CollectResult = { kind, listed: 0, added: 0, failures: [] }
  let streak = 0
  const attempt = async <T>(name: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (pauseMs > 0) await sleep(pauseMs, signal)
    signal?.throwIfAborted()
    try {
      const value = await work()
      streak = 0
      return value
    } catch (e) {
      if (signal?.aborted) throw e
      result.failures.push(`${name}: ${reasonOf(e)}`)
      if (++streak >= MAX_STREAK) throw new Error(`연달아 ${MAX_STREAK}번 실패해 멈췄다. 마지막: ${reasonOf(e)}`)
      return undefined
    }
  }
  let first = true
  for (const job of jobsOf(api, kind, skipped.length > 0, portalKey)) {
    const ids = await attempt(`목록 ${job.name}`, job.list) ?? []
    for (const raw of ids) {
      const id = job.idOf(raw)
      if (seen.has(id)) continue
      seen.add(id)
      if (have.has(id)) continue
      const rec = await attempt(`본문 ${id}`, () => job.fetch(raw))
      if (!rec) {
        // 받아 보니 건축과 무관한 글은 적어 두어 다음 갱신이 다시 받지 않게 한다. 실패(undefined)는 다시 받는다
        if (rec === null) await appendFile(skipFile, `\n${id}`)
        continue
      }
      // 앞선 갱신이 줄 가운데서 끊겼을 수 있어 처음에는 줄을 바꾸고 적는다
      await appendFile(out, `${first ? "\n" : ""}${JSON.stringify(rec)}\n`)
      first = false
      result.added++
    }
    result.listed = seen.size
    say?.(`${job.name} ${ids.length}건 → 누적 ${seen.size}건, 새로 받은 것 ${result.added}건, 실패 ${result.failures.length}건`)
  }
  return result
}
