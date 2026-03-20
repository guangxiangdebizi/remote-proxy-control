import * as vscode from "vscode";
import YAML from "yaml";
import { ProxyNode, ResolvedSubscription, SubscriptionPreview, SubscriptionRecord } from "../types";

const RECORDS_KEY = "remoteProxyControl.subscriptions";
const SECRET_PREFIX = "remoteProxyControl.subscription.";

export class SubscriptionService {
  public constructor(private readonly context: vscode.ExtensionContext) {}

  public async list(): Promise<SubscriptionRecord[]> {
    return this.context.globalState.get<SubscriptionRecord[]>(RECORDS_KEY, []);
  }

  public async get(id: string | undefined): Promise<SubscriptionRecord | undefined> {
    if (!id) {
      return undefined;
    }

    const records = await this.list();
    return records.find((record) => record.id === id);
  }

  public async promptAndImport(): Promise<SubscriptionRecord | undefined> {
    const input = await vscode.window.showInputBox({
      title: "Import Subscription",
      prompt: "Paste a subscription URL or a single node URI",
      ignoreFocusOut: true,
      placeHolder: "https://example.com/subscription or ss://..."
    });

    if (!input) {
      return undefined;
    }

    const label = await vscode.window.showInputBox({
      title: "Subscription Label",
      prompt: "Optional display name",
      ignoreFocusOut: true,
      value: inferLabel(input)
    });

    const record: SubscriptionRecord = {
      id: createId(),
      label: label?.trim() || inferLabel(input),
      kind: /^https?:\/\//i.test(input) ? "url" : "raw",
      secretKey: `${SECRET_PREFIX}${createId()}`,
      importedAt: new Date().toISOString(),
      preview: summarizeSubscription(input)
    };

    await this.context.secrets.store(record.secretKey, input.trim());
    const records = await this.list();
    await this.context.globalState.update(RECORDS_KEY, [record, ...records]);
    return record;
  }

  public async resolve(id: string): Promise<ResolvedSubscription> {
    const record = await this.get(id);
    if (!record) {
      throw new Error("Subscription not found.");
    }

    const secret = await this.context.secrets.get(record.secretKey);
    if (!secret) {
      throw new Error("Subscription secret is missing.");
    }

    const content = record.kind === "url" ? await fetchText(secret) : secret;
    const nodes = parseSubscriptionContent(content);

    if (nodes.length === 0) {
      throw new Error("No supported nodes were found in the imported subscription.");
    }

    return {
      record,
      content,
      nodes
    };
  }

