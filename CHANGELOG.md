# Change Log

All notable changes to the OpenCode Chat extension are documented here.

## [0.3.21] - 2026-12-19

- Effort now works: the effort button lists only the levels the selected model supports (for example Low, High, Max) and sends the one you pick. Before, it offered one fixed list for every model, so most choices did nothing, and older opencode servers never received the setting at all.
- The model list is no longer empty right after the extension starts. A freshly started opencode server reports no models for about a second; the extension now waits for them instead of caching the empty list. Opening the model picker while it is still empty asks for the list again.
- The model and agent lists refresh a few seconds after start-up and whenever the model picker opens. Right after start-up the server can list models that turn out to be unavailable (for example GitHub Copilot models without a working login), and sending to one failed with "Model unavailable".
- Errors from a failed request now stay visible in the chat. Before, the chat reloaded right after the error and the message disappeared. Stopping a reply now shows a quiet "Stopped" note instead of an error.
- The chat keeps following new content while the agent works, so the last steps of a run are no longer hidden below the fold.
- Opening a chat switches the agent and model buttons to the ones that chat last used.
- File output in tool details shows `<` and `>` correctly instead of `&lt;` and `&gt;`.
- Dialogs (changes, providers, export) open above the history panel instead of behind it.
- The effort button is disabled for models that have no effort levels, and a level is kept when you switch to a model that also has it.
- New welcome screen with starter prompts for the open file (explain, find bugs, write tests, `/init`), your three most recent chats and the main shortcuts.
- Agent, model and effort now sit as small buttons in the message box. The agent picker shows each agent's description, and Tab in an empty message box switches agent.
- The model picker groups models by provider, shows each model's context size and lists your recent models first.
- A context meter next to Send shows how full the model's context window is.
- Chat history opens as a full-height panel with search, arrow-key navigation and rename, diff, fork and delete on each chat.
- Cleaner header: the open chat's name (click to rename), a Ready / Working status, and a `…` menu for export, import, reload, web GUI, providers and session info. The agent row and the bottom status bar are gone.
- Tool calls show as one compact line each, such as "Read app.ts L1037–1117" or "Edited app.ts +4 −1", grouped together and expandable. "Step started" and "Step finished" lines are no longer shown.
- Reasoning collapses into a "Thought for 4s" button once the reply is done. Token use and cost appear under each reply.
- The `/` command menu is grouped (Session, Project, Tools) with icons.
- Subagents and internal agents (explore, general, compaction) no longer appear as agents you can pick.
- A "Latest" button appears when you scroll up in a long chat.

## [Unreleased]

## [0.3.20] - 2026-11-08

- The file you have open is now suggested above the message box as soon as you open the chat — before, it only appeared after switching tabs.
- The open file keeps being suggested while you type in the chat, and panels that aren't files (Output, Settings) are no longer suggested.
- Redesigned `@` file menu: each file shows its name, a file-type badge and its path inside your project, with the open file listed first and marked "current". Your search text is highlighted.
- Use the arrow keys to move through the `@` menu and Enter or Tab to pick a file (Enter used to send the message instead).
- Mentions are inserted as short project paths (`@src/app.ts`) instead of full disk paths.
- Searching in the `@` menu no longer matches every file because of folder names above your project.

## [0.3.19] - 2026-11-08

- New, simpler chat design. The chat now follows your VS Code theme (light, dark and high contrast), and uses your editor's fonts and colors instead of a fixed dark palette.
- Cleaner messages: no avatars, assistant replies sit directly on the page, your messages appear in a soft bubble, and tool, task and reasoning cards are quieter.
- Flatter header, agent bar and message box; the selected agent (build, plan, review) is easier to spot.
- Short messages such as "ping" no longer wrap a letter onto the next line.
- The `/` command menu and the status dot (ready / busy / error) now show their intended styling.

## [0.3.18] - 2026-10-15

- Chat search (Ctrl+F) now highlights the found words inside messages in yellow, with the current match in orange — before, only the whole message bubble was tinted.
- Tool cards for `execute` steps show a one-line code summary with pretty-printed output instead of a raw JSON dump.

## [0.3.17] - 2026-10-15

- Chat no longer shows empty "thinking" boxes. Some steps used to display a blank reasoning header with nothing inside — those are now hidden.
- Changed files show a proper red/green difference with line numbers, instead of a raw text dump.
- The token counter at the bottom now matches the number the CLI shows.
- Tool details are collapsible and trimmed: long file contents, big inputs and outputs no longer flood the chat, and read results show line numbers.
- If a chat fails to load, you now see the actual error with a Retry button instead of a blank start screen.

## [0.3.16] - 2026-10-13

