/**
 * 법제처 Open API 에서 건축 관련 해석례·부처 1차 해석을 받아 한 건씩 기록으로 만든다.
 * 요청 하나의 업스트림 한도와 무관하게 오래 도는 일이라 도구가 아니라 qna-build 명령에서만 쓴다.
 */
import type { LawApiClient } from "../api-client.js"
import { CGM_EXPC_MINISTRIES } from "../cgm-expc-ministries.js"
import { decisionFields } from "../decision-fields.js"
import { extractTag, parseSearchXML } from "../xml-parser.js"
import { tidy } from "../building/words.js"
import type { QnaRecord } from "./types.js"

/** 본문에 이 말이 든 것만 모은다. 건축 설계·인허가에 걸리는 법령 이름이다 */
export const HARVEST_QUERIES = [
  "건축법", "주택법", "주택건설기준", "공동주택관리법", "국토의 계획 및 이용", "주차장법", "소방시설", "화재예방", "다중이용업소", "초고층",
  "편의증진", "교통약자", "장애물 없는", "녹색건축", "에너지절약", "도시 및 주거환경정비법", "빈집 및 소규모주택", "공공주택 특별법", "건축물관리법", "건축사법",
  "건설기술 진흥법", "건축물의 분양", "도시개발법", "교육환경", "도시교통정비", "지하안전", "환경영향평가", "도시공원", "개발제한구역", "승강기", "하수도법", "경관법",
  "피난ㆍ방화구조", "환경친화적 자동차", "자연재해대책법", "장애인복지법", "국가유산영향진단", "매장유산", "지구단위계획", "건폐율", "용적률", "바닥면적", "방화지구", "화재안전기술기준", "감지기",
] as const

/** 법제처 목록에서 전체를 뜻하는 검색어. 빈 검색어는 0건을 준다 */
export const WHOLE_LIST = "*"

const flat = (s: string): string => s.replace(/[\s·ㆍ・]/g, "")
const WORDS = HARVEST_QUERIES.map(flat)

/** 목록 전체에서 새로 올라온 글을 받을 때 쓰는 거름. 소방청 글은 모두 소방시설 이야기라 그대로 둔다 */
export function isBuildingRecord(rec: QnaRecord): boolean {
  if (rec.id.startsWith("nfaCgmExpc-")) return true
  const text = flat([rec.title, rec.question, rec.answer, rec.reason, rec.laws].join(" "))
  return WORDS.some(w => text.includes(w))
}

/** 소관 법령이 건축 설계에 걸리는 부처. 세금 해석을 주로 내는 부처는 뺀다 */
export const HARVEST_MINISTRIES = ["molit", "mohw", "nfa", "me", "motie", "khs", "moe", "mcst"] as const

export interface HarvestSource { target: string; name: string }
export const HARVEST_SOURCES: readonly HarvestSource[] = [
  { target: "expc", name: "법제처 법령해석례" },
  ...HARVEST_MINISTRIES.map(code => ({ target: `${code}CgmExpc`, name: `${CGM_EXPC_MINISTRIES[code]} 1차 해석` })),
]

const PAGE = 100
const isMoleg = (target: string) => target === "expc"

export async function listIds(api: LawApiClient, target: string, query: string, page: number): Promise<{ total: number; ids: string[] }> {
  const xml = await api.fetchApi({ endpoint: "lawSearch.do", target, extraParams: { query, search: "2", display: String(PAGE), page: String(page) } })
  const [root, item, idTag] = isMoleg(target) ? ["Expc", "expc", "법령해석례일련번호"] : ["CgmExpc", "cgmExpc", "법령해석일련번호"]
  const r = parseSearchXML(xml, root, item, c => extractTag(c, idTag))
  return { total: r.totalCnt, ids: r.items.filter(Boolean) }
}

export async function listAll(api: LawApiClient, target: string, query: string): Promise<{ total: number; ids: string[] }> {
  const first = await listIds(api, target, query, 1)
  const ids = [...first.ids]
  for (let page = 2; (page - 1) * PAGE < first.total; page++) {
    const next = await listIds(api, target, query, page)
    if (next.ids.length === 0) throw new Error(`목록 ${page}쪽이 비어 왔다(전체 ${first.total}건)`)
    ids.push(...next.ids)
  }
  return { total: first.total, ids }
}

export const isoDate = (s: string | undefined): string => {
  const d = (s ?? "").replace(/\D/g, "")
  return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : ""
}

/** 응답에 본문이 없으면 던진다. 회답 칸만 빈 것은 답이 질의 칸에 섞인 원문이라 알림을 붙여 싣는다 */
export function toRecord(json: string, src: HarvestSource, id: string): QnaRecord {
  const service = JSON.parse(json)[isMoleg(src.target) ? "ExpcService" : "CgmExpcService"]
  if (!service) throw new Error("본문이 없는 응답이다")
  const f = decisionFields(service)
  const clean = (s: string | undefined) => tidy(s ?? "").trim()
  const rec: QnaRecord = {
    id: `${src.target}-${id}`, source: `법제처 국가법령정보센터 ${src.name}`, tier: isMoleg(src.target) ? "moleg" : "ministry",
    agency: clean(f.해석기관명) || src.name.replace(" 1차 해석", ""), docNo: clean(f.안건번호), date: isoDate(f.해석일자 || f.회신일자),
    title: clean(f.안건명), question: clean(f.질의요지), answer: clean(f.회답), reason: clean(f.이유),
  }
  const laws = clean(f.관련법령)
  if (laws) rec.laws = laws
  if (!rec.answer && !rec.reason) {
    if (!rec.question) throw new Error("질의와 회답이 모두 비어 있다")
    rec.note = "원문의 회답 칸이 비어 있다. 답변이 질의 글에 함께 적혀 있을 수 있으니 확인필요"
  }
  return rec
}

export async function fetchRecord(api: LawApiClient, src: HarvestSource, id: string): Promise<QnaRecord> {
  return toRecord(await api.fetchApi({ endpoint: "lawService.do", target: src.target, type: "JSON", extraParams: { ID: id } }), src, id)
}
