# Krikbuzz Live

A mobile-first match centre for a simulated India vs Australia T20. One Node process serves the UI, API and WebSocket hub. The match id is demo.

## Setup

Use Node 22.18+ or 24. Run these commands from the repository root.

    npm install
    npm test
    npm start

Visit http://localhost:3000 in two tabs. Windows users can double-click Start-Local.cmd instead. It uses port 4876 and a separate desktop-match.db database. Keep the console open. To use private configuration copy .env.example to .env and run node --env-file=.env server.js. Never commit .env or database files.

## Test logins

Create account → Fan Tester, fan@example.test and a new disposable password of at least eight characters. Use that same email and password to test sign-in. There are no preset public accounts. Admin testing requires ADMIN_EMAIL and ADMIN_PASSWORD before launch. Reserve that address for administrators. Restarting with these variables revokes earlier admin sessions. Tests create temporary accounts in isolated databases.

## Features and status

- Fan and admin server roles, revocable bearer sessions and salted scrypt hashes.
- India bats first. A simulated ball arrives every 2.6 seconds. Wides and no-balls count as extras. The loop keeps increasing sequence IDs. No DLS, free hits or bowler statistics.
- Ordered replay, over predictions, cumulative rankings, moderated chat and a responsive scorecard. Tests cover 50 local sockets, restart and more than 400 replayed deliveries.
- Offline scorecard after an online visit, on localhost or HTTPS. Voice input requires browser speech recognition and microphone access. Wicket push and multi-instance Redis are not implemented.
- The offline HTML preview is a separate simulation. Run the server for real accounts, chat, ranking and WebSockets.

## AI usage log

OpenAI Codex assisted with implementation, UI, tests and documentation. Runtime Gemini uses GEMINI_API_KEY and AI_MODEL on the server. With a configured key, each delivery starts an asynchronous request to choose between factual lines. The immediate line remains if the provider fails. The recap orders three calculated highlights. Questions route to calculated answers and chat uses an abuse filter followed by provider review. Chat fails closed with 503 on provider errors. Questions and chat content may go to the provider.

Without a key, templates, exact question matching and a basic word filter provide limited demo functionality. Live Gemini has not been verified. A full day can generate about 33,230 commentary calls alone. Verify quota and use an unbilled project for free-only operation. Never expose an API key through the browser or source history.

## Deployment

render.yaml specifies one free Render web service for preview. Set secrets through the dashboard. Verify /api/health, signup, two-tab predictions, chat, live provider calls and reconnect in an incognito browser. The free service may sleep and its disk is ephemeral. Do not count on this configuration to preserve users or sequences across restarts. For uninterrupted evaluation use a continuously running host with a persistent volume. The Dockerfile expects /data writable by the node user.

## Three-line project description

Krikbuzz Live streams a simulated T20 with predictions, fan chat, a scorecard and live rankings.
Node.js, SQLite and WebSockets persist and replay every delivery, with constrained Gemini responses for match questions and commentary.
Next I would separate the match writer from Redis-backed WebSocket gateways and add wicket notifications.