### Added
- **OpenCode v2 support with auto-detection** — the extension detects whether the installed `opencode` is v1 or v2 (CLI version, then `/api/info` vs `/global/health`) and uses the matching server API. v2 data is translated to the existing chat format, so sessions, streaming, tools, models, agents, providers, rename, fork, diff, export, compact and abort work on both.
- **v2 permission and question prompts** — permission requests and forms raised by opencode v2 during a chat are answered through native VS Code dialogs.

### Fixed
- **Server failed to start on opencode v2** — `serve` flags (`--log-level`, `--print-logs`, `--pure`) and the "server listening" line differ in v2.
- **Health check always passed** — `/health` returns the web UI (HTML 200) on both v1 and v2; health now requires a JSON response.
- **Version label showed `vv2.0.27`** for v2's `opencode v2.0.27` version output.

### Notes
- Session sharing is not available in opencode v2.

## [0.3.10] - 2026-06-25

### Added
- **Right-click file with line mention screenshot** — new image in `media/` and README showing how to right-click a file in the editor/explorer to insert it with line number into a message.

## [0.3.9] - 2026-06-25

### Fixed
- **TypeScript `HeadersInit` errors in `ensureServerHealthy()` and `listModels()` raw fetch** — same ternary pattern fix applied to remaining spots where optional auth headers caused `'Authorization' is incompatible with index signature`.

## [0.3.8] - 2026-06-25

### Fixed
- **TypeScript compilation error in strategy 3** — resolved `HeadersInit` type incompatibility where optional auth headers caused `'Authorization' is incompatible with index signature` during build.

## [0.3.7] - 2026-06-25

### Added
- **Model/agent caching** — 60s in-memory cache for `listModels()` and `listAgents()` with `forceRefresh` param and `clearCaches()` method. Deduplicates redundant API calls on startup.
- **Auto-fetch pauses during active chat** — `sendMessage()` calls `stopAutoFetch()` before the prompt and `startAutoFetch()` on exit, preventing polling interference while the AI is responding.
- **AuthProxy HTML rewriting** — proxy now rewrites the opencode server's HTML responses, replacing absolute server URLs with proxy URLs so the Web GUI's API calls stay authenticated.
- **`autoFetchIntervalMs` default changed to `0`** — SSE (server-sent events) is now the default; polling is opt-in.
- **Debug logging for providers** — `getProviderInfo()` logs raw provider count and return count for easier troubleshooting.
- **Webview-to-extension log relay** — the webview can now post `{ type: "log", message }` back to the extension output channel for debugging.

### Fixed
- **Server health probe killing healthy servers** — `ensureServerHealthy()` now includes Basic auth in its `/health` probe. Without auth, the server returned 401, the probe returned `false`, and `start()` was re-run, often connecting to the wrong server.
- **Strategy 3 (existing server) missing auth** — when the extension connected to a pre-existing opencode server, it didn't pass auth headers, so API calls returned empty provider data.
- **Concurrent `start()` calls** — added a `startingPromise` guard to prevent multiple `start()` invocations racing during initialization.
- **Webview "ready" handler racing with `initialize()`** — the `ready` message now defers `sendInitialState()` until `initialize()` completes, preventing `ensureServerHealthy()` from killing the in-progress server spawn.
- **Undeclared `savedScrollTop` variable** — `renderMessages()` referenced `savedScrollTop` without declaring it, which would crash when the user wasn't at the bottom during an auto-fetch refresh.
- **Streaming reasoning closing scrolls to bottom** — `appendStreamingReasoning()` now accepts a `shouldScroll` parameter; when reasoning finishes (`</think>`), `false` is passed so the user isn't yanked away from the content they're reading.
- **Visibility change destroys streaming state** — `sendInitialState(true)` from `onDidChangeVisibility` skips session message reloads, preserving the streaming DOM and scroll position when the user switches back to the extension tab.
- **Scroll gap at bottom** — changed chat area from `py-6` (padding on both top and bottom) to `pt-6` (top only), removing the 24px bottom padding that created a visible space when scrolled to `scrollHeight`.
- **`getProviderInfo()` returning empty despite server data** — added fallback raw fetch with correct auth and server URL to diagnose and handle the case where the SDK client returns empty data.
- **`listModels()` raw fetch used stale port** — the debug raw fetch now uses the actual `serverUrl` instead of the un-updated `serverPort` (which defaulted to `4096` and hit the wrong server).

