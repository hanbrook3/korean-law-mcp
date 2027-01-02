/** 건축 법규검토 쟁점 목록의 형식 */

/** 층위. 출력 순서는 실무 확인 순서(세부 기준 → 상위 법령)를 따른다 */
export type LawTier = "법률" | "시행령" | "시행규칙"

export const BUILDING_LAWS = {
  건축법: ["건축법", "법률"],
  건축영: ["건축법 시행령", "시행령"],
  건축규칙: ["건축법 시행규칙", "시행규칙"],
  피난규칙: ["건축물의 피난ㆍ방화구조 등의 기준에 관한 규칙", "시행규칙"],
  설비규칙: ["건축물의 설비기준 등에 관한 규칙", "시행규칙"],
  구조규칙: ["건축물의 구조기준 등에 관한 규칙", "시행규칙"],
  국토법: ["국토의 계획 및 이용에 관한 법률", "법률"],
  국토영: ["국토의 계획 및 이용에 관한 법률 시행령", "시행령"],
  주차법: ["주차장법", "법률"],
  주차영: ["주차장법 시행령", "시행령"],
  주차규칙: ["주차장법 시행규칙", "시행규칙"],
  주택법: ["주택법", "법률"],
  주택영: ["주택법 시행령", "시행령"],
  주택규칙: ["주택법 시행규칙", "시행규칙"],
  주택기준: ["주택건설기준 등에 관한 규정", "시행령"],
  주택기준규칙: ["주택건설기준 등에 관한 규칙", "시행규칙"],
  녹색법: ["녹색건축물 조성 지원법", "법률"],
  녹색영: ["녹색건축물 조성 지원법 시행령", "시행령"],
  편의법: ["장애인ㆍ노인ㆍ임산부 등의 편의증진 보장에 관한 법률", "법률"],
  편의영: ["장애인ㆍ노인ㆍ임산부 등의 편의증진 보장에 관한 법률 시행령", "시행령"],
  편의규칙: ["장애인ㆍ노인ㆍ임산부 등의 편의증진 보장에 관한 법률 시행규칙", "시행규칙"],
  인증규칙: ["장애물 없는 생활환경 인증에 관한 규칙", "시행규칙"],
  교통약자법: ["교통약자의 이동편의 증진법", "법률"],
  교통약자영: ["교통약자의 이동편의 증진법 시행령", "시행령"],
  교통약자규칙: ["교통약자의 이동편의 증진법 시행규칙", "시행규칙"],
  주거약자법: ["장애인ㆍ고령자 등 주거약자 지원에 관한 법률", "법률"],
  주거약자영: ["장애인ㆍ고령자 등 주거약자 지원에 관한 법률 시행령", "시행령"],
  주거약자규칙: ["장애인ㆍ고령자 등 주거약자 지원에 관한 법률 시행규칙", "시행규칙"],
  차별금지법: ["장애인차별금지 및 권리구제 등에 관한 법률", "법률"],
  차별금지영: ["장애인차별금지 및 권리구제 등에 관한 법률 시행령", "시행령"],
  장애인복지법: ["장애인복지법", "법률"],
  장애인복지규칙: ["장애인복지법 시행규칙", "시행규칙"],
  화장실법: ["공중화장실 등에 관한 법률", "법률"],
  화장실영: ["공중화장실 등에 관한 법률 시행령", "시행령"],
  소방법: ["소방시설 설치 및 관리에 관한 법률", "법률"],
  소방영: ["소방시설 설치 및 관리에 관한 법률 시행령", "시행령"],
  친환경차법: ["환경친화적 자동차의 개발 및 보급 촉진에 관한 법률", "법률"],
  친환경차영: ["환경친화적 자동차의 개발 및 보급 촉진에 관한 법률 시행령", "시행령"],
  교통법: ["도시교통정비 촉진법", "법률"],
  교통영: ["도시교통정비 촉진법 시행령", "시행령"],
  환경법: ["환경영향평가법", "법률"],
  환경영: ["환경영향평가법 시행령", "시행령"],
  재해법: ["자연재해대책법", "법률"],
  재해영: ["자연재해대책법 시행령", "시행령"],
  지하법: ["지하안전관리에 관한 특별법", "법률"],
  지하영: ["지하안전관리에 관한 특별법 시행령", "시행령"],
  유산법: ["국가유산영향진단법", "법률"],
  유산영: ["국가유산영향진단법 시행령", "시행령"],
  문화유산법: ["문화유산의 보존 및 활용에 관한 법률", "법률"],
  경관법: ["경관법", "법률"],
  경관영: ["경관법 시행령", "시행령"],
  교육환경법: ["교육환경 보호에 관한 법률", "법률"],
  교육환경영: ["교육환경 보호에 관한 법률 시행령", "시행령"],
} as const satisfies Record<string, readonly [string, LawTier]>

