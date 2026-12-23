/** 대지 위치 → 자치법규를 찾을 지자체. "경기도 광주시"와 "광주광역시"를 섞지 않는 것이 목적이다 */

const METRO_RE = /(?:특별시|광역시|특별자치시)$/
const PROVINCE_RE = /도$/
const REGION_RE = /^[가-힣]{1,10}(?:특별시|광역시|특별자치시|특별자치도|도|시|군|구)$/
const ALIAS: Record<string, string> = {
  서울: "서울특별시", 서울시: "서울특별시", 부산: "부산광역시", 부산시: "부산광역시", 대구: "대구광역시", 대구시: "대구광역시",
  인천: "인천광역시", 인천시: "인천광역시", 대전: "대전광역시", 대전시: "대전광역시", 울산: "울산광역시", 울산시: "울산광역시",
  세종: "세종특별자치시", 세종시: "세종특별자치시", 경기: "경기도", 강원도: "강원특별자치도", 강원: "강원특별자치도",
  전라북도: "전북특별자치도", 전북: "전북특별자치도", 제주도: "제주특별자치도", 제주: "제주특별자치도",
  충북: "충청북도", 충남: "충청남도", 전남: "전라남도", 경북: "경상북도", 경남: "경상남도",
}

/** 자치법규를 찾을 단계. 낱말 목록은 지자체기관명("경기도 김포시")과 대조한다 */
export type RegionLevel = readonly string[]

/**
 * 좁은 지자체부터. 자치구는 광역시와 함께 보고, 일반구("성남시 분당구")는 조례가 시에 있어 시로 올린다.
 * 읍면동·지번은 버린다. 알아볼 낱말이 없으면 빈 배열
 */
export function regionLevels(region: string): RegionLevel[] {
  const words = region.trim().split(/\s+/).map(w => ALIAS[w] ?? w).filter(w => REGION_RE.test(w))
  if (words.length === 0) return []
  const tail = words[words.length - 1]
  const parent = words[words.length - 2]
  if (tail.endsWith("구") && parent && /시$/.test(parent) && !METRO_RE.test(parent)) return [words.slice(0, -1)]
  if (/[군구]$/.test(tail) && parent && METRO_RE.test(parent)) return [words, words.slice(0, -1)]
  // 제주의 행정시에는 조례가 없다
  if (parent === "제주특별자치도") return [[parent]]
  return [words]
}

/** 시·도 없이 적으면 어느 곳인지 알 수 없는 이름. "광주시"는 광주광역시를 줄여 부르는 말이기도 하다 */
export function ambiguousRegion(levels: readonly RegionLevel[]): string | undefined {
  const only = levels.length === 1 && levels[0].length === 1 ? levels[0][0] : undefined
  return only === "광주시" ? "광주광역시, 경기도 광주시" : undefined
}

/** 지자체기관명이 그 단계의 지자체인가. 시·도만 준 단계에 그 아래 시군구가 걸리지 않게 한다 */
export function orgMatches(org: string, level: RegionLevel): boolean {
  const parts = org.trim().split(/\s+/)
  if (!level.every(w => parts.includes(w))) return false
  const tail = level[level.length - 1]
  if (METRO_RE.test(tail) || (PROVINCE_RE.test(tail) && level.length === 1)) return parts.every(p => p === tail)
  return parts[parts.length - 1] === tail
}
