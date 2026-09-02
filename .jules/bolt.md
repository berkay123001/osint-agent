## 2024-05-18 - Neo4j Performance Optimization
**Learning:** The application uses global count queries (`MATCH (n) RETURN count(n) AS c`, etc.) before and after writing data to determine how many nodes and relationships were created. This is extremely slow for large graphs and can cause O(N) performance bottlenecks.
**Action:** Extract node and relationship creation counts directly from the query execution summary provided by the Neo4j driver (`result.summary.counters.updates()`).
