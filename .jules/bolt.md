## 2026-08-27 - [autoVisualIntel Concurrent Execution]
**Learning:** Sequential async await calls on independent items (like analyzing multiple profiles) can create significant bottlenecks.
**Action:** Use `Promise.all` with `.map` to execute independent async tasks concurrently.
