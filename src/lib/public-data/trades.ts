/** 국토교통부 실거래가 — 토지 매매(15126466)·아파트 매매(15126469)·분양권 전매(15126471) */
import { listPortal, type Row } from "./client.js"

const SERVICES = {
  land_trade: { label: "토지 매매", path: "RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade" },
  apt_trade: { label: "아파트 매매", path: "RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade" },
  presale_trade: { label: "아파트 분양권·입주권 전매", path: "RTMSDataSvcSilvTrade/getRTMSDataSvcSilvTrade" },
} as const
export type TradeKind = keyof typeof SERVICES
export const MAX_MONTHS = 12

/** 두 달을 포함한 YYYYMM 목록. 거꾸로거나 한도를 넘으면 null */
export function months(from: string, to: string): string[] | null {
  const at = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(4)) - 1
  const n = at(to) - at(from) + 1
  if (n < 1 || n > MAX_MONTHS) return null
  return Array.from({ length: n }, (_, i) => { const m = at(from) + i; return `${Math.floor(m / 12)}${String(m % 12 + 1).padStart(2, "0")}` })
}

const day = (r: Row): string => `${r.dealYear}-${(r.dealMonth ?? "").padStart(2, "0")}-${(r.dealDay ?? "").padStart(2, "0")}`

function tradeLine(kind: TradeKind, r: Row): string {
  const area = kind === "land_trade" ? r.dealArea : r.excluUseAr
  const won = Number((r.dealAmount ?? "").replace(/,/g, ""))
  const unit = won > 0 && Number(area) > 0 ? ` (㎡당 ${Math.round(won / Number(area)).toLocaleString("en-US")}만원)` : ""
  const what = kind === "land_trade" ? [r.jimok, r.landUse] : [r.aptNm, r.floor && `${r.floor}층`, r.buildYear && `${r.buildYear}년 준공`, r.ownershipGbn && (r.ownershipGbn === "입" ? "입주권" : r.ownershipGbn === "분" ? "분양권" : r.ownershipGbn)]
  return `- ${day(r)} ${r.umdNm} ${r.jibun ?? ""} ${what.filter(Boolean).join(" ")} ${kind === "land_trade" ? "거래" : "전용"} ${area}㎡ ${r.dealAmount}만원${unit}${[r.shareDealingType, r.dealingGbn].map(v => v?.trim()).filter(Boolean).map(v => `, ${v}`).join("")}${r.cdealType?.trim() ? ` [해제된 거래 ${r.cdealDay?.trim() ?? ""}]` : ""}`
}

export async function trades(key: string, kind: TradeKind, sigungu: string, list: string[], text: string | undefined, limit: number): Promise<string> {
  const { label, path } = SERVICES[kind]
  const pages = []
  for (const DEAL_YMD of list) pages.push(await listPortal(key, path, { LAWD_CD: sigungu, DEAL_YMD }, 1000, 3))
  const all = pages.flatMap(p => p.rows)
  const partial = pages.some(p => p.partial)
  const words = (text ?? "").split(/\s+/).filter(Boolean)
  const hits = all.filter(r => { const s = [r.umdNm, r.aptNm, r.jibun, r.jimok, r.landUse].join(" "); return words.every(w => s.includes(w)) }).sort((a, b) => day(b).localeCompare(day(a)))
  const head = `${label} 실거래가: 시·군·구 ${sigungu}, 계약월 ${list[0]}${list.length > 1 ? `~${list.at(-1)}` : ""}${text ? `, '${text}'` : ""}`
  if (hits.length === 0) return `[${partial ? "UNCONFIRMED" : "NOT_FOUND"}] ${head} — 받은 ${all.length}건 가운데 맞는 거래가 없다${partial ? ". 다 받지 못했으므로 없다고 답하지 않는다" : ""}`
  const cancelled = hits.filter(r => r.cdealType?.trim()).length
  return [
    `${head} — 맞는 거래 ${hits.length}건(해제 ${cancelled}건 포함), 최근 것부터 ${Math.min(limit, hits.length)}건${partial ? ". ※ 일부 달은 다 받지 못했다" : ""}`,
    hits.slice(0, limit).map(r => tradeLine(kind, r)).join("\n"),
    `읽는 법:\n- 해제된 거래와 지분 거래는 시세로 쓰지 않는다.\n- 신고 기한 때문에 최근 한두 달은 거래가 더 늘어날 수 있다.${kind === "land_trade" ? "\n- 토지는 지번 일부가 가려져(예: 3**) 필지를 특정할 수 없다." : ""}`,
  ].join("\n\n")
}
