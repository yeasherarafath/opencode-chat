type VscodeApi = { postMessage(m: unknown): void; getState(): unknown; setState(s: unknown): void };
declare function acquireVsCodeApi(): VscodeApi;

const vscode = acquireVsCodeApi();

import {
  AlertTriangle, Archive, CircleStop, ArrowDown, ArrowUp, Bot, Check, CheckCircle,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, Copy, Download, Ellipsis, Eye, File,
  FileText, FlaskConical, Bug, Gauge, GitCompare, GitFork, GitPullRequest, Globe, Headphones, History, Image, Info,
  KeyRound, ListTodo, Loader2, MessageSquare, Paperclip, Pencil, Plug, Plus, RefreshCw,
  RotateCcw, Search, Shrink, Sparkles, Terminal, Trash2, Upload, Video, Wrench, X,
  XCircle,
} from "lucide-static";
import { marked } from "marked";
import { truncateText, truncateLines, prettyJsonOutput, summarizeToolInput, findQueryHits, normalizePatchFiles, classifyDiffLine, diffLines, parseUnifiedDiff, tokensTotal, contextTokens, keepVariant, toolHeadline, type ModelMeta, type AgentMeta, type ToolHeadline } from "../ReasoningUtils";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, a?: Record<string, string>, c?: (HTMLElement | Text)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (a) for (const [k, v] of Object.entries(a)) {
    if (k === "className") e.className = v;
    else if (k === "innerHTML") e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  if (c) for (const x of c) e.append(x);
  return e;
}
function txt(t: string): Text { return document.createTextNode(t); }
function iconBtn(icon: string, label: string, onClick: (e: MouseEvent) => void, cls = ""): HTMLButtonElement {
  const b = el("button", { className: "ib" + (cls ? " " + cls : ""), type: "button", title: label, "aria-label": label }) as HTMLButtonElement;
  b.innerHTML = icon;
  b.onclick = onClick;
  return b;
}
/** Compact token count: 950, 12.4k, 200k, 1.2M. */
function shortTokens(n: number): string {
  if (n >= 1e6) return +(n / 1e6).toFixed(1) + "M";
  if (n >= 1000) return +(n / 1000).toFixed(n >= 1e5 ? 0 : 1) + "k";
  return String(Math.round(n));
}
function cap(s: string): string { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

function highlightCode(code: string, lang: string): string {
  const L = (lang || "").toLowerCase().replace(/^\./, "");
  const JS = "async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|finally|for|from|function|if|import|in|instanceof|let|new|of|return|static|super|switch|this|throw|try|typeof|var|void|while|with|yield|true|false|null|undefined";
  const PHP_EXTRA = "echo|print|public|private|protected|namespace|use|require|include|require_once|include_once|fn|match|interface|trait|extends|implements|new|clone|as|foreach|endforeach|endif|endwhile|declare|global|static|abstract|final|const|function|return|if|else|elseif|while|do|for|switch|case|break|continue|try|catch|finally|throw|true|false|null";
  const PY_EXTRA = "def|class|return|if|elif|else|for|while|import|from|as|with|try|except|finally|raise|lambda|pass|yield|global|nonlocal|assert|del|None|True|False|and|or|not|in|is";
  let KEYWORDS: string[];
  if (L === "php") KEYWORDS = (JS + "|" + PHP_EXTRA).split("|");
  else if (L === "py" || L === "python") KEYWORDS = (JS + "|" + PY_EXTRA).split("|");
  else KEYWORDS = JS.split("|");
  const isHtml = L === "html" || L === "xml" || L === "vue" || L === "blade" || L === "blade.php";

  const lines = code.split("\n");
  const out: string[] = [];
  let inBlockComment = false;

  for (const line of lines) {
    let i = 0;
    let result = "";
    while (i < line.length) {
      // block comment end
      if (inBlockComment) {
        const end = line.indexOf("*/", i);
        if (end === -1) {
          result += esc(line.slice(i));
          break;
        }
        result += '<span class="hl-comment">' + esc(line.slice(i, end + 2)) + "</span>";
        i = end + 2;
        inBlockComment = false;
        continue;
      }
      // block comment start
      if (line[i] === "/" && line[i + 1] === "*") {
        const end = line.indexOf("*/", i + 2);
        if (end === -1) {
          result += '<span class="hl-comment">' + esc(line.slice(i)) + "</span>";
          inBlockComment = true;
          break;
        }
        result += '<span class="hl-comment">' + esc(line.slice(i, end + 2)) + "</span>";
        i = end + 2;
        continue;
      }
      // line comment (//, # for php/py/shell; <!-- for html)
      if (line[i] === "/" && line[i + 1] === "/") {
        result += '<span class="hl-comment">' + esc(line.slice(i)) + "</span>";
        break;
      }
      if (line[i] === "#" && (L === "php" || L === "py" || L === "python" || L === "sh" || L === "yml" || L === "yaml" || L === "rb")) {
        result += '<span class="hl-comment">' + esc(line.slice(i)) + "</span>";
        break;
      }
      if (isHtml && line[i] === "<" && line.slice(i, i + 4) === "<!--") {
        const end = line.indexOf("-->", i + 4);
        if (end === -1) {
          result += '<span class="hl-comment">' + esc(line.slice(i)) + "</span>";
          break;
        }
        result += '<span class="hl-comment">' + esc(line.slice(i, end + 3)) + "</span>";
        i = end + 3;
        continue;
      }
      // PHP variable $foo
      if ((L === "php" || line[i] === "$") && line[i] === "$" && i + 1 < line.length && /[a-zA-Z_\x80-\xff]/.test(line[i + 1])) {
        let j = i + 1;
        while (j < line.length && /[\w$\x80-\xff]/.test(line[j])) j++;
        result += '<span class="hl-prop">' + esc(line.slice(i, j)) + "</span>";
        i = j;
        continue;
      }
      // string single
      if (line[i] === "'" || line[i] === '"') {
        const q = line[i];
        let j = i + 1;
        while (j < line.length && line[j] !== q) {
          if (line[j] === "\\") j++;
          j++;
        }
        if (j < line.length) j++;
        result += '<span class="hl-string">' + esc(line.slice(i, j)) + "</span>";
        i = j;
        continue;
      }
      // template literal
      if (line[i] === "`") {
        let j = i + 1;
        while (j < line.length && line[j] !== "`") {
          if (line[j] === "\\") j++;
          j++;
        }
        if (j < line.length) j++;
        result += '<span class="hl-string">' + esc(line.slice(i, j)) + "</span>";
        i = j;
        continue;
      }
      // numbers
      if (/\d/.test(line[i]) && (i === 0 || /[\s(,=[\]+\-*/%]/.test(line[i - 1]))) {
        let j = i;
        while (j < line.length && /[\d.xXa-fA-F.]/.test(line[j])) j++;
        result += '<span class="hl-number">' + esc(line.slice(i, j)) + "</span>";
        i = j;
        continue;
      }
      // identifier / keyword
      if (/[a-zA-Z_$]/.test(line[i])) {
        let j = i;
        while (j < line.length && /[\w$]/.test(line[j])) j++;
        const word = line.slice(i, j);
        if (KEYWORDS.includes(word)) {
          result += '<span class="hl-keyword">' + word + "</span>";
        } else if (j < line.length && line[j] === "(") {
          result += '<span class="hl-func">' + word + "</span>";
        } else if (j < line.length && line[j] === ".") {
          result += '<span class="hl-prop">' + word + "</span>";
        } else {
          result += esc(word);
        }
        i = j;
        continue;
      }
      // property access (word after .)
      if (line[i] === "." && i + 1 < line.length && /[a-zA-Z_$]/.test(line[i + 1])) {
        let j = i + 1;
        while (j < line.length && /[\w$]/.test(line[j])) j++;
        const prop = line.slice(i + 1, j);
        if (j < line.length && line[j] === "(") {
          result += ".<span class=\"hl-func\">" + prop + "</span>";
        } else {
          result += ".<span class=\"hl-prop\">" + prop + "</span>";
        }
        i = j;
        continue;
      }
      result += esc(line[i]);
      i++;
    }
    out.push(result);
  }
  return out.join("\n");
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function langFromPath(p: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(p || "");
  return (m && m[1].toLowerCase()) || "";
}

function renderToolOutput(outText: string, toolName: string, filePath: string, pattern = ""): HTMLElement {
  const box = el("div", { className: "tool-result-content" });
  if (toolName === "read" || toolName === "edit" || toolName === "write") {
    box.appendChild(renderNumberedCode(truncateLines(outText, 60, 4000), langFromPath(filePath), toolName === "read"));
  } else if (toolName === "grep" || toolName === "search") {
    box.appendChild(renderGrepOutput(outText, pattern) || txt(truncateLines(outText, 30, 2000)));
  } else if (toolName === "execute") {
    box.appendChild(txt(truncateLines(prettyJsonOutput(outText), 30, 2000)));
  } else {
    box.appendChild(txt(truncateLines(outText, 30, 2000)));
  }
  return box;
}

function renderNumberedCode(code: string, lang: string, parseReadNos: boolean): HTMLElement {
  const wrap = el("div", { className: "code-numbered" });
  const html = highlightCode(code, lang);
  const lines = html.split("\n");
  let autoNo = 1;
  for (const lineHtml of lines) {
    // Strip server "NNNN: " prefixes from read output into the gutter.
    let no: string = String(autoNo);
    let body = lineHtml;
    if (parseReadNos) {
      // stripTags leaves the text HTML-escaped: decode before highlighting
      // again, or "<" shows up as "&lt;".
      const plain = unescapeHtml(stripTags(lineHtml));
      const m = /^\s*(\d+):\s?([\s\S]*)$/.exec(plain);
      if (m) {
        no = m[1];
        body = highlightCode(m[2], lang);
      } else if (/^\s*Read file\b/.test(plain)) {
        const hdr = el("div", { className: "code-read-hdr" });
        hdr.textContent = plain.trim();
        wrap.appendChild(hdr);
        continue;
      }
    }
    const row = el("div", { className: "code-line" });
    const gutter = el("span", { className: "code-no" }, [txt(no)]);
    const tx = el("span", { className: "code-tx" });
    tx.innerHTML = body || " ";
    row.append(gutter, tx);
    wrap.appendChild(row);
    autoNo++;
  }
  return wrap;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

function unescapeHtml(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&");
}

function renderDiffLines(patch: string | undefined, maxLines = 200): HTMLElement | null {
  const { lines, truncated } = diffLines(patch, maxLines);
  if (!lines.length) return null;
  const wrap = el("pre", { className: "diff-lines" });
  for (const line of lines) {
    const kind = classifyDiffLine(line);
    const row = el("div", { className: "diff-line diff-" + kind });
    row.textContent = line || " ";
    wrap.appendChild(row);
  }
  if (truncated > 0) {
    const more = el("div", { className: "diff-more" }, [txt(`… ${truncated} more lines (see Metadata)` )]);
    wrap.appendChild(more);
  }
  return wrap;
}

function renderFileDiffBlock(entry: { file: string; patch?: string; status?: string; additions?: number; deletions?: number }): HTMLElement {
  const fileEl = el("div", { className: "patch-file-block" });
  const tab = el("div", { className: "patch-tab" });
  const link = el("span", { className: "patch-file-link" });
  link.innerHTML = File + " " + esc(entry.file);
  link.onclick = () => { vscode.postMessage({ type: "open-file", path: entry.file }); };
  tab.appendChild(link);
  const badges: string[] = [];
  if (typeof entry.additions === "number") badges.push("+" + entry.additions);
  if (typeof entry.deletions === "number") badges.push("-" + entry.deletions);
  if (entry.status) badges.push(entry.status);
  if (badges.length) tab.appendChild(el("span", { className: "patch-badges" }, [txt(badges.join(" · "))]));
  fileEl.appendChild(tab);
  const diffEl = renderDiffTable(entry.patch);
  if (diffEl) fileEl.appendChild(diffEl);
  return fileEl;
}

function renderDiffTable(patch: string | undefined, maxRows = 200): HTMLElement | null {
  const { rows, truncated } = parseUnifiedDiff(patch, maxRows);
  if (!rows.length) return null;
  const table = el("div", { className: "diff-table" });
  for (const r of rows) {
    if (r.kind === "header") {
      table.appendChild(el("div", { className: "diff-file-hdr" }, [txt(r.text)]));
      continue;
    }
    const row = el("div", { className: "diff-row diff-" + r.kind });
    row.appendChild(el("span", { className: "diff-gutter" }, [txt(r.oldNo != null ? String(r.oldNo) : "")]));
    row.appendChild(el("span", { className: "diff-gutter" }, [txt(r.newNo != null ? String(r.newNo) : "")]));
    const code = el("span", { className: "diff-code" });
    code.innerHTML = highlightCode(r.text, "");
    row.appendChild(code);
    table.appendChild(row);
  }
  if (truncated > 0) table.appendChild(el("div", { className: "diff-more" }, [txt(`… ${truncated} more lines (see Metadata)`)]));
  return table;
}

function escReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderGrepOutput(outText: string, pattern: string): HTMLElement | null {
  const text = truncateLines(outText, 60, 4000);
  const lines = text.split("\n");
  const wrap = el("div", { className: "grep-results" });
  let rows = 0;
  let currentFile: string | null = null;
  const patRe = pattern ? new RegExp("(" + escReg(pattern) + ")", "gi") : null;
  const mark = (code: string): string => {
    const highlighted = highlightCode(code, "");
    if (!patRe) return highlighted;
    // Highlight matches inside text nodes only (skip inserted span tags).
    return highlighted.replace(/([^<>]+)(?=<|$)/g, (seg) => seg.replace(patRe, "<mark>$1</mark>"));
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) continue;
    const fileM = /^(.+\.\w+):$/.exec(line.trim());
    if (fileM) {
      currentFile = fileM[1];
      const hdr = el("div", { className: "grep-file" });
      const link = el("span", { className: "patch-file-link" });
      link.innerHTML = File + " " + esc(currentFile);
      link.onclick = () => { vscode.postMessage({ type: "open-file", path: currentFile! }); };
      hdr.appendChild(link);
      wrap.appendChild(hdr);
      continue;
    }
    const m = /^\s*Line (\d+):\s?([\s\S]*)$/i.exec(line);
    if (m && currentFile) {
      const row = el("div", { className: "grep-row" });
      const no = el("span", { className: "code-no" }, [txt(m[1])]);
      no.onclick = () => { vscode.postMessage({ type: "open-file", path: currentFile! }); };
      const code = el("span", { className: "code-tx" });
      code.innerHTML = mark(m[2]) || " ";
      row.append(no, code);
      wrap.appendChild(row);
      rows++;
      continue;
    }
    if (/^Found \d+ match/i.test(line.trim())) {
      wrap.appendChild(el("div", { className: "grep-summary" }, [txt(line.trim())]));
      continue;
    }
    const row = el("div", { className: "grep-row" });
    const code = el("span", { className: "code-tx" });
    code.innerHTML = mark(line) || " ";
    row.appendChild(code);
    wrap.appendChild(row);
    rows++;
  }
  return rows > 0 ? wrap : null;
}

function renderThinkBlock(content: string): HTMLElement {
  const rc = el("div", { className: "reasoning" });
  const hdr = el("div", { className: "reasoning-header" });
  const hdrLeft = el("div", { className: "reasoning-header-left" });
  hdrLeft.innerHTML = '<span class="icon">' + Sparkles + '</span> <span class="reasoning-label">Thinking</span>';
  hdr.appendChild(hdrLeft);
  const chevron = el("span", { className: "reasoning-chevron open" });
  chevron.innerHTML = ChevronDown;
  hdr.appendChild(chevron);
  const body = el("div", { className: "reasoning-body open" });
  if (content) body.appendChild(renderMarkdown(content));
  hdr.onclick = () => {
    const open = body.classList.toggle("open");
    chevron.classList.toggle("open", open);
  };
  rc.append(hdr, body);
  return rc;
}

function renderMarkdown(text: string): HTMLElement {
  const root = el("div", { className: "md" });

  // Extract <think> blocks, replace with span placeholders (DOM-safe, findable via querySelector)
  const thinkBlocks: string[] = [];
  const cleanText = text.replace(/\u003cthink\u003e([\s\S]*?)\u003c\/think\u003e/g, (_match: string, content: string) => {
    const idx = thinkBlocks.length;
    thinkBlocks.push(content.replace(/^\s+|\s+$/g, ""));
    return '\n<span class="think-placeholder" data-think-idx="' + idx + '"></span>\n';
  });

  // Parse markdown to HTML using marked
  const html = (marked.parse(cleanText, { breaks: true, gfm: true }) as string) || "";

  // Convert HTML string to DOM nodes
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;

  // Enhance code blocks with copy buttons and syntax highlighting
  wrapper.querySelectorAll("pre > code").forEach((codeEl) => {
    const pre = codeEl.parentElement!;
    const codeText = codeEl.textContent || "";
    const cls = codeEl.className || "";
    const lang = cls.replace(/^language-/, "");
    const header = el("div", { className: "code-header" });
    header.appendChild(el("span", { className: "code-lang" }, [txt(lang || "code")]));
    const copyBtn = el("button", { className: "copy-btn" }, [txt("Copy")]);
    copyBtn.onclick = () => {
      navigator.clipboard.writeText(codeText).then(() => {
        copyBtn.textContent = "Copied!";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 2000);
      }).catch(() => {});
    };
    header.appendChild(copyBtn);
    pre.insertBefore(header, codeEl);
    pre.className = "code-block";
    codeEl.innerHTML = highlightCode(codeText, lang);
  });

  // Replace think block placeholders with actual DOM elements (element query, not TreeWalker)
  wrapper.querySelectorAll("span.think-placeholder[data-think-idx]").forEach((el) => {
    const idx = parseInt(el.getAttribute("data-think-idx") || "0", 10);
    el.replaceWith(renderThinkBlock(thinkBlocks[idx] || ""));
  });

  // Move all children to root
  while (wrapper.firstChild) {
    root.appendChild(wrapper.firstChild);
  }
  return root;
}

function walkTextNodes(root: Node, fn: (node: Text) => void): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    fn(node);
  }
}

// Grouped in display order: the menu's keyboard index follows this order.
const SLASH_CMDS: { cmd: string; desc: string; group: string; icon: string }[] = [
  { cmd: "/compact", desc: "Summarize to free up context", group: "Session", icon: Shrink },
  { cmd: "/fork", desc: "Branch this chat", group: "Session", icon: GitFork },
  { cmd: "/export", desc: "Save chat as JSON", group: "Session", icon: Download },
  { cmd: "/import", desc: "Open a chat from JSON or URL", group: "Session", icon: Upload },
  { cmd: "/copy", desc: "Copy the transcript", group: "Session", icon: Copy },
  { cmd: "/share", desc: "Share this chat", group: "Session", icon: Globe },
  { cmd: "/sessions", desc: "List and switch chats", group: "Session", icon: History },
  { cmd: "/init", desc: "Analyze the project", group: "Project", icon: Terminal },
  { cmd: "/review", desc: "Review changes [commit|branch|pr]", group: "Project", icon: Eye },
  { cmd: "/diff", desc: "Open the diff viewer", group: "Project", icon: GitCompare },
  { cmd: "/agents", desc: "Switch agent", group: "Tools", icon: Bot },
  { cmd: "/mcps", desc: "Manage MCP servers", group: "Tools", icon: Plug },
  { cmd: "/skills", desc: "Manage skills", group: "Tools", icon: Sparkles },
  { cmd: "/connect", desc: "Connect a provider", group: "Tools", icon: KeyRound },
  { cmd: "/editor", desc: "Open the editor", group: "Tools", icon: Pencil },
  { cmd: "/help", desc: "Show help", group: "Tools", icon: Info },
  { cmd: "/exit", desc: "Exit", group: "Tools", icon: X },
];

interface Session { id: string; title: string; slug?: string; created_at: string; updated_at: string; message_count?: number }
function fmtTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (diff < 60000) return "just now";
  if (diff < 3600000) return Math.floor(diff / 60000) + "m ago";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "h ago";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Hide self-generated artifacts (debug logs, vsix builds, etc.) from rendered