export type BuildingLawKey = keyof typeof BUILDING_LAWS

/** [법령, 조, 조문 제목]. 제목은 조회 때 원문과 대조해 조문이 옮겨졌는지 가려내는 데 쓴다 */
export type ArticleRef = readonly [law: BuildingLawKey, jo: string, title: string]

export type OrdinanceKind =
  | "도시계획" | "건축" | "주차장" | "주택" | "녹색건축" | "친환경차"
  | "편의시설" | "BF인증" | "장애인주차" | "이동편의" | "주거약자" | "유니버설디자인"
  | "교통영향평가" | "환경영향평가" | "경관"

export interface OrdinanceRef {
  kind: OrdinanceKind
  /** 조 제목에 든 말. 조례마다 조 번호가 달라 제목으로 찾는다. 없거나 안 맞으면 전문에서 쟁점의 말로 찾는다 */
  titles?: readonly string[]
  /** 기준 수치가 별표에 있을 때 별표 제목에 든 말 */
  annex?: string
  /** 시·도 조례도 함께 본다 */
  upper?: boolean
}

export interface AdminRuleRef {
  name: string
  /** 본문에서 찾을 말 */
  keyword: string
  /** 기준이 고시 별표에 있을 때 별표 제목에 든 말(정규식) */
  annex?: string
  /** 본문이 첨부파일로만 오는 고시. 파일을 한 번 더 받으므로 조회 수를 하나 더 셈한다 */
  file?: true
}

export type Ministry = "molit" | "nfa" | "mohw" | "me" | "motie" | "mois" | "moe" | "khs"

/** 쟁점 안의 갈래. 물음에 ask 의 말이 있으면 그 갈래의 말로 찾고 거른다 */
export interface TopicFacet {
  ask: readonly string[]
  /** 해석례·질의회신·판례가 다뤄야 하는 말이자, 긴 조문에서 먼저 실을 호를 고르는 말 */
  core: readonly string[]
  search: readonly [string, ...string[]]
  /** 이 갈래에서만 더 여는 법령 별표 */
  annexes?: readonly string[]
}

export interface TopicExtra {
  words: readonly string[]
  articles?: readonly ArticleRef[]
  annexes?: readonly string[]
}

export interface BuildingTopic {
  id: string
  label: string
  /** 질문에서 이 쟁점을 알아보는 말. 긴 말일수록 점수가 높다 */
  words: readonly string[]
  articles: readonly ArticleRef[]
  /** 물음에 words 가 있을 때만 더 싣는 조문과 별표. 앞에 적은 것부터 조회 한도가 허락하는 만큼 더한다(resolve.ts) */
  articlesWhen?: ReadonlyArray<TopicExtra>
  /** 기준표가 별표에 있는 법령: "주차장법 시행령 별표 1". 번호 없는 별표는 "별표"로 끝낸다 */
  annexes?: readonly string[]
  /** 긴 법령 별표에서 용도보다 먼저 실을 부분을 가르는 말. 별표가 용도가 아니라 지역이나 사업으로 나뉠 때 적는다 */
  annexFocus?: readonly string[]
  /** 적지 않으면 건축 조례 전문에서 쟁점의 말로 찾는다. 조례에 맡긴 것이 없는 쟁점은 빈 목록으로 둔다 */
  ordinances?: readonly OrdinanceRef[]
  adminRules?: readonly AdminRuleRef[]
  /** 이 쟁점을 검토할 때 함께 봐야 하는 쟁점 id */
  related?: readonly string[]
  /** 판례는 쟁점의 말 바로 뒤에 이 말이 있어야 싣는다. "층수가 많은 건물"처럼 스친 말을 거른다 */
  caseNear?: string
  facets?: readonly TopicFacet[]
  /** 해석례·질의회신·판례 검색어. 앞엣것이 0건이면 다음 말로 한 번 더 찾는다 */
  search: readonly [string, ...string[]]
  /** 판례·행정심판은 사건명으로 고르므로 검색어가 다를 때만 따로 적는다 */
  caseSearch?: readonly [string, ...string[]]
  ministries?: readonly Ministry[]
  /** 판정에 필요한 사업 정보 */
  needs: readonly string[]
  cautions: readonly string[]
  /** 해석례·판례 본문에 이 가운데 하나는 있어야 한다. words 에 "장애인"처럼 넓은 말이 있을 때 적는다 */
  core?: readonly string[]
  /** core 의 말이 다른 분야에서도 쓰일 때, 모아 둔 질의회신에서 분야를 가르는 말 */
  context?: readonly string[]
  /** ministries 말고도 모아 둔 회신을 받아들일 분야. 조회 수는 늘지 않는다 */
  qnaFields?: readonly Ministry[]
  /** 이 쟁점에서 자주 찾는 법제처 해석례 번호. 원문을 열어 보기 전에는 근거로 쓰지 않는다 */
  cases?: readonly string[]
}
