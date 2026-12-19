import { createOpencodeClient } from "@opencode-ai/sdk";
import { execFile, execFileSync, exec } from "child_process";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import spawn_ from "cross-spawn";
import { JsonLogger } from "./JsonLogger";
import { V2Api, convertAssistant, convertMessages, resolvePendingInteractions, sessionToV1, toolOutputText } from "./OpenCodeV2";
import { filterReasoningParts, messageSig, shouldEmitReasoningEnded, modelMetaFrom, agentMetaFrom, type ModelMeta, type AgentMeta } from "./ReasoningUtils";
const spawn: (cmd: string, args: string[], opts?: any) => any = spawn_ as any;

interface Session {
  id: string;
  title: string;
  slug?: string;
  projectID: string;
  directory: string;
  parentID?: string;
  time: { created: number; updated: number };
  share?: { url: string };
}

interface TextPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "text";
  text: string;
}

interface ReasoningPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "reasoning";
  text: string;
}

interface ToolPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "tool";
  callID: string;
  tool: string;
  state:
    | { status: "pending"; input: Record<string, unknown>; raw: string }
    | { status: "running"; input: Record<string, unknown>; title?: string; time: { start: number } }
    | { status: "completed"; input: Record<string, unknown>; output: string; title: string; time: { start: number; end: number } }
    | { status: "error"; input: Record<string, unknown>; error: string; time: { start: number; end: number } };
}

interface StepFinishPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "step-finish";
  reason: string;
  cost: number;
  tokens: { input: number; output: number; reasoning: number; cache: { read: number; write: number } };
}

type Part = TextPart | ReasoningPart | ToolPart | StepFinishPart | { type: string; [key: string]: unknown };

interface AssistantMessage {
  id: string;
  sessionID: string;
  role: "assistant";
  time: { created: number; completed?: number };
  parentID: string;
  modelID: string;
  providerID: string;
  mode: string;
  cost: number;
  tokens: { input: number; output: number; reasoning: number; cache: { read: number; write: number } };
}

interface FileDiff {
  file: string;
  before: string;
  after: string;
  additions: number;
  deletions: number;
}

export interface SessionInfo {
  id: string;
  title: string;
  slug?: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

export interface CliEvent {
  type: string;
  content?: string;
  name?: string;
  input?: unknown;
  output?: string;
  data?: unknown;
  [key: string]: unknown;
}

function sessionToInfo(s: Session): SessionInfo {
  return {
    id: s.id,
    title: s.title,
    slug: s.slug,
    created_at: new Date(s.time.created).toISOString(),
    updated_at: new Date(s.time.updated).toISOString(),
  };
}

/** A fresh server lists no models or agents for about a second; retry for up to ~6 s. */
const MODEL_LIST_ATTEMPTS = 12;
const MODEL_LIST_RETRY_MS = 500;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class OpenCodeCli {
  private client: import("@opencode-ai/sdk/client").OpencodeClient | null = null;
  private serverInstance: { url: string; close(): void } | null = null;
  private serverUrl: string = "";
  private static outputChannel: import("vscode").OutputChannel | null = null;
  private sseAbortFlag = false;
  private sseIterator: AsyncIterator<unknown> | null = null;
  private binaryPath = "opencode";
  private serverPort = 4096;
  private serverHostname = "127.0.0.1";
  private serverTimeout = 15000;
  private pureMode = false;
  private serverProc: { pid: number; kill(): void } | null = null;
  private serverPassword = "";
  private cwd = "";
  private modelsCache: { data: string[]; ts: number } | null = null;
  private agentsCache: { data: string[]; ts: number } | null = null;
  /** Per-model effort levels and context size, filled by listModels(). */
  private modelMeta: Record<string, ModelMeta> = {};
  /** Description and colour of each agent listAgents() returned. */
  private agentMeta: Record<string, AgentMeta> = {};
  private readonly CACHE_TTL = 60000;
  private startingPromise: Promise<boolean> | null = null;
  // Server API generation: 1 = legacy REST (SDK), 2 = opencode v2 `/api/*`.
  private apiVersion: 1 | 2 = 1;
  private v2: V2Api | null = null;
  private v2PromptAbort: AbortController | null = null;

  static setOutputChannel(ch: import("vscode").OutputChannel): void {
    OpenCodeCli.outputChannel = ch;
  }

  setBinaryPath(p: string): void {
    this.binaryPath = p || "opencode";
  }

  setServerPort(p: number): void {
    this.serverPort = p > 0 ? p : 4096;
  }

  setServerHostname(h: string): void {
    this.serverHostname = h || "127.0.0.1";
  }

  setServerTimeout(t: number): void {
    this.serverTimeout = t > 0 ? t : 15000;
  }

  setPureMode(enabled: boolean): void {
    this.pureMode = enabled;
  }

  setCwd(dir: string): void {
    this.cwd = dir;
  }

  private log(msg: string): void {
    if (OpenCodeCli.outputChannel) {
      OpenCodeCli.outputChannel.appendLine(`[OpenCodeCli] ${msg}`);
    }
  }

  private async resolveBinary(): Promise<string | null> {
    this.log(`resolveBinary: PATH=${process.env.PATH || "(empty)"}`);
    this.log(`resolveBinary: binaryPath=${this.binaryPath}`);
    const candidates: string[] = [this.binaryPath];

    if (this.binaryPath === "opencode") {
      const npmDir = path.join(os.homedir(), "AppData", "Roaming", "npm");
      const localNpmDir = path.join(os.homedir(), "AppData", "Local", "npm");
      const isWin = os.platform() === "win32";
      if (isWin) {
        candidates.push(
          path.join(npmDir, "opencode.cmd"),
          path.join(npmDir, "opencode.exe"),
          path.join(npmDir, "opencode.bat"),
          path.join(localNpmDir, "opencode.cmd"),
          path.join(localNpmDir, "opencode.exe"),
          path.join(localNpmDir, "opencode.bat"),
        );
      }
      candidates.push(
        "opencode.exe",
        "opencode.cmd",
        "opencode",
        path.join(npmDir, "opencode"),
        path.join(localNpmDir, "opencode"),
      );
    }

    for (const bin of candidates) {
      try {
        await new Promise<void>((resolve, reject) => {
          execFile(bin, ["--v"], { timeout: 3000 }, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
        this.binaryPath = bin;
        return bin;
      } catch {
        // try next
      }
    }

    // fallback: use shell to resolve PATH (cmd /c on Windows, sh -c on Unix)
    try {
      const isWin = os.platform() === "win32";
      const shell = isWin ? process.env.COMSPEC || "cmd.exe" : "/bin/sh";
      const flag = isWin ? "/c" : "-c";
      const output = await new Promise<string>((resolve, reject) => {
        execFile(shell, [flag, isWin ? "where opencode" : "which opencode"], { timeout: 5000 }, (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout.trim().split("\n")[0].trim());
        });
      });
      if (output && !output.includes("Could not find") && !output.includes("not found")) {
        const resolved = this.ensureExecutableExtension(output.trim());
        this.log(`resolveBinary: shell found binary at ${resolved}`);
        this.binaryPath = resolved;
        return resolved;
      }
    } catch {
      this.log("resolveBinary: shell lookup failed");
    }

    return null;
  }

  async start(): Promise<boolean> {
    if (this.startingPromise) {
      this.log("start: concurrent call detected, waiting for existing start...");
      return this.startingPromise;
    }
    this.startingPromise = this.startImpl();
    try {
      return await this.startingPromise;
    } finally {
      this.startingPromise = null;
    }
  }

  private async startImpl(): Promise<boolean> {
    const hostname = this.serverHostname;
    const port = this.serverPort;
    const timeout = this.serverTimeout;

    // strategy 1: spawn serve manually via cross-spawn
    this.serverPassword = Math.random().toString(36).slice(2, 10);
    const serverPassword = this.serverPassword;
    const binary = this.binaryPath !== "opencode" ? this.binaryPath : await this.resolveBinary();
    if (binary) {
      // v1 and v2 CLIs accept different serve flags; try the detected
      // generation first and fall back to the other one.
      const major = await this.detectBinaryMajor(binary);
      const generations: Array<1 | 2> = major === 1 ? [1, 2] : [2, 1];
      for (const gen of generations) {
        try {
          const serverUrl = await this.spawnServer(binary, hostname, timeout, serverPassword, gen);
          const basicAuth = `Basic ${Buffer.from(`opencode:${serverPassword}`).toString("base64")}`;
          await this.connect(serverUrl, basicAuth);
          this.log(`start: manual spawn OK at ${serverUrl} (api v${this.apiVersion})`);
          return true;
        } catch (e) {
          this.log(`start: manual spawn (v${gen} flags) FAILED: ${e}`);
          this.killServerProc();
        }
      }
    }

    // strategy 3: connect to an already-running server
    try {
      const url = `http://${hostname}:${port}`;
      this.log(`start: trying existing server at ${url}`);
      const pwd = this.serverPassword;
      const authHeader = pwd ? `Basic ${Buffer.from(`opencode:${pwd}`).toString("base64")}` : "";
      if (await this.probeServer(url, authHeader)) {
        await this.connect(url, authHeader);
        this.log(`start: connected to existing server (api v${this.apiVersion})`);
        return true;
      }
      this.log("start: no existing server found");
    } catch {
      this.log("start: no existing server found");
    }

    this.log("start: all strategies FAILED");
    return false;
  }

  private async detectBinaryMajor(binary: string): Promise<number> {
    try {
      const out = await new Promise<string>((resolve, reject) => {
        const child = spawn(this.ensureExecutableExtension(binary), ["--version"], {});
        let stdout = "";
        const timer = setTimeout(() => { child.kill(); reject(new Error("timeout")); }, 5000);
        child.stdout?.on("data", (d: Buffer) => { stdout += d.toString(); });
        child.on("error", (e: Error) => { clearTimeout(timer); reject(e); });
        child.on("close", () => { clearTimeout(timer); resolve(stdout.trim()); });
      });
      const m = out.match(/(\d+)\.\d+/);
      const major = m ? Number(m[1]) : 0;
      this.log(`detectBinaryMajor: "${out}" -> ${major || "unknown"}`);
      return major;
    } catch (e) {
      this.log(`detectBinaryMajor failed: ${e}`);
      return 0;
    }
  }

  private killServerProc(): void {
    if (!this.serverProc) return;
    const pid = this.serverProc.pid;
    if (os.platform() === "win32") {
      try { execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)]); } catch { /* ignore */ }
    } else {
      try { process.kill(-pid, "SIGTERM"); } catch { /* ignore */ }
      try { this.serverProc.kill(); } catch { /* ignore */ }
    }
    this.serverProc = null;
  }

