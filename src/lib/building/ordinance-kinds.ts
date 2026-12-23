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
  친환경차: { word: "환경친화적", name: /환경친화적자동차.*조례$/, dedicated: true, upper: true },
  편의시설: { word: "편의시설", name: /편의시설.*조례$/, not: /청각|언어장애|수화|수어|학교시설|이동편의시설|관광/, dedicated: true, upper: true },
  BF인증: { word: "장애물 없는", name: /장애물없는.*조례$/, dedicated: true, upper: true },
  장애인주차: { word: "전용주차구역", name: /장애인전용주차구역.*조례$/, dedicated: true, upper: true },
  이동편의: { word: "교통약자", name: /이동편의시설.*조례$/, dedicated: true, upper: true },
  주거약자: { word: "주거약자", name: /주거약자.*조례$/, dedicated: true, upper: true },
  유니버설디자인: { word: "디자인", name: /(?:유니버설|범용|모두를위한).*디자인.*조례$/, dedicated: true, upper: true },
}

/** 한 쟁점만 다루는 조례에서 설계 기준이 아닌 조문 */
export const SIDE_ARTICLE_RE = /^(?:목적|정의|다른조례|책무|시장의책무|시행규칙)|위원|교육|홍보|비용|위탁|포상|표창|협력|보조금|수당/

export const kindMatches = (kind: OrdinanceKind, key: string): boolean =>
  KIND[kind].name.test(key) && !KIND[kind].not?.test(key) && !/교육청|교육감/.test(key)
