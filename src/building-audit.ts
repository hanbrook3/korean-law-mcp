#!/usr/bin/env node
/**
 * 건축 쟁점 점검: 쟁점마다 실무 질문을 넣어 실제 법제처 자료를 받고, 빠진 조항과 무관한 갈래를 찾는다.
 *   LAW_OC=… node build/building-audit.js --out 폴더 [--only 쟁점,쟁점]     질문마다 받은 자료를 폴더에 두고 문제를 적는다
 *   LAW_OC=… node build/building-audit.js --out 폴더 --sources             쟁점에 적은 조문·별표 전문을 받는다(주의점 대조용)
 * 엔진을 고친 뒤나 법령이 크게 바뀐 뒤 돌린다. 문제가 있으면 1 로 끝난다.
 */
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { LawApiClient } from "./lib/api-client.js"
import { auditProblems } from "./lib/building/audit/check.js"
import { AUDIT_QUESTIONS } from "./lib/building/audit/questions.js"
import { collectReview } from "./lib/building/collect.js"
import { ALL_TOPICS } from "./lib/building/match.js"
import { renderHeader, renderReview } from "./lib/building/render.js"
import { BUILDING_LAWS } from "./lib/building/types.js"
import { readExecutionLimits, RequestExecutionBudget } from "./lib/execution-limits.js"
import { maskSensitiveUrl } from "./lib/fetch-with-retry.js"
import { runWithRequestContext } from "./lib/session-state.js"
import { getAnnexes } from "./tools/annex.js"
import { getBatchArticles } from "./tools/batch-articles.js"
import { startChainDeadline } from "./tools/chain-deadline.js"
import { findLaws, nameKey } from "./lib/law-search.js"
import { ANNEX_REF_RE } from "./lib/building/annexes.js"

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const say = (line: string): void => { process.stderr.write(`${line}\n`) }

async function audit(api: LawApiClient, out: string, only?: string[]): Promise<number> {
  const summary: unknown[] = []
  let bad = 0
  for (const [i, question] of AUDIT_QUESTIONS.entries()) {
    if (only && !only.includes(question.topic)) continue
    const topic = ALL_TOPICS.find(t => t.id === question.topic)!
    const input = { topic, query: question.query, region: question.region }
    const deadline = startChainDeadline()
    const started = Date.now()
    const sections = await runWithRequestContext({ budget: new RequestExecutionBudget(readExecutionLimits()), signal: deadline.signal }, () => collectReview(api, input, deadline))
      .finally(() => deadline.dispose())
    const text = renderReview(renderHeader(question.query, input, []), topic, sections)
    const problems = auditProblems(question, sections)
    bad += problems.length
    const id = `${String(i).padStart(2, "0")}-${question.topic}`
    summary.push({ id, ...question, ms: Date.now() - started, length: text.length, problems })
    await writeFile(join(out, `${id}.json`), JSON.stringify({ question, sections, problems }))
    say(`${id} ${question.query} ${problems.length === 0 ? "이상 없음" : problems.map(p => `${p.kind}: ${p.what}`).join(" | ")}`)
  }
  await writeFile(join(out, "summary.json"), JSON.stringify(summary, null, 1))
  return bad
}

async function sources(api: LawApiClient, out: string): Promise<void> {
  const rows: unknown[] = []
  const refs = new Map<string, Set<string>>()
  for (const t of ALL_TOPICS) for (const [key, jo] of [...t.articles, ...(t.articlesWhen ?? []).flatMap(w => w.articles ?? [])]) refs.set(BUILDING_LAWS[key][0], (refs.get(BUILDING_LAWS[key][0]) ?? new Set()).add(jo))
  for (const [name, jos] of refs) {
    const law = (await findLaws(api, name, undefined, 10)).find(l => nameKey(l.lawName) === nameKey(name))
    for (const jo of jos) {
      const r = law ? await getBatchArticles(api, { lawId: law.lawId, articles: [jo] }) : undefined
      rows.push({ name, jo, efYd: law?.effectiveDate, text: r?.content?.[0]?.text ?? "법령을 찾지 못했다" })
    }
    say(`${name} ${jos.size}개 조`)
  }
  for (const ref of new Set(ALL_TOPICS.flatMap(t => [...(t.annexes ?? []), ...(t.articlesWhen ?? []).flatMap(w => w.annexes ?? []), ...(t.facets ?? []).flatMap(f => f.annexes ?? [])]))) {
    const [, lawName, annexNo] = ref.match(ANNEX_REF_RE)!
    const r = await getAnnexes(api, { lawName, ...(annexNo ? { annexNo } : { bylSeq: "000000" }), knd: "1" })
    rows.push({ name: lawName, annex: annexNo ?? "", text: r.content?.[0]?.text ?? "" })
    say(ref)
  }
  await writeFile(join(out, "sources.json"), JSON.stringify(rows))
}

async function main(): Promise<void> {
  const out = arg("out")
  if (!out) throw new Error("--out 폴더를 적는다")
  await mkdir(out, { recursive: true })
  const api = new LawApiClient({ apiKey: process.env.LAW_OC ?? "" })
  if (process.argv.includes("--sources")) return sources(api, out)
  if (await audit(api, out, arg("only")?.split(",")) > 0) process.exitCode = 1
}

main().catch(e => { say(maskSensitiveUrl(e instanceof Error ? e.message : String(e))); process.exitCode = 2 })