  private spawnServer(binary: string, hostname: string, timeout: number, serverPassword: string, gen: 1 | 2): Promise<string> {
    // v2: lowercase log levels, server logs only with --standalone, no --pure.
    const args = gen === 2
      ? ["serve", `--hostname=${hostname}`, `--port=0`, `--log-level=debug`]
      : ["serve", `--hostname=${hostname}`, `--port=0`, `--print-logs`, `--log-level=DEBUG`];
    if (this.pureMode) {
      if (gen === 1) args.push("--pure");
      else this.log("start: --pure is not supported by opencode v2, ignoring");
    }
    this.log(`start: trying manual spawn with ${binary} ${args.join(" ")}`);
    const proc = spawn(binary, args, {
      stdio: "pipe",
      cwd: this.cwd || process.cwd(),
      env: { ...process.env, OPENCODE_SERVER_PASSWORD: serverPassword },
    });
    this.serverProc = { pid: proc.pid as number, kill: () => proc.kill() };
    proc.on("exit", () => { this.serverProc = null; });
    let stdoutBuf = "";
    let stderrBuf = "";
    return new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => {
        reject(new Error(`Timeout waiting for server after ${timeout}ms`));
      }, timeout);
      const onStdout = (chunk: any) => {
        stdoutBuf += chunk.toString();
        // v1 prints "opencode server listening on <url>", v2 "server listening on <url>"
        const m = stdoutBuf.match(/server listening on (https?:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(t);
          this.serverInstance = { url: m[1], close: () => { proc.kill(); (proc as any).stdio?.forEach((st: any) => st?.destroy?.()); } };
          resolve(m[1]);
        }
      };
      const onStderr = (chunk: any) => { stderrBuf += chunk.toString(); };
      proc.stdout?.on("data", onStdout);
      proc.stderr?.on("data", onStderr);
      proc.on("exit", (code: any) => {
        clearTimeout(t);
        this.log(`spawn stderr: ${stderrBuf.slice(0, 500)}`);
        reject(new Error(`exit ${code}`));
      });
      proc.on("error", (err: any) => { clearTimeout(t); reject(err); });
    });
  }

  // v2 exposes GET /api/info (JSON); v1 has no such route.
  private async isV2Server(url: string, authHeader: string, signal?: AbortSignal): Promise<boolean> {
    try {
      const res = await fetch(`${url}/api/info`, { headers: authHeader ? { Authorization: authHeader } : {}, signal });
      if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return false;
      const data = await res.json() as { version?: string };
      return typeof data?.version === "string";
    } catch {
      return false;
    }
  }

  // Reachability check for either API generation. Both serve their web UI
  // (HTML 200) for unknown routes like /health, so only JSON counts:
  // v2 -> /api/info, v1 -> /global/health.
  private async probeServer(url: string, authHeader: string, signal?: AbortSignal): Promise<boolean> {
    if (await this.isV2Server(url, authHeader, signal)) return true;
    try {
      const res = await fetch(`${url}/global/health`, { headers: authHeader ? { Authorization: authHeader } : {}, signal });
      if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return false;
      const data = await res.json() as { healthy?: boolean };
      return data?.healthy !== false;
    } catch {
      return false;
    }
  }

  private async connect(url: string, authHeader: string): Promise<void> {
    this.serverUrl = url;
    if (await this.isV2Server(url, authHeader)) {
      this.apiVersion = 2;
      this.v2 = new V2Api(url, authHeader, this.cwd);
      this.client = null;
    } else {
      this.apiVersion = 1;
      this.v2 = null;
      const opts: Record<string, unknown> = authHeader ? { baseUrl: url, headers: { Authorization: authHeader } } : { baseUrl: url };
      this.client = createOpencodeClient(opts) as import("@opencode-ai/sdk/client").OpencodeClient;
    }
    JsonLogger.log("meta", { event: "connect", url, apiVersion: this.apiVersion });
  }

  getApiVersion(): 1 | 2 {
    return this.apiVersion;
  }

  stop(): void {
    this.log("stop: closing server");
    this.serverInstance = null;
    this.client = null;
    this.v2 = null;
    this.serverUrl = "";
    this.serverPassword = "";

    // tree-kill the server process (kills children like MCP, LSP too)
    if (this.serverProc) {
      const pid = this.serverProc.pid;
      if (os.platform() === "win32") {
        try { execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)]); } catch { /* ignore */ }
      } else {
        try { process.kill(-pid, "SIGTERM"); } catch { /* ignore */ }
      }
      this.serverProc = null;
    }
  }

  async checkInstall(): Promise<boolean> {
    const resolved = await this.resolveBinary();
    return resolved !== null;
  }

  /**
   * Verify the opencode server is reachable. If health check fails or no
   * client exists, tear down stale state and re-run start() to spawn a new
   * server. Returns true when a working client is available.
   */
  async ensureServerHealthy(): Promise<boolean> {
    const probe = async (): Promise<boolean> => {
      if ((!this.client && !this.v2) || !this.serverUrl) return false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      try {
        // include auth in probe so 401 doesn't kill a healthy server
        const pwd = this.serverPassword;
        const auth = pwd ? `Basic ${Buffer.from(`opencode:${pwd}`).toString("base64")}` : "";
        return await this.probeServer(this.serverUrl, auth, controller.signal);
      } finally {
        clearTimeout(timer);
      }
    };
    if (await probe()) return true;
    this.log("ensureServerHealthy: server unreachable, attempting restart");
    JsonLogger.log("meta", { event: "ensureServerHealthy-restart" });
    // tear down stale references without killing (process may already be dead)
    this.client = null;
    this.v2 = null;
    this.serverUrl = "";
    this.serverInstance = null;
    if (this.serverProc) {
      const pid = this.serverProc.pid;
      if (os.platform() === "win32") {
        try { execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)]); } catch {}
      } else {
        try { process.kill(-pid, "SIGTERM"); } catch {}
      }
      this.serverProc = null;
    }
    try {
      const started = await this.start();
      const reachable = started && (await probe());
      JsonLogger.log("meta", { event: "ensureServerHealthy-restart-done", started, reachable });
      return reachable;
    } catch (e) {
      JsonLogger.log("error", { source: "ensureServerHealthy", error: String(e) });
      return false;
    }
  }

  async getVersion(): Promise<string> {
    // 1. Try binary --v via shell (mirrors what user runs in terminal)
    const shell = os.platform() === "win32" ? process.env.COMSPEC || "cmd.exe" : "/bin/sh";
    const shellFlag = os.platform() === "win32" ? "/c" : "-c";
    try {
      const version = await new Promise<string>((resolve, reject) => {
        exec(`"${this.binaryPath}" --v`, { shell, timeout: 5000 }, (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout.trim().replace(/^opencode[\/\s]+/i, "").replace(/^v/i, ""));
        });
      });
      this.log(`getVersion: from shell = "${version}"`);
      if (version) return version;
    } catch {
      this.log("getVersion: shell exec failed, trying execFile");
    }

    // 2. Try resolved binary via execFile (fallback)
    const binPath = this.binaryPath !== "opencode" ? this.binaryPath : await this.resolveBinary().catch(() => null);
    if (binPath) {
      try {
        const version = await new Promise<string>((resolve, reject) => {
          execFile(binPath, ["--v"], { timeout: 5000 }, (err, stdout) => {
            if (err) reject(err);
            else resolve(stdout.trim().replace(/^opencode[\/\s]+/i, "").replace(/^v/i, ""));
          });
        });
        this.log(`getVersion: from execFile ${binPath} = "${version}"`);
        if (version) return version;
      } catch {
        this.log("getVersion: execFile --v failed");
      }
    }

    // 3. Fallback: try server health endpoints
    if (this.v2) {
      try {
        const info = await this.v2.request<{ version?: string }>("GET", "/api/info");
        if (info?.version) return info.version.replace(/^v/i, "");
      } catch {
        this.log("getVersion: v2 /api/info failed");
      }
    }
    if (this.serverUrl) {
      try {
        const res = await fetch(`${this.serverUrl}/global/health`);
        if (res.ok) {
          const data = await res.json() as { version?: string };
          if (data.version) return data.version.replace(/^opencode[\/\s]+/i, "").replace(/^v/i, "");
        }
      } catch {
        this.log("getVersion: server health fetch failed");
      }
      try {
        const res = await fetch(`${this.serverUrl}/health`);
        if (res.ok) {
          const data = await res.json() as { version?: string };
          if (data.version) return data.version.replace(/^opencode[\/\s]+/i, "").replace(/^v/i, "");
        }
      } catch {
        this.log("getVersion: fallback health fetch failed");
      }
    }

    this.log("getVersion: all methods failed, returning empty");
    return "";
  }

  getInstallUrl(): string {
    return "https://opencode.ai/install";
  }

  getServerUrl(): string {
    return this.serverUrl;
  }

  getServerPassword(): string {
    return this.serverPassword;
  }

  async listSessions(maxCount = 50): Promise<SessionInfo[]> {
    if (this.v2) {
      const sessions = await this.v2.listSessions();
      return sessions.map((x) => sessionToInfo(sessionToV1(x) as unknown as Session));
    }
    const result = await this.client!.session.list();
    const sessions: Session[] = result.data ?? [];
    return sessions.map(sessionToInfo);
  }

  async deleteSession(id: string): Promise<void> {
    if (this.v2) { await this.v2.request("DELETE", `/api/session/${id}`); return; }
    await this.client!.session.delete({ path: { id } });
  }

  async renameSession(id: string, title: string): Promise<void> {
    if (this.v2) { await this.v2.request("PATCH", `/api/session/${id}`, { title }); return; }
    await this.client!.session.update({ path: { id }, body: { title } });
  }

  async shareSession(id: string): Promise<string> {
    if (this.v2) throw new Error("Session sharing is not available in opencode v2");
    const result = await this.client!.session.share({ path: { id } });
    const session: Session = result.data!;
    const url = session.share?.url;
    if (!url) throw new Error("Share URL not returned");
    return url;
  }

  async forkSession(id: string, messageID?: string): Promise<SessionInfo> {
    if (this.v2) {
      const res = await this.v2.request<{ data: any }>("POST", `/api/session/${id}/fork`, messageID ? { before: messageID } : {});
      return sessionToInfo(sessionToV1(res.data) as unknown as Session);
    }
    const result = await this.client!.session.fork({
      path: { id },
      ...(messageID ? { body: { messageID } } : {}),
    });
    const session: Session = result.data!;
    return sessionToInfo(session);
  }

  async createSession(title?: string): Promise<SessionInfo> {
    if (this.v2) {
      const created = await this.v2.createSession();
      const t = (title || "Imported session").slice(0, 80);
      await this.v2.request("PATCH", `/api/session/${created.id}`, { title: t }).catch(() => {});
      return sessionToInfo(sessionToV1({ ...created, title: t }) as unknown as Session);
    }
    if (!this.client) throw new Error("OpenCode client not initialized");
    const result = await this.client.session.create({
      body: { title: (title || "Imported session").slice(0, 80) },
    });
    return sessionToInfo(result.data!);
  }

  async summarizeSession(id: string, providerID: string, modelID: string): Promise<boolean> {
    if (this.v2) {
      // v2 compacts with the session's own model
      await this.v2.request("POST", `/api/session/${id}/compact`, {});
      return true;
    }
    const result = await this.client!.session.summarize({
      path: { id },
      body: { providerID, modelID },
    });
    return result.data === true;
  }

  async getSessionDiff(id: string): Promise<FileDiff[]> {
    if (this.v2) {
      const res = await this.v2.request<{ data: any[] }>("GET", `/api/session/${id}/diff`);
      return (res.data ?? []).map((d) => ({ ...d, before: "", after: "" }));
    }
    const result = await this.client!.session.diff({ path: { id } });
    return result.data ?? [];
  }

  async exportSession(id: string): Promise<Record<string, unknown>> {
    if (this.v2) {
      const [session, messages] = await Promise.all([this.v2.getSession(id), this.v2.listMessages(id)]);
      return { ...sessionToV1(session), messages: convertMessages(messages, id) };
    }
    const [sessionResult, msgsResult] = await Promise.all([
      this.client!.session.get({ path: { id } }),
      this.client!.session.messages({ path: { id } }),
    ]);
    const session: Session = sessionResult.data!;
    const messages = msgsResult.data ?? [];
    return { ...session, messages };
  }

  // Extract text content from session.message() API response.
  // The SDK returns { info: Message, parts: Part[] } — content is inside parts, not top-level.
  private extractMessageData(msgData: Record<string, unknown>): { content: string; parts: unknown[] } {
    const parts = (msgData.parts as unknown[]) || [];
    let content = (msgData.content as string) || (msgData.text as string) || "";
    if (!content && parts.length) {
      const textParts = parts.filter((p: any) => p.type === "text");
      content = textParts.map((p: any) => p.text || "").join("\n");
    }
    return { content, parts };
  }

  // --- Auto-fetch: SSE subscription to /global/event ---
  // Emits session.created/updated/deleted from any opencode client (CLI/TUI/webview).
  // `signal` cancels the loop. Reconnect with backoff is the caller's job.
  async subscribeGlobalEvents(
    onEvent: (e: { type: "session.created" | "session.updated" | "session.deleted"; info: SessionInfo }) => void,
    signal: AbortSignal
  ): Promise<void> {
    if (!this.client && !this.v2) {
      this.log("subscribeGlobalEvents: client is null, attempting reconnect...");
      try { await this.ensureServerHealthy(); } catch {}
      if (!this.client && !this.v2) { this.log("subscribeGlobalEvents: reconnect failed, returning"); return; }
    }
    if (this.v2) {
      const v2 = this.v2;
      for await (const ev of v2.events(signal)) {
        const sid = ev.data?.sessionID as string | undefined;
        if (!sid) continue;
        let type: "session.created" | "session.updated" | "session.deleted";
        if (ev.type === "session.created") type = "session.created";
        else if (ev.type === "session.deleted") type = "session.deleted";
        else if (ev.type === "session.renamed" || /^session\.execution\.(succeeded|failed|interrupted)$/.test(ev.type)) type = "session.updated";
        else continue;
        const now = Date.now();
        onEvent({ type, info: { id: sid, title: (ev.data.title as string) || "", created_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString() } });
      }
      return;
    }
    const events = await this.client!.global.event();
    const iterator = events.stream[Symbol.asyncIterator]();
    try {
      while (!signal.aborted) {
        let next: IteratorResult<unknown, unknown>;
        try {
          next = await iterator.next();
        } catch (e) {
          this.log(`subscribeGlobalEvents: stream error: ${e}`);
          throw e;
        }
        if (next.done) break;
        const ev = next.value as { directory?: string; payload?: { type?: string; properties?: { info?: Session } } };
        const type = ev?.payload?.type;
        if (type !== "session.created" && type !== "session.updated" && type !== "session.deleted") continue;
        const info = ev?.payload?.properties?.info;
        if (!info?.id) continue;
        onEvent({ type, info: sessionToInfo(info) });
      }
    } finally {
      try { await (iterator as { return?: (v?: unknown) => Promise<unknown> }).return?.(undefined); } catch {}
    }
  }

  // --- Auto-fetch: polling fallback ---
  // Calls listSessions() every `intervalMs`; invokes `onUpdate` only when
  // the id-set differs from the previous fetch. signal cancels the loop.
  async pollSessions(
    intervalMs: number,
    onUpdate: (sessions: SessionInfo[]) => void,
    signal: AbortSignal
  ): Promise<void> {
    if (intervalMs <= 0) return;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    let prevIds = "";
    let reconnectAttempts = 0;
    while (!signal.aborted) {
      if (!this.client && !this.v2) {
        if (reconnectAttempts === 0) this.log("pollSessions: client is null, attempting reconnect...");
        try { await this.ensureServerHealthy(); } catch {}
        reconnectAttempts++;
      }
      try {
        const sessions = await this.listSessions();
        reconnectAttempts = 0;
        const ids = sessions.map((s) => s.id + ":" + s.updated_at).join("|");
        if (ids !== prevIds) {
          prevIds = ids;
          onUpdate(sessions);
        }
      } catch (e) {
        this.log(`pollSessions: listSessions error: ${e}`);
      }
      await sleep(intervalMs);
    }
  }

  /** Effort levels and context size per "provider/model" id, from the last listModels(). */
  getModelMeta(): Record<string, ModelMeta> {
    return this.modelMeta;
  }

  /** Description and colour per agent name, from the last listAgents(). */
  getAgentMeta(): Record<string, AgentMeta> {
    return this.agentMeta;
  }

  /**
   * Models from the server, cached for CACHE_TTL. A server that has just
   * started answers with an empty list for about a second while it loads its
   * providers, so an empty answer is retried and never cached.
   */
  async listModels(forceRefresh = false): Promise<string[]> {
    if (!forceRefresh && this.modelsCache && Date.now() - this.modelsCache.ts < this.CACHE_TTL) {
      return this.modelsCache.data;
    }
    let models: string[] = [];
    for (let attempt = 0; attempt < MODEL_LIST_ATTEMPTS; attempt++) {
      if (attempt) await wait(MODEL_LIST_RETRY_MS);
      models = await this.fetchModels();
      if (models.length) break;
      this.log(`listModels: empty list (attempt ${attempt + 1}/${MODEL_LIST_ATTEMPTS})`);
    }
    if (models.length) this.modelsCache = { data: models, ts: Date.now() };
    return models;
  }

  private async fetchModels(): Promise<string[]> {
    try {
      if (!this.client && !this.v2) { this.log("listModels: client is null, attempting reconnect..."); try { await this.ensureServerHealthy(); } catch {} if (!this.client && !this.v2) return []; }
      if (this.v2) {
        const res = await this.v2.request<{ data: any[] }>("GET", "/api/model");
        const enabled = (res.data ?? []).filter((m) => m.enabled !== false && m.status !== "deprecated");
        const models = enabled.map((m) => `${m.providerID}/${m.id}`);
        this.modelMeta = {};
        for (const m of enabled) this.modelMeta[`${m.providerID}/${m.id}`] = modelMetaFrom(m);
        this.log(`listModels: v2 returning ${models.length} models`);
        return models;
      }
      const result: any = await this.client!.config.providers();
      const data: any = result.data;
      const error: any = result.error;
      this.log(`listModels: serverUrl=${this.serverUrl}, status=${result.response?.status}, data=${typeof data}, error=${typeof error !== "undefined"}`);
      if (error) this.log(`listModels: error=${JSON.stringify(error).slice(0, 500)}`);
      if (!data) {
        // try direct fetch with auth to the actual server URL
        if (this.serverUrl) {
          try {
            const pwd = this.serverPassword;
            const auth = pwd ? `Basic ${Buffer.from(`opencode:${pwd}`).toString("base64")}` : "";
            const raw = await fetch(`${this.serverUrl}/config/providers`, auth ? { headers: { Authorization: auth } } : {});
            const text = await raw.text();
            this.log(`listModels: direct fetch status=${raw.status}, body=${text.slice(0, 800)}`);
          } catch (e2) {
            this.log(`listModels: direct fetch failed: ${e2}`);
          }
        }
        return [];
      }
      // data can be { providers: [...] } or direct array
      const providers: any[] = Array.isArray(data) ? data : (data.providers ?? []);
      this.log(`listModels: ${providers.length} providers`);
      const models: string[] = [];
      this.modelMeta = {};
      for (const provider of providers) {
        const m = provider.models;
        if (m && typeof m === "object") {
          for (const key of Object.keys(m)) {
            const model = m[key];
            if (model && model.id) {
              models.push(`${provider.id}/${model.id}`);
              this.modelMeta[`${provider.id}/${model.id}`] = modelMetaFrom(model);
            }
          }
        } else {
          this.log(`listModels: provider ${provider.id} has no models (type=${typeof m})`);
        }
      }
      this.log(`listModels: returning ${models.length} models`);
      return models;
    } catch (e) {
      this.log(`listModels error: ${e}`);
      return [];
    }
  }

  async getProviderInfo(): Promise<Array<{ id: string; name: string; key?: string; modelCount: number }>> {
    try {
      if (!this.client && !this.v2) { this.log("getProviderInfo: client is null, attempting reconnect..."); try { await this.ensureServerHealthy(); } catch {} if (!this.client && !this.v2) return []; }
      if (this.v2) {
        const [providers, models] = await Promise.all([
          this.v2.request<{ data: any[] }>("GET", "/api/provider"),
          this.v2.request<{ data: any[] }>("GET", "/api/model"),
        ]);
        return (providers.data ?? [])
          .filter((p) => p.activation !== "disabled")
          .map((p) => ({
            id: p.id,
            name: p.name,
            modelCount: (models.data ?? []).filter((m) => m.providerID === p.id && m.enabled !== false).length,
          }));
      }
      const result = await this.client!.config.providers();
      const data: any = result.data;
      const error: any = result.error;
      this.log(`getProviderInfo: serverUrl=${this.serverUrl}, status=${result.response?.status}, data=${typeof data}, error=${typeof error !== "undefined"}`);
      if (error) this.log(`getProviderInfo: error=${JSON.stringify(error).slice(0, 500)}`);
      if (!data) { this.log("getProviderInfo: data is null/undefined"); return []; }
      const providers: any[] = Array.isArray(data) ? data : (data.providers ?? []);
      this.log(`getProviderInfo: ${providers.length} providers raw`);
      const info = providers.map(p => ({
        id: p.id,
        name: p.name,
        key: p.key,
        modelCount: p.models ? Object.keys(p.models).length : 0,
      }));
      this.log(`getProviderInfo: returning ${info.length} providers`);
      return info;
    } catch (e) {
      this.log(`getProviderInfo error: ${e}`);
      return [];
    }
  }

  /** Agents the user can pick, cached like models and retried while empty. */
  async listAgents(forceRefresh = false): Promise<string[]> {
    if (!forceRefresh && this.agentsCache && Date.now() - this.agentsCache.ts < this.CACHE_TTL) {
      return this.agentsCache.data;
    }
    let names: string[] = [];
    for (let attempt = 0; attempt < MODEL_LIST_ATTEMPTS; attempt++) {
      if (attempt) await wait(MODEL_LIST_RETRY_MS);
      names = await this.fetchAgents();
      if (names.length) break;
      this.log(`listAgents: empty list (attempt ${attempt + 1}/${MODEL_LIST_ATTEMPTS})`);
    }
    if (names.length) this.agentsCache = { data: names, ts: Date.now() };
    return names;
  }

  private async fetchAgents(): Promise<string[]> {
    try {
      if (this.v2) {
        const res = await this.v2.request<{ data: any[] }>("GET", "/api/agent");
        const visible = (res.data ?? []).filter((a) => !a.hidden && a.mode !== "subagent");
        const names = visible.map((a) => a.id as string);
        this.agentMeta = {};
        for (const a of visible) this.agentMeta[a.id] = agentMetaFrom(a);
        return names;
      }
      if (!this.client) { this.log("listAgents: client is null"); return []; }
      const result = await this.client.app.agents();
      // Subagents and hidden agents (compaction, title, summary) are run by
      // the server itself, never picked by the user.
      const agents = ((result.data ?? []) as any[]).filter((a) => !a.hidden && a.mode !== "subagent");
      const names = agents.map((a: { name: string }) => a.name);
      this.agentMeta = {};
      for (const a of agents) this.agentMeta[a.name] = agentMetaFrom(a);
      return names;
    } catch (e) {
      this.log(`listAgents error: ${e}`);
      return [];
    }
  }

  async runPrompt(
    prompt: string,
    options: { sessionId?: string; model?: string; agent?: string; variant?: string; files?: string[] } = {},
    onEvent: (event: CliEvent) => void,
    onError: (error: Error) => void,
    onExit: (code: number | null) => void
  ): Promise<void> {
    this.sseAbortFlag = false;
    this.sseIterator = null;
    let knownMessageIds = new Set<string>();
    const emit = (ev: CliEvent) => {
      try { JsonLogger.log("cli-event", ev); } catch {}
      onEvent(ev);
    };

    JsonLogger.log("meta", {
      event: "runPrompt-start",
      promptPreview: prompt.slice(0, 200),
      promptLen: prompt.length,
      options: {
        sessionId: options.sessionId,
        model: options.model,
        agent: options.agent,
        variant: options.variant,
        fileCount: options.files?.length || 0,
      },
    });

    // Verify (and if necessary, restart) the opencode server before any API call
    const healthy = await this.ensureServerHealthy();
    if (!healthy) {
      const errMsg = "OpenCode server is not reachable. Please check that opencode is installed and try again.";
      this.log(`runPrompt: ${errMsg}`);
      JsonLogger.log("error", { source: "runPrompt", error: errMsg, recoverable: false });
      onError(new Error(errMsg));
      JsonLogger.log("meta", { event: "runPrompt-exit", code: 1 });
      onExit(1);
      return;
    }

    if (this.v2) {
      return this.runPromptV2(this.v2, prompt, options, emit, onError, onExit);
    }

    try {
      let sessionId = options.sessionId;

      if (!sessionId) {
        const createResult = await this.client!.session.create({
          body: { title: prompt.slice(0, 80) },
        });
        sessionId = createResult.data!.id;
        emit({ type: "sessionID", sessionID: sessionId });
      }

      let model: { providerID: string; modelID: string } | undefined;
      if (options.model && options.model.includes("/")) {
        const [providerID, modelID] = options.model.split("/", 2);
        model = { providerID, modelID };
      }

      const events = await this.client!.event.subscribe();
      const iterator = events.stream[Symbol.asyncIterator]();
      this.sseIterator = iterator;

      // build parts: text + file attachments
      const parts: any[] = [
        { type: "text" as const, text: prompt },
      ];
      if (options.files && options.files.length) {
        for (const fp of options.files) {
          try {
            const raw = await fs.promises.readFile(fp, "utf-8");
            const fname = fp.split(/[\\/]/).pop() || fp;
            parts.push({
              type: "text" as const,
              text: `\n\nFile: ${fname}\n\`\`\`\n${raw}\n\`\`\`\n`,
            });
            this.log(`runPrompt: attached file ${fp} (${raw.length} chars)`);
          } catch (e) {
            this.log(`runPrompt: failed to read file ${fp}: ${e}`);
          }
        }
      }

      // Start SSE connection BEFORE promptAsync to avoid losing events
      let pendingSseEvent = iterator.next();

      await this.client!.session.promptAsync({
        path: { id: sessionId },
        body: {
          parts,
          ...(model ? { model } : {}),
          ...(options.agent ? { agent: options.agent } : {}),
          // Effort level. The server accepts it here even though the v1 SDK
          // types predate the field.
          ...(options.variant ? { variant: options.variant } : {}),
        } as any,
      });

      let hasStarted = false;
      const knownToolPartIds = new Set<string>();
      const textPartsSeenDelta = new Set<string>();
      const pendingEmptyMsgIds = new Set<string>();
      const lastMessageSig = new Map<string, string>();

      while (!this.sseAbortFlag) {
        let result: IteratorResult<unknown>;
        try {
          result = await pendingSseEvent;
          pendingSseEvent = iterator.next();
        } catch {
          if (hasStarted) break;
          throw new Error("SSE stream error");
        }
        if (result.done) break;
        if (this.sseAbortFlag) break;

        const event = result.value as Record<string, unknown>;
        const props = (event.properties || {}) as Record<string, unknown>;

        JsonLogger.log("sse-event", { etype: event.type, properties: props });

        const eventSessionId: string | undefined =
          (props.part as Record<string, unknown>)?.sessionID as string ||
          (props.info as Record<string, unknown>)?.sessionID as string ||
          props.sessionID as string;

        const sessionMismatch = !!(eventSessionId && eventSessionId !== sessionId);
        if (sessionMismatch && !hasStarted) {
          JsonLogger.log("sse-skipped", { reason: "session-mismatch-prestart", etype: event.type, eventSessionId, sessionId });
          continue;
        }
        if (sessionMismatch) {
          JsonLogger.log("sse-foreign-session", { etype: event.type, eventSessionId, sessionId });
        }

        const etype = event.type as string;

        if (etype === "message.part.updated") {
          hasStarted = true;
          const part = props.part as Record<string, unknown> | undefined;
          const delta = props.delta as string | undefined;
          const ptype = part?.type as string;
          const partId = part?.id as string;

          if (ptype === "tool") {
            const state = part?.state as Record<string, unknown> | undefined;
            const toolName = part?.tool as string;
            const st = state?.status as string;
            if ((st === "running" || st === "pending") && partId && !knownToolPartIds.has(partId)) {
              knownToolPartIds.add(partId);
              emit({ type: "tool-start", name: toolName, input: state?.input || {}, id: partId });
            } else if (st === "completed") {
              emit({ type: "tool-result", name: toolName, output: state?.output as string, content: state?.output as string, id: part?.id as string });
            } else if (st === "error") {
              emit({ type: "tool-result", name: toolName, output: state?.error as string, content: state?.error as string, id: part?.id as string });
            } else {
              JsonLogger.log("sse-part-unhandled-tool-state", { partId, toolName, status: st, part });
            }
          } else if (ptype === "reasoning") {
            if (delta) {
              emit({ type: "reasoning", text: delta });
            }
            // text-only reasoning update without delta = full state snapshot; ignore (deltas already cover live render)
          } else if (ptype === "text") {
            // text part lifecycle:
            //   1. created with empty text + time.start  → scaffold (silent)
            //   2. delta arrives via this updated event  → stream
            //   3. final snapshot with text + time.end   → ignore (deltas already covered it)
            // We never need raw-part for text — it's covered by deltas.
            const text = (part as any)?.text as string | undefined;
            const time = (part as any)?.time as { start?: number; end?: number } | undefined;
            if (delta) {
              emit({ type: "text", content: delta });
            } else if (text && time?.end && partId) {
              // final text snapshot; track so we can emit if no deltas were seen
              if (!textPartsSeenDelta.has(partId)) {
                emit({ type: "text", content: text });
                textPartsSeenDelta.add(partId);
              }
            }
            // empty scaffold = no-op
          } else if (ptype === "step-start" || ptype === "step-finish" || ptype === "snapshot" || ptype === "patch" || ptype === "file" || ptype === "agent" || ptype === "retry" || ptype === "compaction") {
            emit({ type: ptype, part });
          } else if (delta) {
            // unknown ptype but has a delta payload — forward as text best-effort
            emit({ type: "text", content: delta });
          } else {
            JsonLogger.log("sse-part-unhandled", { ptype, part, props });
            emit({ type: "raw-part", ptype, part: part as any });
          }
        } else if (etype === "message.part.delta") {
          // dedicated streaming delta channel — the server emits these for text /
          // reasoning incrementally. Without handling them we drop the live stream.
          hasStarted = true;
          const field = props.field as string;
          const delta = props.delta as string;
          const partId = props.partID as string;
          if (delta) {
            if (field === "text") {
              if (partId) textPartsSeenDelta.add(partId);
              emit({ type: "text", content: delta });
            } else if (field === "reasoning") {
              emit({ type: "reasoning", text: delta });
            } else {
              JsonLogger.log("sse-part-unhandled", { source: "message.part.delta", field, props });
              emit({ type: "text", content: delta });
            }
          }
          } else if (etype === "message.updated") {
          hasStarted = true;
          const info = props.info as Record<string, unknown> | undefined;
          if (info?.role === "assistant") {
            const msgId = info?.id as string;
            if (!msgId) { continue; }
            let mcontent = "";
            let mparts: unknown[] = [];
            try {
              const msgResult = await this.client!.session.message({ path: { id: sessionId, messageID: msgId } });
              const msgData = msgResult.data as Record<string, unknown> | undefined;
              if (msgData) {
                const extracted = this.extractMessageData(msgData);
                mcontent = extracted.content;
                mparts = extracted.parts;
              }
            } catch (e) {
              this.log(`message.updated: fetch msg ${msgId} failed: ${e}`);
              JsonLogger.log("error", { source: "message.updated.fetch", msgId, error: String(e) });
            }
            const sig = messageSig(mcontent, mparts as any);
            const prevSig = lastMessageSig.get(msgId);
            if (mcontent || mparts.length) {
              if (prevSig !== sig) {
                lastMessageSig.set(msgId, sig);
                knownMessageIds.add(msgId);
                // Drop empty reasoning blocks (tool-only steps) so the UI
                // doesn't render blank "Reasoned for ..." cards.
                const filteredParts = filterReasoningParts(mparts as any);
                emit({ type: "message", info, role: "assistant", parts: filteredParts, content: mcontent, id: msgId });
              } else {
                JsonLogger.log("sse-skipped", { reason: "message-unchanged", msgId, sig });
              }
            } else if (!knownMessageIds.has(msgId)) {
              pendingEmptyMsgIds.add(msgId);
              this.log(`message.updated ${msgId}: deferred (empty content, ${mparts.length} parts)`);
            }
          } else {
            JsonLogger.log("sse-skipped", { reason: "non-assistant-message.updated", etype, info });
          }
          continue;
        } else if (etype === "session.status") {
          const status = props.status as Record<string, unknown> | undefined;
          JsonLogger.log("sse-session-status", { status, hasStarted });
          if (status?.type === "idle" && hasStarted) {
            break;
          }
        } else if (etype === "message.removed" || etype === "session.error") {
          const errMsg = (props.message as string) || ((props.error as any)?.data?.message as string) || "Session error";
          JsonLogger.log("error", { source: "session.error", error: errMsg, properties: props });
          onError(new Error(errMsg));
          break;
        } else if (
          etype === "server.heartbeat"
          || etype === "server.connected"
          || etype === "session.next.agent.switched"
          || etype === "session.updated"
          || etype === "session.diff"
          || etype === "installation.updated"
          || etype === "permission.updated"
          || etype === "permission.replied"
          || etype === "lsp.client.diagnostics"
          || etype === "ide.installed"
          || etype === "file.edited"
        ) {
          // benign signals — log but never forward to webview as raw-event (avoids UI noise)
          JsonLogger.log("sse-ignored", { etype, properties: props });
        } else {
          JsonLogger.log("sse-unhandled-event", { etype, properties: props });
          emit({ type: "raw-event", etype, properties: props as any });
        }
      }

      // Final fetch pass: refresh every assistant message we've seen so the
      // webview gets the latest content/parts (server may finalize text after idle).
      // Use exponential backoff to give the server time to populate the message.
      const finalMsgIds = new Set<string>([...knownMessageIds, ...pendingEmptyMsgIds]);
      if (finalMsgIds.size > 0) {
        this.log(`SSE loop done, refreshing ${finalMsgIds.size} assistant messages...`);
        for (const msgId of finalMsgIds) {
          for (let retry = 0; retry < 6; retry++) {
            try {
              if (retry > 0) await new Promise(r => setTimeout(r, 300 * (retry + 1)));
              const msgResult = await this.client!.session.message({ path: { id: sessionId, messageID: msgId } });
              const msgData = msgResult.data as Record<string, unknown> | undefined;
              if (msgData) {
                const { content, parts } = this.extractMessageData(msgData);
                const sig = messageSig(content, parts as any);
                if ((content || parts.length) && lastMessageSig.get(msgId) !== sig) {
                  lastMessageSig.set(msgId, sig);
                  const filteredParts = filterReasoningParts(parts as any);
                  emit({ type: "message", info: msgData, role: "assistant", parts: filteredParts, content, id: msgId });
                  this.log(`message ${msgId}: final fetch emitted (content=${content.length}, parts=${parts.length})`);
                  break;
                }
                if (content || parts.length) break;
              }
            } catch (e) {
              this.log(`message ${msgId}: final fetch retry ${retry + 1} failed: ${e}`);
              JsonLogger.log("error", { source: "final-fetch", msgId, retry, error: String(e) });
            }
          }
        }
      }

      JsonLogger.log("meta", { event: "runPrompt-exit", code: 0 });
      onExit(0);
    } catch (e) {
      this.log(`runPrompt error: ${e}`);
      JsonLogger.log("error", { source: "runPrompt", error: String(e), stack: (e as Error)?.stack });
      onError(e instanceof Error ? e : new Error(String(e)));
      JsonLogger.log("meta", { event: "runPrompt-exit", code: 1 });
      onExit(1);
    } finally {
      this.sseIterator = null;
      this.sseAbortFlag = false;
    }
  }

  async runCliCommand(args: string[]): Promise<string> {
    JsonLogger.log("meta", { event: "runCliCommand-start", args });
    const binary = this.binaryPath !== "opencode" ? this.binaryPath : await this.resolveBinary();
    if (!binary) {
      throw new Error("opencode binary not found. Set 'opencode-chat.cliPath' in settings or ensure 'opencode' is on PATH.");
    }
    const finalBinary = this.ensureExecutableExtension(binary);
    return new Promise((resolve, reject) => {
      const child = spawn_(finalBinary, args, { cwd: this.cwd || process.cwd() });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`opencode ${args.join(" ")} timed out after 30000ms`));
      }, 30000);
      child.stdout?.on("data", (d: Buffer) => { stdout += d.toString(); });
      child.stderr?.on("data", (d: Buffer) => { stderr += d.toString(); });
      child.on("error", (e: Error) => {
        clearTimeout(timer);
        JsonLogger.log("error", { source: "runCliCommand", args, error: e.message, stderr: stderr.slice(0, 2000) });
        reject(new Error(stderr.trim() || e.message));
      });
      child.on("close", (code: number | null) => {
        clearTimeout(timer);
        if (code !== 0) {
          JsonLogger.log("error", { source: "runCliCommand", args, code, stderr: stderr.slice(0, 2000) });
          reject(new Error(stderr.trim() || `opencode exited with code ${code}`));
        } else {
          JsonLogger.log("meta", { event: "runCliCommand-done", args, stdoutLen: stdout.length });
          resolve(stdout.trim());
        }
      });
    });
  }

  private ensureExecutableExtension(bin: string): string {
    if (os.platform() !== "win32") return bin;
    if (/\.(exe|cmd|bat)$/i.test(bin)) return bin;
    if (fs.existsSync(bin + ".cmd")) return bin + ".cmd";
    if (fs.existsSync(bin + ".exe")) return bin + ".exe";
    if (fs.existsSync(bin + ".bat")) return bin + ".bat";
    return bin;
  }

  async generateCommitMessage(diff: string): Promise<string> {
    const prompt = `Write a one-line conventional commit message for these changes (format: type(scope): description, e.g. "feat: add login"). Output ONLY the commit message, nothing else:\n${diff}`;

    const healthy = await this.ensureServerHealthy();
    if (!healthy) throw new Error("OpenCode server is not reachable");
    if (this.v2) return this.generateCommitMessageV2(this.v2, prompt);

    const createResult = await this.client!.session.create({
      body: { title: "commit" },
    });
    const sessionId = createResult.data!.id;

    try {
      await this.client!.session.promptAsync({
        path: { id: sessionId },
        body: {
          parts: [{ type: "text" as const, text: prompt }],
        },
      });

      // Poll for the assistant response
      let response = "";
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline && !response) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const msgsResult = await this.client!.session.messages({ path: { id: sessionId } });
          const msgs = (msgsResult.data ?? []) as Record<string, unknown>[];
          for (let i = msgs.length - 1; i >= 0; i--) {
            const info = msgs[i].info as Record<string, unknown> | undefined;
            const msgId = (info?.id ?? msgs[i].id) as string;
            const msgParts = (msgs[i].parts ?? []) as Record<string, unknown>[];
            if (!msgId) continue;
            // Parts may already contain the text directly
            const inlineText = msgParts
              .filter((p) => p.type === "text")
              .map((p) => p.text as string).join("").trim();
            if (inlineText) {
              const inlineRole = info?.role as string;
              if (inlineRole === "assistant") { response = inlineText; break; }
            }
            // Also try fetching full message detail
            try {
              const detail = await this.client!.session.message({ path: { id: sessionId, messageID: msgId } });
              const data = detail.data as Record<string, unknown> | undefined;
              if (!data) { this.log(`generateCommitMessage: detail[${i}] no data`); continue; }
              const parts = (data.parts ?? []) as Record<string, unknown>[];
              const textParts = parts.filter((p) => p.type === "text");
              const role = (data.role ?? info?.role) as string;
              const text = textParts.map((p) => p.text as string).join("").trim()
                || (data.content as string)?.trim()
                || (data.text as string)?.trim() || "";
              if (role === "assistant" && text) { response = text; break; }
            } catch (e) {
              this.log(`generateCommitMessage: detail[${i}] error: ${e}`);
            }
          }
        } catch (e) {
          this.log(`generateCommitMessage: poll error: ${e}`);
        }
      }

      // Strip thinking blocks then take first line
      if (response) {
        const cleaned = response.replace(/<(think|Thought|thinking)[\s\S]*?<\/(think|Thought|thinking)>/g, "").trim();
        response = cleaned || response.replace(/^<(think|Thought|thinking)[\s\S]*$/im, "").trim();
        response = response || "";
      }

      const result = (response || "").split("\n")[0].trim();
      this.log(`generateCommitMessage: returning "${result}"`);
      return result;
    } finally {
      try { await this.client!.session.delete({ path: { id: sessionId } }); } catch {}
    }
  }

  clearCaches(): void {
    this.modelsCache = null;
    this.agentsCache = null;
  }

  detach(): void {
    this.log("detach: releasing server without killing");
    JsonLogger.log("meta", { event: "detach" });
    this.serverInstance = null;
    this.client = null;
    this.v2 = null;
    this.serverUrl = "";
    this.serverProc = null;
  }

  isRunning(): boolean {
    return this.client !== null || this.v2 !== null;
  }

  async abort(): Promise<void> {
    JsonLogger.log("meta", { event: "abort" });
    this.sseAbortFlag = true;
    this.v2PromptAbort?.abort();
    if (this.sseIterator) {
      try {
        await this.sseIterator.return?.();
      } catch {
        // ignore
      }
      this.sseIterator = null;
    }
  }

  async abortSession(sessionId: string): Promise<void> {
    JsonLogger.log("meta", { event: "abortSession-start", sessionId });
    this.sseAbortFlag = true;
    this.v2PromptAbort?.abort();
    if (this.sseIterator) {
      try {
        await this.sseIterator.return?.();
      } catch {
        // ignore
      }
      this.sseIterator = null;
    }
    try {
      if (this.v2) await this.v2.request("POST", `/api/session/${sessionId}/interrupt`);
      else await this.client!.session.abort({ path: { id: sessionId } });
      this.log(`abortSession: aborted ${sessionId}`);
      JsonLogger.log("meta", { event: "abortSession-done", sessionId });
    } catch (e) {
      this.log(`abortSession error: ${e}`);
      JsonLogger.log("error", { source: "abortSession", sessionId, error: String(e) });
    }
  }

  // --- opencode v2 prompt flow ---
  // Translates the v2 `/api/event` stream into the same CliEvent sequence the
  // v1 flow emits, so the webview stays version-agnostic.
  private async runPromptV2(
    api: V2Api,
    prompt: string,
    options: { sessionId?: string; model?: string; agent?: string; variant?: string; files?: string[] },
    emit: (event: CliEvent) => void,
    onError: (error: Error) => void,
    onExit: (code: number | null) => void
  ): Promise<void> {
    const ac = new AbortController();
    this.v2PromptAbort = ac;
    let code = 0;
    try {
      let sessionId = options.sessionId;
      if (!sessionId) {
        sessionId = (await api.createSession()).id;
        emit({ type: "sessionID", sessionID: sessionId });
      }

      // v2 keeps model/agent as session state instead of per-prompt fields
      if (options.model && options.model.includes("/")) {
        const [providerID, id] = options.model.split("/", 2);
        const model: Record<string, string> = { providerID, id };
        if (options.variant) model.variant = options.variant;
        await api.request("POST", `/api/session/${sessionId}/model`, { model });
      }
      if (options.agent) {
        await api.request("POST", `/api/session/${sessionId}/agent`, { agent: options.agent });
      }

      let text = prompt;
      for (const fp of options.files || []) {
        try {
          const raw = await fs.promises.readFile(fp, "utf-8");
          const fname = fp.split(/[\\/]/).pop() || fp;
          text += `\n\nFile: ${fname}\n\`\`\`\n${raw}\n\`\`\`\n`;
          this.log(`runPromptV2: attached file ${fp} (${raw.length} chars)`);
        } catch (e) {
          this.log(`runPromptV2: failed to read file ${fp}: ${e}`);
        }
      }

      // Subscribe BEFORE prompting so no events are lost
      const stream = api.events(ac.signal);
      const first = stream.next();
      first.catch(() => {});
      await api.request("POST", `/api/session/${sessionId}/prompt`, { text });

      const toolNames = new Map<string, string>();
      const textSeen = new Set<string>();
      const reasoningSeen = new Set<string>();
      const emittedMsgs = new Map<string, string>();
      const handledInteractions = new Set<string>();
      const emitMessage = async (msgId: string) => {
        try {
          const m = await api.getMessage(sessionId!, msgId);
          if (!m || m.type !== "assistant") return;
          const { info, parts } = convertAssistant(m, sessionId!);
          const content = parts.filter((p) => p.type === "text").map((p) => p.text as string).join("\n");
          // Include reasoning length so reasoning-only growth changes the sig.
          // Previously `${content.length}:${parts.length}` missed reasoning edits,
          // causing real thinking to be skipped as "unchanged".
          const sig = messageSig(content, parts as any);
          if ((!content && !parts.length) || emittedMsgs.get(msgId) === sig) return;
          emittedMsgs.set(msgId, sig);
          emit({ type: "message", info, role: "assistant", parts, content, id: msgId });
        } catch (e) {
          this.log(`runPromptV2: fetch message ${msgId} failed: ${e}`);
        }
      };

      let pending: Promise<IteratorResult<any>> | null = first;
      while (pending && !this.sseAbortFlag) {
        let next: IteratorResult<any>;
        try {
          next = await pending;
        } catch (e) {
          if (ac.signal.aborted) break;
          throw e;
        }
        if (next.done) break;
        pending = stream.next();
        pending.catch(() => {});
        const ev = next.value as { type: string; data: Record<string, any> };
        const d = ev.data;
        if (d.sessionID && d.sessionID !== sessionId) continue;
        JsonLogger.log("sse-event", { etype: ev.type, properties: d });
        const msgId = d.assistantMessageID as string | undefined;
        const key = `${msgId}:${d.ordinal ?? 0}`;

        switch (ev.type) {
          case "session.step.started":
            emit({ type: "step-start", part: { id: `${msgId}-start`, type: "step-start", messageID: msgId } });
            break;
          case "session.text.delta":
            if (d.delta) { textSeen.add(key); emit({ type: "text", content: d.delta }); }
            break;
          case "session.text.ended":
            if (!textSeen.has(key) && d.text) { textSeen.add(key); emit({ type: "text", content: d.text }); }
            break;
          case "session.reasoning.delta":
            if (d.delta) { reasoningSeen.add(key); emit({ type: "reasoning", text: d.delta }); }
            break;
          case "session.reasoning.ended":
            // Fallback when the model sends reasoning as a single block
            // without deltas (mirrors session.text.ended handling).
            if (shouldEmitReasoningEnded(reasoningSeen.has(key), d.text)) {
              reasoningSeen.add(key);
              emit({ type: "reasoning", text: d.text });
            }
            break;
          case "session.tool.input.started":
            if (d.id) toolNames.set(d.id, d.name);
            break;
          case "session.tool.called":
            if (d.id && d.name) toolNames.set(d.id, d.name);
            emit({ type: "tool-start", name: toolNames.get(d.id) || d.name || "tool", input: d.input || {}, id: d.id });
            break;
          case "session.tool.success": {
            const out = toolOutputText(d.content);
            // Forward metadata (incl. metadata.files) so the UI can render
            // the updated-file card. Previously only output/content/id were sent,
            // burying the file list.
            emit({ type: "tool-result", name: toolNames.get(d.id) || d.name || "tool", output: out, content: out, id: d.id, metadata: d.metadata });
            break;
          }
          case "session.tool.failed":
          case "session.tool.error": {
            const out = d.error?.message || toolOutputText(d.content) || "Tool error";
            emit({ type: "tool-result", name: toolNames.get(d.id) || d.name || "tool", output: out, content: out, id: d.id, error: true, metadata: d.metadata });
            break;
          }
          case "session.step.ended":
            emit({ type: "step-finish", part: { id: `${msgId}-finish`, type: "step-finish", messageID: msgId, reason: d.finish, cost: d.cost || 0, tokens: d.tokens } });
            if (msgId) await emitMessage(msgId);
            break;
          case "session.step.failed":
          case "session.execution.failed": {
            const msg = d.error?.message || "Session error";
            JsonLogger.log("error", { source: ev.type, error: msg, properties: d });
            onError(new Error(msg));
            code = 1;
            pending = null;
            break;
          }
          case "session.execution.succeeded":
          case "session.execution.interrupted":
          case "session.execution.cancelled":
            pending = null;
            break;
          default:
            if (/permission|form/.test(ev.type)) {
              await resolvePendingInteractions(api, sessionId, handledInteractions).catch((e) =>
                this.log(`runPromptV2: interaction failed: ${e}`)
              );
            } else if (/patch|snapshot|compaction|retry|\bfile\b|\bagent\b/.test(ev.type)) {
              // Forward file/patch/snapshot/agent live so the updated-file card
              // appears during streaming, not only on final fetch.
              // v1 already emits these; v2 previously dropped them as sse-ignored.
              const kind = /patch/.test(ev.type) ? "patch" : /snapshot/.test(ev.type) ? "snapshot" : /compaction/.test(ev.type) ? "compaction" : /retry/.test(ev.type) ? "retry" : /agent/.test(ev.type) ? "agent" : "file";
              emit({ type: kind, part: { id: (d.id as string) || `${msgId}-${kind}`, type: kind, messageID: msgId, ...(d as object) } });
              JsonLogger.log("sse-event", { etype: ev.type, forwardedAs: kind });
            } else {
              JsonLogger.log("sse-ignored", { etype: ev.type });
            }
        }
      }

      // final refresh so the webview gets the finished messages
      for (const id of emittedMsgs.keys()) await emitMessage(id);
    } catch (e) {
      code = 1;
      this.log(`runPromptV2 error: ${e}`);
      JsonLogger.log("error", { source: "runPromptV2", error: String(e), stack: (e as Error)?.stack });
      onError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      ac.abort();
      if (this.v2PromptAbort === ac) this.v2PromptAbort = null;
      this.sseAbortFlag = false;
    }
    JsonLogger.log("meta", { event: "runPrompt-exit", code });
    onExit(code);
  }

  private async generateCommitMessageV2(api: V2Api, prompt: string): Promise<string> {
    const sessionId = (await api.createSession()).id;
    try {
      await api.request("PATCH", `/api/session/${sessionId}`, { title: "commit" }).catch(() => {});
      await api.request("POST", `/api/session/${sessionId}/prompt`, { text: prompt });
      let response = "";
      const deadline = Date.now() + 60000;
      while (Date.now() < deadline && !response) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const msgs = await api.listMessages(sessionId);
          for (let i = msgs.length - 1; i >= 0 && !response; i--) {
            const m = msgs[i];
            if (m.type !== "assistant" || !m.time?.completed) continue;
            response = (m.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("").trim();
          }
        } catch (e) {
          this.log(`generateCommitMessageV2: poll error: ${e}`);
        }
      }
      response = response.replace(/<(think|Thought|thinking)[\s\S]*?<\/(think|Thought|thinking)>/g, "").trim();
      const result = response.split("\n")[0].trim();
      this.log(`generateCommitMessageV2: returning "${result}"`);
      return result;
    } finally {
      try { await api.request("DELETE", `/api/session/${sessionId}`); } catch {}
    }
  }
}
