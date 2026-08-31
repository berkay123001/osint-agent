
## 2024-08-31 - Neo4j Graph Write Bottleneck Eliminated
**Learning:** Functions that write to the graph in batches or series (like `writeOsintToGraph`) were calling a helper `getGraphStats()` before and after to count how many nodes and relationships were created. This helper performed two global O(N) queries: `MATCH (n) RETURN count(n)` and `MATCH ()-[r]->() RETURN count(r)`. As the graph scales, doing this twice per write creates a massive, unnecessary performance bottleneck and potential race conditions.
**Action:** Instead of global counts, always extract creation metrics directly from the Neo4j driver's query result summary using `result.summary.counters.updates().nodesCreated` and `relationshipsCreated`. Propagate these counters up the call chain.
