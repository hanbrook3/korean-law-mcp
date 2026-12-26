/**
 * 공공데이터포털(apis.data.go.kr) 국토교통부 서비스 호출부.
 * 토지이용규제 2종은 EUC-KR, 나머지는 UTF-8 로 온다. 건축HUB 는 pageNo 를 빼면 numOfRows 를 무시하고 1건만 준다
 */
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { cleanHtml } from "../article-parser.js"
import { fetchWithRetry } from "../fetch-with-retry.js"
import { dbPath } from "../qna/store.js"
import { readPortalKey } from "../qna/epeople.js"
import { readResponseBytes } from "../response-body.js"

const BASE = "https://apis.data.go.kr/1613000"
/** 건축HUB 는 한 쪽에 100건까지만 준다 */
export const HUB_PAGE = 100

export type Row = Record<string, string>
export interface Page { rows: Row[]; total: number; partial: boolean }

/** 환경 변수에 적은 키 파일. 없으면 질의회신 정기 갱신(refresh.json)에 적어 둔 것을 함께 쓴다 */
export async function portalKeyFile(): Promise<string | undefined> {
  const given = process.env.PUBLIC_DATA_KEY_FILE?.trim()
  if (given) return given
  try {
    const plan = JSON.parse(await readFile(join(dirname(dbPath("qna").path), "refresh.json"), "utf8")) as { epeopleKeyFile?: string }
    return plan.epeopleKeyFile
  } catch { return undefined }
}

export const tagsOf = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map(m => m[1])
export const tagOf = (xml: string, tag: string): string => cleanHtml(tagsOf(xml, tag)[0] ?? "")

export const rowsOf = (xml: string): Row[] => tagsOf(xml, "item").map(item =>
  Object.fromEntries([...item.matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(m => [m[1], cleanHtml(m[2])])))

/** 한꺼번에 많이 부르면 503 이나 깨진 응답이 온다(2026-12-27 실측, 20여 건 동시). 셋씩만 보낸다 */
const MAX_ACTIVE = 3
let active = 0
const waiting: Array<() => void> = []
async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  // 자리는 끝난 쪽이 바로 넘겨주므로 기다린 쪽은 다시 세지 않는다
  if (active >= MAX_ACTIVE) await new Promise<void>(resolve => waiting.push(resolve))
  else active++
  try { return await job() } finally {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}

async function fetchXml(key: string, path: string, params: Record<string, string>): Promise<string> {
  const response = await fetchWithRetry(`${BASE}/${path}?${new URLSearchParams({ ...params, serviceKey: key })}`)
  if (response.status === 401 || response.status === 403) throw new Error(`공공데이터포털이 ${response.status} 로 거절했다. ${path.split("/")[0]} 의 활용신청과 인증키를 확인한다`)
  if (!response.ok) throw new Error(`공공데이터포털 HTTP ${response.status}. 잠시 뒤 다시 조회한다`)
  const charset = /euc-kr/i.test(response.headers.get("content-type") ?? "") ? "euc-kr" : "utf-8"
  return new TextDecoder(charset).decode(await readResponseBytes(response))
}

/** 정상 응답의 XML. 주소에 키가 실리므로 오류 글에서 키를 지운다 */
export async function callPortal(key: string, path: string, params: Record<string, string>): Promise<string> {
  try {
    let xml = await inTurn(() => fetchXml(key, path, params))
    // 200 인데 결과 코드가 없는 깨진 응답은 한 번 더 부른다
    if (!tagOf(xml, "resultCode") && !tagOf(xml, "returnReasonCode")) xml = await inTurn(() => fetchXml(key, path, params))
    const code = tagOf(xml, "resultCode") || tagOf(xml, "returnReasonCode")
    if (!/^0+$/.test(code)) throw new Error(`공공데이터포털 응답 ${code || "형식 오류"}: ${tagOf(xml, "resultMsg") || tagOf(xml, "returnAuthMsg") || cleanHtml(xml).slice(0, 80)}`)
    return xml
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    const hidden = [encodeURIComponent(key), key].reduce((m, k) => m.split(k).join("***"), message)
    if (hidden === message) throw e
    throw new Error(hidden)
  }
}

/** 쪽을 넘기며 모은다. maxPages 안에 다 받지 못하면 partial */
export async function listPortal(key: string, path: string, params: Record<string, string>, size = HUB_PAGE, maxPages = 1): Promise<Page> {
  const rows: Row[] = []
  let total = 0
  for (let page = 1; page <= maxPages; page++) {
    const xml = await callPortal(key, path, { ...params, numOfRows: String(size), pageNo: String(page) })
    const got = rowsOf(xml)
    total = Number(tagOf(xml, "totalCount")) || 0
    rows.push(...got)
    if (got.length === 0 || rows.length >= total) break
  }
  return { rows, total, partial: rows.length < total }
}

/** 업스트림은 빈칸을 공백이나 0 으로 채운다 */
export const has = (v: string | undefined): v is string => !!v?.trim() && !/^0+(?:\.0+)?$/.test(v.trim())
export const ymd = (v: string | undefined): string => /^\d{8}$/.test(v ?? "") ? `${v!.slice(0, 4)}-${v!.slice(4, 6)}-${v!.slice(6)}` : ""
/** [이름, 값, 단위] 가운데 값이 있는 것만 잇는다 */
export const facts = (list: Array<[string, string | undefined, string?]>): string =>
  list.filter(([, v]) => has(v)).map(([n, v, unit]) => `${n} ${v!.trim()}${unit ?? ""}`).join(", ")
