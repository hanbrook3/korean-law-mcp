/**
 * 정기 갱신. 데이터베이스 폴더에 refresh.json({"days":7})이 있을 때만, 켜져 있는 서버가 스스로 새 회신과 판례를 받는다.
 * 같은 파일에 epeopleKeyFile(공공데이터포털 인증키가 든 파일 위치)을 적으면 국민신문고의 새 답변도 받는다.
 * "kds": true 를 적으면 건설기준(KDS)의 개정판도 국가건설기준센터에서 받는다.
 * 서버가 이미 가진 법제처 인증으로 돌므로 예약 작업이나 인증키를 따로 둘 필요가 없다.
 */
import { open, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { LawApiClient } from "../api-client.js"
import { refreshKds } from "../kds/refresh.js"
import { collectNew, reasonOf } from "./collect-new.js"
import { readPortalKey } from "./epeople.js"
import { dbPath, type DbKind } from "./store.js"

const HOUR = 3_600_000
const FIRST_CHECK_MS = 3 * 60_000
const CHECK_EVERY_MS = 3 * HOUR
/** 켜진 채 꺼진 프로그램이 남긴 잠금은 이만큼 지나면 무시한다. 도는 동안에는 계속 새로 고친다 */
const STALE_LOCK_MS = 30 * 60_000
const PAUSE_MS = 700
const KINDS: readonly DbKind[] = ["qna", "case"]

export interface RefreshStatus { startedAt?: string; finishedAt?: string; nextTryAt?: string; result?: string }

const folder = (): string => dirname(dbPath("qna").path)
const file = (name: string): string => join(folder(), name)
const readJson = async <T>(path: string): Promise<T | undefined> => {
  try { return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, "")) as T } catch { return undefined }
}

export const readStatus = async (): Promise<RefreshStatus> => await readJson<RefreshStatus>(file("refresh-status.json")) ?? {}
async function writeStatus(status: RefreshStatus): Promise<void> {
  const path = file("refresh-status.json")
  await writeFile(`${path}.tmp`, JSON.stringify(status, null, 2))
  await rename(`${path}.tmp`, path)
}

/** 노트북에서는 같은 서버가 둘 이상 켜진다. 하나만 갱신하게 잠근다 */
async function lock(): Promise<(() => Promise<void>) | null> {
  const path = file("refresh.lock")
  const held = await stat(path).catch(() => null)
  if (held && Date.now() - held.mtimeMs > STALE_LOCK_MS) await rm(path, { force: true })
  const handle = await open(path, "wx").catch(() => null)
  if (!handle) return null
  await handle.writeFile(String(process.pid))
  await handle.close()
  const beat = setInterval(() => { void writeFile(path, String(process.pid)).catch(() => undefined) }, STALE_LOCK_MS / 6)
  beat.unref()
  return async () => { clearInterval(beat); await rm(path, { force: true }) }
}

/** 갱신할 때가 됐으면 돌리고 true 를 준다. 실패하면 하루 뒤에 다시 한다 */
export async function refreshIfDue(api: LawApiClient, now = Date.now(), pauseMs = PAUSE_MS): Promise<boolean> {
  const plan = await readJson<{ days?: number; epeopleKeyFile?: string; kds?: boolean }>(file("refresh.json"))
  const days = Number(plan?.days)
  if (!(days > 0)) return false
  const due = (s: RefreshStatus): boolean =>
    !(s.nextTryAt && now < Date.parse(s.nextTryAt)) && !(s.finishedAt && now - Date.parse(s.finishedAt) < days * 24 * HOUR)
  if (!due(await readStatus())) return false
  const unlock = await lock()
  if (!unlock) return false
  try {
    const before = await readStatus()
    // 잠금을 기다리는 사이 다른 서버가 끝냈을 수 있다
    if (!due(before)) return false
    await writeStatus({ ...before, startedAt: new Date(now).toISOString() })
    const notes: string[] = []
    try {
      let portalKey: string | undefined
      if (plan?.epeopleKeyFile) portalKey = await readPortalKey(plan.epeopleKeyFile).catch(e => { notes.push(`국민신문고 답변은 받지 못함(${reasonOf(e)})`); return undefined })
      for (const kind of KINDS) {
        const r = await collectNew(api, kind, { pauseMs, portalKey })
        notes.push(`${kind === "qna" ? "질의회신" : "판례"} 새로 ${r.added}건(목록 ${r.listed}건, 받지 못한 것 ${r.failures.length}건${r.failures.length ? `: ${r.failures.slice(0, 3).join(" / ")}` : ""})`)
      }
      // 건설기준을 받지 못했다고 질의회신·판례까지 내일 다시 받지는 않는다
      if (plan?.kds) notes.push(await refreshKds(pauseMs).catch(e => `건설기준은 견주지 못함(${reasonOf(e)})`))
      await writeStatus({ startedAt: new Date(now).toISOString(), finishedAt: new Date().toISOString(), result: notes.join(", ") })
    } catch (e) {
      await writeStatus({ ...before, startedAt: new Date(now).toISOString(), nextTryAt: new Date(Date.now() + 24 * HOUR).toISOString(), result: [...notes, `중단: ${reasonOf(e)}`].join(", ") })
    }
    return true
  } finally {
    await unlock()
  }
}

export function startRefresh(api: LawApiClient): void {
  let running = false
  const check = async () => {
    if (running) return
    running = true
    try { await refreshIfDue(api) } catch { /* 갱신이 안 돼도 조회는 이어 간다. 까닭은 refresh-status.json 에 남는다 */ } finally { running = false }
  }
  setTimeout(() => { void check() }, FIRST_CHECK_MS).unref()
  setInterval(() => { void check() }, CHECK_EVERY_MS).unref()
}
