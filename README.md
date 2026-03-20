<p align="center">
  <img src="./media/readme-banner.svg" alt="Remote Proxy Control banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/guangxiangdebizi/remote-proxy-control/releases/tag/v0.1.0">
    <img src="https://img.shields.io/github/v/release/guangxiangdebizi/remote-proxy-control?display_name=tag&style=for-the-badge" alt="Release" />
  </a>
  <a href="./LICENSE">
    <img src="https://img.shields.io/github/license/guangxiangdebizi/remote-proxy-control?style=for-the-badge" alt="License" />
  </a>
  <a href="https://github.com/guangxiangdebizi/remote-proxy-control/stargazers">
    <img src="https://img.shields.io/github/stars/guangxiangdebizi/remote-proxy-control?style=for-the-badge" alt="Stars" />
  </a>
  <img src="https://img.shields.io/badge/Remote--SSH-First-0F766E?style=for-the-badge" alt="Remote SSH First" />
  <img src="https://img.shields.io/badge/sing--box-powered-1D4ED8?style=for-the-badge" alt="sing-box powered" />
</p>

<h1 align="center">Remote Proxy Control</h1>

<p align="center">
  A Remote-SSH-first VS Code extension for installing and controlling temporary <code>sing-box</code>
  proxy acceleration on the current connected server.
</p>

<p align="center">
  <a href="#-why-this-exists">Why</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-how-it-works">How It Works</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-roadmap">Roadmap</a>
</p>

---

## ✨ Why This Exists

If you already work through `Remote-SSH`, the real pain usually is not connecting to the server.
The pain starts after that:

- GitHub clones are slow
- `pip install` is slow
- model downloads are slow
- Docker pulls are slow
- setting up and tearing down proxies by hand is annoying

This extension productizes that workflow.

Instead of:

1. SSH into a server
2. Manually install a proxy core
3. Hand-write config
4. Start a service
5. Forget how to stop or clean it up later

You can:

1. Open a `Remote-SSH` window
2. Import a subscription
3. Click `Install And Enable`
4. Use the proxy on the current server

## 🚀 Quick Start

### 1. Connect with Remote-SSH

Open a real `Remote-SSH` session first.  
This extension is intentionally built for the current connected server only.

### 2. Install the VSIX in the remote window

Download the latest package from Releases:

