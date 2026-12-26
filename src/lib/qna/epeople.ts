/**
 * 공공데이터포털 「국민권익위원회_민원정책 질의응답조회서비스」(15074671)에서 새 민원 답변을 받는다.
 * 국민신문고 누리집을 직접 긁는 것은 이용약관 제12조 제6항이 금지하므로 반드시 이 API 로만 받는다
 */
import { readFile } from "node:fs/promises"
import { FAR_CASE_RE, MONEY_CASE_RE } from "../building/relevance.js"
import { tidy } from "../building/words.js"
import { fetchWithRetry } from "../fetch-with-retry.js"
import { readResponseText } from "../response-body.js"
import { isoDate } from "./harvest.js"
import type { QnaRecord } from "./types.js"

const BASE = "https://apis.data.go.kr/1140100/CivilPolicyQnaService"
const PAGE = 100
/** 이 날까지의 답변은 공공데이터포털 원문 파일(15164540)에서 골라 넣었다 */
const SINCE = "20260825"
export const EPEOPLE_WORDS = ["건축법", "건축물", "주택법", "주차장법", "국토의 계획", "용적률", "방화구획", "소방시설", "편의증진", "공동주택"] as const

/** 답변에 법령 이름이 스치기만 한 민원이 많아 제목으로 고른다 */
const BUILDING_TITLE_RE = /건축|용도변경|사용승인|건폐율|용적률|부설주차|주차장\s?설치|주차대수|방화|피난|계단|스프링클러|소방시설|승강기|대수선|증축|일조|채광|조경|공개공지|이격거리|지구단위|용도지역|층간소음|단열|배연|환기|충전시설|편의시설|다락|발코니|지하층|옥상|필로티|오피스텔|공동주택|다가구|근린생활/
const OFFICE_TITLE_RE = /위반|단속|신고\s?방법|불법|현황(?!도로)|표지|취득세|재산세|점용|주정차|주차\s?가능|입주자대표|관리비|선거|채용|학원|교습/
/** 민원인을 알아볼 수 있는 글은 싣지 않는다 */
const PERSON_RE = /01[016-9][-. ]?\d{3,4}[-. ]?\d{4}|\d{6}-[1-4]\d{6}|[\w.]+@[\w-]+\.\w+/

export const wantedReply = (title: string): boolean =>
  BUILDING_TITLE_RE.test(title) && !OFFICE_TITLE_RE.test(title) && !MONEY_CASE_RE.test(title) && !FAR_CASE_RE.test(title)

/** 키를 베껴 두지 않고 쓰는 사람의 파일에서 그때그때 읽는다. 파일에 설명과 두 가지 꼴(인코딩·디코딩)이 함께 있어도 된다 */
export async function readPortalKey(path: string): Promise<string> {
  const found = (await readFile(path, "utf8").catch(() => "")).match(/[A-Za-z0-9+/=%]{40,}/)?.[0]
  if (!found) throw new Error("공공데이터포털 인증키 파일을 읽지 못했다")
  return decodeURIComponent(found)
}

async function call(key: string, operation: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  try {
    const response = await fetchWithRetry(`${BASE}/${operation}?${new URLSearchParams({ ...params, serviceKey: key })}`)
    if (!response.ok) throw new Error(`공공데이터포털이 ${response.status} 로 거절했다`)
    const body = JSON.parse(await readResponseText(response)) as Record<string, unknown>
    // E03 은 맞는 글이 없다는 뜻이다
    if (body.resultCode !== "S00" && body.resultCode !== "E03") throw new Error(`공공데이터포털 응답: ${String(body.resultMessage ?? body.resultCode)}`)
    return body
  } catch (e) {
    // 주소에 키가 실려 있어 오류 글을 그대로 넘기지 않는다
    const message = e instanceof Error ? e.message : String(e)
    throw new Error([key, encodeURIComponent(key)].reduce((m, k) => m.split(k).join("***"), message))
  }
}

export async function listReplies(key: string): Promise<string[]> {
  const ids = new Set<string>()
  const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "")
  for (const keyword of EPEOPLE_WORDS) {
    for (let page = 1, total = 1; (page - 1) * PAGE < total; page++) {
      const body = await call(key, "PolicyQnaList", { firstIndex: String(page), recordCountPerPage: String(PAGE), type: "1", keyword, searchType: "2", regFrom: SINCE, regTo: today })
      total = Number(body.resultCount ?? 0)
      const list = [body.resultList ?? []].flat() as Array<{ faqNo?: unknown; title?: string }>
      if (list.length === 0) break
      for (const item of list) if (item.faqNo && wantedReply(item.title ?? "")) ids.add(String(item.faqNo))
    }
  }
  return [...ids]
}

const clean = (s: unknown): string => tidy(String(s ?? "").replace(/&(?:amp;)?apos;/g, "'").replace(/(?:&lt;|<)br\s*\/?(?:&gt;|>)/gi, "\n")).replace(/\n{3,}/g, "\n\n").trim()

/** 민원인을 알아볼 수 있는 글이면 null */
export async function fetchReply(key: string, id: string): Promise<QnaRecord | null> {
  const d = (await call(key, "PolicyQnaItem", { faqNo: id, dutySctnNm: "tqapttn" })).resultData as Record<string, unknown> | undefined
  const [title, question, answer] = [clean(d?.qnaTitl), clean(d?.qstnCntnCl), clean(d?.ansCntnCl)]
  if (!answer) throw new Error("답변이 비어 있다")
  if (PERSON_RE.test(question)) return null
  return {
    id: `epeople-${id}`, source: "국민신문고 민원질의응답(국민권익위원회, 공공데이터포털 15074671)", tier: "public_reply",
    ...(clean(d?.lawList) ? { laws: clean(d?.lawList) } : {}),
    agency: clean(d?.deptName) || clean(d?.ancName) || "기관 확인필요", docNo: "", date: isoDate(String(d?.regDate ?? "").slice(0, 8)), title, question, answer,
  }
}
