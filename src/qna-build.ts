#!/usr/bin/env node
/**
 * 질의회신 데이터베이스 만들기.
 *   LAW_OC=… node build/qna-build.js --work 폴더 --out building-qna.jsonl.gz [--books books.json] [--count-only]
 *   LAW_OC=… node build/qna-build.js --update qna|case|all   [--epeople-key 인증키파일] (서버가 읽는 파일 옆에 새 자료만 덧붙인다. 판례는 이 방법으로 모은다)
 * 받은 본문을 작업 폴더에 한 줄씩 쌓아 두므로 끊겨도 다시 돌리면 이어서 받는다.
 */
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { LawApiClient } from "./lib/api-client.js"
import { maskSensitiveUrl } from "./lib/fetch-with-retry.js"
import { collectNew } from "./lib/qna/collect-new.js"
import { readPortalKey } from "./lib/qna/epeople.js"
import { fetchRecord, HARVEST_QUERIES, HARVEST_SOURCES, listAll, type HarvestSource } from "./lib/qna/harvest.js"
import { parseQna } from "./lib/qna/store.js"
import type { QnaRecord } from "./lib/qna/types.js"

const PARALLEL = 3
const say = (line: string): void => { process.stderr.write(`${line}\n`) }
const reason = (e: unknown) => maskSensitiveUrl(e instanceof Error ? e.message : String(e)).slice(0, 160)
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }

async function idsOf(api: LawApiClient, src: HarvestSource, failures: string[]): Promise<string[]> {
  const ids = new Set<string>()
  for (const query of HARVEST_QUERIES) {
    try {
      const r = await listAll(api, src.target, query)
      r.ids.forEach(id => ids.add(id))
      say(`${src.name} '${query}' ${r.total}건 → 누적 ${ids.size}건`)
    } catch (e) {
      failures.push(`목록 ${src.name} '${query}': ${reason(e)}`)
    }
  }
  return [...ids]
}

async function bodies(api: LawApiClient, src: HarvestSource, ids: string[], file: string, failures: string[]): Promise<void> {
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++]
      try {
        await appendFile(file, `${JSON.stringify(await fetchRecord(api, src, id))}\n`)
      } catch (e) {
        failures.push(`본문 ${src.name} ${id}: ${reason(e)}`)
      }
      if (++done % 200 === 0) say(`${src.name} 본문 ${done}/${ids.length}`)
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker))
}

const readRecords = async (file: string): Promise<QnaRecord[]> => {
  const raw = await readFile(file).catch(() => null)
  return raw ? parseQna(raw) : []
}

async function update(target: string): Promise<void> {
  if (!["qna", "case", "all"].includes(target)) throw new Error("--update 는 qna, case, all 가운데 하나다")
  const api = new LawApiClient({ apiKey: "" })
  const keyFile = arg("epeople-key")
  const portalKey = keyFile ? await readPortalKey(keyFile) : undefined
  for (const kind of ["qna", "case"] as const) {
    if (target !== "all" && target !== kind) continue
    const r = await collectNew(api, kind, { pauseMs: 300, say, portalKey })
    say(`완료 ${kind}: 목록 ${r.listed}건, 새로 받은 것 ${r.added}건, 실패 ${r.failures.length}건\n${r.failures.slice(0, 20).join("\n")}`)
  }
}

async function main(): Promise<void> {
  const target = arg("update")
  if (process.argv.includes("--update")) return update(target ?? "")
  const [work, out, books] = [arg("work") ?? "qna-work", arg("out") ?? "building-qna.jsonl.gz", arg("books")]
  const countOnly = process.argv.includes("--count-only")
  await mkdir(work, { recursive: true })
  const api = new LawApiClient({ apiKey: "" })
  const failures: string[] = []
  const all: QnaRecord[] = []
  for (const src of HARVEST_SOURCES) {
    const ids = await idsOf(api, src, failures)
    if (countOnly) { say(`== ${src.name} ${ids.length}건`); continue }
    const file = join(work, `${src.target}.jsonl`)
    const have = new Set((await readRecords(file)).map(r => r.id))
    await bodies(api, src, ids.filter(id => !have.has(`${src.target}-${id}`)), file, failures)
    const got = await readRecords(file)
    all.push(...got)
    say(`== ${src.name} 목록 ${ids.length}건, 본문 ${got.length}건`)
  }
  await writeFile(join(work, "failures.txt"), failures.join("\n"))
  if (countOnly) {
    say(`실패 ${failures.length}건`)
    return
  }
  if (books) all.push(...JSON.parse(await readFile(books, "utf8")) as QnaRecord[])
  const unique = [...new Map(all.map(r => [r.id, r])).values()]
  const body = gzipSync(unique.map(r => JSON.stringify(r)).join("\n"))
  parseQna(body)
  await writeFile(`${out}.tmp`, body)
  await rename(`${out}.tmp`, out)
  say(`완료: ${unique.length}건 → ${out}, 실패 ${failures.length}건(${join(work, "failures.txt")})`)
}

main().catch(e => { say(`중단: ${reason(e)}`); process.exitCode = 1 })
