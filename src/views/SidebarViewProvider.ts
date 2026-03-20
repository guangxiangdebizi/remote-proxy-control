import * as vscode from "vscode";
import { SidebarState } from "../types";

type Message =
  | { type: "refresh" }
  | { type: "importSubscription" }
  | { type: "installEnable" }
  | { type: "enable" }
  | { type: "disable" }
  | { type: "showLogs" }
  | { type: "exportNode" }
  | { type: "selectSubscription"; value: string };

export class SidebarViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "remoteProxyControl.sidebar";
  private view?: vscode.WebviewView;

  public constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly stateProvider: () => SidebarState,
    private readonly onMessage: (message: Message) => Promise<void>
  ) {}

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri]
    };

    webviewView.webview.onDidReceiveMessage(async (message: Message) => {
      await this.onMessage(message);
    });

    this.render();
  }

  public render(): void {
    if (!this.view) {
      return;
    }

    this.view.webview.html = getHtml(this.stateProvider());
  }
}

function getHtml(state: SidebarState): string {
  const nonce = createNonce();
  const data = JSON.stringify(state).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: var(--vscode-sideBar-background);
      --panel: color-mix(in srgb, var(--vscode-sideBar-background) 84%, #3a6ea5 16%);
      --panel-strong: color-mix(in srgb, var(--vscode-editorWidget-background) 78%, #1b4332 22%);
      --border: color-mix(in srgb, var(--vscode-panel-border) 72%, #000 28%);
      --text: var(--vscode-foreground);
      --muted: var(--vscode-descriptionForeground);
      --ok: #2a9d8f;
      --warn: #f4a261;
      --bad: #e76f51;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      font-family: Georgia, "Noto Serif SC", serif;
      background:
        radial-gradient(circle at top right, rgba(58, 110, 165, 0.2), transparent 35%),
        linear-gradient(180deg, color-mix(in srgb, var(--bg) 92%, #102a43 8%), var(--bg));
      color: var(--text);
    }
    .shell { display: grid; gap: 12px; }
    .hero, .card {
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 12px;
    }
    .hero { background: linear-gradient(160deg, rgba(18, 41, 68, 0.68), rgba(16, 37, 66, 0.22)); }
    .card { background: var(--panel); display: grid; gap: 10px; }
    .hero h1, .card h2 { margin: 0; }
    .hero h1 { font-size: 19px; }
    .card h2 {
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
    }
    p, .muted {
      margin: 0;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.5;
    }
    label {
      display: grid;
      gap: 4px;
      font-size: 11px;
      color: var(--muted);
    }
    select, button {
      width: 100%;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: color-mix(in srgb, var(--panel-strong) 76%, transparent);
      color: var(--text);
      padding: 8px 10px;
      font: inherit;
    }
    button { cursor: pointer; text-align: left; }
    button.primary {
      background: linear-gradient(135deg, #1d7874, #679289);
      color: white;
      font-weight: 600;
    }
    button:disabled { opacity: 0.55; cursor: default; }
    .grid { display: grid; gap: 8px; }
    .status { display: flex; gap: 8px; flex-wrap: wrap; }
    .list {
      display: grid;
      gap: 6px;
      font-size: 12px;
      color: var(--text);
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid rgba(255,255,255,0.06);
      padding-bottom: 4px;
    }
    .row:last-child { border-bottom: none; padding-bottom: 0; }
    .pill {
      border-radius: 999px;
      padding: 4px 9px;
      font-size: 11px;
      border: 1px solid var(--border);
      background: rgba(255, 255, 255, 0.06);
    }
    .ok { color: var(--ok); }
    .warn { color: var(--warn); }
    .bad { color: var(--bad); }
    pre {
      margin: 0;
      white-space: pre-wrap;
      font-size: 11px;
      line-height: 1.45;
      max-height: 240px;
      overflow: auto;
      padding: 10px;
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.16);
      border: 1px solid var(--border);
    }
    .error, .notice {
      padding: 10px;
      border-radius: 10px;
      font-size: 12px;
    }
    .error {
      background: rgba(231, 111, 81, 0.14);
      color: #ffcfbf;
      border: 1px solid rgba(231, 111, 81, 0.36);
    }
    .notice {
      background: rgba(244, 162, 97, 0.12);
      border: 1px solid rgba(244, 162, 97, 0.36);
      color: #ffe0c2;
    }
  </style>
</head>
<body>
  <div class="shell" id="app"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let state = ${data};

    function post(type, value) {
      vscode.postMessage(value === undefined ? { type } : { type, value });
    }

    function statusPills(status) {
      if (!status) return '<span class="pill warn">No status yet</span>';
      const pills = [];
      pills.push('<span class="pill ' + (status.active ? 'ok' : 'bad') + '">Service ' + (status.active ? 'active' : 'stopped') + '</span>');
      pills.push('<span class="pill ' + (status.configExists ? 'ok' : 'warn') + '">Config ' + (status.configExists ? 'ready' : 'missing') + '</span>');
      pills.push('<span class="pill ' + (status.heartbeatFresh ? 'ok' : 'warn') + '">Heartbeat ' + (status.heartbeatFresh ? 'fresh' : 'stale') + '</span>');
      pills.push('<span class="pill">Mode ' + status.serviceMode + '</span>');
      if (typeof status.heartbeatAgeSeconds === 'number' && status.heartbeatAgeSeconds >= 0) pills.push('<span class="pill">Age ' + status.heartbeatAgeSeconds + 's</span>');
      return pills.join('');
    }

    function render() {
      const app = document.getElementById('app');
      const subOptions = state.subscriptions.length
        ? state.subscriptions.map((sub) => '<option value="' + sub.id + '"' + (sub.id === state.selectedSubscriptionId ? ' selected' : '') + '>' + sub.label + '</option>').join('')
        : '<option value="">No subscription</option>';
      const disabled = state.busy ? 'disabled' : '';
      const remoteDisabled = (!state.remote.isRemoteSsh || state.busy) ? 'disabled' : '';
      const readyToInstall = state.remote.isRemoteSsh && state.selectedSubscriptionId;
      const env = state.environment;
      const stepsText = !state.remote.isRemoteSsh
        ? 'Step 1: open this extension inside a Remote-SSH window.'
        : !env
          ? 'Step 2: refresh environment information for the current server.'
          : !state.selectedSubscriptionId
          ? 'Step 2: import a subscription or node URI for the current server.'
          : env && !env.readyToInstall
            ? 'Step 3: fix missing remote dependencies before installation.'
          : 'Ready: install sing-box and enable proxy acceleration on this server.';
      const envPills = env
        ? [
            '<span class="pill ' + (env.readyToInstall ? 'ok' : 'warn') + '">' + (env.readyToInstall ? 'Install-ready' : 'Missing deps') + '</span>',
            '<span class="pill ' + (env.agentInstalled ? 'ok' : 'warn') + '">Agent ' + (env.agentInstalled ? 'present' : 'missing') + '</span>',
            '<span class="pill ' + (env.singBoxInstalled ? 'ok' : 'warn') + '">sing-box ' + (env.singBoxInstalled ? 'present' : 'missing') + '</span>',
            '<span class="pill">' + (env.sudoNoPassword ? 'sudo: passwordless' : 'sudo: fallback user') + '</span>'
          ].join('')
        : '<span class="pill warn">Environment unknown</span>';
      const envDetails = env
        ? [
            ['bash', env.bash],
            ['curl', env.curl],
            ['python3', env.python3],
            ['systemctl', env.systemctl],
            ['remoteRoot', env.remoteRoot || 'n/a']
          ].map(([label, value]) => '<div class="row"><span>' + label + '</span><span>' + value + '</span></div>').join('')
        : '<div class="row"><span>Check</span><span>Click Refresh Status</span></div>';
      const subPreview = state.subscriptionPreview
        ? '<div class="list">'
          + '<div class="row"><span>Label</span><span>' + (state.subscriptionPreview.recordLabel || 'n/a') + '</span></div>'
          + '<div class="row"><span>Supported nodes</span><span>' + state.subscriptionPreview.nodeCount + '</span></div>'
          + '<div class="row"><span>Selected outbound</span><span>' + ((state.subscriptionPreview.firstNodeTag || 'n/a') + (state.subscriptionPreview.firstNodeType ? ' (' + state.subscriptionPreview.firstNodeType + ')' : '')) + '</span></div>'
          + '</div><p class="muted">' + (state.subscriptionPreview.note || '') + '</p>'
        : '<p class="muted">No subscription preview yet. Import one to see how many supported nodes were parsed and which node will be used.</p>';

      app.innerHTML = [
        '<section class="hero"><h1>Remote Proxy Control</h1><p>Configure proxy acceleration for the current Remote-SSH server. No host list, no extra SSH hops, just this connected machine.</p></section>',
        !state.remote.isRemoteSsh ? '<div class="notice">This window is not a Remote-SSH session. Connect to a server with Remote-SSH first, then open this panel again.</div>' : '',
        state.error ? '<div class="error">' + state.error + '</div>' : '',
        '<section class="card"><h2>Current Server</h2><p class="muted">' + (state.remote.isRemoteSsh ? 'This plugin is operating directly on the connected server.' : 'The extension is waiting for a Remote-SSH session.') + '</p><pre>Host: ' + state.remote.hostLabel + '\\nMode: ' + (state.remote.remoteName || 'local') + '\\nAuthority: ' + (state.remote.authority || 'n/a') + '</pre><button ' + remoteDisabled + ' id="refreshBtn">Refresh Status</button></section>',
        '<section class="card"><h2>Environment</h2><div class="status">' + envPills + '</div><div class="list">' + envDetails + '</div><p class="muted">' + (env?.note || 'Refresh status to inspect the current server environment.') + '</p></section>',
        '<section class="card"><h2>Subscription</h2><p class="muted">Import a Clash subscription URL or a single node URI. The current MVP uses the first supported node as the outbound.</p><label>Source<select ' + disabled + ' id="subscriptionSelect">' + subOptions + '</select></label><button ' + disabled + ' id="importBtn">Import URL Or URI</button>' + subPreview + '</section>',
        '<section class="card"><h2>Actions</h2><p class="muted">' + stepsText + '</p><div class="grid"><button class="primary" ' + (!(readyToInstall && env && env.readyToInstall) ? 'disabled' : disabled) + ' id="installEnableBtn">Install And Enable</button><button ' + remoteDisabled + ' id="enableBtn">Enable Existing Config</button><button ' + remoteDisabled + ' id="disableBtn">Disable Proxy</button><button ' + remoteDisabled + ' id="logsBtn">Show Logs</button><button ' + remoteDisabled + ' id="exportBtn">Export Node (Phase 2)</button></div><p class="muted">Remote listener: <code>127.0.0.1:7890</code>. Use <code>ALL_PROXY=socks5://127.0.0.1:7890</code> or <code>HTTPS_PROXY=http://127.0.0.1:7890</code> in the connected server shell.</p></section>',
        '<section class="card"><h2>Status</h2><div class="status">' + statusPills(state.status) + '</div><p class="muted">' + (state.lastAction || "No action yet.") + '</p><pre>' + (state.status?.message || "Status details will appear here.") + '</pre></section>',
        '<section class="card"><h2>Logs</h2><pre>' + (state.lastLogs || "No logs fetched yet.") + '</pre></section>'
      ].join('');

      document.getElementById('subscriptionSelect')?.addEventListener('change', (event) => post('selectSubscription', event.target.value));
      document.getElementById('refreshBtn')?.addEventListener('click', () => post('refresh'));
      document.getElementById('importBtn')?.addEventListener('click', () => post('importSubscription'));
      document.getElementById('installEnableBtn')?.addEventListener('click', () => post('installEnable'));
      document.getElementById('enableBtn')?.addEventListener('click', () => post('enable'));
      document.getElementById('disableBtn')?.addEventListener('click', () => post('disable'));
      document.getElementById('logsBtn')?.addEventListener('click', () => post('showLogs'));
      document.getElementById('exportBtn')?.addEventListener('click', () => post('exportNode'));
    }

    window.addEventListener('message', (event) => {
      state = event.data;
      render();
    });

    render();
  </script>
</body>
</html>`;
}

function createNonce(): string {
  const charset = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let text = "";
  for (let index = 0; index < 24; index += 1) {
    text += charset.charAt(Math.floor(Math.random() * charset.length));
  }
  return text;
}
