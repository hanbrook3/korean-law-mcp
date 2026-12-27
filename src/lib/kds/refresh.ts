/** 센터의 현행 목록과 견주어 개정된 기준만 다시 받는다. 글을 바꾸기 전에 옛 글을 백업한다 */
import { copyFile, readFile, rename, writeFile } from "node:fs/promises"
import { sleep } from "../fetch-with-retry.js"
import { fetchKds, listGroup, type KcscEntry } from "./kcsc.js"
import { familyFile, indexFile, KDS_FAMILIES, readIndex, type KdsFamily, type KdsIndex } from "./store.js"

export interface KdsSource {
  list: (group: string, pauseMs: number) => Promise<KcscEntry[]>
  fetch: (entry: KcscEntry, pauseMs: number) => Promise<string>
}
const CENTER: KdsSource = { list: listGroup, fetch: fetchKds }

const codeOf = (part: string): string => part.slice(2, 14)
export const splitFile = (text: string): string[] => text.split(/^(?=# KDS \d\d \d\d \d\d )/m).map(t => t.trim()).filter(Boolean)

async function replace(path: string, text: string): Promise<void> {
  await writeFile(`${path}.tmp`, text)
  await rename(`${path}.tmp`, path)
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 120)

async function refreshFamily(family: KdsFamily, index: KdsIndex, source: KdsSource, pauseMs: number, today: string): Promise<{ updated: string[]; failed: string[] }> {
  const now: KcscEntry[] = []
  for (const group of family.groups) { now.push(...await source.list(group, pauseMs)); await sleep(pauseMs) }
  const path = familyFile(family)
  const parts = new Map(splitFile(await readFile(path, "utf8").catch(() => "")).map(p => [codeOf(p), p]))
  const updated: string[] = [], failed: string[] = []
  for (const entry of now) {
    if (parts.has(entry.code) && index.codes[entry.code]?.id === entry.id) { delete index.pending[entry.code]; continue }
    try {
      parts.set(entry.code, await source.fetch(entry, pauseMs))
      updated.push(entry.code)
    } catch (e) {
      index.pending[entry.code] = `${entry.ymd} 개정판을 받지 못해 ${parts.has(entry.code) ? "옛 글을 실었다" : "싣지 못했다"}(${reason(e)})`
      failed.push(entry.code)
    }
    await sleep(pauseMs)
  }
  // 목록에서 빠진 기준은 폐지됐거나 번호가 바뀐 것이다. 글은 남기고 알린다
  for (const code of parts.keys()) if (!now.some(e => e.code === code)) index.pending[code] = "센터의 현행 목록에서 빠졌다(폐지되거나 번호가 바뀌었을 수 있다)"
  if (updated.length > 0) {
    // 처음 만들 때는 백업할 옛 글이 없다
    await copyFile(path, `${path}.bak-${today}`).catch(e => { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e })
    await replace(path, [...parts].sort(([a], [b]) => a < b ? -1 : 1).map(([, t]) => t).join("\n\n"))
    for (const e of now) if (updated.includes(e.code)) { index.codes[e.code] = { name: e.name, ymd: e.ymd, id: e.id }; delete index.pending[e.code] }
  }
  return { updated, failed }
}

export async function refreshKds(pauseMs: number, source: KdsSource = CENTER, now = new Date()): Promise<string> {
  const index: KdsIndex = await readIndex() ?? { checkedAt: "", codes: {}, pending: {} }
  const updated: string[] = [], failed: string[] = []
  for (const family of KDS_FAMILIES) {
    const r = await refreshFamily(family, index, source, pauseMs, now.toISOString().slice(0, 10).replace(/-/g, ""))
    updated.push(...r.updated)
    failed.push(...r.failed)
    // 다음 묶음에서 끊겨도 바꾼 글과 목록이 어긋나지 않게 묶음마다 적는다
    await replace(indexFile(), JSON.stringify(index, null, 1))
  }
  index.checkedAt = now.toISOString()
  await replace(indexFile(), JSON.stringify(index, null, 1))
  return `건설기준 새로 ${updated.length}건${updated.length ? `(${updated.slice(0, 5).join(", ")}${updated.length > 5 ? " 등" : ""})` : ""}, 받지 못한 것 ${failed.length}건${failed.length ? `(${failed.slice(0, 5).join(", ")})` : ""}`
}