// patch/file lists so the AI's reported changes don't get polluted by the
// extension's own write activity.
const HIDDEN_PATH_PATTERNS: RegExp[] = [
  /[\\/]logs[\\/]opencode-chat[\\/]/i,
  /opencode-chat-\d{4}-\d{2}-\d{2}\.ndjson(\.\d+)?$/i,
];
function isHiddenArtifactPath(p: string): boolean {
  if (!p) return false;
  return HIDDEN_PATH_PATTERNS.some((re) => re.test(p));
}
function filterArtifactPaths(files: string[] | undefined): string[] {
  if (!files || !files.length) return [];
  return files.filter((f) => !isHiddenArtifactPath(f));
}

// "error" is shown by the message's own error card, so it needs no extra marker.
const ROUTINE_FINISH = new Set(["stop", "tool-calls", "tool_calls", "end_turn", "unknown", "error", "aborted"]);

function fmtDuration(ms: number): string {
  if (ms < 1000) return Math.round(ms) + "ms";
  const s = Math.round(ms / 1000);
  return s < 60 ? s + "s" : Math.floor(s / 60) + "m " + (s % 60) + "s";
}

const TOOL_ICONS: Record<ToolHeadline["icon"], string> = {
  read: Eye, edit: Pencil, search: Search, shell: Terminal, web: Globe, todo: ListTodo, tool: Wrench,
};

/** Inner HTML of a compact tool row: icon, verb, target, change counts, status. */
function toolRowHtml(head: ToolHeadline, status: string, dur: string, adds: number, dels: number, expandable: boolean): string {
  const st = status === "running" || status === "pending"
    ? `<span class="st spin">${Loader2}</span>`
    : status === "error" ? `<span class="st err">${XCircle}</span>`
    : status === "completed" ? `<span class="st ok">${Check}</span>`
    : `<span class="st"></span>`;
  return `<span class="tool-ic">${TOOL_ICONS[head.icon]}</span>` +
    `<span class="verb">${esc(head.verb)}</span>` +
    `<span class="target trunc">${esc(head.target)}${head.detail ? ` <span class="detail">${esc(head.detail)}</span>` : ""}</span>` +
    (adds || dels ? `<span class="stat"><span class="add">+${adds}</span> <span class="del">\u2212${dels}</span></span>` : "") +
    (dur ? `<span class="dur">${dur}</span>` : "") + st +
    (expandable ? `<span class="chev">${ChevronRight}</span>` : "");
}

/** Consecutive tool calls share one bordered group. */
function appendTool(container: HTMLElement, tc: HTMLElement): void {
  const last = container.lastElementChild;
  if (last && last.classList.contains("tool-group")) { last.appendChild(tc); return; }
  const group = el("div", { className: "tool-group" });
  group.appendChild(tc);
  container.appendChild(group);
}

interface QuestionData {
  questions: Array<Record<string, unknown>>;
  messageID?: string;
  partID?: string;
}

interface Msg {
  role: string; content: string; parts?: unknown[]; model?: string; time?: number; id?: string;
  finish?: string; mode?: string; parentID?: string;
  path?: { cwd: string; root: string };
  tokens?: { total: number; input: number; output: number; reasoning: number; cache: { read: number; write: number } };
  cost?: number; error?: Record<string, unknown>; timeCompleted?: number;
  agent?: string; summary?: { title?: string; body?: string; diffs?: FileDiff[] };
}
interface FileDiff { file: string; before: string; after: string; additions: number; deletions: number }
interface ProviderInfo { id: string; name: string; key?: string; modelCount: number }

interface AppState {
  isInstalled: boolean; opencodeVersion: string; extensionVersion: string;
  sessions: Session[]; currentSessionId: string | null;
  messages: Msg[];
  models: string[]; agents: string[]; selectedModel: string; selectedAgent: string; selectedVariant: string;
  isRunning: boolean; showSessions: boolean;
  sessionCount: number;
  sessionFilter: string;
  workspaceFiles: string[];
  attachedFiles: string[];
  pendingQuestion: QuestionData | null;
  sessionLoading: boolean;
  modelMeta: Record<string, ModelMeta>;
  agentMeta: Record<string, AgentMeta>;
}

class App {
  private state: AppState = {
    isInstalled: false, opencodeVersion: "", extensionVersion: "",
    sessions: [], currentSessionId: null, messages: [],
    models: [], agents: [], selectedModel: "", selectedAgent: "", selectedVariant: "",
    isRunning: false, showSessions: true, sessionCount: 0, sessionFilter: "", workspaceFiles: [], attachedFiles: [], pendingQuestion: null, sessionLoading: false,
    modelMeta: {}, agentMeta: {},
  };

  private root: HTMLElement;
  private historyEl!: HTMLElement;
  private historyCountEl!: HTMLElement;
  private historySel = 0;
  private titleSlot!: HTMLElement;
  private statusPill!: HTMLElement;
  private menuEl!: HTMLElement;
  private menuBtn!: HTMLButtonElement;
  private popEl!: HTMLElement;
  private popKind: "agent" | "model" | "effort" | null = null;
  private popSel = -1;
  private modelsLoading = false;
  private lastModelsRequest = 0;
  /** Last send error per session, so the reload that follows doesn't erase it. */
  private sessionErrors: Map<string, string> = new Map();
  private agentChip!: HTMLButtonElement;
  private jumpBtn!: HTMLButtonElement;
  private recentModels: string[] = (((vscode.getState() as { recentModels?: string[] } | null) || {}).recentModels) || [];
  private chatArea!: HTMLElement;
  private inputTextarea!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private abortBtn!: HTMLButtonElement;
  private modelPill!: HTMLButtonElement;
  private variantPill!: HTMLButtonElement;
  private statusText!: HTMLElement;
  private tokenDisplayEl!: HTMLElement;
  private streamingMsgEl: HTMLElement | null = null;
  private streamingContent = "";
  private streamingReasoning = "";
  private streamingThinkOpen = false;
  private streamingParts: Record<string, unknown>[] = [];
  private streamingSaved = false;
  private streamingBubble: HTMLElement | null = null;
  private streamingPartsEl: HTMLElement | null = null;
  private streamingTextEl: HTMLElement | null = null;
  private streamingReasoningBodyEl: HTMLElement | null = null;
  private streamingToolEls: Map<string, HTMLElement> = new Map();
  private streamingSeenPartIds: Set<string> = new Set();
  private sessionTokens: Msg["tokens"] | null = null;
  private sessionCost: number | null = null;
  private sessionLoadError = "";
  private pendingSmoothScroll = false;
  /**
   * Follow new content. Cleared only when the user scrolls up, so content that
   * grows between our own scrolls (a finished step, a tall diff) can't unstick it.
   */
  private stick = true;
  private lastAutoScroll = 0;
  private slashMenuEl!: HTMLElement;
  private sessionSearchInput!: HTMLInputElement;
  private sessionListEl!: HTMLElement;
  private atMenuEl!: HTMLElement;
  private fileChipsEl!: HTMLElement;
  private activeFile = "";
  private filteredSlash: typeof SLASH_CMDS = [];
  private slashIdx = 0;
  private overlayEl!: HTMLElement;
  private pendingDiffResolve: ((d: FileDiff[]) => void) | null = null;
  private pendingProviderResolve: ((p: ProviderInfo[]) => void) | null = null;
  private providerTimeout: ReturnType<typeof setTimeout> | null = null;
  private searchBarEl!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private searchNavEl!: HTMLElement;
  private searchMatches: HTMLElement[] = [];
  private searchActiveIdx = -1;
  private atFetchTimer: ReturnType<typeof setTimeout> | null = null;
  private atLastQuery = "";
  private atResultsByQuery: Map<string, string[]> = new Map();
  private atSel = 0;
  private atShown: string[] = [];
  private workspaceRoots: string[] = [];
  /** Mention text inserted in the input (relative path) -> absolute path. */
  private mentionPaths: Map<string, string> = new Map();

  constructor() {
    this.root = document.getElementById("root")!;
    this.overlayEl = el("div", { className: "overlay fixed inset-0 bg-black/50 flex items-center justify-center backdrop-blur-sm hidden" });
    console.log("[webview] constructor: initial render");
    this.render();
    console.log("[webview] constructor: setting up listener");
    this.listen();
    console.log("[webview] constructor: posting ready");
    vscode.postMessage({ type: "ready" });
    console.log("[webview] constructor: done");
  }

  private render(): void {
    console.log(`[webview] render: isInstalled=${this.state.isInstalled}`);
    this.root.innerHTML = "";
    if (!this.state.isInstalled) { this.renderInstall(); return; }
    this.renderMain();
  }

  private renderInstall(): void {
    const wrap = el("div", { className: "install" });
    wrap.innerHTML =
      `<div class="hero-mark">${Terminal}</div>` +
      `<h1>Install the OpenCode CLI</h1>` +
      `<p>This sidebar runs the <code>opencode</code> command on your machine. Install it, then reload the window.</p>` +
      `<pre class="install-cmd">npm install -g opencode-ai</pre>`;
    const btn = el("button", { className: "btn-primary", id: "install-btn", type: "button" }, [txt("Open install guide")]);
    btn.onclick = () => vscode.postMessage({ type: "install" });
    wrap.appendChild(btn);
    wrap.appendChild(el("p", { className: "install-hint" }, [txt("Installed somewhere else? Set opencode-chat.cliPath in Settings.")]));
    this.root.appendChild(wrap);
  }

  private renderMain(): void {
    const header = this.createHeader();
    this.historyEl = this.createHistory();

    this.searchBarEl = el("div", { className: "find-bar hidden" });
    this.searchInput = el("input", { placeholder: "Find in chat", type: "text", "aria-label": "Find in chat" }) as HTMLInputElement;
    const searchIcon = el("span", { className: "find-ic" });
    searchIcon.innerHTML = Search;
    this.searchNavEl = el("span", { className: "find-count" });
    this.searchNavEl.textContent = "0/0";
    const searchUp = iconBtn(ChevronUp, "Previous match", () => this.searchPrev());
    const searchDown = iconBtn(ChevronDown, "Next match", () => this.searchNext());
    const searchClose = iconBtn(X, "Close find (Escape)", () => this.toggleSearch(false));
    this.searchInput.oninput = () => this.doSearch(this.searchInput.value);
    this.searchInput.onkeydown = (e) => {
      if (e.key === "Escape") { this.toggleSearch(false); this.inputTextarea.focus(); }
      if (e.key === "Enter") { e.shiftKey ? this.searchPrev() : this.searchNext(); }
    };
    this.searchBarEl.append(searchIcon, this.searchInput, this.searchNavEl, searchUp, searchDown, searchClose);

    this.chatArea = el("div", { className: "chat-area" });
    this.jumpBtn = el("button", { className: "jump", type: "button", title: "Scroll to the latest message" }) as HTMLButtonElement;
    this.jumpBtn.innerHTML = ArrowDown + "<span>Latest</span>";
    this.jumpBtn.onclick = () => this.scrollToBottom(true);
    this.chatArea.onscroll = () => {
      if (this.isAtBottom(80)) this.stick = true;
      else if (Date.now() - this.lastAutoScroll > 200) this.stick = false;
      this.jumpBtn.classList.toggle("show", !this.isAtBottom(160));
    };
    const body = el("div", { className: "main-body" });
    body.append(this.searchBarEl, this.chatArea, this.jumpBtn);

    const inputArea = this.createInputArea();
    this.root.append(header, body, inputArea, this.historyEl, this.overlayEl);
    this.renderMessages();
    this.renderSessionList();
    this.renderModels();
    this.renderAgents();
    // The composer was rebuilt: restore attached files and the open-file chip.
    this.renderFileChips();
    this.updateHeader();
    this.updateTokenDisplay();
  }

  private createHeader(): HTMLElement {
    const hdr = el("header", { className: "hdr" });
    const logo = el("span", { className: "logo", "aria-hidden": "true" });
    logo.innerHTML = Terminal;
    this.titleSlot = el("div", { className: "hdr-title" });
    this.statusPill = el("span", { className: "status ready", role: "status", title: "Ready" });
    this.statusPill.innerHTML = '<span class="dot"></span><span class="status-text">Ready</span>';
    this.statusText = this.statusPill.querySelector(".status-text") as HTMLElement;
    const spacer = el("div", { className: "spacer" });
    const histBtn = iconBtn(History, "Chat history", () => this.toggleHistory(true));
    const newBtn = iconBtn(Plus, "New chat", () => this.newSession());
    this.menuBtn = iconBtn(Ellipsis, "More actions", (e) => { e.stopPropagation(); this.toggleMenu(); });
    this.menuBtn.setAttribute("aria-haspopup", "menu");
    this.menuEl = el("div", { className: "menu hidden", role: "menu" });
    hdr.append(logo, this.titleSlot, this.statusPill, spacer, histBtn, newBtn, this.menuBtn, this.menuEl);
    return hdr;
  }

  /** Header title: the open chat's name (click to rename) or the product name. */
  private updateHeader(): void {
    if (!this.titleSlot) return;
    this.titleSlot.innerHTML = "";
    const s = this.state.sessions.find(x => x.id === this.state.currentSessionId);
    if (!this.state.currentSessionId) {
      this.titleSlot.appendChild(el("span", { className: "hdr-name", title: "OpenCode " + (this.state.opencodeVersion ? "v" + this.state.opencodeVersion : "") }, [txt("OpenCode")]));
      return;
    }
    const title = (s && (s.title || s.slug)) || "New chat";
    const btn = el("button", { className: "hdr-session", type: "button", title: title + " (click to rename)" });
    btn.appendChild(el("span", { className: "trunc" }, [txt(title)]));
    btn.onclick = () => {
      if (!s) return;
      const input = el("input", { className: "hdr-rename", value: s.title || "", type: "text", "aria-label": "Chat name" }) as HTMLInputElement;
      btn.replaceWith(input);
      input.focus();
      input.select();
      let done = false;
      const save = () => {
        if (done) return;
        done = true;
        const val = input.value.trim();
        if (val && val !== s.title) {
          s.title = val;
          vscode.postMessage({ type: "rename-session", sessionId: s.id, title: val });
          this.renderSessionList();
        }
        this.updateHeader();
      };
      input.onkeydown = (ev) => {
        if (ev.key === "Enter") save();
        if (ev.key === "Escape") { done = true; this.updateHeader(); }
      };
      input.onblur = save;
    };
    this.titleSlot.appendChild(btn);
  }

  private toggleMenu(open?: boolean): void {
    const willOpen = open ?? this.menuEl.classList.contains("hidden");
    this.menuBtn.setAttribute("aria-expanded", String(willOpen));
    if (!willOpen) { this.menuEl.classList.add("hidden"); return; }
    this.closePop();
    this.menuEl.innerHTML = "";
    const sid = this.state.currentSessionId;
    const item = (icon: string, label: string, run: () => void) => {
      const b = el("button", { className: "opt", role: "menuitem", type: "button" });
      b.innerHTML = `<span class="opt-ic">${icon}</span><span>${esc(label)}</span>`;
      b.onclick = () => { this.toggleMenu(false); run(); };
      this.menuEl.appendChild(b);
    };
    if (sid) item(Download, "Export chat", () => vscode.postMessage({ type: "session-export", sessionId: sid }));
    item(Upload, "Import chat", () => vscode.postMessage({ type: "session-import" }));
    if (sid) item(RefreshCw, "Reload chat", () => this.refreshSession());
    item(Globe, "Open web GUI", () => vscode.postMessage({ type: "open-web-gui" }));
    item(KeyRound, "Providers", () => { vscode.postMessage({ type: "get-providers" }); this.showProvidersModal(); });
    this.menuEl.appendChild(el("hr"));
    item(Info, "Session info", () => this.showStateModal());
    this.menuEl.classList.remove("hidden");
    (this.menuEl.querySelector(".opt") as HTMLElement | null)?.focus();
  }