  public async preview(id: string | undefined): Promise<SubscriptionPreview | undefined> {
    if (!id) {
      return undefined;
    }

    const resolved = await this.resolve(id);
    const firstNode = resolved.nodes[0];
    return {
      recordId: resolved.record.id,
      recordLabel: resolved.record.label,
      nodeCount: resolved.nodes.length,
      firstNodeTag: firstNode?.tag,
      firstNodeType: firstNode?.type,
      note: firstNode
        ? `Parsed ${resolved.nodes.length} supported node(s). The current MVP will use ${firstNode.tag} (${firstNode.type}) as outbound.`
        : "No supported nodes were found."
    };
  }
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "user-agent": "remote-proxy-control/0.0.1"
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch subscription: ${response.status} ${response.statusText}`);
  }

  return response.text();
}

export function parseSubscriptionContent(content: string): ProxyNode[] {
  const trimmed = content.trim();
  if (!trimmed) {
    return [];
  }

  const yamlNodes = tryParseClashYaml(trimmed);
  if (yamlNodes.length > 0) {
    return yamlNodes;
  }

  const decoded = tryDecodeBase64Lines(trimmed);
  const lines = decoded
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const nodes = lines
    .map((line) => parseNodeUri(line))
    .filter((node): node is ProxyNode => node !== undefined);

  if (nodes.length > 0) {
    return nodes;
  }

  const single = parseNodeUri(trimmed);
  return single ? [single] : [];
}

function tryParseClashYaml(content: string): ProxyNode[] {
  try {
    const parsed = YAML.parse(content) as { proxies?: Array<Record<string, unknown>> } | null;
    if (!Array.isArray(parsed?.proxies)) {
      return [];
    }

    return parsed.proxies
      .map((proxy, index) => parseClashProxy(proxy, index))
      .filter((node): node is ProxyNode => node !== undefined);
  } catch {
    return [];
  }
}

function parseClashProxy(proxy: Record<string, unknown>, index: number): ProxyNode | undefined {
  const type = String(proxy.type || "");
  const tag = String(proxy.name || `${type}-${index + 1}`);
  const server = String(proxy.server || "");
  const serverPort = Number(proxy.port || 0);

  if (!server || !serverPort) {
    return undefined;
  }

  switch (type) {
    case "ss":
      return {
        type: "ss",
        tag,
        server,
        serverPort,
        method: String(proxy.cipher || ""),
        password: String(proxy.password || "")
      };
    case "trojan":
      return {
        type: "trojan",
        tag,
        server,
        serverPort,
        password: String(proxy.password || ""),
        tls: true,
        serverName: proxy.sni ? String(proxy.sni) : undefined
      };
    case "vmess":
      return {
        type: "vmess",
        tag,
        server,
        serverPort,
        uuid: String(proxy.uuid || ""),
        tls: Boolean(proxy.tls),
        serverName: proxy.servername ? String(proxy.servername) : undefined,
        network: proxy.network ? String(proxy.network) : undefined
      };
    case "vless":
      return {
        type: "vless",
        tag,
        server,
        serverPort,
        uuid: String(proxy.uuid || ""),
        tls: Boolean(proxy.tls),
        serverName: proxy.servername ? String(proxy.servername) : undefined,
        network: proxy.network ? String(proxy.network) : undefined
      };
    case "socks5":
    case "socks":
      return {
        type: "socks",
        tag,
        server,
        serverPort,
        method: proxy.username ? String(proxy.username) : undefined,
        password: proxy.password ? String(proxy.password) : undefined
      };
    case "http":
      return {
        type: "http",
        tag,
        server,
        serverPort,
        method: proxy.username ? String(proxy.username) : undefined,
        password: proxy.password ? String(proxy.password) : undefined
      };
    default:
      return undefined;
  }
}

function parseNodeUri(raw: string): ProxyNode | undefined {
  if (raw.startsWith("ss://")) {
    return parseShadowsocks(raw);
  }

  if (raw.startsWith("trojan://")) {
    return parseTrojan(raw);
  }

  if (raw.startsWith("vmess://")) {
    return parseVmess(raw);
  }

  if (raw.startsWith("vless://")) {
    return parseVless(raw);
  }

  if (raw.startsWith("socks://") || raw.startsWith("socks5://")) {
    return parseHttpLike(raw, "socks");
  }

  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return parseHttpLike(raw, "http");
  }

  return undefined;
}

function parseShadowsocks(uri: string): ProxyNode | undefined {
  const hashIndex = uri.indexOf("#");
  const name = hashIndex >= 0 ? decodeURIComponent(uri.slice(hashIndex + 1)) : "ss-node";
  const body = hashIndex >= 0 ? uri.slice(5, hashIndex) : uri.slice(5);
  const [main, queryString] = body.split("?");
  if (new URLSearchParams(queryString || "").get("plugin")) {
    return undefined;
  }

  const atIndex = main.lastIndexOf("@");
  let credentials = "";
  let serverPart = "";

  if (atIndex >= 0) {
    credentials = main.slice(0, atIndex);
    serverPart = main.slice(atIndex + 1);
  } else {
    const decoded = decodeBase64Flexible(main);
    const decodedAt = decoded.lastIndexOf("@");
    if (decodedAt < 0) {
      return undefined;
    }

    credentials = decoded.slice(0, decodedAt);
    serverPart = decoded.slice(decodedAt + 1);
  }

  if (!credentials.includes(":")) {
    credentials = decodeBase64Flexible(credentials);
  }

  const [method, password] = credentials.split(":");
  const [server, portString] = serverPart.split(":");
  const serverPort = Number(portString);
  if (!method || !password || !server || !serverPort) {
    return undefined;
  }

  return {
    type: "ss",
    tag: name,
    server,
    serverPort,
    method,
    password
  };
}

function parseTrojan(uri: string): ProxyNode {
  const url = new URL(uri);
  return {
    type: "trojan",
    tag: decodeURIComponent(url.hash.slice(1) || "trojan-node"),
    server: url.hostname,
    serverPort: Number(url.port),
    password: decodeURIComponent(url.username),
    tls: true,
    serverName: url.searchParams.get("sni") || undefined,
    network: url.searchParams.get("type") || undefined,
    path: url.searchParams.get("path") || undefined
  };
}

function parseVmess(uri: string): ProxyNode {
  const payload = decodeBase64Flexible(uri.slice("vmess://".length));
  const parsed = JSON.parse(payload) as Record<string, string>;
  return {
    type: "vmess",
    tag: parsed.ps || "vmess-node",
    server: parsed.add,
    serverPort: Number(parsed.port),
    uuid: parsed.id,
    tls: parsed.tls === "tls",
    serverName: parsed.sni || undefined,
    network: parsed.net || undefined,
    host: parsed.host || undefined,
    path: parsed.path || undefined
  };
}

function parseVless(uri: string): ProxyNode {
  const url = new URL(uri);
  return {
    type: "vless",
    tag: decodeURIComponent(url.hash.slice(1) || "vless-node"),
    server: url.hostname,
    serverPort: Number(url.port),
    uuid: decodeURIComponent(url.username),
    tls: url.searchParams.get("security") === "tls" || url.searchParams.get("security") === "reality",
    serverName: url.searchParams.get("sni") || undefined,
    network: url.searchParams.get("type") || undefined,
    path: url.searchParams.get("path") || undefined,
    host: url.searchParams.get("host") || undefined
  };
}

function parseHttpLike(uri: string, type: "http" | "socks"): ProxyNode {
  const url = new URL(uri);
  return {
    type,
    tag: decodeURIComponent(url.hash.slice(1) || `${type}-node`),
    server: url.hostname,
    serverPort: Number(url.port),
    method: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined
  };
}

function tryDecodeBase64Lines(content: string): string {
  const normalized = content.replace(/\s+/g, "");
  if (!looksLikeBase64(normalized)) {
    return content;
  }

  try {
    const decoded = decodeBase64Flexible(normalized);
    return decoded.includes("://") ? decoded : content;
  } catch {
    return content;
  }
}

function looksLikeBase64(value: string): boolean {
  return value.length > 16 && /^[A-Za-z0-9+/=_-]+$/.test(value);
}

function decodeBase64Flexible(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  return Buffer.from(padded, "base64").toString("utf8");
}

function inferLabel(input: string): string {
  if (/^https?:\/\//i.test(input)) {
    try {
      return new URL(input).hostname;
    } catch {
      return "remote-subscription";
    }
  }

  return parseNodeUri(input.trim())?.tag || "custom-node";
}

function summarizeSubscription(input: string): string {
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      return `${url.protocol}//${url.hostname}`;
    } catch {
      return "Remote URL";
    }
  }

  return input.slice(0, 36);
}

function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
