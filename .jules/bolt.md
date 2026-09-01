## 2024-05-24 - O(N) Global Graph Stats Bottleneck
**Learning:** Using `getGraphStats()` (which executes `MATCH (n) RETURN count(n)`) before and after insertions to calculate `nodesCreated` and `relsCreated` creates an O(N) bottleneck that severely degrades performance as the graph grows.
**Action:** Always extract node and relationship creation counts directly from the query execution summary (e.g., `result.summary.counters.updates()`) instead of running global count queries.