### Changed
- **Chat area padding** — `py-6` → `pt-6` to eliminate bottom padding gap at max scroll.
- **Streaming scroll behavior** — reasoning completion no longer forces a scroll-to-bottom; text streaming after reasoning still scrolls normally.
- **`scrollToBottom()` uses `requestAnimationFrame`** — ensures the scroll snap happens after the browser has laid out new content, eliminating the partial-bottom gap on auto-fetch refreshes.
- **Proxy strips `accept-encoding`** — so the server sends uncompressed HTML, allowing the proxy to rewrite URLs in the body.

## [0.3.5] - 2026-06-24

### Added
- **Right-click context menu** — "OpenCode AI Chat: Open file in chat" in Explorer and Editor context menus. Pre-fills the input with `@relative/path line no:{N}` (1-indexed) so you can add more text before sending.
- **Auto-reload chat area on CLI updates** — when the extension sidebar is open and you chat from the CLI, polling detects the updated session and automatically reloads messages in the chat area.

### Fixed
- **Auto-fetch polling now reconnects** — `pollSessions` and `subscribeGlobalEvents` call `ensureServerHealthy()` when `this.client` is null, instead of silently spinning in a failed loop forever.
- **Line number in editor context menu** — robustly handles both `vscode.Uri` and `{ resource: vscode.Uri }` arg formats from different editor versions.
- **Sidebar closed → pre-fill text lost** — `setInputText` stores pending text and delivers it when the webview sends `"ready"`, so the file reference appears even if the sidebar was hidden.

### Changed
- **`autoFetchIntervalMs` default** — changed from `0` (SSE-only) to `500` (poll every 500ms), since SSE was unreliable for many users. Existing settings are unaffected.

## [0.3.2] - 2026-06-24

### Fixed
- **Token count in status bar now matches opencode** — status bar was showing total accumulated tokens (sum of all `step-finish` parts) instead of the current context token count. Now uses the last `step-finish` total, which matches opencode's "Context" display. Also fixes token count not showing on initial session open.

## [0.3.0] - 2026-06-22

### Added
- **Session Import / Export** — single context-aware icon in the header (Download when a session is selected = export, Upload when no session = import). Export opens a JSON viewer with Save / Copy / Close. Import opens a file picker and loads the JSON into a read-only viewer.
- **Import → create server session** — selecting a JSON file creates a new session on the opencode server using the imported title and adds it to the session list, with a success toast.
- **Open Web GUI** — Globe icon opens the opencode web UI in a custom editor tab. A localhost auth-injecting proxy (`AuthProxy`) sits between the webview and the opencode server, transparently adding the Basic auth header so the web UI loads without manual login.
- **AuthProxy** — new module that proxies HTTP requests + WebSocket upgrades to the opencode server, injecting `Authorization: Basic` on every forwarded request/upgrade.
- **JSON viewer modal** — modal that renders any JSON blob (export or import) with Save-to-file and Copy-to-clipboard actions. Uses `navigator.clipboard` directly from the webview.
- **New slash command** — `/import` opens the import file picker.
- **Provider / Diff modal scroll** — added `.modal` and `.modal-body` CSS so long provider and diff lists scroll inside a fixed-height modal instead of overflowing the viewport.
- **`createSession(title)` public API** on `OpenCodeCli` — lets the extension create a new server session via the SDK (used by the import flow).

