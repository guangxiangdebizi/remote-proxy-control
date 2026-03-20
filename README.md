# Remote Proxy Control

`Remote Proxy Control` is a VS Code extension for people who already work through `Remote-SSH` and want to accelerate downloads on the current remote server without manually installing, configuring, and toggling proxy software every time.

This extension does not manage a fleet of SSH hosts from your laptop. It runs in the current `Remote-SSH` window and treats that connected machine as the only target.

## What It Solves

Typical workflow:

- You connect to a GPU or compute server through `Remote-SSH`.
- The server pulls GitHub repos, Python packages, model weights, or container layers very slowly.
- You want a lightweight way to enable proxy acceleration only when needed.
- You do not want to manually install `sing-box`, edit config files, and remember how to stop everything later.

This extension provides:

- Subscription import with `SecretStorage`
- `sing-box` installation on the current remote server
- Config generation for outbound proxy usage
- `systemd` service setup and control
- Heartbeat-based auto-stop protection
- Status, logs, and dependency checks in the sidebar

## Product Direction

The extension is intentionally scoped to the current remote server:

- No local SSH host picker
- No scanning your laptop's `~/.ssh/config`
- No extra SSH hop from the extension UI

You connect first with `Remote-SSH`, then use this extension inside that remote window.

## Current MVP Features

- Detect whether the current window is a `Remote-SSH` session
- Inspect remote environment readiness
- Import a subscription URL or single node URI
- Parse common formats:
  - Clash YAML
  - Base64 subscriptions
  - `ss://`
  - `vmess://`
  - `vless://`
  - `trojan://`
  - `socks://`
  - `http://`
- Generate a `sing-box` outbound config from the first supported node
- Install and run a shell-based remote agent
- Start, stop, inspect, and read logs for the proxy service
- Keep the service alive with heartbeats and stop it after timeout if the client disappears

## How It Works

The extension deploys a small shell agent on the remote machine under:

```text
~/.remote-proxy-control
```

The agent is responsible for:

- downloading or reusing `sing-box`
- validating the generated config
- registering a `systemd` service
- exposing commands such as `install`, `enable`, `disable`, `status`, `logs`

The extension UI acts as the control surface for that agent.

## Installation

### 1. Build the VSIX

```bash
npm install
npm run build
npm run package
```

This creates:

```text
remote-proxy-control-0.1.0.vsix
```

### 2. Connect to a server with Remote-SSH

Open a real `Remote-SSH` session in VS Code or Cursor first.

### 3. Install the extension in the remote window

In the remote window:

1. Open Extensions
2. Choose `Install from VSIX...`
3. Select `remote-proxy-control-0.1.0.vsix`

## Usage

Once installed in a `Remote-SSH` window:

1. Open the `Remote Proxy` activity bar item
2. Check the `Environment` card
3. Import a subscription URL or node URI
4. Confirm the parsed node preview
5. Click `Install And Enable`
6. Watch `Status` and `Logs`

After the proxy is running, use it on the remote server with environment variables like:

```bash
ALL_PROXY=socks5://127.0.0.1:7890 curl https://api.github.com
```

```bash
HTTPS_PROXY=http://127.0.0.1:7890 pip install -U transformers
```

```bash
ALL_PROXY=socks5://127.0.0.1:7890 git clone https://github.com/openai/openai-python.git
```

## Remote Requirements

Expected tools on the remote server:

- `bash`
- `curl`
- `python3`
- `systemctl`

Behavior:

- If passwordless `sudo` is available, the extension uses system-level `systemd`.
- Otherwise it falls back to user-level `systemd`.

## Current Limitations

- The MVP uses the first supported node from the imported subscription.
- Inbound mode is not implemented yet.
- Exporting a client-ready node/subscription is reserved for phase 2.
- The current version focuses on process-scoped proxy usage, not full-machine routing changes.

## Repository Structure

```text
src/
  controllers/
  services/
  views/
assets/
  remote-agent.sh
media/
  icon.svg
```

Important files:

- `src/controllers/RemoteProxyController.ts`
- `src/services/RemoteAgentService.ts`
- `src/services/SubscriptionService.ts`
- `src/views/SidebarViewProvider.ts`
- `assets/remote-agent.sh`

## Development

### Local build

```bash
npm install
npm run build
```

### Debug extension host

```text
F5
```

This launches an extension development host window.

Note:

- The extension is designed for `Remote-SSH` usage.
- A local extension host window is useful for UI debugging, but real proxy behavior should be tested in an actual remote session.

## Next Steps

Planned phase 2 work:

- remote inbound support
- export client-ready URIs
- private subscription generation
- better device credential management
- more guided onboarding and staged install flow

## License

MIT
