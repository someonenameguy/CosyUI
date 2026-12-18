# CosyUI Milestone Handoff: Phase 5 — Decision Models (System One) Integration

**Date:** 2026-12-18  
**Status:** Complete & Verified (24/24 Automated Tests + Live Browser Verification)

---

## 1. Summary of Work

Added first-class support for **Decision Models (System One)** — specialized single-pass classification, yes/no guardrail, and rubric scoring models that return calibrated probabilities with zero output tokens — across the CosyUI runtime, node editor, API Settings UI, starter templates, and standalone HTML exporter.

### Supported Decision Providers & Models
1. **Google Gemini Decisions API (`gemini_decision`)**
   - Endpoint: `POST https://generativelanguage.googleapis.com/v1beta/decisions` (`x-goog-api-key`, reuses configured Gemini API Key).
   - Default model: `gemini-decision-2` (also supports `gemini-decision-1`).
   - Preserves `gemini-decision-2` full `[0, 1]` `noul` bounds, adapts `noul` criteria to `true_description`/`false_description`, and keeps spread-aware `score` confidence.
   - Added a guard in generative `callGemini()` to guide users to the Decision Model / Decision Router nodes if a `gemini-decision-*` model ID is entered in a chat LLM node.
2. **OpenRouter Decisions API (`openrouter_decision`)**
   - Endpoint: `POST https://openrouter.ai/api/v1/decisions` (`Authorization: Bearer`, reuses configured OpenRouter API Key).
   - Default model: `google/gemini-decision-2` (also works with `typesafe/jev-1.16`, `celeris/celeris-1.1-decision`, `perplexity/pplx-decider-v1.3:free`, etc.).
3. **Simple Jev — Public Demo (`simple_jev_demo`)**
   - Endpoint: `POST https://simple-jev-demo-api.featherless.ai/v1/classifier` (CORS-enabled, zero API key required).
   - Default model: `featherless-ai/Qwen3.6-35B-A3B-classifier` (supports any model returned by `GET /v1/models`, including `featherless-ai/gemma-4-26B-A4B-classifier`).
4. **Simple Jev — Featherless Production / Self-Hosted HF Server (`simple_jev`)**
   - Configurable Classifier URL (`simpleJevUrl`, defaults to `https://api.featherless.ai/v1/classifier`; automatically normalizes self-hosted URLs such as `http://127.0.0.1:8000` -> `http://127.0.0.1:8000/v1/classifier`, and preserves `/v1/systemone`).
   - Optional Bearer API key (`simpleJevApiKey`, automatically scrubbed by `Sanitizer.scrubSensitiveKeys()` on export).
   - Includes `listSimpleJevModels()` helper for `GET /v1/models` discovery.
5. **Offline Mock Decision Simulator (`mock`)**
   - Deterministic zero-dependency heuristic classifier supporting `noul`, `choice`, and `score` (with spread-aware confidence and normalized probability distributions) so Decision workflows run immediately offline and serve as an optional automatic fallback.

### New Graph Nodes & Starter Template
- **`llm.decision` ("Decision Model")**: Evaluates `noul` (yes/no), `choice` (single-select), `score` (ordered rubric), or `batch` (multi-question JSON map) questions. Outputs `onComplete`, `onPass` (Yes / High Conf), `onFail` (No / Low Conf), `decision`, `value`, `confidence`, `passed`, and `result`. Supports both JSON and line-by-line criteria input.
- **`llm.decision_router` ("Decision Router")**: Ergonomic 3-way semantic router with `routeA`, `routeB`, `routeC`, and `lowConf` trigger outputs plus `choice`, `confidence`, and `probabilities` data outputs.
- **`template_decision` ("Decision Model Triage Router")**: New 5th starter template demonstrating an Urgency Grader (`score`) chained into a 3-way Intent Router (`choice`) with live telemetry HUD and Markdown output card.

---

## 2. Files Modified / Added

- `js/engine/llm-client.js` — Added `decide()`, `callGeminiDecision()`, `callOpenRouterDecision()`, `callSimpleJev()`, `listSimpleJevModels()`, `simulateMockDecision()`, `parseDecisionCriteria()`, `formatQuestionsForProvider()`, `normalizeDecisionResponse()`, `resolveSimpleJevEndpoint()`, `getDefaultDecisionModel()`, and `gemini-decision-*` guard in `callGemini()`.
- `js/nodes/node-definitions.js` — Added `llm.decision` and `llm.decision_router` nodes.
- `js/storage/templates.js` — Added `template_decision` ("Decision Model Triage Router").
- `js/storage/project-storage.js` — Added offline `llm.decision` and `llm.decision_router` execution support in `generateStandaloneHTML()`.
- `js/utils/sanitizer.js` — Extended `scrubSensitiveKeys()` to also scrub `simplejev_key` / `featherless_key`.
- `index.html` — Added Decision Models (System One) section in Settings modal, `Decision Model Triage Router` template selector option, palette placeholder update, and Help modal note.
- `js/app.js` — Wired saving and loading of `defaultDecisionProvider`, `defaultDecisionModel`, `simpleJevUrl`, and `simpleJevApiKey`.
- `tests/run-tests.js` — Added Suite 7 (`Decision Models (System One)`) covering criteria parsing, URL resolution, key scrubbing, Offline Mock Decision, wire payloads for `gemini-decision-2` / OpenRouter Decisions / `simple-jev`, and end-to-end execution of `template_decision`.
- `Notes/13_DECISION_MODELS_SPEC.md` — Architecture & wire-contract specification.
- `Handoffs/HANDOFF_PHASE_5_DECISION_MODELS.md` — This handoff summary.

---

## 3. Verification Results

- **Automated CLI Test Suite (`node tests/run-tests.js`)**: **24 Passed, 0 Failed** (all 19 existing tests + 5 new Decision Models test cases).
- **Live Browser Verification (`http://127.0.0.1:8125/`)**:
  - Verified zero console errors.
  - Verified all 5 Decision providers and config fields render properly in API Settings (`#modalSettings`).
  - Verified searching `"decision"` in `+ Add Node` displays both `Decision Model` (`llm.decision`) and `Decision Router` (`llm.decision_router`).
  - Verified `Decision Model Triage Router` loads and routes `"I was charged twice on my invoice and urgently need a refund!"` to **Billing Queue** (`confidence: 0.8098`, `urgency_score: 1.8287`, `handled_count: 1`).
- **Collaboration Protocol Hygiene**:
  - Checked `Progress/` for collisions before editing, created `Progress/agent_decision_models.txt` during implementation, and removed it upon completion.
