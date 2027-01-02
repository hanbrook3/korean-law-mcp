/** 대지 위치 → 자치법규를 찾을 지자체. "경기도 광주시"와 "광주광역시"를 섞지 않는 것이 목적이다 */

const METRO_RE = /(?:특별시|광역시|특별자치시)$/
const PROVINCE_RE = /도$/
const REGION_RE = /^[가-힣]{1,10}(?:특별시|광역시|특별자치시|특별자치도|도|시|군|구)$/
const ALIAS: Record<string, string> = {
  서울: "서울특별시", 서울시: "서울특별시", 부산: "부산광역시", 부산시: "부산광역시", 대구: "대구광역시", 대구시: "대구광역시",
  인천: "인천광역시", 인천시: "인천광역시", 대전: "대전광역시", 대전시: "대전광역시", 울산: "울산광역시", 울산시: "울산광역시",
  세종: "세종특별자치시", 세종시: "세종특별자치시", 경기: "경기도", 강원도: "강원특별자치도", 강원: "강원특별자치도",
  전라북도: "전북특별자치도", 전북: "전북특별자치도", 제주도: "제주특별자치도", 제주: "제주특별자치도",
  충북: "충청북도", 충남: "충청남도", 전남: "전라남도", 경북: "경상북도", 경남: "경상남도", 전남도: "전라남도", 광주: "광주시",
}

/** 2026. 7. 1. 광주광역시와 전라남도가 합쳐진 지자체. 자치구·시·군은 이 이름 아래에 있다 */
const MERGED = "전남광주통합특별시"
const MERGED_FROM = "20260701"
const MERGED_OLD = ["광주광역시", "전라남도"]

/** 자치법규를 찾을 단계. 낱말 목록은 지자체기관명("경기도 김포시")과 대조한다 */
export type RegionLevel = readonly string[]

const PROVINCES = [...new Set([...Object.values(ALIAS), "광주광역시", MERGED])].filter(w => w !== "광주시")
const PREFIXES = [...new Set([...PROVINCES, ...Object.keys(ALIAS)])].filter(w => w !== "광주").sort((a, b) => b.length - a.length)
/** 제주의 행정시. 조례는 도에만 있다 */
const JEJU_CITY = /^(?:제주시|서귀포시)$/

/** "서울시강남구"처럼 붙여 쓴 시·도를 떼어 낸다. 부산진구는 그 자체가 구 이름이다 */
function unglue(word: string): string[] {
  if (PROVINCES.includes(word) || ALIAS[word] || word === "부산진구") return [word]
  const head = PREFIXES.find(p => word.startsWith(p) && REGION_RE.test(word.slice(p.length)))
  return head ? [head, word.slice(head.length)] : [word]
}

function rawWords(region: string): string[] {
  const raw = region.split(/[\s,/·()]+/).filter(Boolean).flatMap(unglue)
  return JEJU_CITY.test(raw[0] ?? "") ? ["제주특별자치도", ...raw] : raw
}

function regionWords(region: string): string[] {
  const raw = rawWords(region)
  // 경기도 광주시에는 구가 없다
  if (/^광주시?$/.test(raw[0]) && raw[1]?.endsWith("구")) raw[0] = "광주광역시"
  return raw.map(w => ALIAS[w] ?? w).filter(w => REGION_RE.test(w))
}

/**
 * 좁은 지자체부터. 자치구는 광역시와 함께 보고, 일반구("성남시 분당구")는 조례가 시에 있어 시로 올린다.
 * 읍면동·지번은 버린다. 알아볼 낱말이 없으면 빈 배열
 */
export function regionLevels(region: string, date?: string): RegionLevel[] {
  const words = regionWords(region).map(w => MERGED_OLD.includes(w) && (!date || date >= MERGED_FROM) ? MERGED : w)
  if (words.length === 0) return []
  const tail = words[words.length - 1]
  const parent = words[words.length - 2]
  if (tail.endsWith("구") && parent && /시$/.test(parent) && !METRO_RE.test(parent)) return [words.slice(0, -1)]
  // 옛 전라남도의 군은 자치구와 달리 군계획 조례를 스스로 둔다
  if (parent === MERGED && tail.endsWith("군")) return [words]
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

/** 시·도만 알아본 대지 위치. 시·군·구 조례를 보지 못했는데 조용히 넘어가지 않게 한다. 시·군·구에 조례가 없는 세종·제주는 뺀다 */
export function provinceOnly(region: string): { province: string; unread: string[] } | undefined {
  const words = regionWords(region)
  const [province] = words
  if (words.length !== 1 || !PROVINCES.includes(province) || /^(?:세종|제주)/.test(province)) return undefined
  return { province, unread: rawWords(region).slice(1).filter(w => /^[가-힣]+\d*[가-힣]*$/.test(w)) }
}

export interface RegionPlan {
  levels: readonly RegionLevel[]
  /** 통합된 시·도의 새 조례가 아직 없을 때 찾아볼 옛 지자체 이름 */
  legacy: readonly string[]
}

export function regionPlan(region: string, date?: string): RegionPlan {
  const levels = regionLevels(region, date)
  if (!levels.some(l => l.includes(MERGED))) return { levels, legacy: [] }
  const typed = regionWords(region)
  const named = MERGED_OLD.filter(w => typed.includes(w))
  if (named.length > 0) return { levels, legacy: named }
  const tail = typed[typed.length - 1]
  return { levels, legacy: tail === MERGED ? MERGED_OLD : [tail.endsWith("구") ? "광주광역시" : "전라남도"] }
}

/** 시·도 없이 적힌 시·군·구. 시·도를 알아내야 시·도 조례까지 볼 수 있다 */
export const needsProvince = (plan: RegionPlan): boolean =>
  plan.levels.length === 1 && plan.levels[0].length === 1 && !METRO_RE.test(plan.levels[0][0]) && !PROVINCE_RE.test(plan.levels[0][0])

/** 지자체기관명이 그 단계의 지자체인가. 시·도만 준 단계에 그 아래 시군구가 걸리지 않게 한다 */
export function orgMatches(org: string, level: RegionLevel): boolean {
  const parts = org.trim().replace(/^\(구\)/, "").split(/\s+/)
  const tail = level[level.length - 1]
  if (METRO_RE.test(tail) || (PROVINCE_RE.test(tail) && level.length === 1)) return parts.every(p => p === tail)
  // 통합 앞뒤로 시·도 이름만 바뀐 시·군·구는 같은 곳이다
  const canon = (w: string) => MERGED_OLD.includes(w) ? MERGED : w
  const have = parts.map(canon)
  return level.map(canon).every(w => have.includes(w)) && parts[parts.length - 1] === tail
}

/** 자치구. 건축 조례처럼 시에만 있고 구에는 따로 없는 조례가 많다 */
export const isDistrict = (level: RegionLevel): boolean => level.length > 1 && level[level.length - 1].endsWith("구")
