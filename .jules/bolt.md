## 2024-05-24 - Parallel Graph Queries
**Learning:** Sequential await calls in `for...of` loops are an anti-pattern when making independent database or external calls. In `src/lib/pivotAnalyzer.ts`, multiple sequential graph lookups were being made to determine pivot opportunities.
**Action:** Replace `for...of` loops containing independent `await` calls with `Array.prototype.map` returning promises, then resolve them concurrently using `Promise.all`. This significantly reduces total latency for I/O bound operations.
