/** 쟁점에서 찾는 조례의 갈래. 이름은 지자체마다 달라 낱말로 검색하고 정규식으로 가린다 */
import type { OrdinanceKind } from "./types.js"

export interface KindSpec {
  /** 지자체 이름 뒤에 붙여 검색할 말 */
  word: string
  /** 공백과 가운뎃점을 지운 이름과 대조한다 */
  name: RegExp
  not?: RegExp
  /** 어느 지자체에나 있는 조례. 못 찾으면 "없음"이 아니라 확인필요다 */
  universal?: boolean
  /** 조례 전체가 한 쟁점을 다룬다. 제목이 안 맞아도 앞 조문부터 싣는다 */
  dedicated?: boolean
  /** 시·도 조례도 함께 본다 */
  upper?: boolean
  /** 이름이 넓은 통합 조례. 전용 조례가 없을 때만 열고, 본문에서 쟁점의 말로 조문을 찾는다 */
  broad?: RegExp
  /** 통합 조례에서 이 말이 든 조문만 싣는다 */
  broadWords?: readonly string[]
}

export const KIND: Record<OrdinanceKind, KindSpec> = {
  도시계획: { word: "계획", name: /계획조례$/, universal: true },
  건축: { word: "건축", name: /(?<!녹색)건축조례$/, universal: true },
  주차장: {
    word: "주차장", universal: true,
    name: /(?<!부설|공영|개방|민영)주차장(?:(?:의)?설치(?:및)?(?:관리|운영)?|관리(?:및운영)?)?(?:등)?(?:에관한)?조례$/,
  },
  주택: { word: "주택", name: /(?:시|도|군|구)주택(?:건설(?:기준등에관한)?)?조례$/, upper: true },
  녹색건축: { word: "녹색건축", name: /녹색건축.*조례$/, dedicated: true, upper: true },
  친환경차: { word: "환경친화적", name: /환경친화적자동차.*조례$/, not: /노선버스|정비업|전환지원/, dedicated: true, upper: true },
  편의시설: { word: "편의시설", name: /편의시설.*조례$/, not: /청각|언어장애|수화|수어|학교시설|이동편의시설|관광|촉진단|지원에관한|이용지원/, dedicated: true, upper: true },
  BF인증: { word: "장애물 없는", name: /장애물없는.*조례$/, dedicated: true, upper: true },
  장애인주차: { word: "전용주차구역", name: /장애인전용주차구역.*조례$/, dedicated: true, upper: true },
  이동편의: { word: "교통약자", name: /이동편의시설.*조례$/, dedicated: true, upper: true },
  주거약자: { word: "주거약자", name: /주거약자.*조례$/, dedicated: true, upper: true },
  유니버설디자인: { word: "디자인", name: /(?:유니버설|범용|모두를위한|공공).*디자인.*조례$/, broad: /공공디자인/, broadWords: ["유니버설", "범용디자인", "무장애", "장애인"], not: /우수디자인|공모/, dedicated: true, upper: true },
  교통영향평가: { word: "교통영향평가", name: /교통영향평가.*조례$/, dedicated: true, upper: true },
  환경영향평가: { word: "환경영향평가", name: /환경영향평가.*조례$/, dedicated: true, upper: true },
  경관: { word: "경관", name: /(?<!자연|야간|농업)경관(?:\(.+\))?(?:관리|에관한|기본)?조례$/, upper: true },
}

/** 한 쟁점만 다루는 조례에서 설계 기준이 아닌 조문 */
export const SIDE_ARTICLE_RE = /^(?:목적|정의|다른조례|책무|시장의책무|시행규칙)|위원|교육|홍보|비용|위탁|포상|표창|협력|협조|보조금|수당|실비|예산|재정|지원센터|센터의|촉진단|모집|채용|자문|시범사업|공모전|세미나|비밀|사무의|책무|기본원칙|기본이념|기본방향|기본계획|종합계획|실태조사|현황조사|전담조직|검사원|점검요원|결과보고|의무$|역할|지원신청|지원대상|지원사업|센터|우선구매|인식개선|민관협력/

/** 건축 조례에서 행정 절차만 정한 조문. 본문에서 찾을 때 설계 기준으로 싣지 않는다 */
export const OFFICE_ARTICLE_RE = /예치금|이행강제금|대행|수수료|위원|특별회계|건축지도원|건축행정|지역건축안전센터|기능및절차|위원회|모집/

/** 설계에 바로 쓰는 조문. 전용 조례에서 앞세운다 */
export const CORE_ARTICLE_RE = /대상|기준|설치|점검|시기|적용|완화|범위|인증|구역|비율|구조/

export const kindMatches = (kind: OrdinanceKind, key: string): boolean =>
  KIND[kind].name.test(key) && !KIND[kind].not?.test(key) && !/교육청|교육감/.test(key)
