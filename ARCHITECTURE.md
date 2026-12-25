# Krikbuzz Live architecture

```mermaid
flowchart TD
  Browser -->|HTTP| API
  Timer[2.6 second timer] --> Engine[Scoring engine]
  API <--> DB[(SQLite WAL)]
  Engine -->|Ball and points transaction| DB
  DB -->|Replay from cursor| Hub[WebSocket hub]
  Engine -->|After commit| Hub
  Hub --> Browser
  API --> Gemini
  Engine -->|Asynchronous| Gemini
  Gemini -->|Validated line choice| Hub
```

## Data and contract

| Table | Keys and purpose |
| --- | --- |
| users | id, unique email, salt, password hash, name and role |
| sessions | token digest, user and seven-day expiry |
| balls | seq primary key and JSON event with post-ball score |
| picks | unique user, round, innings, over and a bucket with nullable points |
| chat | id, user, text and timestamp |
| recaps | last sequence of innings and three highlights |

GET /api/health, GET /api/matches and POST /api/auth/signup or /api/auth/login are public. Signup takes email, name and password. Login takes email and password. Send the returned token in the Authorization header with the Bearer scheme. POST /api/auth/logout revokes it.

Under /api/matches/demo use GET /state, GET /balls?since=42, GET /leaderboard and GET /chat. POST /predictions takes innings and over (one-based) and bucket 0-5, 6-10 or 11+. POST /chat takes text. POST /ask takes question. POST /simulate emits an extra ball for admins only.

## Walkthrough

**How does replay work?** After sequence 42 connect to /ws?matchId=demo&since=42. The server excludes the socket from live broadcast and queries rows above the cursor in ordered batches of 128. After each batch the next read sees the current high-water mark, including deliveries committed during replay. It rejoins live fan-out in the same event-loop turn as the final cursor check. The UI ignores duplicates and reconnects on gaps. Its optional sync=1 requests a ready event to refresh chat and standings after replay. Very slow clients are disconnected from live fan-out and may resume.

**What makes scoring consistent?** game.js calculates total runs and legal balls separately. Run rate equals six times runs divided by legal balls. Odd runs and completed overs swap strike. The first delivery including an extra locks the over. Synchronous validation and the unique pick key prevent duplicate predictions. Exact, adjacent and distant buckets earn 10, 3 and 0 points. A partial final over is scored when the innings ends. The server commits the ball and all pick updates together before broadcasting. The latest committed snapshot restores state on restart.

**How is AI grounded?** ai.js constructs answers from the last saved score. A model may return only a known choice key. Arbitrary prose or invented statistics cannot pass through. A wrong choice can still select an irrelevant real fact. Model latency is outside the ball transaction. Chat permits five attempts per ten seconds per account. In-memory limits reset on restart.

**What changes at 100,000 viewers?** A 1 KB message times 100,000 clients is roughly 100 MB per delivery before protocol overhead. Measure network throughput, queued bytes, event-loop lag and tail latency first. Keep one match writer, move history to shared durable storage and publish committed IDs through an outbox to multiple Redis-backed gateways. Use storage to repair pub/sub gaps. Partition by match, share rate limits and cache score snapshots. This implementation targets a single process only.

**Practice demo** Use two windows. Disconnect one and watch it catch up. Show a prediction lock, test an admin-only request as a fan, compare the leading batter with the scorecard and ask for tomorrow’s result. Explain why a local latency sample does not establish a public SLA.
