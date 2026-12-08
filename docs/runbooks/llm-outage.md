# LLM provider outage

**No trading impact.** The LLM path has no access to the broker and no order tool. Risk checks, stops, exits, the
guardian's rule alerts and `/panic` never wait for a model.

**What the desk does on its own.** Each feature (guardian annotations, briefs, chat, audits, news reading, chart
vision) calls its primary model, then its fallback after a timeout (`LLM_TIMEOUT_MS`, default 30 s) or a provider
error, then sends its template. The pairs are in `config/llm.models.json` (`LLM_MODEL_MAP`). Today every pair is two
Gemini models, so a Gemini outage sends templates for every feature.

What the owner sees: briefs from the template, guardian alerts without the model's annotation, chat and audits
from their templates.

## Steps

1. Confirm it is the provider, not the cap or a key:
   ```bash
   sqlite3 -readonly data/live.db "SELECT feature, provider, outcome, count(*) FROM llm_calls
     WHERE ts > (strftime('%s','now') - 3600) * 1000 GROUP BY 1, 2, 3"
   ```
   - `timeout` or `error` across features: the provider. Check its status page.
   - `cap_blocked`: the daily cap (`LLM cap reached` alert); templates until 00:00 UTC. Not an outage.
   - `error` from one provider only, right after a key change: the key ([key-rotation.md](key-rotation.md)).
2. Nothing else is required. To stop waiting 30 s per call during a long outage, turn the LLM off: set
   `GEMINI_BACKEND=` (empty) in `.env` and restart ([restart.md](restart.md)). The log says
   `llm off: no provider configured, features use templates`. Set it back when the provider recovers.
3. Do not switch the model map to another provider in a hurry: a model map change goes in only after the replay
   eval passes (`pnpm replay-eval`).
