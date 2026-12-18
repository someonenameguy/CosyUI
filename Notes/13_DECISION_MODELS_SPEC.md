# CosyUI Specification 13 — Decision Models (System One) Integration

**Date:** 2026-12-18  
**Status:** Complete & Verified (24/24 Automated Tests + Live Browser Verification)  
**Target Models & Backends:** Google `gemini-decision-2` / `gemini-decision-1`, OpenRouter Decisions API (`google/gemini-decision-2`, `typesafe/jev-1.16`, etc.), Featherless / Open-Source `simple-jev` (Public Demo, Featherless Production, and Self-Hosted HF Server), and Built-in Offline Mock Decision Simulator.

---

## 1. Overview & Motivation

Standard generative LLMs write free-form text token by token, which adds latency, output-token cost, and brittle JSON/regex parsing when a workflow only needs a **classification, yes/no guardrail check, rubric rating, or semantic route**.

**Decision Models** (System One models) evaluate typed questions over shared input/state in a single forward pass with **zero output tokens**, returning calibrated probabilities and confidence values:

| Question Type | Purpose | Criteria Input | Structured Answer Output |
| :--- | :--- | :--- | :--- |
| `noul` | Yes / No proposition check | Optional `true` / `false` descriptions | `noul` (0–1 probability of Yes), `confidence` (`max(noul, 1 - noul)`) |
| `choice` | Single-select from 2–255 options | Map of `{ optionKey: description }` | `choice` (winning key), `probabilities`, `confidence` |
| `score` | Ordered rubric rating (2–255 levels; 2–50 on Simple Jev) | Ordered array `["Level 0", "Level 1", ...]` | `score` (expected index `0..N-1`), `probabilities`, `legend`, `confidence` |

---

## 2. Supported Providers & Wire Contracts

### 2.1 Offline Mock Decision Simulator (`mock`)
- Zero-network, zero-key heuristic classifier built into `UniversalLLMClient.simulateMockDecision()`.
- Scores `noul`, `choice`, and `score` questions deterministically using lexical & semantic token overlap against the shared `state`, instructions, and criteria descriptions, returning calibrated-style normalized probability distributions so workflows and templates can be tested immediately offline.

### 2.2 Google Gemini Decisions API (`gemini_decision`)
- **Endpoint:** `POST https://generativelanguage.googleapis.com/v1beta/decisions`
- **Auth Header:** `x-goog-api-key: <geminiKey>` (reuses existing Google Gemini API key from Settings)
- **Default Model:** `gemini-decision-2` (also supports `gemini-decision-1`)
- **Request Body:** `{ model, input, questions }`
  - Adapts `noul` criteria `{ true, false }` into `{ true_description, false_description }` per Gemini Decisions v1beta schema.
  - Ensures `choice` criteria values are strings (`""` when description is omitted).
- **Notes:** Supports full `[0, 1]` `noul` bounds on `gemini-decision-2` (never clamps to `[0.01, 0.99]`) and preserves spread-aware `confidence` on `score` questions.

### 2.3 OpenRouter Decisions API (`openrouter_decision`)
- **Endpoint:** `POST https://openrouter.ai/api/v1/decisions`
- **Auth Header:** `Authorization: Bearer <openRouterKey>` (reuses existing OpenRouter API key from Settings)
- **Default Model:** `google/gemini-decision-2` (also supports `typesafe/jev-1.16`, `celeris/celeris-1.1-decision`, `perplexity/pplx-decider-v1.3:free`, etc.)
- **Request Body:** `{ model, state, questions }`

### 2.4 Simple Jev — Public Demo (`simple_jev_demo`)
- **Endpoint:** `POST https://simple-jev-demo-api.featherless.ai/v1/classifier`
- **Auth:** None required (CORS-enabled public endpoint; 2k-token context / 2 RPS)
- **Default Model:** `featherless-ai/Qwen3.6-35B-A3B-classifier` (any model from `GET /v1/models`, e.g., `featherless-ai/gemma-4-26B-A4B-classifier`)
- **Request Body:** `{ model, state, questions }`
- **Response Normalization:** Since Simple Jev `noul` answers omit `confidence`, the client derives `confidence = Math.max(noul, 1 - noul)`.

### 2.5 Simple Jev — Featherless / Self-Hosted (`simple_jev`)
- **Endpoint:** Configurable `simpleJevUrl` in Settings (default `https://api.featherless.ai/v1/classifier`; self-hosted HF server uses `http://127.0.0.1:8000/v1/classifier` or `/v1/systemone`).
- **Auth:** Optional `Authorization: Bearer <simpleJevApiKey>` (required for Featherless production, optional for local HF server).
- **Default Model:** `featherless-ai/Qwen3.6-35B-A3B-classifier` (or custom HF checkpoint ID).

---

## 3. Graph Nodes Added

1. **`llm.decision` — Decision Model**
   - Universal typed decision node supporting `noul`, `choice`, `score`, and `batch` (multi-question JSON map) modes.
   - Outputs: `onComplete`, `onPass` (Yes / High Confidence), `onFail` (No / Low Confidence), `decision` (string), `value` (number), `confidence` (number), `passed` (boolean), `result` (full JSON object).
   - Accepts either valid JSON or friendly line-by-line criteria definitions (`key: description` for `choice`, one level per line for `score`, `true: ...` / `false: ...` for `noul`).
2. **`llm.decision_router` — Decision Router**
   - Ergonomic 3-way semantic router powered by a single `choice` decision call with a configurable `minConfidence` cutoff.
   - Outputs: `routeA`, `routeB`, `routeC`, `lowConf` (fallback when confidence `< minConfidence`), `choice`, `confidence`, `probabilities`.

---

## 4. Settings, Storage & Templates

- **Settings Modal (`modalSettings`)**: Adds a **Decision Models (System One)** configuration block with Default Decision Provider, Default Decision Model ID, Simple Jev Classifier URL, and optional Simple Jev API Key.
- **Sanitizer**: Scrubs `simpleJevApiKey` / `featherlessKey` automatically on project export.
- **Starter Templates**:
  - `template_decision` (**Decision Model Triage Router**): demonstrates `llm.decision` (`score`) + `llm.decision_router` (`choice`) with a live Player telemetry HUD.
  - `template_decision_guardrail` (**Decision Model Guardrail Gate**): demonstrates the `llm.decision` block in `noul` (yes/no) mode gating an `llm.universal` node via `onPass` (invoke LLM) and `onFail` (short-circuit with 0 output tokens).
- **Standalone HTML Bundler**: Embeds lightweight offline decision evaluation for `llm.decision` and `llm.decision_router` nodes.
