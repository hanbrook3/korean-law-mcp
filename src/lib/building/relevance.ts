/**
 * 해석례·질의회신·판례·행정심판 목록에서 제목으로 관련성을 가린다.
 * 본문 검색은 세금·부담금·형사 사건까지 끌고 오므로(2026-12-23 실측) 받은 순서대로 보여 주면 쟁점과 먼 것이 앞에 선다.
 */
import { nameKey } from "../law-search.js"
import { BUILDING_LAWS, type BuildingTopic } from "./types.js"
import { mentions, topicWords } from "./words.js"

export type ListKind = "interpretation" | "ministry" | "case"

/** 건축 인허가 분쟁의 사건명에 드는 말. "손해배상(기)"처럼 내용을 알 수 없는 사건명은 걸리지 않는다 */
export const BUILDING_CASE_RE = /건축|주택건설|사용승인|사용검사|용도변경|대수선|공사중지|공사금지|시정명령|이행강제금|개발행위|정비사업|사업시행계획|일조|주차장|소방/
/** 세금·부담금 사건. 국세청 자료는 사건번호가 "수원지방법원-2020-구합-66658" 꼴이다 */
export const MONEY_CASE_RE = /과세|납세|비과세|[가-힣]{2,}세(?:등|및|\s|[가-힣]{0,6}(?:부과|경정|환급|면제))|부담금|부과\s?대상|사건번호:\s*[가-힣]+-\d{4}-/

/** 같은 "건축"이 들어도 기준 해석과 먼 사건: 사고 형사사건, 자격시험, 지방세 감면 */
export const FAR_CASE_RE = /치사|특정경제범죄|치상|자격시험|감면대상|고급오락장|과태료|웹사이트|문서위조|정보통신|예금|특수교육|특별교통수단|개발부담금|이주정착금|콜택시|주거침입|횡령|배임|사기|명예훼손|감리비|용역비|공사대금|임금|부당이득|구상금|약정금|온천|등록취소|영업정지|지정거부|시설관리사|공사업\s?(?:면허|등록)|영향평가업|감리자\s?모집|제조업(?!소)|유지관리업|유발부담금|유발금|대행[^\s]{0,4}\s?업무정지|발굴조사\s?업무정지/

/** 조문에 적힌 법령의 줄기 이름: "건축법 시행령" → "건축법" */
export function lawStems(topic: BuildingTopic): string[] {
  return [...new Set(topic.articles.map(([key]) => nameKey(BUILDING_LAWS[key][0].replace(/ 시행(?:령|규칙)$/, ""))))]
}

export function scoreItem(item: string, topic: BuildingTopic, kind: ListKind, keyword?: string): number {
  const raw = item.split("\n")[0].toLowerCase()
  const title = nameKey(raw)
  const byWord = mentions(raw, topicWords(topic, keyword)) > 0 ? 2 : 0
  if (kind === "case") return MONEY_CASE_RE.test(item) || FAR_CASE_RE.test(raw) ? 0 : byWord + (BUILDING_CASE_RE.test(title) ? 1 : 0)
  if (!keyword && FAR_CASE_RE.test(raw)) return 0
  const cited = lawStems(topic).some(law => title.includes(law))
  // 법제처 해석례 제목에는 물은 법령이 「」로 적힌다. 다른 법령만 적혔으면 이 쟁점의 해석이 아니다
  if (topic.cases?.some(no => item.includes(no))) return 4
  if (kind === "interpretation" && /[「｢]/.test(item) && !cited) return 0
  if (kind === "ministry" && MONEY_CASE_RE.test(item)) return 0
  return byWord + (cited ? 1 : 0)
}

/** 도구가 찍은 목록을 항목으로 나눈다. 항목은 "[일련번호] 제목"으로 시작한다 */
export function splitItems(text: string): { total: number; items: string[] } {
  const items = text.split(/\n(?=\[\d+\] )/).slice(1)
    .map(i => i.split("\n").filter(l => l.trim() && !/^\s*(?:링크|상세링크)\s*:/.test(l) && !/^\S*(?:💡|⚠)/.test(l)).join("\n").trim())
  const total = Number(text.match(/총\s*([\d,]+)건/)?.[1].replace(/,/g, "") ?? items.length)
  return { total, items }
}

const titleKey = (item: string): string => nameKey(item.split("\n")[0].replace(/^\[\d+\]/, ""))

/** 관련 있어 보이는 항목을 점수 순으로. 같은 점수는 받은 순서를 지킨다 */
export function pickRelevant(items: readonly string[], topic: BuildingTopic, kind: ListKind, keyword?: string): string[] {
  return items.map((item, i) => ({ item, i, score: scoreItem(item, topic, kind, keyword) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    // 같은 물음에 같은 답이 번호만 달리 두 번 실리는 일이 잦다. 점수가 높은 쪽을 남긴다
    .filter((x, i, all) => all.findIndex(y => titleKey(y.item) === titleKey(x.item)) === i)
    .map(x => x.item)
}
