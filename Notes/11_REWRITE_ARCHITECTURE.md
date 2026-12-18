# CosyUI Rewrite Architecture Specification (v2.0)

**Date:** 2026-12-18  
**Branch:** `responsive-ui`  
**Status:** In Progress

## 1. Objectives & Diagnosis of v1
The original CosyUI v1 implementation had several critical bugs and architectural limitations:
1. **Cable Coordinate Offset Bug**: `GraphView.getPortWorldPosition()` and `startWireDrag()` used viewport `clientX/clientY` without subtracting `#canvasContainer`'s bounding rect (`rect.left`, `rect.top`), causing cables to be vertically shifted by the header height (~52px).
2. **Canvas Render Thrashing**: `renderConnections()` wiped `connectionsGroup.innerHTML = ''` and recreated every SVG element on every pointer move while dragging a node.
3. **No Live Streaming to UI**: `llm.universal` streamed tokens internally, but UI nodes (`ui.chatbox`, `ui.story`) only received output after completion.
4. **Global Theme Bleed**: `ui.theme` mutated `document.body.className`, overriding editor styles instead of scoping themes to the Player pane.
5. **Stub Standalone HTML Export**: `exportStandaloneHTML()` used `alert()` on button clicks instead of embedding a working graph runtime.
6. **Limited Responsive & Frontend UI Nodes**: Fixed 440px player pane with no mobile/tablet responsive layout, no custom input/button/HUD/header UI nodes, no execution console/inspector, and no Gemini or Custom OpenAI-compatible API support.

## 2. v2 Rewrite Architecture
- **Zero Dependencies & Zero External Network Loads**: 100% vanilla HTML5, CSS3, ES6 Modules, system fonts, inline SVG icons.
- **60fps Graph Engine**:
  - Accurate container-relative screen-to-world coordinate transforms.
  - `requestAnimationFrame`-batched pan, zoom, drag, and incremental SVG cable path updates.
  - Marquee multi-selection (Shift+Drag), right-click context menus, magnetic socket snapping with type validation, live zoom readout, undo/redo toolbar buttons, and auto-layout helper.
- **Dual-Mode Streaming Runtime**:
  - Trigger pulses + lazy-cached data pulls + `AbortController` cancellation + live token streaming events (`runtime:stream_start`, `runtime:stream_chunk`, `runtime:stream_end`) + execution console trace.
- **Universal LLM API Client**:
  - Offline Mock Simulator (context-aware RPG, Debate, Sci-Fi, Support, General personas with token streaming).
  - OpenAI, Anthropic, Google Gemini, OpenRouter, Ollama Local, and Custom OpenAI-Compatible Endpoint (Groq, DeepSeek, LM Studio, vLLM, etc.).
- **Node-Driven Frontend UI Customizer**:
  - Scoped to `#playerPane` via `data-player-theme`, custom CSS variables (`--player-accent`, `--player-font`), and optional 1-column / 2-column layout.
  - 10 UI nodes: `ui.theme`, `ui.header`, `ui.story` (with safe markdown rendering + streaming), `ui.chatbox` (with streaming), `ui.stat_bar`, `ui.inventory`, `ui.choice_buttons`, `ui.input_form`, `ui.action_button`, `ui.variable_display`.
- **Storage & Real Standalone Bundle**:
  - Dynamic LocalStorage slot manager showing project title, node count, and timestamp.
  - JSON Import/Export with automatic API key scrubbing.
  - Self-contained playable `.html` bundle with an embedded micro-runtime capable of running variables, dice, branching, mock/live LLM calls, and interactive UI widgets.
- **Responsive Design**:
  - Desktop (>960px): Split / Editor / Player modes with draggable resizer and collapsible debug console.
  - Tablet/Mobile (<=960px): Adaptive compact header + instant Editor/Player toggle.