- [`remote-proxy-control-0.1.0.vsix`](https://github.com/guangxiangdebizi/remote-proxy-control/releases/tag/v0.1.0)

Then in the remote window:

1. Open `Extensions`
2. Click `...`
3. Choose `Install from VSIX...`
4. Select the downloaded file

### 3. Open the sidebar

Click the `Remote Proxy` activity bar item.

### 4. Follow the in-panel flow

- Check `Environment`
- Import a subscription or node URI
- Review the parsed node preview
- Click `Install And Enable`
- Check `Status` and `Logs`

## 🧭 User Flow

```mermaid
flowchart LR
    A[Open Remote-SSH Window] --> B[Open Remote Proxy Control]
    B --> C[Inspect Environment]
    C --> D[Import Subscription or URI]
    D --> E[Preview Supported Nodes]
    E --> F[Install Agent and sing-box]
    F --> G[Enable Proxy Service]
    G --> H[Use ALL_PROXY / HTTPS_PROXY on Server]
    G --> I[Watch Status and Logs]
    I --> J[Disable When Done]
```

## 🎯 What This Project Is

This project is:

- a VS Code extension
- focused on the current `Remote-SSH` server
- a control plane for `sing-box`
- built for temporary, server-side proxy acceleration

This project is not:

- a full local VPN client
- a multi-host SSH fleet dashboard
- a custom proxy protocol implementation
- a whole-machine routing manager

## 🧩 Key Features

| Feature | Status | Notes |
| --- | --- | --- |
| Current Remote-SSH server detection | ✅ | Only acts on the connected server |
| Environment inspection | ✅ | Checks `bash`, `curl`, `python3`, `systemctl`, sudo mode |
| Subscription import | ✅ | Stored in VS Code `SecretStorage` |
| Clash / URI parsing | ✅ | Supports common subscription styles |
| sing-box config generation | ✅ | Uses the first supported node for MVP |
| Install / Enable / Disable / Status / Logs | ✅ | End-to-end control loop |
| Heartbeat auto-stop safety | ✅ | Prevents services from being left running forever |
| Inbound export | 🚧 | Reserved for phase 2 |

## 🛠 Supported Subscription Inputs

The current MVP supports:

- Clash YAML
- Base64 subscriptions
- `ss://`
- `vmess://`
- `vless://`
- `trojan://`
- `socks://`
- `http://`

After import, the extension shows:

- how many supported nodes were parsed
- which node will be used as the outbound
- the node type chosen for the generated config

## 🏗 Architecture

```mermaid
flowchart TD
    U[You in VS Code / Cursor] --> R[Remote-SSH Window]
    R --> E[Remote Proxy Control Extension]
    E --> A[remote-agent.sh]
    A --> S[sing-box]
    A --> D[systemd service]
    S --> P[127.0.0.1:7890 on remote server]
    P --> T[git / curl / pip / docker traffic]
```

## 🔄 How It Works

### Data / Control Flow

```mermaid
sequenceDiagram
    participant User
    participant UI as Sidebar UI
    participant Ext as Extension
    participant Agent as remote-agent.sh
    participant SB as sing-box
    participant SD as systemd

    User->>UI: Import subscription
    UI->>Ext: Save to SecretStorage
    User->>UI: Install And Enable
    UI->>Ext: Start install flow
    Ext->>Agent: Write config + install
    Agent->>SB: Validate config
    Agent->>SD: Register / restart service
    SD->>SB: Run sing-box
    Ext->>Agent: status / heartbeat / logs
    Agent-->>Ext: runtime state
    Ext-->>UI: render status
```

### Remote Files

The agent uses this directory by default:

```text
~/.remote-proxy-control
```

Layout:

```mermaid
flowchart TD
    Root["~/.remote-proxy-control"] --> Bin["bin/"]
    Root --> State["state/"]
    Root --> Logs["logs/"]
    Root --> Config["sing-box.json"]
    Bin --> Agent["agent.sh"]
    Bin --> Core["sing-box"]
    State --> HB["heartbeat"]
    State --> Mode["service-mode"]
```

## 🧪 Example Usage on the Remote Server

Once enabled, use the proxy for server-side commands like:

```bash
ALL_PROXY=socks5://127.0.0.1:7890 curl https://api.github.com
```

```bash
HTTPS_PROXY=http://127.0.0.1:7890 pip install -U transformers
```

```bash
ALL_PROXY=socks5://127.0.0.1:7890 git clone https://github.com/openai/openai-python.git
```

```bash
ALL_PROXY=socks5://127.0.0.1:7890 docker pull ghcr.io/open-webui/open-webui:main
```

## 🔍 Environment Checks

The extension inspects the current server and reports whether these are available:

- `bash`
- `curl`
- `python3`
- `systemctl`
- passwordless `sudo` availability

Install behavior:

- If passwordless `sudo` exists, it prefers system-level `systemd`
- Otherwise it falls back to user-level `systemd`

## 📦 Build From Source

```bash
npm install
npm run build
npm run package
```

This produces:

```text
remote-proxy-control-0.1.0.vsix
```

## 🧑‍💻 Development

### Run locally

```text
F5
```

This launches an Extension Development Host window.

### Important note

You can debug the UI locally, but real behavior should be validated inside an actual `Remote-SSH` session.

## 📁 Repository Structure

```text
src/
  controllers/
  services/
  views/
assets/
  remote-agent.sh
media/
  icon.svg
  readme-banner.svg
```

Core files:

- [`src/controllers/RemoteProxyController.ts`](./src/controllers/RemoteProxyController.ts)
- [`src/services/RemoteAgentService.ts`](./src/services/RemoteAgentService.ts)
- [`src/services/SubscriptionService.ts`](./src/services/SubscriptionService.ts)
- [`src/views/SidebarViewProvider.ts`](./src/views/SidebarViewProvider.ts)
- [`assets/remote-agent.sh`](./assets/remote-agent.sh)

## ⚠️ Current MVP Limitations

- The MVP uses the first supported node from the imported subscription
- Inbound mode is not implemented yet
- Exporting client-ready nodes/subscriptions is phase 2 work
- This project focuses on process-scoped proxy usage, not full OS routing changes

## 🗺 Roadmap

### Phase 1

- [x] Remote-SSH-first extension model
- [x] Environment checks
- [x] Subscription import
- [x] sing-box install and control
- [x] status, logs, and heartbeat

### Phase 2

- [ ] Remote inbound support
- [ ] Client-ready URI export
- [ ] Private subscription generation
- [ ] Better onboarding wizard
- [ ] Richer install progress UI
- [ ] Device credential management

## 💡 Design Principles

- Remote-SSH first
- Current server only
- Productized proxy operations
- Temporary and reversible
- Do not leave services hanging forever

## 📄 License

MIT
