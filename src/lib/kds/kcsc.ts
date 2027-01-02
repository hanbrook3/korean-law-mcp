/** 국가건설기준센터 누리집의 공개 목록·본문·"원문 다운로드"를 받는다. 로그인이나 인증키가 없다 */
import { parseAnnexFile } from "../annex-file-parser.js"
import { tablesToText } from "../building/annex-table.js"
import { fetchWithRetry, sleep } from "../fetch-with-retry.js"
import { readResponseArrayBuffer } from "../response-body.js"
import { cleanKds, coverage } from "./clean.js"

const BASE = "https://kcsc.re.kr/api"
const MAX_BYTES = 32 * 1024 * 1024
/** 화면 본문과 이만큼 맞지 않으면 싣지 않는다. 2026-12-27 에 받은 80개 기준은 모두 98.6% 를 넘었다 */
const MIN_COVERAGE = 0.97

export interface KcscEntry { code: string; name: string; ymd: string; id: number }
interface TreeNode { groupFullCd: string; groupNm: string; docInfoSeq: number | null; kcscCd: string; rvsnYmd: string | null }

async function json<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetchWithRetry(BASE + path, {
    timeout: 60_000, deadline: 120_000,
    ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) throw new Error(`국가건설기준센터 HTTP ${response.status}`)
  return JSON.parse(new TextDecoder().decode(await readResponseArrayBuffer(response, MAX_BYTES))) as T
}

/** 묶음 아래의 현행 기준. "KDS 41 00 00"은 차례만 있는 표지라 뺀다 */
export async function listGroup(group: string, pauseMs: number, depth = 0): Promise<KcscEntry[]> {
  const got = await json<{ result?: { tree?: TreeNode[] } }>(`/v2/open/standard-code-tree/by-full-code?grpFullCd=${group}`)
  const nodes = got.result?.tree ?? []
  if (nodes.length === 0) throw new Error(`국가건설기준센터 목록 ${group} 이 비어 있다`)
  const out: KcscEntry[] = []
  for (const n of nodes) {
    if (n.docInfoSeq && n.rvsnYmd) {
      if (!/ 00 00$/.test(n.kcscCd)) out.push({ code: n.kcscCd, name: n.groupNm.trim(), ymd: n.rvsnYmd, id: n.docInfoSeq })
    } else if (n.groupFullCd !== group && depth < 3) {
      await sleep(pauseMs)
      out.push(...await listGroup(n.groupFullCd, pauseMs, depth + 1))
    }
  }
  return out
}

/** 기준 하나의 한글 원문을 글로 푼다. 화면 본문과 맞지 않으면 던진다 */
export async function fetchKds(entry: KcscEntry, pauseMs: number): Promise<string> {
  const info = await json<{ result?: { docInfo?: { rvsn_ymd: string; doc_file_grp_id: string | null }[] } }>(`/standardCode/code-info?docCode=${encodeURIComponent(entry.code)}`)
  const file = info.result?.docInfo?.find(d => d.rvsn_ymd === entry.ymd)?.doc_file_grp_id
  if (!file) throw new Error("한글 원문이 올라와 있지 않다")
  await sleep(pauseMs)
  const response = await fetchWithRetry(`${BASE}/file/standardCode-download?fileGrpId=${encodeURIComponent(file)}&menuId=USTCD02`, { timeout: 120_000, deadline: 180_000 })
  if (!response.ok) throw new Error(`한글 원문 HTTP ${response.status}`)
  const parsed = await parseAnnexFile(await readResponseArrayBuffer(response, MAX_BYTES))
  if (!parsed.success) throw new Error("한글 원문을 읽지 못했다")
  const text = cleanKds(entry.code, entry.name, tablesToText(parsed.markdown ?? "").trim())
  await sleep(pauseMs)
  const page = await json<{ result?: { document?: { full_content: string | null }[] } }>("/standardCode/getCodeDetailInfo.do", { docCode: entry.code, docPart: "", ymd: entry.ymd })
  const { ratio } = coverage((page.result?.document ?? []).map(d => d.full_content ?? ""), text)
  if (ratio < MIN_COVERAGE) throw new Error(`푼 글이 화면 본문과 ${Math.round(ratio * 100)}%만 맞는다`)
  return text
}