  private createHistory(): HTMLElement {
    const panel = el("aside", { className: "history hidden", "aria-label": "Chat history" });
    const top = el("div", { className: "hdr" });
    this.historyCountEl = el("span", { className: "hdr-count" });
    top.append(
      iconBtn(ChevronLeft, "Close history", () => this.toggleHistory(false)),
      el("span", { className: "hdr-name" }, [txt("Chats")]),
      this.historyCountEl,
      el("div", { className: "spacer" }),
      iconBtn(Upload, "Import chat from JSON", () => vscode.postMessage({ type: "session-import" })),
      iconBtn(Plus, "New chat", () => this.newSession()),
    );
    const field = el("label", { className: "search-field" });
    field.innerHTML = Search;
    this.sessionSearchInput = el("input", { placeholder: "Search chats", type: "text", "aria-label": "Search chats" }) as HTMLInputElement;
    this.sessionSearchInput.oninput = () => {
      this.state.sessionFilter = this.sessionSearchInput.value;
      this.historySel = 0;
      this.renderSessionList();
    };
    this.sessionSearchInput.onkeydown = (e) => {
      const rows = this.sessionListEl.querySelectorAll<HTMLElement>(".hrow");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!rows.length) return;
        this.historySel = (this.historySel + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length;
        rows.forEach((r, i) => r.classList.toggle("kb", i === this.historySel));
        rows[this.historySel].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        rows[this.historySel]?.click();
      } else if (e.key === "Escape") {
        this.toggleHistory(false);
      }
    };
    field.append(this.sessionSearchInput, el("kbd", {}, [txt("\u2191\u2193")]));
    this.sessionListEl = el("div", { className: "history-list" });
    const foot = el("div", { className: "history-foot" });
    foot.innerHTML = "<span><kbd>Enter</kbd>open</span><span><kbd>Esc</kbd>close</span>";
    panel.append(top, field, this.sessionListEl, foot);
    panel.onkeydown = (e) => { if (e.key === "Escape") this.toggleHistory(false); };
    return panel;
  }

  private toggleHistory(open?: boolean): void {
    if (!this.historyEl) return;
    const willOpen = open ?? this.historyEl.classList.contains("hidden");
    this.state.showSessions = willOpen;
    this.historyEl.classList.toggle("hidden", !willOpen);
    if (willOpen) {
      this.toggleMenu(false);
      this.closePop();
      this.historySel = 0;
      this.renderSessionList();
      this.sessionSearchInput.focus();
    }
  }

  private renderSessionList(): void {
    if (!this.sessionListEl) return;
    this.sessionListEl.innerHTML = "";
    if (this.historyCountEl) this.historyCountEl.textContent = this.state.sessions.length ? String(this.state.sessions.length) : "";
    const q = this.state.sessionFilter.toLowerCase();
    const filtered = q ? this.state.sessions.filter(s => (s.title || "").toLowerCase().includes(q)) : this.state.sessions;
    if (!filtered.length) {
      this.sessionListEl.appendChild(el("div", { className: "list-empty" }, [txt(q ? "No chats match \u201C" + this.state.sessionFilter + "\u201D" : "No chats yet")]));
      return;
    }
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today.getTime() - 86400000);
    const groups: { label: string; items: Session[] }[] = [
      { label: "Today", items: [] },
      { label: "Yesterday", items: [] },
      { label: "Earlier", items: [] },
    ];
    for (const s of filtered) {
      const d = new Date(s.updated_at || s.created_at || 0);
      if (d >= today) groups[0].items.push(s);
      else if (d >= yesterday) groups[1].items.push(s);
      else groups[2].items.push(s);
    }
    const mark = (t: string) => {
      const i = q ? t.toLowerCase().indexOf(q) : -1;
      if (i < 0) return esc(t);
      return esc(t.slice(0, i)) + '<span class="mark">' + esc(t.slice(i, i + q.length)) + "</span>" + esc(t.slice(i + q.length));
    };
    let idx = 0;
    for (const g of groups) {
      if (!g.items.length) continue;
      this.sessionListEl.appendChild(el("div", { className: "grp label" }, [txt(g.label)]));
      for (const s of g.items) {
        const active = s.id === this.state.currentSessionId;
        const row = el("div", { className: "hrow" + (active ? " active" : "") + (idx === this.historySel && q ? " kb" : ""), tabindex: "0", role: "button" });
        idx++;
        row.onclick = () => { this.toggleHistory(false); if (!active) this.switchSession(s.id); };
        row.onkeydown = (ev) => {
          if (ev.key === "Enter" && ev.target === row) row.click();
          if (ev.key === "F2") { ev.preventDefault(); renameBtn.click(); }
          if (ev.key === "Delete") { ev.preventDefault(); this.deleteSession(s.id); }
        };
        const body = el("div", { className: "hrow-body" });
        const title = el("div", { className: "t trunc", innerHTML: mark(s.title || "Untitled") });
        const sub = s.message_count ? s.message_count + " messages" : active ? "Open now" : "";
        body.appendChild(title);
        if (sub) body.appendChild(el("div", { className: "d trunc" }, [txt(sub)]));
        row.appendChild(body);
        row.appendChild(el("span", { className: "when" }, [txt(fmtTime(new Date(s.updated_at || s.created_at || 0).getTime()))]));

        const actions = el("span", { className: "ha" });
        const renameBtn = iconBtn(Pencil, "Rename (F2)", (e) => {
          e.stopPropagation();
          const input = el("input", { className: "hrow-rename", value: s.title || "", type: "text", "aria-label": "Chat name" }) as HTMLInputElement;
          title.replaceWith(input);
          input.onclick = (ev) => ev.stopPropagation();
          input.focus();
          input.select();
          const save = () => {
            const val = input.value.trim();
            if (val && val !== s.title) {
              s.title = val;
              vscode.postMessage({ type: "rename-session", sessionId: s.id, title: val });
              this.updateHeader();
            }
            this.renderSessionList();
          };
          input.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === "Enter") save(); if (ev.key === "Escape") this.renderSessionList(); };
          input.onblur = save;
        });
        const diffBtn = iconBtn(GitCompare, "View changes", (e) => {
          e.stopPropagation();
          vscode.postMessage({ type: "get-session-diff", sessionId: s.id });
          this.showDiffModal(s.id);
        });
        const forkBtn = iconBtn(GitFork, "Fork chat", (e) => {
          e.stopPropagation();
          this.toggleHistory(false);
          vscode.postMessage({ type: "fork-session", sessionId: s.id });
        });
        const delBtn = iconBtn(Trash2, "Delete (Del)", (e) => { e.stopPropagation(); this.deleteSession(s.id); }, "danger");
        actions.append(renameBtn, diffBtn, forkBtn, delBtn);
        row.appendChild(actions);
        this.sessionListEl.appendChild(row);
      }
    }
  }

  private createInputArea(): HTMLElement {
    const container = el("div", { className: "composer-wrap" });

    this.slashMenuEl = el("div", { className: "pop slash-menu hidden", role: "listbox", "aria-label": "Commands" });
    this.atMenuEl = el("div", { className: "pop at-menu hidden", role: "listbox", "aria-label": "Files" });
    this.popEl = el("div", { className: "pop hidden" });
    container.append(this.slashMenuEl, this.atMenuEl, this.popEl);

    const box = el("div", { className: "composer" });
    this.fileChipsEl = el("div", { className: "attach-row hidden" });
    box.appendChild(this.fileChipsEl);

    this.inputTextarea = el("textarea", { placeholder: "Ask anything \u00B7 / for commands, @ for files", rows: "1", "aria-label": "Message" }) as HTMLTextAreaElement;
    this.inputTextarea.oninput = () => {
      this.autosizeInput();
      this.sendBtn.disabled = !this.inputTextarea.value.trim();
      this.handleSlashInput();
      this.handleAtInput();
    };
    this.inputTextarea.onkeydown = (e) => {
      if (!this.atMenuEl.classList.contains("hidden") && this.atShown.length) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const n = this.atShown.length;
          this.atSel = (this.atSel + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
          this.highlightAtSelection();
          return;
        }
        if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
          e.preventDefault();
          this.insertMention(this.atShown[this.atSel] || this.atShown[0]);
          return;
        }
      }
      const inSlash = !this.slashMenuEl.classList.contains("hidden");
      if (inSlash && this.filteredSlash.length) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const n = this.filteredSlash.length;
          this.slashIdx = (this.slashIdx + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
          this.renderSlashMenu();
          return;
        }
        if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
          e.preventDefault();
          this.selectSlash(this.filteredSlash[this.slashIdx].cmd);
          return;
        }
      }
      if (e.key === "Escape") { this.hideSlashMenu(); this.hideAtMenu(); this.closePop(); return; }
      // Tab in an empty box cycles the agent, like the opencode TUI.
      if (e.key === "Tab" && !e.shiftKey && !this.inputTextarea.value) {
        e.preventDefault();
        this.cycleAgent();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); this.send(); }
    };
    box.appendChild(this.inputTextarea);

    const row = el("div", { className: "c-row" });
    this.agentChip = el("button", { className: "chip", type: "button", "aria-haspopup": "listbox", title: "Agent (Tab in an empty box to cycle)" }) as HTMLButtonElement;
    this.agentChip.onclick = (e) => { e.stopPropagation(); this.togglePop("agent"); };
    this.modelPill = el("button", { className: "chip", type: "button", "aria-haspopup": "listbox", "data-part": "model-pill" }) as HTMLButtonElement;
    this.modelPill.onclick = (e) => { e.stopPropagation(); this.togglePop("model"); };
    this.variantPill = el("button", { className: "chip", type: "button", "aria-haspopup": "listbox", "data-part": "variant-pill" }) as HTMLButtonElement;
    this.variantPill.onclick = (e) => { e.stopPropagation(); this.togglePop("effort"); };
    this.tokenDisplayEl = el("span", { className: "ctx hidden" });
    const attachBtn = iconBtn(Paperclip, "Attach file", () => vscode.postMessage({ type: "show-file-picker" }));
    this.abortBtn = el("button", { className: "send stop", type: "button", title: "Stop", "aria-label": "Stop", style: "display:none" }) as HTMLButtonElement;
    this.abortBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>';
    this.abortBtn.onclick = () => vscode.postMessage({ type: "abort" });
    this.sendBtn = el("button", { className: "send", type: "button", title: "Send (Enter)", "aria-label": "Send" }) as HTMLButtonElement;
    this.sendBtn.innerHTML = ArrowUp;
    this.sendBtn.disabled = true;
    this.sendBtn.onclick = () => this.send();
    row.append(this.agentChip, this.modelPill, this.variantPill, el("div", { className: "spacer" }), this.tokenDisplayEl, attachBtn, this.abortBtn, this.sendBtn);
    box.appendChild(row);
    container.appendChild(box);
    return container;
  }

  private autosizeInput(): void {
    this.inputTextarea.style.height = "";
    this.inputTextarea.style.height = Math.min(this.inputTextarea.scrollHeight, 160) + "px";
  }

  /** Put text in the message box (welcome suggestions, revert) and focus it. */
  private fillInput(text: string): void {
    this.inputTextarea.value = text;
    this.autosizeInput();
    this.sendBtn.disabled = !text.trim();
    this.inputTextarea.focus();
    this.inputTextarea.selectionStart = this.inputTextarea.selectionEnd = text.length;
  }

  private sortedAgents(): string[] {
    const defaultOrder = ["build", "plan"];
    const ags = this.state.agents.length ? this.state.agents : ["build", "plan"];
    return [...ags].sort((a, b) => {
      const ia = defaultOrder.indexOf(a);
      const ib = defaultOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return 0;
    });
  }

  private agentColor(name: string): string {
    const custom = this.state.agentMeta[name]?.color;
    if (custom) return custom;
    if (name === "build") return "var(--agent-build)";
    if (name === "plan") return "var(--agent-plan)";
    const palette = ["var(--agent-3)", "var(--agent-4)", "var(--agent-5)", "var(--agent-6)"];
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return palette[h % palette.length];
  }

  private selectAgent(name: string): void {
    this.state.selectedAgent = name;
    this.renderAgents();
    if (!this.state.messages.length) this.renderMessages();
  }

  private cycleAgent(): void {
    const ags = this.sortedAgents();
    if (!ags.length) return;
    const i = ags.indexOf(this.state.selectedAgent);
    this.selectAgent(ags[(i + 1) % ags.length]);
  }

  private selectModel(model: string): void {
    this.state.selectedModel = model;
    this.state.selectedVariant = keepVariant(this.state.selectedVariant, this.state.modelMeta[model]?.variants);
    vscode.postMessage({ type: "update-model", model });
    this.recentModels = [model, ...this.recentModels.filter((m) => m !== model)].slice(0, 3);
    vscode.setState({ ...(vscode.getState() as object || {}), recentModels: this.recentModels });
    this.renderModels();
    this.updateTokenDisplay();
    if (!this.state.messages.length) this.renderMessages();
  }

  private togglePop(kind: "agent" | "model" | "effort"): void {
    if (this.popKind === kind) { this.closePop(); return; }
    this.toggleMenu(false);
    this.hideSlashMenu();
    this.hideAtMenu();
    this.popKind = kind;
    this.popSel = -1;
    this.renderPop();
    this.popEl.classList.remove("hidden");
    this.popEl.classList.toggle("narrow", kind !== "model");
    this.agentChip.classList.toggle("open", kind === "agent");
    this.modelPill.classList.toggle("open", kind === "model");
    this.variantPill.classList.toggle("open", kind === "effort");
    this.agentChip.setAttribute("aria-expanded", String(kind === "agent"));
    this.modelPill.setAttribute("aria-expanded", String(kind === "model"));
    this.variantPill.setAttribute("aria-expanded", String(kind === "effort"));
    if (kind === "model") {
      // The server's model list changes while providers load, so fetch a
      // fresh one whenever the picker opens (at most every few seconds).
      if (Date.now() - this.lastModelsRequest > 3000) {
        this.lastModelsRequest = Date.now();
        this.modelsLoading = !this.state.models.length;
        vscode.postMessage({ type: "refresh-models" });
        if (this.modelsLoading) this.renderPop();
      }
      (this.popEl.querySelector("input") as HTMLInputElement | null)?.focus();
    }
  }

  private closePop(): void {
    if (!this.popEl) return;
    this.popKind = null;
    this.popEl.classList.add("hidden");
    for (const c of [this.agentChip, this.modelPill, this.variantPill]) {
      if (!c) continue;
      c.classList.remove("open");
      c.setAttribute("aria-expanded", "false");
    }
  }

  private renderPop(query = ""): void {
    const pop = this.popEl;
    pop.innerHTML = "";
    const option = (label: string, opts: { selected: boolean; desc?: string; dot?: string; meta?: string; dim?: boolean; onPick: () => void }) => {
      const b = el("button", { className: "opt" + (opts.selected ? " sel" : "") + (opts.desc ? " tall" : "") + (opts.dim ? " dim" : ""), role: "option", type: "button", "aria-selected": String(opts.selected) });
      let html = opts.dot ? `<span class="dot" style="background:${opts.dot}"></span>` : "";
      html += `<span class="opt-main"><span class="opt-label">${label}</span>${opts.desc ? `<span class="desc">${esc(opts.desc)}</span>` : ""}</span>`;
      if (opts.meta) html += `<span class="opt-meta">${esc(opts.meta)}</span>`;
      html += `<span class="chk">${opts.selected ? Check : ""}</span>`;
      b.innerHTML = html;
      b.onclick = (e) => { e.stopPropagation(); opts.onPick(); this.closePop(); this.inputTextarea.focus(); };
      return b;
    };
    const head = (title: string, hint = "") => {
      const h = el("div", { className: "pop-hd" });
      h.innerHTML = `<span class="label">${title}</span>${hint}`;
      return h;
    };

    if (this.popKind === "agent") {
      pop.appendChild(head("Agent", '<span class="hint"><kbd>Tab</kbd>cycle</span>'));
      const list = el("div", { className: "pop-list" });
      for (const a of this.sortedAgents()) {
        list.appendChild(option(esc(cap(a)), {
          selected: a === this.state.selectedAgent,
          desc: this.state.agentMeta[a]?.description,
          dot: this.agentColor(a),
          onPick: () => this.selectAgent(a),
        }));
      }
      pop.appendChild(list);
      return;
    }

    if (this.popKind === "effort") {
      const variants = this.state.modelMeta[this.state.selectedModel]?.variants || [];
      pop.appendChild(head("Effort"));
      const list = el("div", { className: "pop-list" });
      list.appendChild(option("Default", { selected: !this.state.selectedVariant, desc: "The model's normal setting", onPick: () => this.selectVariant("") }));
      for (const v of variants) {
        list.appendChild(option(esc(cap(v)), { selected: v === this.state.selectedVariant, onPick: () => this.selectVariant(v) }));
      }
      pop.appendChild(list);
      return;
    }

    // model picker
    const field = el("label", { className: "pop-search" });
    field.innerHTML = Search;
    const input = el("input", { placeholder: "Search models", type: "text", "aria-label": "Search models", value: query }) as HTMLInputElement;
    input.onclick = (e) => e.stopPropagation();
    input.oninput = () => {
      this.popSel = input.value ? 0 : -1;
      this.renderPop(input.value);
      const again = this.popEl.querySelector("input") as HTMLInputElement | null;
      if (again) { again.focus(); again.selectionStart = again.selectionEnd = again.value.length; }
    };
    input.onkeydown = (e) => {
      const opts = this.popEl.querySelectorAll<HTMLElement>(".pop-list .opt");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!opts.length) return;
        const down = e.key === "ArrowDown";
        this.popSel = this.popSel < 0 ? (down ? 0 : opts.length - 1) : (this.popSel + (down ? 1 : opts.length - 1)) % opts.length;
        opts.forEach((o, i) => o.classList.toggle("kb", i === this.popSel));
        opts[this.popSel]?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        opts[Math.max(this.popSel, 0)]?.click();
      } else if (e.key === "Escape") {
        this.closePop();
        this.inputTextarea.focus();
      }
    };
    field.appendChild(input);
    pop.appendChild(field);
    const list = el("div", { className: "pop-list" });
    const q = query.trim().toLowerCase();
    const ctxLabel = (m: string) => {
      const c = this.state.modelMeta[m]?.context;
      return c ? shortTokens(c) : "";
    };
    const pick = (m: string) => () => this.selectModel(m);
    const nameOf = (m: string) => { const i = m.indexOf("/"); return i > 0 ? m.slice(i + 1) : m; };
    const provOf = (m: string) => { const i = m.indexOf("/"); return i > 0 ? m.slice(0, i) : "other"; };
    const hl = (t: string) => {
      const i = q ? t.toLowerCase().indexOf(q) : -1;
      return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<span class="mark">' + esc(t.slice(i, i + q.length)) + "</span>" + esc(t.slice(i + q.length));
    };
    if (!q) {
      const recent = this.recentModels.filter((m) => this.state.models.includes(m));
      if (recent.length) {
        list.appendChild(el("div", { className: "pgrp label" }, [txt("Recent")]));
        for (const m of recent) list.appendChild(option(esc(nameOf(m)) + ` <span class="muted">\u00B7 ${esc(provOf(m))}</span>`, { selected: m === this.state.selectedModel, meta: ctxLabel(m), onPick: pick(m) }));
      }
    }
    const groups: Record<string, string[]> = {};
    for (const m of this.state.models) {
      if (q && !m.toLowerCase().includes(q)) continue;
      (groups[provOf(m)] ||= []).push(m);
    }
    for (const [prov, items] of Object.entries(groups)) {
      list.appendChild(el("div", { className: "pgrp label" }, [txt(prov)]));
      for (const m of items) list.appendChild(option(hl(nameOf(m)), { selected: m === this.state.selectedModel, meta: ctxLabel(m), onPick: pick(m) }));
    }
    if (!list.children.length) {
      const msg = this.state.models.length ? "No models match"
        : this.modelsLoading ? "Loading models\u2026"
        : "No models found. Add a provider key with /connect, then try again.";
      list.appendChild(el("div", { className: "list-empty" }, [txt(msg)]));
    }
    if (this.popSel >= 0) list.querySelectorAll(".opt")[this.popSel]?.classList.add("kb");
    pop.appendChild(list);
    const promo = el("div", { className: "pop-ft gateway-promo" });
    promo.innerHTML = '<span>Test API keys free</span><a href="#">AI API Gateway Checker</a>';
    const link = promo.querySelector("a") as HTMLElement;
    link.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      vscode.postMessage({ type: "open-external", url: "https://newisty.com/ai-api-gateway-check?utm_source=opencode_ext&utm_medium=model_picker&utm_campaign=gateway_check" });
    };
    pop.appendChild(promo);
  }

  private selectVariant(v: string): void {
    this.state.selectedVariant = v;
    this.renderModels();
  }

  private handleSlashInput(): void {
    const val = this.inputTextarea.value;
    const cursor = this.inputTextarea.selectionStart;
    if (cursor === 1 && val.startsWith("/")) {
      this.filteredSlash = [...SLASH_CMDS];
      this.slashIdx = 0;
      this.closePop();
      this.renderSlashMenu();
      this.slashMenuEl.classList.remove("hidden");
    } else if (val.startsWith("/") && cursor > 1) {
      const partial = val.slice(0, cursor).toLowerCase();
      this.filteredSlash = SLASH_CMDS.filter(s => s.cmd.startsWith(partial));
      this.slashIdx = 0;
      if (this.filteredSlash.length > 0) {
        this.renderSlashMenu();
        this.slashMenuEl.classList.remove("hidden");
      } else {
        this.hideSlashMenu();
      }
    } else {
      this.hideSlashMenu();
    }
  }

  private renderSlashMenu(): void {
    this.slashMenuEl.innerHTML = "";
    const list = el("div", { className: "pop-list" });
    const typed = this.inputTextarea.value.slice(0, this.inputTextarea.selectionStart).toLowerCase();
    let group = "";
    this.filteredSlash.forEach((s, i) => {
      if (s.group !== group) {
        group = s.group;
        list.appendChild(el("div", { className: "pgrp label" }, [txt(group)]));
      }
      const sel = i === this.slashIdx;
      const item = el("button", { className: "opt" + (sel ? " sel" : ""), role: "option", type: "button", "aria-selected": String(sel) });
      const name = typed.length > 1 && s.cmd.startsWith(typed)
        ? `<span class="mark">${esc(s.cmd.slice(0, typed.length))}</span>${esc(s.cmd.slice(typed.length))}`
        : esc(s.cmd);
      item.innerHTML = `<span class="opt-ic">${s.icon}</span><span class="cmd">${name}</span><span class="desc trunc">${esc(s.desc)}</span>` + (sel ? "<kbd>\u21B5</kbd>" : "");
      item.onmousedown = (ev) => ev.preventDefault();
      item.onclick = () => this.selectSlash(s.cmd);
      list.appendChild(item);
    });
    this.slashMenuEl.appendChild(list);
    const foot = el("div", { className: "pop-ft" });
    foot.innerHTML = "<span><kbd>\u2191\u2193</kbd>move</span><span><kbd>Enter</kbd>pick</span><span><kbd>Esc</kbd>close</span>";
    this.slashMenuEl.appendChild(foot);
    list.querySelector(".opt.sel")?.scrollIntoView({ block: "nearest" });
  }

  private selectSlash(cmd: string): void {
    this.inputTextarea.value = cmd + " ";
    this.inputTextarea.focus();
    this.inputTextarea.selectionStart = this.inputTextarea.selectionEnd = cmd.length + 1;
    this.sendBtn.disabled = false;
    this.hideSlashMenu();
  }

  private hideSlashMenu(): void {
    this.slashMenuEl.classList.add("hidden");
  }

  private handleAtInput(): void {
    const val = this.inputTextarea.value;
    const cursor = this.inputTextarea.selectionStart;
    const before = val.slice(0, cursor);
    const atIdx = before.lastIndexOf("@");
    if (atIdx >= 0 && (atIdx === 0 || before[atIdx - 1] === " " || before[atIdx - 1] === "\n")) {
      const after = before.slice(atIdx + 1);
      // @-mention ends at the first whitespace; once user types a space the
      // mention is complete and the menu must close (otherwise the rest of
      // the sentence is sent as the search query).
      if (/\s/.test(after)) {
        this.hideAtMenu();
        return;
      }
      const query = after.toLowerCase();
      if (query !== this.atLastQuery) this.atSel = 0;
      this.atLastQuery = query;
      // schedule a server-side find for this query (debounced) — covers the
      // entire workspace recursively instead of relying on a stale snapshot.
      if (this.atFetchTimer) clearTimeout(this.atFetchTimer);
      this.atFetchTimer = setTimeout(() => {
        if (this.atLastQuery !== query) return;
        if (this.atResultsByQuery.has(query)) {
          this.state.workspaceFiles = this.atResultsByQuery.get(query) || [];
          this.renderAtMenu(query);
          return;
        }
        vscode.postMessage({
          type: "get-files",
          query,
          pattern: query ? `**/*${query}*` : "**/*",
          exclude:
            "**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/out/**,**/.next/**,**/.nuxt/**,**/.cache/**,**/.turbo/**,**/.parcel-cache/**,**/coverage/**,**/.idea/**,**/.vscode-test/**,**/logs/**,**/vendor/**,**/*.lock,**/*.log",
          maxResults: query ? 200 : 2000,
        });
      }, query ? 120 : 0);
      // render whatever we have now so the menu opens immediately
      this.renderAtMenu(query);
      this.atMenuEl.classList.remove("hidden");
    } else {
      this.hideAtMenu();
    }
  }

  private hideAtMenu(): void {
    this.atMenuEl.classList.add("hidden");
  }

  /** Workspace-relative path with forward slashes (falls back to the input). */
  private relPath(p: string): string {
    const norm = p.replace(/\\/g, "/");
    for (const root of this.workspaceRoots) {
      const r = root.replace(/\\/g, "/").replace(/\/+$/, "");
      if (norm.toLowerCase().startsWith(r.toLowerCase() + "/")) return norm.slice(r.length + 1);
    }
    return norm;
  }

  private insertMention(abs: string): void {
    const rel = this.relPath(abs);
    this.mentionPaths.set(rel, abs);
    const ta = this.inputTextarea;
    const before = ta.value.slice(0, ta.selectionStart);
    const after = ta.value.slice(ta.selectionStart);
    const atIdx = before.lastIndexOf("@");
    const head = before.slice(0, atIdx) + "@" + rel + " ";
    ta.value = head + after.replace(/^\S*/, "").replace(/^ /, "");
    ta.focus();
    ta.selectionStart = ta.selectionEnd = head.length;
    this.hideAtMenu();
  }

  private highlightAtSelection(): void {
    const rows = this.atMenuEl.querySelectorAll<HTMLElement>(".at-item[data-idx]");
    rows.forEach((r) => r.classList.toggle("selected", Number(r.dataset.idx) === this.atSel));
    const cur = this.atMenuEl.querySelector<HTMLElement>(".at-item.selected");
    cur?.scrollIntoView({ block: "nearest" });
  }

  private renderAtMenu(query: string): void {
    this.atMenuEl.innerHTML = "";
    this.atShown = [];
    const files = this.state.workspaceFiles || [];
    const norm = (s: string) => s.toLowerCase().replace(/\\/g, "/");
    const q = norm(query.trim());
    let matched: string[];
    if (!q) {
      matched = files.slice();
    } else {
      const scored: { f: string; score: number }[] = [];
      for (const f of files) {
        const nf = norm(this.relPath(f));
        const parts = nf.split("/");
        const name = parts[parts.length - 1] || nf;
        let score = -1;
        if (name === q) score = 100;
        else if (name.startsWith(q)) score = 80;
        else if (name.includes(q)) score = 60;
        else if (nf.endsWith(q)) score = 50;
        else if (nf.includes(q)) score = 30;
        if (score >= 0) scored.push({ f, score });
      }
      scored.sort((a, b) => b.score - a.score || a.f.length - b.f.length);
      matched = scored.map((s) => s.f);
    }

    // The open editor file is the most likely pick: list it first.
    const active = this.activeFile;
    if (active) {
      const rel = norm(this.relPath(active));
      const hit = !q || rel.includes(q);
      matched = matched.filter((f) => norm(f) !== norm(active));
      if (hit) matched.unshift(active);
    }

    const browse = el("div", { className: "at-browse" });
    browse.innerHTML = Paperclip + "<span>Browse for file…</span>";
    browse.onclick = () => { vscode.postMessage({ type: "show-file-picker" }); this.hideAtMenu(); };

    if (!matched.length) {
      const msg = !files.length ? "Searching workspace…" : `No files match “${esc(query)}”`;
      this.atMenuEl.appendChild(el("div", { className: "at-empty" }, [txt(msg)]));
      this.atMenuEl.appendChild(browse);
      return;
    }

    const limit = query ? 50 : 30;
    this.atShown = matched.slice(0, limit);
    if (this.atSel >= this.atShown.length) this.atSel = 0;
    this.atShown.forEach((f, idx) => {
      const rel = this.relPath(f);
      const parts = rel.split("/");
      const name = parts.pop() || rel;
      const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase().slice(0, 5) : "";
      const isActive = !!active && norm(f) === norm(active);
      const mark = (s: string) => {
        const i = q ? s.toLowerCase().indexOf(q) : -1;
        if (i < 0) return esc(s);
        return esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, i + q.length)) + "</mark>" + esc(s.slice(i + q.length));
      };
      const item = el("div", { className: "at-item" + (idx === this.atSel ? " selected" : ""), title: rel });
      item.dataset.idx = String(idx);
      item.innerHTML =
        `<span class="at-icon">${File}</span>` +
        `<div class="at-body"><div class="at-line"><span class="at-name">${mark(name)}</span>` +
        (ext ? `<span class="at-ext">${esc(ext)}</span>` : "") + `</div>` +
        `<div class="at-dir">${mark(rel)}</div></div>` +
        (isActive ? `<span class="at-tag">current</span>` : "");
      item.onmouseenter = () => { this.atSel = idx; this.highlightAtSelection(); };
      item.onmousedown = (ev) => ev.preventDefault(); // keep textarea focus
      item.onclick = () => this.insertMention(f);
      this.atMenuEl.appendChild(item);
    });

    if (matched.length > limit) {
      this.atMenuEl.appendChild(el("div", { className: "at-empty" }, [txt(`${matched.length - limit} more — keep typing to narrow`)]));
    }
    this.atMenuEl.appendChild(browse);
  }

  private setStatus(state: "ready" | "busy" | "error", text: string): void {
    if (!this.statusPill) return;
    this.statusPill.className = "status " + state;
    this.statusPill.title = text;
    this.statusText.textContent = state === "busy" ? "Working" : state === "error" ? "Error" : text === "Aborted" ? "Stopped" : "Ready";
  }

  private computeTokenTotal(): { tokens: number; cost: number } {
    // Header matches the CLI ("569.4k (54%)" = share of context window).
    // Verified vs export ses_ebff13c67ffea3BvZAFwSfsJIW: session lifetime
    // input 1205584 + output 114219 + reasoning 62365 (≈1.38M, the old
    // wrong header 1352.8k) while each late request carries input ~500 +
    // cache.read ~586k (≈587k ≈ CLI 569.4k + drift). Token fields are
    // cumulative snapshots — never sum them. Session-level cache.read is
    // lifetime-cumulative (167M) so only the latest request's
    // input + cache.read (contextTokens) is meaningful.
    // Streaming parts are included so the count stays live with the CLI
    // while a response is still generating.
    let ctx = 0;
    let totalCost = 0;
    let hasTokens = false;
    const scan = (parts: unknown[] | undefined) => {
      if (!parts) return;
      for (const part of parts as any[]) {
        if (part.type === "step-finish" && part.tokens) {
          const v = contextTokens(part.tokens as Record<string, unknown>);
          if (v > 0) {
            ctx = v;
            hasTokens = true;
          }
          if (part.cost) totalCost += part.cost;
        }
      }
    };
    for (const msg of this.state.messages) {
      const mt = (msg as any).tokens as Record<string, unknown> | undefined;
      if (mt) {
        const v = contextTokens(mt);
        if (v > 0) {
          ctx = v;
          hasTokens = true;
        }
        if (typeof (msg as any).cost === "number") totalCost += (msg as any).cost as number;
      }
      scan((msg as any).parts as unknown[] | undefined);
    }
    scan(this.streamingParts as unknown[] | undefined);
    if (!hasTokens) ctx = 0;
    return { tokens: Math.round(ctx), cost: this.sessionCost ?? totalCost };
  }

  private updateTokenDisplay(): void {
    if (!this.tokenDisplayEl) return;
    const { tokens, cost } = this.computeTokenTotal();
    if (!tokens && !cost) {
      this.tokenDisplayEl.classList.add("hidden");
      return;
    }
    this.tokenDisplayEl.classList.remove("hidden");
    const limit = this.state.modelMeta[this.state.selectedModel]?.context || 0;
    const costText = cost ? " \u00B7 $" + cost.toFixed(4) : "";
    if (tokens && limit) {
      const pct = Math.min(100, Math.round((tokens / limit) * 100));
      const circ = 2 * Math.PI * 8;
      const dash = (circ * pct) / 100;
      this.tokenDisplayEl.innerHTML =
        `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" class="ring-bg"/>` +
        `<circle cx="10" cy="10" r="8" class="ring-fg${pct >= 80 ? " hot" : ""}" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 10 10)"/></svg>` +
        `<span>${pct}%</span>`;
      this.tokenDisplayEl.title = `Context: ${shortTokens(tokens)} of ${shortTokens(limit)} tokens used${costText}`;
    } else {
      this.tokenDisplayEl.innerHTML = `<span>${tokens ? shortTokens(tokens) : "$" + cost.toFixed(4)}</span>`;
      this.tokenDisplayEl.title = (tokens ? `Context: ${shortTokens(tokens)} tokens` : "Cost") + costText;
    }
  }

  private showDiffModal(sessionId: string): void {
    this.overlayEl.innerHTML = "";
    this.overlayEl.classList.remove("hidden");

    const modal = el("div", { className: "modal wide" });
    modal.appendChild(el("h3", {}, [txt("Session Changes")]));
    const body = el("div", { className: "modal-body" });

    const loadingEl = el("div", { className: "row" }, [txt("Loading diff...")]);
    body.appendChild(loadingEl);
    modal.appendChild(body);

    const closeBtn = el("button", { className: "close-btn" }, [txt("Close")]);
    closeBtn.onclick = () => this.overlayEl.classList.add("hidden");
    modal.appendChild(closeBtn);
    this.overlayEl.appendChild(modal);

    this.overlayEl.onclick = (e) => {
      if (e.target === this.overlayEl) this.overlayEl.classList.add("hidden");
    };

    this.pendingDiffResolve = (diffs) => {
      body.innerHTML = "";
      if (!diffs || !Array.isArray(diffs) || !diffs.length) {
        body.appendChild(el("div", { className: "row" }, [txt("No file changes in this session")]));
        return;
      }
      for (const d of diffs) {
        const section = el("div", { className: "diff-section" });
        const hdr = el("div", { className: "diff-header" });
        hdr.appendChild(el("span", { className: "diff-file" }, [txt(d.file)]));
        const stats = el("span", { className: "diff-stats" });
        const add = el("span", { style: "color:var(--diff-add)" }, [txt("+" + d.additions)]);
        const del = el("span", { style: "color:var(--diff-del);margin-left:4px" }, [txt("-" + d.deletions)]);
        stats.append(add, del);
        hdr.appendChild(stats);
        section.appendChild(hdr);
        body.appendChild(section);
      }
    };
  }

  private showProvidersModal(): void {
    this.overlayEl.innerHTML = "";
    this.overlayEl.classList.remove("hidden");

    const modal = el("div", { className: "modal" });
    modal.appendChild(el("h3", {}, [txt("Providers")]));
    // Promo placed RIGHT UNDER title (above list) so it never gets cut off at bottom — with utm_*
    const gatewayPromoTop = el("div", { className: "gateway-promo gateway-promo--top" });
    gatewayPromoTop.innerHTML = '<span style="opacity:.6;font-size:11px">Test keys before you chat \u2192</span> <a style="color:var(--primary);cursor:pointer;font-size:11px;font-weight:500;text-decoration:none">AI API Gateway Checker</a>';
    const PROVIDER_UTM = "https://newisty.com/ai-api-gateway-check?utm_source=opencode_ext&utm_medium=providers_modal&utm_campaign=gateway_check";
    const topLink = gatewayPromoTop.querySelector("a") as HTMLElement;
    if (topLink) {
      topLink.onclick = () => vscode.postMessage({ type: "open-external", url: PROVIDER_UTM });
      topLink.onmouseenter = () => (topLink.style.textDecoration = "underline");
      topLink.onmouseleave = () => (topLink.style.textDecoration = "none");
    }
    modal.appendChild(gatewayPromoTop);
    const body = el("div", { className: "modal-body" });

    const loadingEl = el("div", { className: "row" }, [txt("Loading providers...")]);
    body.appendChild(loadingEl);
    modal.appendChild(body);

    const closeBtn = el("button", { className: "close-btn" }, [txt("Close")]);
    const closeModal = () => {
      if (this.providerTimeout) { clearTimeout(this.providerTimeout); this.providerTimeout = null; }
      this.pendingProviderResolve = null;
      this.overlayEl.classList.add("hidden");
    };
    closeBtn.onclick = closeModal;
    modal.appendChild(closeBtn);
    this.overlayEl.appendChild(modal);

    this.overlayEl.onclick = (e) => {
      if (e.target === this.overlayEl) closeModal();
    };

    if (this.providerTimeout) { clearTimeout(this.providerTimeout); this.providerTimeout = null; }
    this.providerTimeout = setTimeout(() => {
      this.providerTimeout = null;
      body.innerHTML = "";
      const msg = el("div", { className: "row", style: "flex-direction:column;gap:8px" });
      msg.appendChild(el("div", {}, [txt("Failed to load providers (timeout)")]));
      const retry = el("button", { className: "close-btn", style: "align-self:flex-start" }, [txt("Retry")]);
      retry.onclick = () => {
        body.innerHTML = "";
        body.appendChild(el("div", { className: "row" }, [txt("Loading providers...")]));
        vscode.postMessage({ type: "get-providers" });
      };
      msg.appendChild(retry);
      body.appendChild(msg);
    }, 20000);

    this.pendingProviderResolve = (providers) => {
      if (this.providerTimeout) { clearTimeout(this.providerTimeout); this.providerTimeout = null; }
      body.innerHTML = "";
      if (!providers || !Array.isArray(providers) || !providers.length) {
        body.appendChild(el("div", { className: "row" }, [txt("No providers found")]));
      } else {
        for (const p of providers) {
          const section = el("div", { className: "row", style: "flex-direction:column;gap:2px;padding:6px 0" });
          const nameRow = el("div", { style: "display:flex;justify-content:space-between;width:100%" });
          nameRow.appendChild(el("span", { className: "value" }, [txt(p.name || p.id)]));
          nameRow.appendChild(el("span", { className: "value" }, [txt(p.modelCount + " models")]));
          section.appendChild(nameRow);
          if (p.key) {
            const masked = p.key.length > 8 ? p.key.slice(0, 4) + "..." + p.key.slice(-4) : "***";
            section.appendChild(el("span", { style: "font-size:11px;opacity:.6" }, [txt("Key: " + masked)]));
          }
          body.appendChild(section);
        }
      }
    };
  }

  private showStateModal(): void {
    const s = this.state;
    const currentSession = s.sessions.find(x => x.id === s.currentSessionId);

    this.overlayEl.innerHTML = "";
    this.overlayEl.classList.remove("hidden");

    const modal = el("div", { className: "bg-surface-container-low border border-outline-variant rounded-lg p-5" });
    modal.appendChild(el("h3", { className: "text-headline mb-3" }, [txt("OpenCode State")]));

    const rows: [string, string][] = [
      ["Extension Version", s.extensionVersion || "—"],
      ["CLI Installed", s.isInstalled ? "Yes" : "No"],
      ["CLI Version", s.opencodeVersion || "—"],
      ["Status", s.isRunning ? "Running" : "Ready"],
      ["Current Session", currentSession?.title || "None"],
      ["Session ID", s.currentSessionId ? s.currentSessionId.slice(0, 12) + "…" : "—"],
      ["Messages", String(s.messages.length)],
      ["Total Sessions", String(s.sessionCount)],
      ["Selected Model", s.selectedModel || "Default"],
      ["Selected Agent", s.selectedAgent || "Default"],
    ];

    for (const [label, value] of rows) {
      const row = el("div", { className: "flex gap-3 py-1 text-xs" });
      row.appendChild(el("span", { className: "font-medium text-on-surface-variant min-w-[110px]" }, [txt(label)]));
      row.appendChild(el("span", { className: "text-on-surface" }, [txt(value)]));
      modal.appendChild(row);
    }

    const closeBtn = el("button", { className: "mt-4 w-full bg-primary-container text-on-primary border-none py-2 text-label font-semibold rounded-md cursor-pointer font-ui transition-all duration-150 hover:bg-primary-container" }, [txt("Close")]);
    closeBtn.onclick = () => this.overlayEl.classList.add("hidden");
    modal.appendChild(closeBtn);
    this.overlayEl.appendChild(modal);

    this.overlayEl.onclick = (e) => {
      if (e.target === this.overlayEl) this.overlayEl.classList.add("hidden");
    };
  }

  private showJsonViewerModal(title: string, json: string, defaultName?: string, mode: "export" | "import" = "export"): void {
    this.overlayEl.innerHTML = "";
    this.overlayEl.classList.remove("hidden");

    const vh = window.innerHeight || 600;
    const modalHeight = Math.round(vh * 0.6);

    const modal = el("div", { className: "z-[250] flex flex-col gap-3 p-4 bg-surface-container-low border border-outline-variant rounded-lg overflow-hidden" });
    modal.style.position = "fixed";
    modal.style.top = "50%";
    modal.style.left = "50%";
    modal.style.transform = "translate(-50%, -50%)";
    modal.style.width = "min(900px, 90vw)";
    modal.style.height = modalHeight + "px";
    modal.style.maxHeight = modalHeight + "px";

    const header = el("div", { className: "flex items-center justify-between gap-2 shrink-0" });
    const titleEl = el("h3", { className: "text-headline m-0 flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap", title: title }, [txt(title)]);
    header.appendChild(titleEl);
    const xBtn = el("button", { className: "bg-transparent border-none cursor-pointer text-on-surface-variant text-base p-0 leading-none transition-colors duration-150 hover:text-on-surface shrink-0", title: "Close" }, [txt("✕")]);
    xBtn.onclick = () => this.overlayEl.classList.add("hidden");
    header.appendChild(xBtn);
    modal.appendChild(header);

    const pre = el("pre", { className: "font-mono text-xs text-on-surface bg-surface-dim border border-outline-variant rounded-md p-3 m-0 overflow-auto whitespace-pre-wrap break-all" });
    pre.style.flex = "1 1 0%";
    pre.style.minHeight = "0";
    pre.textContent = json;
    modal.appendChild(pre);

    const footer = el("div", { className: "flex items-center justify-end gap-2 shrink-0" });
    if (mode === "export") {
      const saveBtn = el("button", { className: "bg-primary text-on-primary border-none py-2 px-4 text-label font-bold rounded-lg cursor-pointer font-ui transition-all duration-150 hover:bg-primary-container" }, [txt("Save")]);
      saveBtn.onclick = () => { vscode.postMessage({ type: "save-json", json, defaultName: defaultName || "session.json" }); };
      footer.appendChild(saveBtn);
      const copyBtn = el("button", { className: "bg-transparent text-on-surface-variant border border-outline-variant py-2 px-4 text-label font-bold rounded-lg cursor-pointer font-ui transition-all duration-150 hover:text-on-surface hover:bg-hover" }, [txt("Copy")]);
      copyBtn.onclick = () => { navigator.clipboard.writeText(json).catch(() => {}); };
      footer.appendChild(copyBtn);
    }
    const closeBtn = el("button", { className: "bg-transparent text-on-surface-variant border border-outline-variant py-2 px-4 text-label font-bold rounded-lg cursor-pointer font-ui transition-all duration-150 hover:text-on-surface hover:bg-hover" }, [txt("Close")]);
    closeBtn.onclick = () => this.overlayEl.classList.add("hidden");
    footer.appendChild(closeBtn);
    modal.appendChild(footer);

    this.overlayEl.appendChild(modal);
    this.overlayEl.onclick = (e) => {
      if (e.target === this.overlayEl) this.overlayEl.classList.add("hidden");
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        this.overlayEl.classList.add("hidden");
        document.removeEventListener("keydown", onKey);
      }
    };
    document.addEventListener("keydown", onKey);
  }

  private assistantLabel(model: string, agentName: string, time?: number, timeCompleted?: number, finish?: string): string {
    const name = model ? (model.includes("/") ? model.slice(model.indexOf("/") + 1) : model) : "OpenCode";
    const bits: string[] = [];
    if (agentName) bits.push(`<span class="agent" style="color:${this.agentColor(agentName)}">${esc(cap(agentName))}</span>`);
    if (time) bits.push(esc(fmtTime(time)));
    if (time && timeCompleted && timeCompleted > time) bits.push(fmtDuration(timeCompleted - time));
    if (finish && !ROUTINE_FINISH.has(finish)) bits.push("stopped: " + esc(finish));
    return `<span class="logo sm" aria-hidden="true">${Terminal}</span><span class="name">${esc(name)}</span>` +
      bits.map((b) => `<span class="sep">\u00B7</span>${b}`).join("");
  }

  /** Empty chat: greeting, starter prompts, recent chats and shortcuts. */
  private renderWelcome(): HTMLElement {
    const w = el("div", { className: "welcome" });
    const agent = this.state.selectedAgent;
    const m = this.state.selectedModel;
    const modelName = m ? (m.includes("/") ? m.slice(m.indexOf("/") + 1) : m) : "";
    const hero = el("div", { className: "hero" });
    hero.innerHTML =
      `<div class="hero-mark">${Terminal}</div>` +
      `<h1>What should we build?</h1>` +
      `<p>${[agent ? esc(cap(agent)) + " agent" : "", esc(modelName)].filter(Boolean).join(" \u00B7 ")}</p>`;
    w.appendChild(hero);

    const rel = this.activeFile ? this.relPath(this.activeFile) : "";
    const fileName = rel ? rel.split("/").pop() || rel : "";
    const mention = (text: string) => {
      if (rel) this.mentionPaths.set(rel, this.activeFile);
      this.fillInput(text);
    };
    const sugs = el("div", { className: "sugs" });
    const sug = (icon: string, tone: string, title: string, sub: string, run: () => void) => {
      const b = el("button", { className: "sug", type: "button" });
      b.innerHTML = `<span class="sug-ic" style="--tone:${tone}">${icon}</span><span class="sug-title">${esc(title)}</span><span class="sug-sub trunc">${esc(sub)}</span>`;
      b.onclick = run;
      sugs.appendChild(b);
    };
    if (rel) sug(FileText, "var(--accent)", "Explain this file", fileName, () => mention(`Explain @${rel} `));
    else sug(FileText, "var(--accent)", "Explain this project", "How the code fits together", () => this.fillInput("Give me an overview of this project and how its parts fit together."));
    sug(Bug, "var(--del)", "Find bugs", "In uncommitted changes", () => this.fillInput("Look for bugs in my uncommitted changes."));
    if (rel) sug(FlaskConical, "var(--add)", "Write tests", "For " + fileName, () => mention(`Write tests for @${rel} `));
    else sug(FlaskConical, "var(--add)", "Write tests", "For recent changes", () => this.fillInput("Write tests for my recent changes."));
    sug(Terminal, "var(--agent-plan)", "Set up project", "Runs /init", () => this.fillInput("/init"));
    w.appendChild(sugs);

    const recent = this.state.sessions.slice(0, 3);
    if (recent.length) {
      const sec = el("section", { className: "recent" });
      const head = el("div", { className: "recent-hd" });
      head.appendChild(el("span", { className: "label" }, [txt("Recent")]));
      const all = el("button", { className: "link", type: "button" }, [txt("View all")]);
      all.onclick = () => this.toggleHistory(true);
      head.appendChild(all);
      sec.appendChild(head);
      for (const s of recent) {
        const row = el("button", { className: "recent-row", type: "button" });
        row.innerHTML = `<span class="recent-ic">${MessageSquare}</span><span class="trunc">${esc(s.title || "Untitled")}</span><span class="when">${esc(fmtTime(new Date(s.updated_at || s.created_at || 0).getTime()))}</span>`;
        row.onclick = () => this.switchSession(s.id);
        sec.appendChild(row);
      }
      w.appendChild(sec);
    }
    const hints = el("div", { className: "hints" });
    hints.innerHTML = "<span><kbd>/</kbd>commands</span><span><kbd>@</kbd>files</span><span><kbd>Tab</kbd>agent</span><span><kbd>Ctrl F</kbd>find</span>";
    w.appendChild(hints);
    return w;
  }

  private renderMessages(): void {
    const wasAtBottom = this.stick || this.isAtBottom();
    const savedScrollTop = this.chatArea.scrollTop;
    this.searchMatches = [];
    this.searchActiveIdx = -1;
    this.chatArea.innerHTML = "";
    if (!this.state.messages.length) {
      if (this.state.sessionLoading && this.state.currentSessionId) {
        const card = el("div", { className: "session-loading" });
        card.innerHTML = '<span class="spinner"></span> Loading chat...';
        this.chatArea.appendChild(card);
        return;
      }
      if (this.sessionLoadError && this.state.currentSessionId) {
        const wrap = el("div", { className: "empty" }, [
          el("div", { className: "empty-ic", innerHTML: AlertTriangle }),
          el("strong", {}, [txt("Could not load this chat")]),
          el("div", { className: "cmd-hint" }, [txt(this.sessionLoadError.slice(0, 300))]),
        ]);
        const retry = el("button", { className: "btn-primary", type: "button" }, [txt("Try again")]);
        retry.onclick = () => this.refreshSession();
        wrap.appendChild(retry);
        this.chatArea.appendChild(wrap);
        return;
      }
      this.chatArea.appendChild(this.renderWelcome());
      return;
    }
    for (const msg of this.state.messages) this.appendMessageDOM(msg);
    // Re-apply find highlights — render wiped the DOM (marks included).
    if (!this.searchBarEl.classList.contains("hidden") && this.searchInput.value) {
      this.doSearch(this.searchInput.value, false);
    }
    const smooth = this.pendingSmoothScroll;
    this.pendingSmoothScroll = false;
    if (smooth || wasAtBottom) {
      if (smooth) {
        this.chatArea.scrollTo({ top: this.chatArea.scrollHeight, behavior: "smooth" });
      } else {
        this.snapToBottom();
      }
    } else if (savedScrollTop > 0) {
      this.chatArea.scrollTop = Math.min(savedScrollTop, this.chatArea.scrollHeight);
    }
  }

  private isAtBottom(threshold = 80): boolean {
    const el = this.chatArea;
    return el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
  }

  private scrollToBottom(smooth: boolean): void {
    if (!smooth && !this.stick) return;
    if (smooth) {
      this.stick = true;
      this.chatArea.scrollTo({ top: this.chatArea.scrollHeight, behavior: "smooth" });
    } else {
      this.snapToBottom();
    }
  }

  private snapToBottom(): void {
    const snap = () => {
      this.lastAutoScroll = Date.now();
      this.chatArea.scrollTop = this.chatArea.scrollHeight;
      this.jumpBtn?.classList.remove("show");
    };
    snap();
    requestAnimationFrame(snap);
  }

  private appendMessageDOM(msg: Msg): void {
    const { role, content, parts, model, time, id: msgId, finish, mode, tokens: msgTokens, cost, error, timeCompleted, agent, summary, path } = msg;
    if (!content && (!parts || !parts.length) && !error) return;
    const div = el("div", { className: "msg " + role + " group" });

    // bubble-wrap (per ai-chat-with-question.html design)
    const bubbleWrap = el("div", { className: "bubble-wrap" });
    const bubble = el("div", { className: "bubble" });

    // role label — enhanced with mode/agent/finish/tokens
    const labelEl = el("div", { className: "role-label" });
    if (role === "user") {
      let userInfo = "<span class='name'>You</span>";
      const extra: string[] = [];
      if (agent) extra.push(agent);
      if (extra.length) userInfo += " <span class='time'>\u00B7 " + extra.join(" ") + "</span>";
      labelEl.innerHTML = userInfo;
    } else {
      labelEl.innerHTML = this.assistantLabel(model || "", mode || agent || "", time, timeCompleted, finish);
    }
    bubble.appendChild(labelEl);

    // parts (tool calls, reasoning, text — in array order)
    let foundParts = false;
    if (parts) for (const part of parts as Record<string, unknown>[]) {
      foundParts = true;
      if (part.type === "text" || part.type === "content") {
        const t = ((part as any).text || (part as any).content || "").trim();
        if (t) {
          const textEl = el("div", { className: "text" });
          textEl.appendChild(renderMarkdown(t));
          bubble.appendChild(textEl);
        }
        continue;
      }
      if ((part.type === "tool_use" || part.type === "tool-call" || part.type === "tool") && (part as any).tool === "question") {
        const st = (part as any).state as Record<string, unknown> | undefined;
        const inp = (st?.input || part.input || {}) as Record<string, unknown>;
        const qArr = inp.questions as Array<Record<string, unknown>> | undefined;
        const qs = (qArr && qArr.length) ? qArr : [inp];
        const partStatus = (st?.status as string) || "";
        const partOutput = st?.output;
        const qReadOnly = partStatus === "completed" || partStatus === "cancelled" || partOutput != null;
        if (!qReadOnly && !this.state.pendingQuestion) {
          this.state.pendingQuestion = {
            questions: qs,
            messageID: (part as any).messageID || (part as any).message_id || "",
            partID: (part as any).id || "",
          };
        }
        bubble.appendChild(this.renderQuestionCard(qs, qReadOnly));
      } else if ((part.type === "tool_use" || part.type === "tool-call" || part.type === "tool") && (part as any).tool === "task") {
        bubble.appendChild(this.renderTaskCard(part as Record<string, unknown>));
      } else if (part.type === "tool_use" || part.type === "tool-call" || part.type === "tool") {
        // Enhanced tool call with state awareness (v1 `tool` + v2 `tool_use`).
        // NOTE: `tool` must be included — v1 ToolPart and v2 convertAssistant
        // both emit type "tool" (e.g. edit). Missing it hides the updated-file card
        // while reasoning still mentions the file.
        const st = (part as any).state as Record<string, unknown> | undefined;
        const toolName = (part as any).name || (part as any).tool || "unknown";
        const callID = (part as any).callID || "";
        const stStatus = st?.status as string || "";
        const stTime = st?.time as Record<string, unknown> | undefined;
        let durStr = "";
        if (stTime && typeof stTime.start === "number") {
          const end = typeof stTime.end === "number" ? stTime.end : Date.now();
          const ms = end - (stTime.start as number);
          durStr = ms < 1000 ? Math.round(ms) + "ms" : Math.round(ms / 1000) + "s";
        }

        let statusClass = "";
        if (stStatus === "running") { statusClass = " running"; }
        else if (stStatus === "completed") { statusClass = " done"; }
        else if (stStatus === "error") { statusClass = " error"; }

        const tc = el("div", { className: "tool-call" + statusClass });
        const nameLine = el("div", { className: "tool-name", role: "button", tabindex: "0" });
        if (callID) nameLine.title = "Call " + callID;
        tc.appendChild(nameLine);

        // Diff view: content directly, no Input:/Output:/Metadata: labels.
        const details = el("div", { className: "tool-details hidden" });
        // metadata first: when a unified patch is available the Old/New full
        // blocks below would repeat the same unchanged lines twice, so skip them.
        const meta = (st?.metadata || (part as any).metadata) as Record<string, unknown> | undefined;
        const metaFilesNorm = normalizePatchFiles((meta as any)?.files).filter((e) => !isHiddenArtifactPath(e.file));
        const hasUnifiedPatch = metaFilesNorm.some((e) => !!e.patch);
        if ((part as any).input || (part as any).arguments) {
          const inp = ((part as any).input || (part as any).arguments || {}) as Record<string, unknown>;
          if ((toolName === "edit" || toolName === "write") && (typeof (inp as any).newString === "string" || typeof (inp as any).oldString === "string" || typeof (inp as any).content === "string")) {
            // Code format: path + old/new blocks instead of a JSON dump.
            const ipath = String((inp as any).path || (inp as any).file || "");
            if (ipath) details.appendChild(el("div", { className: "tool-path" }, [txt(ipath)]));
            if (!hasUnifiedPatch) {
              const oldCode = String((inp as any).oldString ?? "");
              const newCode = String((inp as any).newString ?? (inp as any).content ?? "");
              const renderCode = (code: string, cls: string, marker: string) => {
                if (!code) return;
                const wrap = el("div", { className: "tool-code-wrap " + cls });
                wrap.setAttribute("data-side", marker);
                wrap.appendChild(renderNumberedCode(truncateLines(code, 80, 4000), langFromPath(ipath), false));
                details.appendChild(wrap);
              };
              renderCode(oldCode, "diff-del", "-");
              renderCode(newCode, "diff-add", "+");
            }
          } else if (toolName !== "read" || (!st?.output && !st?.error)) {
            // Read output already opens with its own "Read file … lines"
            // header, so an Input summary row would repeat the same
            // path:range line twice — show it only when no output arrived.
            const isShell = toolName === "shell" || toolName === "execute";
            details.appendChild(el("div", { className: "tool-input" + (isShell ? " tool-input-shell" : "") }, [txt(summarizeToolInput(String(toolName), inp))]));
          }
        }
        if (st?.output || st?.error) {
          const outText = (st?.output as string) || (st?.error as string) || "";
          const inpForLang = ((part as any).input || (part as any).arguments || {}) as Record<string, unknown>;
          const grepPat = String((inpForLang as any).pattern || (inpForLang as any).query || "");
          details.appendChild(renderToolOutput(outText, String(toolName), String((inpForLang as any).path || (inpForLang as any).file || ""), grepPat));
        }
        // Updated files with formatted diff lines (rendered above in filesWrap).
        if (metaFilesNorm.length) {
          const filesWrap = el("div", { className: "tool-files" });
          for (const entry of metaFilesNorm) filesWrap.appendChild(renderFileDiffBlock(entry));
          tc.appendChild(filesWrap);
        }
        if (meta && Object.keys(meta).length && toolName !== "read" && toolName !== "execute" && !metaFilesNorm.length) {
          details.appendChild(el("div", { className: "tool-input" }, [txt(truncateText(JSON.stringify(meta, null, 2), 2000))]));
        }
        const headInput = ((part as any).input || (part as any).arguments || st?.input || {}) as Record<string, unknown>;
        let adds = 0;
        let dels = 0;
        for (const f of metaFilesNorm) { adds += f.additions || 0; dels += f.deletions || 0; }
        nameLine.innerHTML = toolRowHtml(toolHeadline(String(toolName), headInput, String(st?.output || "")), stStatus, durStr, adds, dels, details.children.length > 0);
        if (details.children.length) {
          const toggle = () => { details.classList.toggle("hidden"); tc.classList.toggle("open", !details.classList.contains("hidden")); };
          nameLine.onclick = toggle;
          nameLine.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(); } };
          nameLine.style.cursor = "pointer";
          tc.appendChild(details);
        }
        appendTool(bubble, tc);
      }
      if (part.type === "tool_result" || part.type === "tool-result") {
        const tr = el("div", { className: "tool-result" });
        tr.appendChild(el("div", { className: "tool-result-content" }, [txt(String((part as any).content || (part as any).result || ""))]));
        bubble.appendChild(tr);
      }
      if (part.type === "reasoning") {
        const rt = String((part as any).text || "").trim();
        if (!rt) continue;
        const rc = document.createElement("div");
        rc.className = "reasoning";
        const hdr = document.createElement("div");
        hdr.className = "reasoning-header";
        const hdrLeft = el("div", { className: "reasoning-header-left" });
        const pTime = (part as any).time as Record<string, unknown> | undefined;
        const pTokens = (part as any).tokens as Record<string, unknown> | undefined;
        let durStr = "";
        if (pTime && typeof pTime.start === "number") {
          const end = typeof pTime.end === "number" ? pTime.end : Date.now();
          const ms = end - (pTime.start as number);
          durStr = ms < 1000 ? Math.round(ms) + "ms" : Math.round(ms / 1000) + "s";
        } else if (pTime && typeof (pTime as any).created === "number") {
          // v2 shape: { created, completed } (e.g. reasoning parts from convertAssistant)
          const start = (pTime as any).created as number;
          const end = typeof (pTime as any).completed === "number" ? (pTime as any).completed as number : Date.now();
          const ms = end - start;
          if (ms >= 0) durStr = ms < 1000 ? Math.round(ms) + "ms" : Math.round(ms / 1000) + "s";
        }
        void pTokens;
        hdrLeft.innerHTML = '<span class="icon">' + Sparkles + '</span> <span class="reasoning-label">' + (durStr ? "Thought for " + durStr : "Thought") + '</span>';
        hdr.appendChild(hdrLeft);
        const chevron = el("span", { className: "reasoning-chevron" });
        chevron.innerHTML = ChevronRight;
        hdr.appendChild(chevron);
        hdr.setAttribute("role", "button");
        hdr.setAttribute("tabindex", "0");
        hdr.setAttribute("aria-expanded", "false");
        hdr.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); hdr.click(); } };
        const body = document.createElement("div");
        body.className = "reasoning-body";
        body.appendChild(renderMarkdown(rt));
        hdr.onclick = () => {
          const open = body.classList.toggle("open");
          chevron.classList.toggle("open", open);
          hdr.setAttribute("aria-expanded", String(open));
        };
        rc.append(hdr, body);
        bubble.appendChild(rc);
      }
      // Step markers are bookkeeping: only an unusual stop reason is worth showing.
      if (part.type === "step-finish" && !ROUTINE_FINISH.has(String((part as any).reason || "stop"))) {
        bubble.appendChild(el("div", { className: "step-finish" }, [txt("Stopped early: " + String((part as any).reason))]));
      }
      if (part.type === "patch") {
        const hash = (part as any).hash as string;
        const entries = normalizePatchFiles((part as any).files).filter((e) => !isHiddenArtifactPath(e.file));
        const rawLen = Array.isArray((part as any).files) ? (part as any).files.length : 0;
        if (rawLen > 0 && entries.length === 0) {
          // every file in this patch is a debug artifact (logs/, etc.) — hide entirely
          continue;
        }
        const pc = el("div", { className: "patch" });
        const hdr = el("div", { className: "patch-header" });
        const fileCount = entries.length;
        hdr.innerHTML = GitPullRequest + ' ' + fileCount + ' file(s) changed' + (hash ? ' \u00B7 hash ' + hash.slice(0, 8) : '');
        const body = el("div", { className: "patch-body hidden" });
        if (entries.length) {
          for (const entry of entries) body.appendChild(renderFileDiffBlock(entry));
        }
        hdr.onclick = () => { body.classList.toggle("hidden"); };
        hdr.style.cursor = "pointer";
        pc.append(hdr, body);
        bubble.appendChild(pc);
      }
      if (part.type === "file") {
        const mime = (part as any).mime as string;
        const filename = (part as any).filename as string | undefined;
        const url = (part as any).url as string;
        const fc = el("div", { className: "file-part" });
        if (mime && mime.startsWith("image/")) {
          const img = document.createElement("img");
          img.className = "file-part-img";
          img.src = url;
          img.alt = filename || "image";
          fc.appendChild(img);
        } else {
          const fileIcon = mime?.startsWith("image/") ? Image : mime?.startsWith("video/") ? Video : mime?.startsWith("audio/") ? Headphones : File;
          fc.innerHTML = fileIcon + ' <a href="' + url + '" target="_blank">' + (filename || url) + '</a>';
        }
        bubble.appendChild(fc);
      }
      if (part.type === "agent") {
        const name = (part as any).name as string;
        const src = (part as any).source as { value: string; start: number; end: number } | undefined;
        const ac = el("div", { className: "agent-part" });
        ac.innerHTML = Bot + " Agent: " + name + (src ? " [lines " + src.start + "-" + src.end + "]" : "");
        bubble.appendChild(ac);
      }
      if (part.type === "retry") {
        const attempt = (part as any).attempt as number;
        const err = (part as any).error as Record<string, unknown> | undefined;
        const rc = el("div", { className: "retry-part" });
        const errMsg = err?.data ? ((err.data as any)?.message || "") : (err?.message || "");
        rc.innerHTML = RotateCcw + ' Retry #' + attempt + (errMsg ? ": " + errMsg : "");
        if (err) {
          rc.onclick = () => {
            const detail = rc.querySelector(".retry-detail");
            if (detail) detail.classList.toggle("hidden");
          };
          rc.style.cursor = "pointer";
          const detail = el("div", { className: "retry-detail hidden" });
          detail.textContent = JSON.stringify(err, null, 2);
          rc.appendChild(detail);
        }
        bubble.appendChild(rc);
      }
      if (part.type === "compaction") {
        const auto = (part as any).auto as boolean;
        const cc = el("div", { className: "compaction" });
        cc.innerHTML = Archive + " Session compacted" + (auto ? " (auto)" : "");
        bubble.appendChild(cc);
      }
    }
    if (error) {
      const e = error as Record<string, any>;
      const text = String(e.data?.message || e.message || e.name || "The request failed");
      const stopped = /abort|interrupt/i.test(String(e.name || "") + " " + text);
      const card = el("div", { className: stopped ? "error-card stopped" : "error-card", role: stopped ? "status" : "alert" });
      card.innerHTML = stopped
        ? `<span class="error-ic">${CircleStop}</span><span>Stopped</span>`
        : `<span class="error-ic">${AlertTriangle}</span><span>${esc(text)}</span>`;
      bubble.appendChild(card);
    }
    // fallback: no parts but content exists (old-style messages)
    if (!foundParts && content && content.trim()) {
      const textEl = el("div", { className: "text" });
      textEl.appendChild(renderMarkdown(content));
      bubble.appendChild(textEl);
    }

    bubbleWrap.appendChild(bubble);

    const actions = el("div", { className: "msg-actions" });
    actions.appendChild(iconBtn(Copy, "Copy message", () => {
      const t = content || (parts ? parts.map((p: any) => p.text || "").filter(Boolean).join("\n") : "") || "";
      navigator.clipboard.writeText(t).catch(() => {});
    }, "msg-action"));
    if (role === "user") {
      actions.appendChild(iconBtn(RotateCcw, "Edit and resend", () => this.fillInput(content || ""), "msg-action"));
    }
    if (role === "assistant" && msgId) {
      actions.appendChild(iconBtn(GitFork, "Fork from here", () => {
        vscode.postMessage({ type: "fork-session", sessionId: this.state.currentSessionId, messageID: msgId });
      }, "msg-action"));
    }
    if (role === "assistant") {
      const used = msgTokens ? tokensTotal(msgTokens as unknown as Record<string, unknown>) : 0;
      const bits: string[] = [];
      if (used) bits.push(shortTokens(used) + " tokens");
      if (cost) bits.push("$" + cost.toFixed(4));
      if (bits.length) actions.appendChild(el("span", { className: "msg-usage" }, [txt(bits.join(" \u00B7 "))]));
    }
    bubbleWrap.appendChild(actions);

    div.appendChild(bubbleWrap);
    this.chatArea.querySelector(".empty, .welcome")?.remove();
    this.chatArea.appendChild(div);
  }

  private showThinking(): void {
    if (this.streamingMsgEl) return;
    this.chatArea.querySelector(".empty, .welcome")?.remove();
    this.streamingMsgEl = el("div", { className: "msg assistant group" });
    const bubbleWrap = el("div", { className: "bubble-wrap" });
    const bubble = el("div", { className: "bubble" });
    const labelEl = el("div", { className: "role-label" });
    labelEl.innerHTML = this.assistantLabel(this.state.selectedModel, this.state.selectedAgent);
    bubble.appendChild(labelEl);
    const thinking = el("div", { className: "thinking-card", role: "status" });
    thinking.innerHTML = '<span class="spinner"></span><span class="shimmer">Thinking\u2026</span>';
    bubble.appendChild(thinking);
    // live parts container — holds reasoning, text, tool cards, step markers as they arrive
    const partsEl = el("div", { className: "streaming-parts" });
    bubble.appendChild(partsEl);
    const stEl = el("div", { className: "streaming-status" });
    bubble.appendChild(stEl);
    bubbleWrap.appendChild(bubble);
    this.streamingMsgEl.appendChild(bubbleWrap);
    this.chatArea.appendChild(this.streamingMsgEl);
    this.streamingBubble = bubble;
    this.streamingPartsEl = partsEl;
    this.scrollToBottom(false);
  }

  private ensureStreamingParts(): HTMLElement {
    if (!this.streamingMsgEl) this.showThinking();
    const thinkingCard = this.streamingMsgEl!.querySelector(".thinking-card");
    if (thinkingCard) thinkingCard.remove();
    this.streamingMsgEl!.classList.add("streaming");
    return this.streamingPartsEl!;
  }

  private appendStreaming(content: string): void {
    if (!content) return;
    this.ensureStreamingParts();
    let buf = content;
    while (buf.length) {
      if (this.streamingThinkOpen) {
        const closeIdx = buf.indexOf("</think>");
        if (closeIdx === -1) {
          this.appendStreamingReasoning(buf);
          buf = "";
        } else {
          this.appendStreamingReasoning(buf.slice(0, closeIdx), false);
          buf = buf.slice(closeIdx + "</think>".length);
          this.streamingThinkOpen = false;
        }
      } else {
        const openIdx = buf.indexOf("<think>");
        if (openIdx === -1) {
          this.streamingContent += buf;
          buf = "";
        } else {
          this.streamingContent += buf.slice(0, openIdx);
          buf = buf.slice(openIdx + "<think>".length);
          this.streamingThinkOpen = true;
          this.appendStreamingReasoning("");
        }
      }
    }
    this.renderStreamingText();
  }

  private renderStreamingText(): void {
    if (!this.streamingPartsEl || !this.streamingContent) return;
    if (!this.streamingTextEl || !this.streamingTextEl.isConnected) {
      this.streamingTextEl = el("div", { className: "text streaming-text" });
      this.streamingPartsEl.appendChild(this.streamingTextEl);
    }
    const wasAtBottom = this.stick;
    this.streamingTextEl.innerHTML = "";
    this.streamingTextEl.appendChild(renderMarkdown(this.streamingContent));
    if (wasAtBottom) this.scrollToBottom(false);
  }

  private appendStreamingReasoning(text: string, shouldScroll = true): void {
    if (!text) return;
    this.ensureStreamingParts();
    this.streamingReasoning += text;
    if (!this.streamingReasoningBodyEl || !this.streamingReasoningBodyEl.isConnected) {
      const rc = el("div", { className: "reasoning streaming-reasoning" });
      const hdr = el("div", { className: "reasoning-header" });
      const hdrLeft = el("div", { className: "reasoning-header-left" });
      hdrLeft.innerHTML = '<span class="icon">' + Sparkles + '</span> <span class="shimmer">Thinking\u2026</span>';
      hdr.appendChild(hdrLeft);
      const chevron = el("span", { className: "reasoning-chevron open" });
      chevron.innerHTML = ChevronRight;
      hdr.appendChild(chevron);
      const body = el("div", { className: "reasoning-body open" });
      hdr.onclick = () => {
        const open = body.classList.toggle("open");
        chevron.classList.toggle("open", open);
      };
      rc.append(hdr, body);
      this.streamingPartsEl!.appendChild(rc);
      this.streamingReasoningBodyEl = body;
    }
    const wasAtBottom = this.stick;
    this.streamingReasoningBodyEl.innerHTML = "";
    this.streamingReasoningBodyEl.appendChild(renderMarkdown(this.streamingReasoning));
    if (shouldScroll && wasAtBottom) this.scrollToBottom(false);
  }

  private appendStreamingToolStart(name: string, input: unknown, partId: string): void {
    this.ensureStreamingParts();
    if (partId && this.streamingToolEls.has(partId)) return;
    const tc = el("div", { className: "tool-call running" });
    if (partId) tc.dataset.partId = partId;
    tc.dataset.tool = name || "tool";
    tc.dataset.input = JSON.stringify(input || {});
    const nameLine = el("div", { className: "tool-name", role: "button", tabindex: "0" });
    nameLine.innerHTML = toolRowHtml(toolHeadline(name || "tool", (input || {}) as Record<string, unknown>), "running", "", 0, 0, !!input);
    tc.appendChild(nameLine);
    const details = el("div", { className: "tool-details hidden" });
    if (input) {
      const shellCls = (String(name || "tool") === "shell" || String(name || "tool") === "execute") ? " tool-input-shell" : "";
      details.appendChild(el("div", { className: "tool-input" + shellCls }, [txt(summarizeToolInput(String(name || "tool"), (input || {}) as Record<string, unknown>))]));
    }
    if (details.children.length) {
      nameLine.onclick = () => { details.classList.toggle("hidden"); tc.classList.toggle("open", !details.classList.contains("hidden")); };
      nameLine.style.cursor = "pointer";
      tc.appendChild(details);
    }
    appendTool(this.streamingPartsEl!, tc);
    if (partId) this.streamingToolEls.set(partId, tc);
    // when new tool starts, finalize any open text/reasoning blocks so next deltas create fresh ones
    this.streamingTextEl = null;
    this.streamingReasoningBodyEl = null;
    this.scrollToBottom(false);
  }

  private appendStreamingToolResult(partId: string, output: string, isError: boolean, name: string, metadata?: Record<string, unknown>): void {
    this.ensureStreamingParts();
    let tc = partId ? this.streamingToolEls.get(partId) : undefined;
    const entriesForStat = normalizePatchFiles((metadata as any)?.files).filter((e) => !isHiddenArtifactPath(e.file));
    let adds = 0;
    let dels = 0;
    for (const f of entriesForStat) { adds += f.additions || 0; dels += f.deletions || 0; }
    const status = isError ? "error" : "completed";
    if (!tc) {
      // unknown tool — render a standalone row
      tc = el("div", { className: "tool-call" + (isError ? " error" : " done") });
      const nameLine = el("div", { className: "tool-name", role: "button", tabindex: "0" });
      nameLine.innerHTML = toolRowHtml(toolHeadline(name || "tool", {}, output), status, "", adds, dels, !!output);
      tc.appendChild(nameLine);
      appendTool(this.streamingPartsEl!, tc);
      if (partId) this.streamingToolEls.set(partId, tc);
    } else {
      tc.classList.remove("running");
      tc.classList.add(isError ? "error" : "done");
      const nameLine = tc.querySelector(".tool-name") as HTMLElement | null;
      if (nameLine) {
        let inp: Record<string, unknown> = {};
        try { inp = JSON.parse(tc.dataset.input || "{}"); } catch {}
        nameLine.innerHTML = toolRowHtml(toolHeadline(tc.dataset.tool || name || "tool", inp, output), status, "", adds, dels, true);
      }
    }
    if (output) {
      let details = tc.querySelector(".tool-details") as HTMLElement | null;
      if (!details) {
        details = el("div", { className: "tool-details hidden" });
        const nameLine = tc.querySelector(".tool-name") as HTMLElement | null;
        const tcRef = tc;
        if (nameLine) {
          nameLine.onclick = () => { details!.classList.toggle("hidden"); tcRef.classList.toggle("open", !details!.classList.contains("hidden")); };
          nameLine.style.cursor = "pointer";
        }
        tc.appendChild(details);
      }
      // remove previous output rows so repeated tool-result events don't stack
      details.querySelectorAll(".tool-output-row").forEach((n) => n.remove());
      const contentRow = el("div", { className: "tool-result-content tool-output-row" });
      if (name === "read" || name === "edit" || name === "write") {
        contentRow.appendChild(renderNumberedCode(truncateLines(output, 60, 4000), "", name === "read"));
      } else if (name === "execute") {
        contentRow.appendChild(txt(truncateLines(prettyJsonOutput(output), 30, 2000)));
      } else {
        contentRow.appendChild(txt(truncateLines(output, 30, 2000)));
      }
      details.appendChild(contentRow);
    }
    const entries = normalizePatchFiles((metadata as any)?.files).filter((e) => !isHiddenArtifactPath(e.file));
    if (entries.length) {
      let filesWrap = tc.querySelector(".tool-files") as HTMLElement | null;
      if (!filesWrap) {
        filesWrap = el("div", { className: "tool-files" });
        tc.appendChild(filesWrap);
      } else {
        filesWrap.innerHTML = "";
      }
      for (const entry of entries) filesWrap.appendChild(renderFileDiffBlock(entry));
    }
    this.scrollToBottom(false);
  }

  private appendStreamingPart(part: Record<string, unknown>, type: string): void {
    this.ensureStreamingParts();
    const partId = (part as any).id as string | undefined;
    if (partId) {
      if (this.streamingSeenPartIds.has(partId)) return;
      this.streamingSeenPartIds.add(partId);
    }
    let card: HTMLElement | null = null;
    if (type === "step-start" || type === "snapshot") {
      return;
    } else if (type === "step-finish") {
      const reason = String((part as any).reason || "stop");
      if (ROUTINE_FINISH.has(reason)) { this.updateTokenDisplay(); return; }
      card = el("div", { className: "step-finish" }, [txt("Stopped early: " + reason)]);
    } else if (type === "patch") {
      const hash = (part as any).hash as string;
      const entries = normalizePatchFiles((part as any).files).filter((e) => !isHiddenArtifactPath(e.file));
      const rawLen = Array.isArray((part as any).files) ? (part as any).files.length : 0;
      if (rawLen > 0 && entries.length === 0) {
        // patch only touched debug artifacts — skip rendering
        return;
      }
      const fileCount = entries.length;
      card = el("div", { className: "patch" });
      const hdr = el("div", { className: "patch-header" });
      hdr.innerHTML = GitPullRequest + " " + fileCount + " file(s) changed" + (hash ? " \u00B7 hash " + hash.slice(0, 8) : "");
      const body = el("div", { className: "patch-body hidden" });
      if (entries.length) {
        for (const entry of entries) body.appendChild(renderFileDiffBlock(entry));
      }
      hdr.onclick = () => { body.classList.toggle("hidden"); };
      hdr.style.cursor = "pointer";
      card.append(hdr, body);
    } else if (type === "agent") {
      const name = (part as any).name as string;
      card = el("div", { className: "agent-part" });
      card.innerHTML = Bot + " Agent: " + name;
    } else if (type === "retry") {
      const attempt = (part as any).attempt as number;
      const err = (part as any).error as Record<string, unknown> | undefined;
      const errMsg = err?.data ? ((err.data as any)?.message || "") : (err?.message || "");
      card = el("div", { className: "retry-part" });
      card.innerHTML = RotateCcw + " Retry #" + attempt + (errMsg ? ": " + errMsg : "");
    } else if (type === "compaction") {
      const auto = (part as any).auto as boolean;
      card = el("div", { className: "compaction" });
      card.innerHTML = Archive + " Session compacted" + (auto ? " (auto)" : "");
    } else if (type === "file") {
      const mime = (part as any).mime as string;
      const filename = (part as any).filename as string | undefined;
      const url = (part as any).url as string;
      card = el("div", { className: "file-part" });
      if (mime && mime.startsWith("image/")) {
        const img = document.createElement("img");
        img.className = "file-part-img";
        img.src = url;
        img.alt = filename || "image";
        card.appendChild(img);
      } else {
        const fileIcon = mime?.startsWith("image/") ? Image : mime?.startsWith("video/") ? Video : mime?.startsWith("audio/") ? Headphones : File;
        card.innerHTML = fileIcon + ' <a href="' + url + '" target="_blank">' + (filename || url) + '</a>';
      }
    }
    if (card) {
      this.streamingPartsEl!.appendChild(card);
      // break current text/reasoning block so next deltas start fresh below this card
      this.streamingTextEl = null;
      this.streamingReasoningBodyEl = null;
      this.scrollToBottom(false);
    }
  }

  private appendStreamingTask(desc: string, status: string): void {
    if (!this.streamingMsgEl) this.appendStreaming("");
    const existing = this.streamingMsgEl!.querySelector(".streaming-status");
    if (!existing) return;
    const card = el("div", { className: "task-inline " + status });
    card.innerHTML = '<span class="dot"></span> ' + (desc || (status === "done" ? "Task complete" : "Running task..."));
    existing.appendChild(card);
    this.scrollToBottom(false);
  }

  private finalizeStreaming(): void {
    if (this.streamingMsgEl) {
      this.streamingMsgEl.remove();
      this.streamingMsgEl = null;
    }
    this.streamingBubble = null;
    this.streamingPartsEl = null;
    this.streamingTextEl = null;
    this.streamingReasoningBodyEl = null;
    this.streamingToolEls.clear();
    this.streamingSeenPartIds.clear();
  }

  private sendCommand(cmd: string): void {
    this.inputTextarea.value = "";
    this.state.messages.push({ role: "user", content: cmd });
    this.renderMessages();
    this.state.isRunning = true;
    this.updateRunningState();
    this.setStatus("busy", "Running command...");
    vscode.postMessage({
      type: "send-message",
      text: cmd,
      sessionId: this.state.currentSessionId || undefined,
      model: this.state.selectedModel || undefined,
      agent: this.state.selectedAgent || undefined,
      variant: this.state.selectedVariant || undefined,
    });
  }

  private runCliQuick(cmd: string): void {
    this.state.messages.push({ role: "user", content: "$ " + cmd });
    this.renderMessages();
    this.setStatus("busy", "Running...");
    vscode.postMessage({ type: "run-cli", command: cmd });
  }

  private answerQuestion(answer: string): void {
    this.state.pendingQuestion = null;
    this.state.messages.push({ role: "user", content: answer });
    this.state.isRunning = true;
    this.updateRunningState();
    this.setStatus("busy", "Waiting for response...");
    this.streamingMsgEl = null;
    vscode.postMessage({
      type: "send-message",
      text: answer,
      sessionId: this.state.currentSessionId || undefined,
      model: this.state.selectedModel || undefined,
      agent: this.state.selectedAgent || undefined,
      variant: this.state.selectedVariant || undefined,
    });
    this.renderMessages();
  }

  private renderQuestionCard(questions: Array<Record<string, unknown>>, readOnly: boolean): HTMLElement {
    const wrap = el("div", { className: "question-card-wrap" });
    const customInps: HTMLTextAreaElement[] = [];
    const getSelections: (() => string)[] = [];
    const getMultis: (() => string)[] = [];

    questions.forEach((q, idx) => {
      const qText = (q.question as string) || (q.text as string) || "";
      const qHeader = (q.header as string) || "";
      const optsRaw = q.options as Array<Record<string, unknown>> | string[] | undefined;
      const qOpts = optsRaw ? optsRaw.map(o => typeof o === "string" ? o : String((o as any).label || "")) : undefined;
      const qType = (q.type as string) || (qOpts ? "select" : "text");
      if (!qText) {
        customInps.push(null as any);
        getSelections.push(() => "");
        getMultis.push(() => "");
        return;
      }

      const card = el("div", { className: "question-card" });

      if (qHeader) {
        card.appendChild(el("div", { className: "q-header" }, [txt(qHeader)]));
      }

      card.appendChild(el("div", { className: "q-label" }, [txt((idx + 1) + ". " + qText)]));

      if (qType === "select" && qOpts) {
        const pills = el("div", { className: "q-pills" });
        let chosen = "";
        for (const opt of qOpts) {
          const btn = el("button", { className: "q-pill" }, [txt(opt)]);
          btn.onclick = () => {
            if (readOnly) return;
            pills.querySelectorAll(".q-pill").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            chosen = opt;
          };
          pills.appendChild(btn);
        }
        card.appendChild(pills);
        getSelections.push(() => chosen);
      } else if (qType === "multiselect" && qOpts) {
        const grid = el("div", { className: "q-grid" });
        const sel = new Set<string>();
        for (const opt of qOpts) {
          const lbl = el("label", { className: "q-chk" });
          const box = el("div", { className: "q-chk-box" });
          box.innerHTML = "<span class='icon'>" + Check + "</span>";
          lbl.appendChild(box);
          lbl.appendChild(txt(opt));
          lbl.onclick = () => {
            if (readOnly) return;
            const on = box.classList.toggle("checked");
            if (on) sel.add(opt); else sel.delete(opt);
          };
          grid.appendChild(lbl);
        }
        card.appendChild(grid);
        getMultis.push(() => sel.size ? Array.from(sel).join(", ") : "");
      } else {
        getSelections.push(() => "");
        getMultis.push(() => "");
      }

      const customSection = el("div", { className: "q-section" });
      customSection.appendChild(el("div", { className: "q-sublabel" }, [txt("Custom answer")]));
      const customInp = el("textarea", {
        className: "q-input",
        placeholder: "Type your own answer...",
        rows: "2",
      }) as HTMLTextAreaElement;
      if (readOnly) customInp.disabled = true;
      customSection.appendChild(customInp);
      card.appendChild(customSection);
      customInps.push(customInp);

      if (readOnly) card.style.opacity = ".6";
      wrap.appendChild(card);
    });

    if (!readOnly) {
      const okBtn = el("button", { className: "q-submit" }, [txt("Submit Answers")]);
      okBtn.onclick = () => {
        const lines: string[] = [];
        questions.forEach((q, idx) => {
          const qText = (q.question as string) || (q.text as string) || "";
          const custom = (customInps[idx]?.value || "").trim();
          const sel = getSelections[idx] ? getSelections[idx]() : "";
          const multi = getMultis[idx] ? getMultis[idx]() : "";
          const ans = custom || sel || multi;
          if (ans) {
            if (qText) lines.push("Q: " + qText + "\nA: " + ans);
            else lines.push(ans);
          }
        });
        const allText = lines.length ? lines.join("\n\n") : "Submitted";
        this.answerQuestion(allText);
      };
      wrap.appendChild(okBtn);
    }

    return wrap;
  }

  private renderTaskCard(part: Record<string, unknown>): HTMLElement {
    const p = part as any;
    const st = (p.state || {}) as Record<string, unknown>;
    const inp = (st.input || {}) as Record<string, unknown>;
    const desc = (inp.description as string) || "";
    const agentType = (inp.subagent_type as string) || "";
    const status = (st.status as string) || "";
    const errMsg = (st.error as string) || "";
    const output = (st.output as string) || "";
    const isDone = status === "completed";
    const isError = status === "error" || status === "cancelled";
    const isWorking = !isDone && !isError;
    const title = (st.title as string) || desc || "Task";

    const card = el("div", { className: "task-card" });

    // header (chat-with-to-do.html design)
    const hdr = el("div", { className: "task-header" });
    const hdrLeft = el("div", { className: "task-header-left" });
    const iconContainer = el("div", { className: "task-icon-container" + (isWorking ? " working" : "") });
    iconContainer.innerHTML = isDone ? CheckCircle : isError ? XCircle : Circle;
    hdrLeft.appendChild(iconContainer);
    const titleSection = el("div", { className: "task-title-section" });
    const titleEl = el("span", { className: "task-title" }, [txt(title)]);
    titleSection.appendChild(titleEl);
    const subtitle = el("span", { className: "task-subtitle" });
    subtitle.textContent = isDone ? "Completed" : isError ? "Failed" : "Working...";
    titleSection.appendChild(subtitle);
    hdrLeft.appendChild(titleSection);
    hdr.appendChild(hdrLeft);
    const chevron = el("span", { className: "task-chevron" });
    chevron.innerHTML = ChevronDown;
    hdr.appendChild(chevron);
    card.appendChild(hdr);

    // collapsible body
    const body = el("div", { className: "task-body hidden" });

    // main task item
    const item = el("div", { className: "task-item " + (isWorking ? "working" : isDone ? "done" : "pending") });
    const itemIcon = el("div", { className: "task-item-icon" });
    if (isWorking) {
      itemIcon.className = "task-item-icon pulsing";
    } else if (isDone) {
      itemIcon.className = "task-item-icon checked";
      itemIcon.innerHTML = Check;
    } else {
      itemIcon.className = "task-item-icon unchecked";
    }
    item.appendChild(itemIcon);
    const label = el("span", { className: "task-item-label" + (isDone ? " done" : isWorking ? " active" : "") });
    label.textContent = title;
    item.appendChild(label);
    const ibadge = el("span", { className: "task-item-badge " + (isWorking ? "working" : isDone ? "done" : "pending") });
    ibadge.textContent = isWorking ? "Working" : isDone ? "Done" : "Pending";
    item.appendChild(ibadge);
    body.appendChild(item);

    // extra info items
    if (desc && desc !== title) {
      const infoItem = el("div", { className: "task-item pending" });
      const infoIcon = el("div", { className: "task-item-icon unchecked" });
      infoIcon.innerHTML = Info;
      infoItem.appendChild(infoIcon);
      const infoLabel = el("span", { className: "task-item-label" }, [txt(desc)]);
      infoItem.appendChild(infoLabel);
      body.appendChild(infoItem);
    }
    if (agentType) {
      const agentItem = el("div", { className: "task-item pending" });
      const agentIcon = el("div", { className: "task-item-icon unchecked" });
      agentIcon.innerHTML = Bot;
      agentItem.appendChild(agentIcon);
      const agentLabel = el("span", { className: "task-item-label" }, [txt("Agent: " + agentType)]);
      agentItem.appendChild(agentLabel);
      body.appendChild(agentItem);
    }
    if (output) {
      const outEl = el("div", { className: "task-output" }, [txt(
        output.length > 300 ? output.slice(0, 300) + "..." : output
      )]);
      body.appendChild(outEl);
    }
    if (errMsg) {
      body.appendChild(el("div", { className: "task-error" }, [txt(AlertTriangle + " " + errMsg)]));
    }
    card.appendChild(body);

    hdr.onclick = () => {
      body.classList.toggle("hidden");
      chevron.classList.toggle("open");
    };

    return card;
  }

  private send(): void {
    const raw = this.inputTextarea.value.trim();
    if (!raw || this.state.isRunning) return;
    this.inputTextarea.value = "";
    this.inputTextarea.style.height = "auto";
    const isSlash = raw.startsWith("/");

    if (raw === "/import") {
      vscode.postMessage({ type: "session-import" });
      return;
    }
    if (raw === "/export" && this.state.currentSessionId) {
      vscode.postMessage({ type: "session-export", sessionId: this.state.currentSessionId });
      return;
    }

    // collect file refs, build display text (with @refs) and prompt text (without @refs)
    const fileRefs: string[] = [];
    let displayText = raw;
    let promptText = raw;

    promptText = promptText.replace(/(^|\s)@([\w.\-\\\/:]+)/g, (_match, before, name) => {
      const normalized = name.replace(/\//g, "\\");
      const found = this.mentionPaths.get(name)
        || this.state.workspaceFiles.find(f => f.endsWith(normalized) || f.endsWith(name));
      if (found) {
        fileRefs.push(found);
        return before; // remove from prompt — content attached separately
      }
      fileRefs.push(name);
      return _match;
    });
    for (const f of this.state.attachedFiles) {
      if (!fileRefs.includes(f)) fileRefs.push(f);
    }

    promptText = promptText.trim();

    if (!promptText && !fileRefs.length) return;

    if (this.state.currentSessionId) this.sessionErrors.delete(this.state.currentSessionId);
    this.state.messages.push({ role: "user", content: displayText });
    this.stick = true;
    this.renderMessages();
    this.state.isRunning = true;
    this.updateRunningState();
    this.setStatus("busy", isSlash ? "Running command..." : "Waiting for response...");
    this.streamingMsgEl = null;
    this.toggleHistory(false);
    this.sendBtn.disabled = true;
    vscode.postMessage({
      type: "send-message",
      text: promptText,
      sessionId: this.state.currentSessionId || undefined,
      model: this.state.selectedModel || undefined,
      agent: this.state.selectedAgent || undefined,
      variant: this.state.selectedVariant || undefined,
      files: fileRefs.length ? fileRefs : undefined,
    });
    this.showThinking();
  }

  private newSession(): void {
    this.sessionTokens = null;
    this.sessionCost = null;
    this.sessionLoadError = "";
    this.state.currentSessionId = null;
    this.state.isRunning = false;
    this.toggleHistory(false);
    this.state.messages = [];
    this.state.attachedFiles = [];
    this.renderFileChips();
    this.renderMessages();
    this.renderSessionList();
    this.inputTextarea.focus();
    this.updateRunningState();
    this.setStatus("ready", "Ready");
    this.updateSessionStatus();
    this.updateHeader();
    this.updateTokenDisplay();
  }

  private updateSessionStatus(): void {
    this.updateHeader();
  }

  private switchSession(id: string): void {
    this.sessionTokens = null;
    this.sessionCost = null;
    this.sessionLoadError = "";
    this.state.currentSessionId = id;
    this.toggleHistory(false);
    this.state.messages = [];
    this.state.sessionLoading = true;
    this.pendingSmoothScroll = true;
    this.stick = true;
    this.setStatus("busy", "Loading...");
    this.updateSessionStatus();
    this.renderMessages();
    this.updateHeader();
    vscode.postMessage({ type: "load-messages", sessionId: id });
  }

  private refreshSession(): void {
    const id = this.state.currentSessionId;
    if (!id) return;
    this.sessionTokens = null;
    this.sessionCost = null;
    this.sessionLoadError = "";
    this.setStatus("busy", "Refreshing...");
    this.stick = true;
    this.state.messages = [];
    this.state.sessionLoading = true;
    this.renderMessages();
    vscode.postMessage({ type: "load-messages", sessionId: id });
  }

  private deleteSession(id: string): void {
    vscode.postMessage({ type: "delete-session", sessionId: id });
    this.state.sessions = this.state.sessions.filter(s => s.id !== id);
    if (this.state.currentSessionId === id) this.newSession();
    else this.renderSessionList();
  }

  private updateRunningState(): void {
    const running = this.state.isRunning;
    this.sendBtn.style.display = running ? "none" : "";
    this.abortBtn.style.display = running ? "" : "none";
    this.inputTextarea.disabled = running;
    this.inputTextarea.placeholder = running ? "Working\u2026 press Stop to interrupt" : "Ask anything \u00B7 / for commands, @ for files";
    if (!running) this.sendBtn.disabled = !this.inputTextarea.value.trim();
  }

  private handleMessage(msg: Record<string, unknown>): void {
    console.log(`[webview] handleMessage: type="${msg.type}"`, msg);
    try {
      switch (msg.type) {
        case "state":
          console.log(`[webview] state: isInstalled=${msg.isInstalled}, version=${msg.opencodeVersion}`);
          this.state.isInstalled = msg.isInstalled as boolean;
          this.state.opencodeVersion = (msg.opencodeVersion as string) || "";
          this.state.extensionVersion = (msg.extensionVersion as string) || "";
          if (msg.defaultModel) this.state.selectedModel = msg.defaultModel as string;
          if (msg.defaultAgent) this.state.selectedAgent = msg.defaultAgent as string;
          this.render();
          break;
        case "state-info":
          this.state.sessionCount = (msg.sessionCount as number) || 0;
          break;
        case "sessions":
          this.state.sessions = msg.sessions as Session[];
          this.state.sessionCount = this.state.sessions.length;
          console.log(`[webview] sessions: got ${this.state.sessions.length} sessions`);
          this.renderSessionList();
          this.updateSessionStatus();
          if (!this.state.messages.length && !this.state.currentSessionId) this.renderMessages();
          break;
        case "models":
          this.state.models = msg.models as string[];
          if (msg.meta && typeof msg.meta === "object") this.state.modelMeta = msg.meta as Record<string, ModelMeta>;
          if (this.state.models.length && (!this.state.selectedModel || !this.state.models.includes(this.state.selectedModel))) {
            this.state.selectedModel = this.state.models[0];
          }
          this.state.selectedVariant = keepVariant(this.state.selectedVariant, this.state.modelMeta[this.state.selectedModel]?.variants);
          console.log(`[webview] models: got ${this.state.models.length} models, selected=${this.state.selectedModel}`);
          this.modelsLoading = false;
          this.renderModels();
          if (this.chatArea?.querySelector(".welcome")) this.renderMessages();
          this.updateTokenDisplay();
          if (this.popKind === "model") {
            const q = (this.popEl.querySelector("input") as HTMLInputElement | null)?.value || "";
            this.renderPop(q);
          }
          break;
        case "agents":
          this.state.agents = msg.agents as string[];
          if (msg.meta && typeof msg.meta === "object") this.state.agentMeta = msg.meta as Record<string, AgentMeta>;
          if (this.state.selectedAgent && this.state.agents.length && !this.state.agents.includes(this.state.selectedAgent)) this.state.selectedAgent = "";
          if (!this.state.selectedAgent && this.state.agents.includes("plan")) this.state.selectedAgent = "plan";
          console.log(`[webview] agents: got ${this.state.agents.length} agents`);
          this.renderAgents();
          if (this.chatArea?.querySelector(".welcome")) this.renderMessages();
          break;
        case "session-loaded":
          this.state.currentSessionId = msg.sessionId as string;
          this.state.sessionLoading = false;
          this.updateHeader();
          {
            const sessionData = msg.session as Record<string, unknown> | undefined;
            if (sessionData) {
              this.sessionTokens = (sessionData.tokens as Msg["tokens"]) || null;
              this.sessionCost = (sessionData.cost as number) ?? null;
            } else {
              this.sessionTokens = null;
              this.sessionCost = null;
            }
            this.sessionLoadError = (msg.error as string) || "";
          }
          const raw = (msg.messages as Record<string, unknown>[]) || [];
          this.state.messages = raw.map((m) => {
            const info = (m as any).info || {};
            let parts = (m.parts || info.parts) as unknown[] | undefined;
            if (parts) {
              const extracted: string[] = [];
              const cleanedParts = parts.map((p: any) => {
                if ((p.type === "text" || p.type === "content") && typeof p.text === "string") {
                  const cleaned = p.text.replace(/\u003cthink\u003e([\s\S]*?)\u003c\/think\u003e/g, (_m: string, c: string) => {
                    extracted.push(c);
                    return "";
                  });
                  return { ...p, text: cleaned.trim() };
                }
                return p;
              });
              if (extracted.length) {
                const combined = extracted.join("\n\n").trim();
                if (combined) {
                  const existing = cleanedParts.find((p: any) => p.type === "reasoning");
                  if (existing) {
                    existing.text = (existing.text ? existing.text + "\n\n" : "") + combined;
                  } else {
                    cleanedParts.push({ type: "reasoning", text: combined });
                  }
                }
              }
              // Drop empty reasoning blocks (tool-only steps) so the UI
              // doesn't render blank "Reasoned for ..." cards.
              parts = cleanedParts.filter((p: any) => p.type !== "reasoning" || String(p.text || "").trim().length > 0);
            }
            let content = (m.content as string) || info.content || "";
            if (!content && parts) {
              content = parts
                .filter((p: any) => p.type === "text" || p.type === "content" || (p.type === "reasoning" && String(p.text || "").trim()))
                .map((p: any) => p.text || p.content || "")
                .filter((t: string) => String(t || "").trim().length > 0)
                .join("\n");
            }
            content = content.replace(/\u003cthink\u003e([\s\S]*?)\u003c\/think\u003e/g, "").trim();
            const role = (m.role as string) || info.role || "assistant";
            const model = info.modelID || (info.model && info.model.modelID) || "";
            const time = info.time && info.time.created ? Number(info.time.created) : undefined;
            const id = (m.id as string) || (info.id as string) || "";
            const finish = (m.finish as string) || info.finish || "";
            const mode = (m.mode as string) || info.mode || "";
            const parentID = (m.parentID as string) || info.parentID || "";
            const path = info.path as { cwd: string; root: string } | undefined;
            const tokens = info.tokens as Msg["tokens"] || (m.tokens as Msg["tokens"]);
            const cost = (info.cost as number) || (m.cost as number) || 0;
            const error = info.error as Record<string, unknown> | undefined;
            const timeCompleted = info.time?.completed ? Number(info.time.completed) : undefined;
            const agent = (m.agent as string) || info.agent || "";
            const summary = info.summary as Msg["summary"] | undefined;
            return { role, content, parts, model, time, id, finish, mode, parentID, path, tokens, cost, error, timeCompleted, agent, summary };
          });
          {
            const sendError = this.sessionErrors.get(this.state.currentSessionId || "");
            const last = this.state.messages[this.state.messages.length - 1];
            if (sendError && last && last.role === "user") {
              this.state.messages.push({ role: "assistant", content: "", error: { message: sendError }, model: this.state.selectedModel, mode: this.state.selectedAgent });
            }
          }
          {
            // Continue the chat with the agent and model it last used.
            const lastAi = [...this.state.messages].reverse().find((m) => m.role === "assistant" && (m.mode || m.model));
            if (lastAi) {
              if (lastAi.mode && this.state.agents.includes(lastAi.mode) && lastAi.mode !== this.state.selectedAgent) {
                this.state.selectedAgent = lastAi.mode;
                this.renderAgents();
              }
              const full = lastAi.model ? this.state.models.find((m) => m.endsWith("/" + lastAi.model)) : undefined;
              if (full && full !== this.state.selectedModel) {
                this.state.selectedModel = full;
                this.state.selectedVariant = keepVariant(this.state.selectedVariant, this.state.modelMeta[full]?.variants);
                this.renderModels();
              }
            }
          }
          console.log(`[webview] session-loaded: id=${this.state.currentSessionId}, messages=${this.state.messages.length}`);
          this.renderMessages();
          this.renderSessionList();
          this.setStatus("ready", "Ready");
          this.updateTokenDisplay();
          this.updateSessionStatus();
          break;
        case "new-session-ready":
          console.log("[webview] new-session-ready");
          this.newSession();
          break;
        case "response-start":
          console.log("[webview] response-start");
          this.sessionTokens = null;
          this.sessionCost = null;
          this.state.isRunning = true;
          this.updateRunningState();
          this.setStatus("busy", "Generating...");
          if (!this.streamingMsgEl) this.showThinking();
          this.streamingContent = "";
          this.streamingReasoning = "";
          this.streamingThinkOpen = false;
          this.streamingParts = [];
          this.streamingSaved = false;
          break;
        case "response-chunk":
          console.log("[webview] response-chunk", msg.event);
          this.handleResponseChunk(msg.event as Record<string, unknown>);
          break;
        case "response-error":
          console.log(`[webview] response-error: ${msg.message}`);
          this.finalizeStreaming();
          if (this.state.currentSessionId) this.sessionErrors.set(this.state.currentSessionId, String(msg.message || ""));
          if (!this.streamingSaved) {
            this.state.messages.push({
              role: "assistant",
              content: this.streamingContent,
              parts: this.streamingParts.length ? [...this.streamingParts] : undefined,
              error: { message: String(msg.message || "The request failed") },
              model: this.state.selectedModel,
              mode: this.state.selectedAgent,
            });
            this.renderMessages();
            // mark saved so the following response-end does not also push a fallback msg
            this.streamingSaved = true;
          }
          this.updateTokenDisplay();
          this.state.isRunning = false;
          this.updateRunningState();
          this.setStatus("error", "Error");
          break;
        case "response-end":
          console.log(`[webview] response-end streamingContentLen=${this.streamingContent.length} saved=${this.streamingSaved} parts=${this.streamingParts.length}`);
          this.finalizeStreaming();
          if (!this.streamingSaved) {
            const parts = [...this.streamingParts];
            if (this.streamingReasoning.trim()) {
              parts.push({ type: "reasoning", text: this.streamingReasoning });
            }
            if (this.streamingContent || parts.length) {
              this.state.messages.push({
                role: "assistant",
                content: this.streamingContent,
                parts: parts.length ? parts : undefined,
              });
            } else {
              this.state.messages.push({
                role: "assistant",
                content: "_(no response)_",
              });
            }
            this.renderMessages();
          }
          this.state.isRunning = false;
          this.streamingContent = "";
          this.streamingReasoning = "";
          this.streamingParts = [];
          this.streamingSaved = false;
          this.updateTokenDisplay();
          this.updateRunningState();
          this.setStatus("ready", "Ready");
          break;
        case "session-id":
          console.log(`[webview] session-id: ${msg.sessionId}`);
          this.state.currentSessionId = msg.sessionId as string;
          this.updateHeader();
          break;
        case "aborted":
          console.log("[webview] aborted");
          this.finalizeStreaming();
          if ((this.streamingContent || this.streamingParts.length) && !this.streamingSaved) {
            this.state.messages.push({
              role: "assistant",
              content: this.streamingContent,
              parts: this.streamingParts.length ? [...this.streamingParts] : undefined,
            });
          }
          this.state.isRunning = false;
          this.streamingContent = "";
          this.streamingReasoning = "";
          this.streamingParts = [];
          this.streamingSaved = false;
          this.renderMessages();
          this.updateTokenDisplay();
          this.updateRunningState();
          this.setStatus("ready", "Aborted");
          break;
        case "cli-result": {
          console.log(`[webview] cli-result: "${(msg.result as string || "").slice(0, 80)}..."`);
          const txt = (msg.result as string) || "Done";
          const wrapped = /[┌│└┐┘]/.test(txt) ? "```\n" + txt + "\n```" : txt;
          this.state.messages.push({ role: "assistant", content: wrapped });
          this.renderMessages();
          this.updateTokenDisplay();
          this.setStatus("ready", "Ready");
          break;
        }
        case "active-file": {
          const fp = (msg.path as string) || "";
          if (Array.isArray(msg.roots)) this.workspaceRoots = msg.roots as string[];
          if (fp !== this.activeFile) {
            this.activeFile = fp;
            this.renderFileChips();
            // The welcome cards name the open file.
            if (this.chatArea?.querySelector(".welcome")) this.renderMessages();
          }
          break;
        }
        case "files": {
          if (Array.isArray(msg.roots)) this.workspaceRoots = msg.roots as string[];
          const incoming = (msg.files as string[]) || [];
          const incomingQuery = ((msg.query as string) || "").toLowerCase();
          this.atResultsByQuery.set(incomingQuery, incoming);
          // only swap visible workspaceFiles when the response matches the current query
          if (incomingQuery === this.atLastQuery) {
            this.state.workspaceFiles = incoming;
          } else if (!incomingQuery) {
            // baseline (empty query) fetch always populates state for prefix-style matching
            this.state.workspaceFiles = incoming;
          }
          if (!this.atMenuEl.classList.contains("hidden")) {
            const val = this.inputTextarea.value;
            const cursor = this.inputTextarea.selectionStart;
            const before = val.slice(0, cursor);
            const atIdx = before.lastIndexOf("@");
            if (atIdx >= 0) {
              const after = before.slice(atIdx + 1);
              if (/\s/.test(after)) {
                this.hideAtMenu();
              } else {
                this.renderAtMenu(after.toLowerCase());
              }
            }
          }
          break;
        }
        case "file-picked": {
          const abs = msg.path as string;
          if (abs) {
            const fp = this.relPath(abs);
            this.mentionPaths.set(fp, abs);
            const cursor = this.inputTextarea.selectionStart;
            const before = this.inputTextarea.value.slice(0, cursor);
            const after = this.inputTextarea.value.slice(cursor);
            this.inputTextarea.value = before + "@" + fp + " " + after;
            const pos = cursor + fp.length + 2;
            this.inputTextarea.selectionStart = this.inputTextarea.selectionEnd = pos;
            this.inputTextarea.focus();
            this.inputTextarea.dispatchEvent(new Event("input"));
          }
          break;
        }
        case "set-input": {
          const inputText = (msg.text as string) || "";
          this.inputTextarea.value = inputText;
          this.inputTextarea.style.height = "";
          this.inputTextarea.style.height = Math.min(this.inputTextarea.scrollHeight, 140) + "px";
          this.inputTextarea.focus();
          this.inputTextarea.selectionStart = this.inputTextarea.selectionEnd = inputText.length;
          break;
        }
        case "session-created":
          console.log(`[webview] session-created: id=${(msg.session as any)?.id}`);
          this.state.sessions.unshift(msg.session as Session);
          this.renderSessionList();
          this.switchSession((msg.session as any)?.id);
          break;
        case "session-summarized":
          console.log(`[webview] session-summarized: id=${msg.sessionId}`);
          break;
        case "session-export-data": {
          const sid = (msg.sessionId as string) || "";
          const json = (msg.json as string) || "";
          const shortId = sid ? sid.slice(0, 8) : "";
          this.showJsonViewerModal(shortId ? "Exported session · " + shortId : "Exported session", json, sid ? "session-" + sid.slice(0, 12) + ".json" : "session.json");
          break;
        }
        case "session-import-data": {
          const json = (msg.json as string) || "{}";
          this.showJsonViewerModal("Imported session", json, "imported-session.json", "import");
          break;
        }
        case "session-import-error": {
          this.setStatus("error", "Import failed: " + (msg.message || "unknown error"));
          break;
        }
        case "session-diff":
          console.log(`[webview] session-diff: ${(msg.diff as any[])?.length} files`);
          if (this.pendingDiffResolve) {
            const rawDiff = (msg.diff as FileDiff[]) || [];
            const filteredDiff = rawDiff.filter((d) => !isHiddenArtifactPath(d.file));
            this.pendingDiffResolve(filteredDiff);
            this.pendingDiffResolve = null;
          }
          break;
        case "providers":
          console.log(`[webview] providers: ${(msg.providers as any[])?.length} providers`);
          if (this.pendingProviderResolve) {
            this.pendingProviderResolve(msg.providers as Array<{ id: string; name: string; key?: string; modelCount: number }>);
            this.pendingProviderResolve = null;
          } else {
            console.log("[webview] providers ignored: no pending resolve");
            vscode.postMessage({ type: "log", message: "providers ignored: no pending resolve" });
          }
          break;
        case "error":
          console.error(`[webview] error from extension: ${msg.message}`);
          break;
        default:
          console.log(`[webview] unknown message type: ${msg.type}`);
      }
    } catch (e) {
      console.error(`[webview] handleMessage ERROR: ${e}`);
    }
  }

  private handleResponseChunk(event: Record<string, unknown>): void {
    const type = (event.type as string) || "";
    const part = event.part as Record<string, unknown> | undefined;
    const content = (event.content as string) || (event.text as string) || (part?.text as string) || (part?.content as string) || "";
    const name = (event.name as string) || "";
    console.log(`[webview] handleResponseChunk: type="${type}" contentLen=${content.length} name="${name}"`);

    try {
      if (type === "content.text.delta" || type === "text" || type === "content") {
        if (content) this.appendStreaming(content);
      } else if (type === "reasoning") {
        const r = (event.text as string) || content || (part?.text as string) || "";
        if (r) this.appendStreamingReasoning(r);
      } else if (type === "message" || type === "message.complete") {
        const info = (event.info as Record<string, unknown>) || {};
        const role = (event.role as string) || (info.role as string) || "assistant";
        const parts = (event.parts as unknown[]) || (info.parts as unknown[]) || [];
        let text = (event.content as string) || (event.text as string) || (info.content as string) || "";
        if (!text && parts.length) {
          const textParts = (parts as any[]).filter((p: any) => p.type === "text" || (p.type === "reasoning" && String(p.text || "").trim()));
          text = textParts.map((p: any) => p.text || "").join("\n");
        }
        const model = (event.modelID as string) || (info.modelID as string) || (info.model && (info.model as any).modelID) || "";
        const time = (event.time && (event.time as any).created ? Number((event.time as any).created) : undefined) || (info.time && (info.time as any).created ? Number((info.time as any).created) : undefined);
        const finish = (event.finish as string) || (info.finish as string) || "";
        const mode = (event.mode as string) || (info.mode as string) || "";
        const tokens = (info.tokens as Msg["tokens"]) || (event.tokens as Msg["tokens"]);
        const cost = (info.cost as number) || (event.cost as number) || 0;
        const id = (event.id as string) || (info.id as string) || "";
        // If message has a question tool part, ensure pendingQuestion is set so user can interact
        if (!this.state.pendingQuestion) {
          const qPart = (parts || []).find((p: any) =>
            (p.type === "tool" || p.type === "tool_use" || p.type === "tool-call") && p.tool === "question"
          );
          if (qPart) {
            const inp = ((qPart as any).state?.input || (qPart as any).input || {}) as Record<string, unknown>;
            const qArr = inp.questions as Array<Record<string, unknown>> | undefined;
            this.state.pendingQuestion = {
              questions: (qArr && qArr.length) ? qArr : [inp],
              messageID: id,
              partID: (qPart as any).id || "",
            };
          }
        }
        if (text || (parts && (parts as any[]).length > 0)) {
          this.streamingSaved = true;
          // Defensive: strip any <think>…</think> that leaked into text parts and merge into reasoning
          let finalParts = parts as Record<string, unknown>[];
          if (finalParts && finalParts.length) {
            const extracted: string[] = [];
            finalParts = finalParts.map((p: any) => {
              if ((p.type === "text" || p.type === "content") && typeof p.text === "string") {
                const cleaned = p.text.replace(/\u003cthink\u003e([\s\S]*?)\u003c\/think\u003e/g, (_m: string, c: string) => {
                  extracted.push(c);
                  return "";
                });
                return { ...p, text: cleaned.trim() };
              }
              return p;
            });
            if (extracted.length) {
              const combined = extracted.join("\n\n").trim();
              if (combined) {
                const existing = finalParts.find((p: any) => p.type === "reasoning");
                if (existing) {
                  existing.text = (existing.text ? existing.text + "\n\n" : "") + combined;
                } else {
                  finalParts = [...finalParts, { type: "reasoning", text: combined }];
                }
              }
            }
            // also strip think from `text` content field if present
            text = text.replace(/\u003cthink\u003e([\s\S]*?)\u003c\/think\u003e/g, "").trim();
            // Drop empty reasoning blocks (tool-only steps) so the UI
            // doesn't render blank "Reasoned for ..." cards.
            finalParts = finalParts.filter((p: any) => p.type !== "reasoning" || String(p.text || "").trim().length > 0);
          }
          // Preserve streamed reasoning if the final parts don't include it
          if (this.streamingReasoning.trim() && (!finalParts || !finalParts.some((p: any) => p.type === "reasoning" && String((p as any).text || "").trim()))) {
            finalParts = [...(finalParts || []), { type: "reasoning", text: this.streamingReasoning }];
          }
          const newMsg: Msg = { role, content: text, parts: finalParts, model, time, finish, mode, tokens, cost, id };
          const existingIdx = id ? this.state.messages.findIndex(m => m.id === id) : -1;
          if (existingIdx >= 0) {
            this.state.messages[existingIdx] = newMsg;
            this.finalizeStreaming();
            this.renderMessages();
          } else {
            this.state.messages.push(newMsg);
            this.finalizeStreaming();
            this.appendMessageDOM(newMsg);
            this.scrollToBottom(false);
          }
          this.updateTokenDisplay();
        } else if (text) {
          this.appendStreaming(text);
        }
      } else if (type === "tool_use_start" || type === "tool_use.start" || type === "tool-start") {
        const partId = (event.id as string) || "";
        if (name === "question" || name === "ask") {
          const raw = (event.input as Record<string, unknown>) || {};
          const qArr = raw.questions as Array<Record<string, unknown>> | undefined;
          const qs = (qArr && qArr.length) ? qArr : [raw];
          this.state.pendingQuestion = {
            questions: qs,
            messageID: event.messageID as string,
            partID: partId,
          };
          const partsEl = this.ensureStreamingParts();
          partsEl.appendChild(this.renderQuestionCard(qs, false));
        } else if (name === "task") {
          const inp = (event.input as Record<string, unknown>) || {};
          const desc = (inp.description as string) || "";
          this.appendStreamingTask(desc || "Task started...", "working");
          // save for final rendering
          this.streamingParts.push({
            type: "tool_use", tool: "task", name: "task",
            id: partId,
            state: { status: "running", input: inp, title: desc },
            input: inp,
            arguments: inp,
          });
        } else {
          this.appendStreamingToolStart(name, event.input, partId);
          this.streamingParts.push({
            type: "tool_use", tool: name, name,
            id: partId,
            state: { status: "running", input: event.input },
            input: event.input,
            arguments: event.input,
          });
        }
      } else if (type === "tool_result" || type === "tool-result") {
        const output = (event.content as string) || (event.output as string) || "";
        const partId = (event.id as string) || "";
        const isError = !!(event.error || (event as any).isError);
        const metadata = (event.metadata as Record<string, unknown> | undefined) || ((event as any).part as any)?.metadata;
        if (name === "task") this.appendStreamingTask("", "done");
        else this.appendStreamingToolResult(partId, output, isError, name, metadata);
        // update last matching tool part with result
        for (let i = this.streamingParts.length - 1; i >= 0; i--) {
          const p = this.streamingParts[i];
          if (p.type === "tool_use" && (!partId || p.id === partId)) {
            p.state = { ...(p.state as Record<string, unknown>), status: isError ? "error" : "completed", output, content: output, ...(metadata ? { metadata } : {}) };
            break;
          }
        }
      } else if (type === "step-start" || type === "step-finish" || type === "snapshot" || type === "patch" || type === "file" || type === "agent" || type === "retry" || type === "compaction") {
        // render live and keep for final (dedupe by part.id when present)
        if (part) {
          const pid = (part as any).id as string | undefined;
          const dup = pid && this.streamingParts.some((p) => (p as any).id === pid && (p as any).type === type);
          this.appendStreamingPart(part, type);
          if (!dup) this.streamingParts.push({ ...part, type });
        }
      } else if (type === "sessionID") {
        // session ID is already forwarded via the "session-id" message; ignore.
      } else if (type === "stderr") {
        if (content) this.appendStreaming("\n[stderr: " + content + "]\n");
      } else if (type === "error") {
        const errMsg = (event.message as string) || content || "Unknown error";
        console.error(`[webview] error in response: ${errMsg}`);
        this.state.messages.push({ role: "assistant", content: "Error: " + errMsg });
        this.finalizeStreaming(); this.renderMessages();
      } else {
        console.log(`[webview] unhandled event type: "${type}"`);
      }
    } catch (e) {
      console.error(`[webview] handleResponseChunk error: ${e}`);
    }
  }

  private renderModels(): void {
    if (!this.modelPill) return;
    const m = this.state.selectedModel;
    const name = m ? (m.includes("/") ? m.slice(m.indexOf("/") + 1) : m) : "Choose model";
    this.modelPill.innerHTML = `<span class="trunc">${esc(name)}</span>` + ChevronDown;
    this.modelPill.title = m ? "Model: " + m : "Choose a model";
    const variants = this.state.modelMeta[m]?.variants || [];
    const v = this.state.selectedVariant;
    this.variantPill.disabled = !variants.length;
    this.variantPill.classList.toggle("icon", !v);
    this.variantPill.innerHTML = Gauge + (v ? `<span>${esc(cap(v))}</span>` : "");
    const label = variants.length ? "Effort: " + (v ? cap(v) : "Default") : "This model has no effort levels";
    this.variantPill.title = label;
    this.variantPill.setAttribute("aria-label", label);
    if (this.popKind === "effort" && !variants.length) this.closePop();
  }

  private renderAgents(): void {
    if (!this.agentChip) return;
    const ags = this.sortedAgents();
    if (!this.state.selectedAgent) this.state.selectedAgent = ags.includes("plan") ? "plan" : ags[0] || "";
    const a = this.state.selectedAgent;
    this.agentChip.innerHTML = `<span class="dot" style="background:${this.agentColor(a)}"></span><span>${esc(cap(a) || "Agent")}</span>` + ChevronDown;
    this.agentChip.setAttribute("aria-label", "Agent: " + (a || "none"));
  }

  private renderFileChips(): void {
    if (!this.fileChipsEl) return;
    this.fileChipsEl.innerHTML = "";
    const chips: { path: string; attached: boolean }[] = [];
    for (const f of this.state.attachedFiles) {
      if (!chips.some(c => c.path === f)) chips.push({ path: f, attached: true });
    }
    if (this.activeFile && !chips.some(c => c.path === this.activeFile)) {
      chips.push({ path: this.activeFile, attached: false });
    }
    if (!chips.length) { this.fileChipsEl.classList.add("hidden"); return; }
    this.fileChipsEl.classList.remove("hidden");
    for (const c of chips) {
      const name = c.path.split(/[\\/]/).pop() || c.path;
      const chip = el("button", { className: "fchip" + (c.attached ? "" : " suggest"), type: "button" });
      chip.innerHTML = c.attached
        ? `<span class="fchip-ic">${File}</span><span class="trunc">${esc(name)}</span><span class="fchip-x">${X}</span>`
        : `<span class="fchip-ic">${Plus}</span><span class="trunc">${esc(name)}</span><span class="muted">current file</span>`;
      chip.title = c.attached ? c.path + " \u2014 click to remove" : c.path + " \u2014 click to attach";
      chip.setAttribute("aria-label", c.attached ? "Remove " + name : "Attach current file " + name);
      chip.onclick = () => this.toggleFileAttachment(c.path);
      this.fileChipsEl.appendChild(chip);
    }
  }

  private toggleFileAttachment(path: string): void {
    const idx = this.state.attachedFiles.indexOf(path);
    if (idx >= 0) {
      this.state.attachedFiles.splice(idx, 1);
    } else {
      this.state.attachedFiles.push(path);
    }
    this.renderFileChips();
  }

  private toggleSearch(show?: boolean): void {
    const open = show ?? this.searchBarEl.classList.contains("hidden");
    this.searchBarEl.classList.toggle("hidden", !open);
    if (open) {
      this.searchInput.value = "";
      this.searchInput.focus();
      this.doSearch("");
    } else {
      this.searchInput.value = "";
      this.doSearch("");
      this.searchBarEl.classList.add("hidden");
    }
  }

  private doSearch(query: string, scroll = true): void {
    this.searchMatches = [];
    this.searchActiveIdx = -1;
    this.clearSearchMarks();
    const msgs = this.chatArea.querySelectorAll<HTMLElement>(".msg");
    if (!query) {
      msgs.forEach(m => { m.classList.remove("search-match", "search-active"); });
      this.searchNavEl.textContent = "0/0";
      return;
    }
    const q = query.toLowerCase();
    msgs.forEach(m => {
      const text = (m.textContent || "").toLowerCase();
      if (text.includes(q)) {
        m.classList.add("search-match");
        m.classList.remove("search-active");
        this.markQueryIn(m, query);
        this.searchMatches.push(m);
      } else {
        m.classList.remove("search-match", "search-active");
      }
    });
    if (this.searchMatches.length) {
      this.searchActiveIdx = 0;
      this.searchMatches[0].classList.add("search-active");
      this.updateActiveSearchHit(scroll);
    }
    this.searchNavEl.textContent = this.searchMatches.length
      ? (this.searchActiveIdx + 1) + "/" + this.searchMatches.length
      : "0/0";
  }

  /** Wrap every occurrence of the query in <mark> so found text is highlighted. */
  private markQueryIn(root: HTMLElement, query: string): void {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const n = walker.currentNode as Text;
      if ((n.parentElement)?.closest("mark.search-hit")) continue;
      nodes.push(n);
    }
    for (const node of nodes) {
      const text = node.textContent || "";
      const hits = findQueryHits(text, query);
      if (!hits.length) continue;
      // Split back-to-front so earlier offsets stay valid.
      let head: Text = node;
      const qlen = query.length;
      for (let h = hits.length - 1; h >= 0; h--) {
        const at = hits[h];
        head.splitText(at + qlen);
        const hit = head.splitText(at);
        const mark = document.createElement("mark");
        mark.className = "search-hit";
        mark.textContent = hit.textContent;
        hit.parentNode!.replaceChild(mark, hit);
      }
    }
  }

  private clearSearchMarks(): void {
    this.chatArea.querySelectorAll("mark.search-hit").forEach((mk) => {
      const parent = mk.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mk.textContent || ""), mk);
      parent.normalize();
    });
  }

  /** Move the strong highlight to marks inside the active message and scroll to them. */
  private updateActiveSearchHit(scroll = true): void {
    this.chatArea.querySelectorAll("mark.search-hit-active").forEach((mk) => mk.classList.remove("search-hit-active"));
    const active = this.searchMatches[this.searchActiveIdx];
    if (!active) return;
    active.querySelectorAll("mark.search-hit").forEach((mk) => mk.classList.add("search-hit-active"));
    if (scroll) {
      const first = active.querySelector("mark.search-hit-active");
      (first || active).scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  private searchNext(): void {
    if (!this.searchMatches.length) return;
    this.searchMatches[this.searchActiveIdx]?.classList.remove("search-active");
    this.searchActiveIdx = (this.searchActiveIdx + 1) % this.searchMatches.length;
    this.searchMatches[this.searchActiveIdx].classList.add("search-active");
    this.updateActiveSearchHit();
    this.searchNavEl.textContent = (this.searchActiveIdx + 1) + "/" + this.searchMatches.length;
  }

  private searchPrev(): void {
    if (!this.searchMatches.length) return;
    this.searchMatches[this.searchActiveIdx]?.classList.remove("search-active");
    this.searchActiveIdx = (this.searchActiveIdx - 1 + this.searchMatches.length) % this.searchMatches.length;
    this.searchMatches[this.searchActiveIdx].classList.add("search-active");
    this.updateActiveSearchHit();
    this.searchNavEl.textContent = (this.searchActiveIdx + 1) + "/" + this.searchMatches.length;
  }

  private listen(): void {
    window.addEventListener("message", (event) => {
      console.log("[webview] raw message event received", event.data);
      this.handleMessage(event.data as Record<string, unknown>);
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        this.toggleSearch();
      }
    });
    document.addEventListener("click", (e) => {
      const t = e.target as Node;
      if (this.popKind && this.popEl && !this.popEl.contains(t)) this.closePop();
      if (this.menuEl && !this.menuEl.classList.contains("hidden") && !this.menuEl.contains(t) && !this.menuBtn.contains(t)) this.toggleMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (this.menuEl && !this.menuEl.classList.contains("hidden")) { this.toggleMenu(false); this.menuBtn.focus(); }
      if (this.popKind) { this.closePop(); this.inputTextarea?.focus(); }
    });
    document.addEventListener("click", (e) => {
      if (!this.inputTextarea || !this.atMenuEl || !this.slashMenuEl) return;
      if (!this.inputTextarea.contains(e.target as Node) && !this.atMenuEl.contains(e.target as Node) && !this.slashMenuEl.contains(e.target as Node)) {
        this.hideAtMenu();
        this.hideSlashMenu();
      }
    });
    console.log("[webview] listener attached");
  }
}

new App();