### Changed
- **Export flow** — uses the SDK (`cli.exportSession`) instead of the `opencode export` CLI subcommand, so the modal actually receives the session JSON (the CLI only printed a status line, which was the cause of the earlier "export not working" bug).
- **Import flow** — no longer attempts `opencode import` against the opencode server (the CLI rejected the SDK's export format with a schema error). The JSON is read directly from disk and shown in the viewer; a new empty session with the imported title is created and added to the list.
- **`runCliCommand`** — switched from `child_process.execFile` to `cross-spawn` and added `ensureExecutableExtension`, so Windows `.cmd` / `.bat` shims resolve correctly (fixed `spawn … ENOENT` on `opencode import`).
- **Modal layout** — JSON viewer modal uses `position: fixed` with `height: 60vh` and `window.innerHeight`-measured dimensions so the footer (Save / Copy / Close) is always fully visible regardless of sidebar size.
- **Import behavior** — no longer auto-switches to the newly created session, so the session list stays visible after import.
- **Header cleanup** — removed the redundant "Chat Sessions ▼/▲" text toggle; the Clock (History) button is now the sole session-panel toggle.
- **Session list actions** — removed the Share button (share was only ever a CLI-side passthrough and is not part of the sidebar flow).

### Fixed
- Export modal now actually shows the session JSON (was receiving the CLI's status line, not the data).
- Copy button in the JSON viewer now works (was posting `{type:"copy-text"}` to a non-existent handler; now uses `navigator.clipboard.writeText`).
- Windows: `opencode` binary detection now resolves `.cmd` / `.bat` shims under the user's `AppData\Roaming\npm` (was returning the extensionless path and failing with `ENOENT`).
- JSON viewer modal no longer gets clipped at the bottom in short sidebars.

## [0.2.5] - 2026-06-16

### Added
- Generate commit message command (`OpenCode: Generate Commit Message`) in SCM title bar
- Progress notification while generating commit message
- Optional `slug` property to Session and SessionInfo interfaces
- Extension version display in session state modal
- Current session name shown in status bar

### Changed
- Enhanced message processing to clean and extract content from `<think>` tags into reasoning sections
- Pass extension version to OpenCodeViewProvider for improved state management
- Status bar truncation for long session names
- Updated README to clarify compatibility with VS Code-compatible editors

## [0.2.4] - 2026-06-15

### Added
- Badges for Visual Studio Marketplace and Open VSX in README
- CI and publish workflows for automated builds and releases
- Support beta versioning in release script

### Changed
- Improved `<think>` block rendering with DOM-safe placeholders
- Enhanced `<think>` block handling in streaming content
- Expanded README with detailed features and benefits
- Updated README and configuration for new features and improvements

## [0.2.3] - 2026-06-14

### Changed
- Updated README and configuration for new features and improvements

## [0.2.2] - 2026-06-14

### Changed
- Updated chat image in media directory
- Removed logo credit section from README.md

## [0.2.1] - 2026-06-14

### Changed
- Updated README and configuration for new features and improvements

## [0.2.0] - 2026-06-14

### Changed
- Updated branding and release notes

## [0.2.0-beta.3] - 2026-06-14

### Added
- `<think>` tag rendering in markdown — collapsible reasoning accordion for server-reasoned content
- Session auto-fetch with SSE subscription (instant) and polling fallback
- JSON event logger for debugging SSE, CLI, and webview messages
- File attachment chips with file picker dialog (`@` menu)
- Session search/filter by title with keyword highlighting
- Question card support for interactive tool questions
- Slash commands menu (`/help`, `/diff`, `/fork`, `/share`, `/sessions`, etc.)
- Diff viewer modal for session file changes
- Server health check with automatic restart on failure
- Patch file display with clickable file links
- Pure mode option (`opencode-chat.pureMode`) to reduce subprocess count
- Cleanup on deactivate option to kill orphaned server processes
- Refresh models command

### Fixed
- Session error now shows real API error message instead of generic "Session error"
- Model dropdown now hides immediately after selection
- Variant dropdown opens/closes correctly with consistent positioning
- Reasoning text preserved in fallback message when `message` event is missed
- Session-loaded content includes reasoning text in message body
- Inline code with HTML-like content (`<think>`, `<code>`) properly escaped
- Markdown tables, lists, code blocks render correctly via `marked` parser

### Changed
- Replaced custom markdown parser with `marked` library for proper GFM support
- Updated `@opencode-ai/sdk` to v1.17.6
- Improved version detection and server startup logic
- Enhanced streaming with part-based message rendering

## [0.1.0] - 2026-06-13

### Added
- Full chat UI in VS Code sidebar with streaming responses
- Agent mode selector (Plan, Build, Review, and custom agents)
- Searchable model picker grouped by provider
- Effort variant selection (Balanced, High, Max, Minimal, Medium, Low)
- Session management with time-based grouping (Today, Yesterday, Earlier)
  - Create, rename, share, fork, summarize, and delete sessions
  - Search/filter sessions by title
- Slash commands (`/help`, `/diff`, `/fork`, `/share`, `/review`, `/sessions`, `/skills`, `/mcps`, etc.)
- File attachment via `@` menu and file picker dialog
- Inline syntax highlighting for code blocks with copy button
- Full markdown rendering (tables, lists, headings, code blocks, links, formatting)
- Diff viewer modal showing file changes with add/delete stats
- Provider management modal (view API keys, model counts)
- Session export to JSON
- Abort button to stop running responses
- Automatic session refresh on response completion
- Status bar with connection state indicator
- Session state info modal
- Dark theme matching VS Code aesthetics
- Custom Tailwind CSS design system with Material-inspired tokens
- CSP-secured webview with nonce-based script loading

### Fixed
- Graceful handling when opencode CLI is not installed (install prompt)
- Auto-detection of opencode binary across Windows, macOS, and Linux
- Fallback server connection strategies for unreliable startup
- SSE stream error recovery
- File attachment error handling for missing or unreadable files

### Changed
- Switched from `createOpencode` to manual server spawn for better cross-platform compatibility
- Improved binary resolution with platform-specific PATH lookup
- Enhanced webview messaging protocol for better state synchronization
