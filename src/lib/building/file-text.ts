/** 법제처가 파일로만 주는 기준(조례 별표, 첨부파일뿐인 고시)을 내려받아 글로 푼다 */
import JSZip from "jszip"
import { parseAnnexFile } from "../annex-file-parser.js"
import { SimpleCache } from "../cache.js"
import { fetchWithRetry } from "../fetch-with-retry.js"
import { readResponseArrayBuffer } from "../response-body.js"
import { tablesToText } from "./annex-table.js"

const HOST_RE = /^(?:www\.)?law\.go\.kr$/
/** 고시 첨부는 일반 응답 한도(8MB)를 넘기도 한다. 이보다 큰 것은 store.ts 의 loadRuleText 가 자료 폴더에서 읽는다 */
const MAX_FILE_BYTES = 16 * 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000
/** 고시 첨부는 글로 풀면 수십만 자가 되기도 해 적게 둔다 */
const fileCache = new SimpleCache(20)
const DOC_RE = /\.(?:hwpx?|pdf)$/i
/** 고친 이유와 견준 표는 기준이 아니다 */
const NOT_RULE_RE = /신구|대비표|이유서|서식|보도자료|검토서/

export type FileText = { text: string } | { reason: string }

/** 받은 주소는 바깥 자료다. 법제처 파일 주소만 https 로 연다 */
export function lawFileUrl(link: string): string | undefined {
  try {
    const url = new URL(link, "https://www.law.go.kr")
    if (!HOST_RE.test(url.hostname)) return undefined
    return `https://www.law.go.kr${url.pathname}${url.search}`
  } catch {
    return undefined
  }
}

/** 기준 본문으로 보이는 파일을 고른다. 한글 파일이 표를 가장 잘 살린다 */
export function pickAttachment<T extends { name: string }>(files: readonly T[]): T | undefined {
  const rank = (name: string) => /\.hwpx$/i.test(name) ? 0 : /\.hwp$/i.test(name) ? 1 : /\.pdf$/i.test(name) ? 2 : /\.zip$/i.test(name) ? 3 : 9
  return files.filter(f => !NOT_RULE_RE.test(f.name) && rank(f.name) < 9).sort((a, b) => rank(a.name) - rank(b.name))[0]
}

async function unzip(buffer: ArrayBuffer): Promise<ArrayBuffer | undefined> {
  const zip = await JSZip.loadAsync(buffer)
  // 한글 hwpx 도 zip 이다. 문서가 든 묶음일 때만 안을 연다
  if (zip.file("mimetype") || zip.file("Contents/content.hpf")) return buffer
  const files = Object.values(zip.files).filter(f => !f.dir && DOC_RE.test(f.name))
  const entry = pickAttachment(files)
  return entry && entry.async("arraybuffer")
}

export async function lawFileText(link: string): Promise<FileText> {
  const url = lawFileUrl(link)
  if (!url) return { reason: "법제처 파일 주소가 아니다" }
  const key = `lawfile:${url}`
  const cached = fileCache.get<string>(key)
  if (cached) return { text: cached }
  const response = await fetchWithRetry(url, { timeout: 30_000 })
  if (!response.ok) return { reason: `파일을 받지 못했다(HTTP ${response.status})` }
  const received = await readResponseArrayBuffer(response, MAX_FILE_BYTES)
  const zipped = new Uint8Array(received, 0, Math.min(2, received.byteLength))
  const buffer = zipped[0] === 0x50 && zipped[1] === 0x4b ? await unzip(received) : received
  if (!buffer) return { reason: "압축파일 안에 읽을 수 있는 문서가 없다" }
  const parsed = await parseAnnexFile(buffer)
  const text = tablesToText(parsed.markdown ?? "").trim()
  if (!parsed.success || !text) return { reason: parsed.isImageBased ? "그림으로만 된 파일이라 글로 옮길 수 없다" : "파일의 글을 읽지 못했다" }
  fileCache.set(key, text, DAY_MS)
  return { text }
}
