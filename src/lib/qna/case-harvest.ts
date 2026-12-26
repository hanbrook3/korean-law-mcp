/** 법제처 Open API 에서 건축 관련 판례를 골라 한 건씩 기록으로 만든다. 판결 전문은 싣지 않고 판시사항·판결요지·참조조문을 둔다 */
import type { LawApiClient } from "../api-client.js"
import { BUILDING_CASE_RE, FAR_CASE_RE, MONEY_CASE_RE } from "../building/relevance.js"
import { tidy } from "../building/words.js"
import { decisionFields } from "../decision-fields.js"
import { parsePrecedentXML, type PrecedentItem } from "../xml-parser.js"
import { isoDate } from "./harvest.js"
import type { QnaRecord } from "./types.js"

/** 참조조문에 이 법령이 든 판례를 모은다. 옛 이름의 법령도 넣어야 지금 법리의 바탕이 된 옛 판례가 빠지지 않는다 */
export const CASE_LAWS = [
  "건축법", "주택법", "주택건설촉진법", "주택건설기준 등에 관한 규정", "공동주택관리법", "주차장법", "국토의 계획 및 이용에 관한 법률", "도시계획법",
  "소방시설", "화재예방", "편의증진", "교통약자", "환경영향평가법", "도시교통정비", "교육환경", "학교보건법", "녹색건축물", "건축물관리법", "건축사법",
  "건축물의 분양에 관한 법률", "지하안전관리", "경관법", "승강기",
] as const
/** 참조조문이 비어 온 판결은 본문 낱말로 찾아 사건명으로 고른다 */
export const CASE_WORDS = ["일조권", "일조방해", "건축허가", "사용승인", "용도변경", "부설주차장", "방화구획", "건축신고", "건폐율", "용적률", "정북방향", "피난계단", "설계변경", "사업계획승인"] as const

const PAGE = 100
/** 참조조문이 비었을 때 판결 이유에서 옮기는 글자 수 */
const BODY_MAX = 3_000

/** 건축 법령이 참조조문에 있어도 계약·소유권·보상·형사 다툼이라 설계 기준과 먼 사건명 */
const FAR_DISPUTE_RE = /소유권|부당이득|매매대금|분양대금|계약금|추심|구상금|대여금|사기|횡령|배임|뇌물|알선수재|공직선거|명도|인도|근저당|배당|파산|회생|보상금|수용재결|해고|임금|사해행위|양수금|전부금|약정금|임대차|임대보증금|입찰방해|살인|상해|명예훼손|저작권|특허|당첨|청약|주식|총회|조합장|직무집행정지|요양|유족급여|멸종위기|자동차운[수송]|공문서|취득세|취득[한하]|취득 후|감면|정수처분|에너지이용합리화/

/** 국세청 자료("수원지방법원-2020-구합-1")와 세금·형사 사건은 건축 기준을 다루지 않는다 */
function wanted(item: PrecedentItem, byLaw: boolean): boolean {
  if (/^[가-힣]+-\d{4}-/.test(item.사건번호) || MONEY_CASE_RE.test(item.판례명) || FAR_CASE_RE.test(item.판례명) || FAR_DISPUTE_RE.test(item.판례명)) return false
  return byLaw || BUILDING_CASE_RE.test(item.판례명.replace(/\s/g, ""))
}

export interface CaseQuery { law?: string; word?: string }
export const CASE_QUERIES: readonly CaseQuery[] = [...CASE_LAWS.map(law => ({ law })), ...CASE_WORDS.map(word => ({ word }))]

export async function listCases(api: LawApiClient, q: CaseQuery): Promise<{ total: number; ids: string[] }> {
  const ids: string[] = []
  let total = 0
  for (let page = 1; page === 1 || (page - 1) * PAGE < total; page++) {
    const filter: Record<string, string> = q.law ? { JO: q.law } : { query: q.word!, search: "2" }
    const r = parsePrecedentXML(await api.fetchApi({ endpoint: "lawSearch.do", target: "prec", extraParams: { ...filter, display: String(PAGE), page: String(page) } }))
    if (r.items.length === 0 && page > 1) throw new Error(`목록 ${page}쪽이 비어 왔다(전체 ${total}건)`)
    total = r.totalCnt
    ids.push(...r.items.filter(i => i.판례일련번호 && wanted(i, !!q.law)).map(i => i.판례일련번호))
  }
  return { total, ids }
}

const clean = (s: string | undefined): string => tidy(s ?? "").trim()

export function toCaseRecord(json: string, id: string): QnaRecord {
  const service = JSON.parse(json).PrecService
  if (!service || typeof service !== "object") throw new Error("본문이 없는 응답이다")
  const f = decisionFields(service)
  const [holding, gist, body] = [clean(f.판시사항), clean(f.판결요지), clean(f.판례내용)]
  if (!holding && !gist && !body) throw new Error("판시사항·요지·본문이 모두 비어 있다")
  const rec: QnaRecord = {
    id: `prec-${id}`, source: "법제처 국가법령정보센터 판례", tier: "court", agency: clean(f.법원명), docNo: clean(f.사건번호), date: isoDate(f.선고일자),
    title: clean(f.사건명), question: holding, answer: gist,
  }
  if (clean(f.참조조문)) rec.laws = clean(f.참조조문)
  if (clean(f.참조판례)) rec.refs = clean(f.참조판례)
  if (!gist && !holding) {
    const from = Math.max(0, body.search(/【\s*이\s*유\s*】/))
    rec.answer = body.slice(from, from + BODY_MAX)
    rec.note = "판시사항과 판결요지가 없는 판결이라 판결 이유의 앞부분만 옮겼다. 결론은 전문을 열어 확인한다"
  } else if (!gist) rec.note = "판결요지가 없는 판결이다. 결론은 전문을 열어 확인한다"
  return rec
}

export async function fetchCase(api: LawApiClient, id: string): Promise<QnaRecord> {
  return toCaseRecord(await api.fetchApi({ endpoint: "lawService.do", target: "prec", type: "JSON", extraParams: { ID: id } }), id)
}
