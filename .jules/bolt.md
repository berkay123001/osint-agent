## 2024-05-14 - [O(n²) bottleneck in pairDetailEventsToInvocations]
**Learning:** sessionGraph.ts used Array.find() inside Array.map() for tool invocation matching, creating O(n²) complexity that scales poorly with many tool calls in long conversations.
**Action:** Used Maps to group elements by ID/Name, reducing time complexity to O(n) which proved significantly faster in benchmarks (18x speedup on 20k entries). Also realized that leaving benchmark scripts in the root directory causes code review issues.
