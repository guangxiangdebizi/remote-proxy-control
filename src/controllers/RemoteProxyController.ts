import * as vscode from "vscode";
import { RemoteAgentService } from "../services/RemoteAgentService";
import { SingBoxConfigBuilder } from "../services/SingBoxConfigBuilder";
import { SubscriptionService } from "../services/SubscriptionService";
import { ProxyNode, RemoteContextInfo, SidebarState, SubscriptionRecord } from "../types";

const SELECTED_SUBSCRIPTION_KEY = "remoteProxyControl.selectedSubscriptionId";

export class RemoteProxyController implements vscode.Disposable {
  private state: SidebarState = {
    remote: detectRemoteContext(),
    subscriptions: [],
    busy: false
  };

  private heartbeatTimer?: NodeJS.Timeout;

  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly outputChannel: vscode.OutputChannel,
    private readonly subscriptionService: SubscriptionService,
    private readonly remoteAgentService: RemoteAgentService,
    private readonly configBuilder: SingBoxConfigBuilder,
    private readonly onStateChanged: () => void
  ) {}

  public getState(): SidebarState {
    return this.state;
  }

  public async initialize(): Promise<void> {
    const subscriptions = await this.subscriptionService.list();
    const selectedSubscriptionId =
      this.context.globalState.get<string>(SELECTED_SUBSCRIPTION_KEY) ?? subscriptions[0]?.id;
    const subscriptionPreview = await this.safeLoadSubscriptionPreview(selectedSubscriptionId);
    const remote = detectRemoteContext();

    this.state = {
      ...this.state,
      remote,
      subscriptions,
      selectedSubscriptionId,
      subscriptionPreview,
      lastAction: remote.isRemoteSsh
        ? "Connected to the current Remote-SSH server. Import a subscription and enable acceleration."
        : "Open this extension inside a Remote-SSH window. It only manages the current connected server."
    };

    this.startHeartbeatLoop();
    this.emit();

    if (this.state.remote.isRemoteSsh) {
      await this.refreshStatus(true);
    }
  }

  public registerCommands(): vscode.Disposable[] {
    return [
      vscode.commands.registerCommand("remoteProxyControl.importSubscription", async () => this.importSubscription()),
      vscode.commands.registerCommand("remoteProxyControl.installAndEnable", async () => this.installAndEnable()),
      vscode.commands.registerCommand("remoteProxyControl.enable", async () => this.enable()),
      vscode.commands.registerCommand("remoteProxyControl.disable", async () => this.disable()),
      vscode.commands.registerCommand("remoteProxyControl.refreshStatus", async () => this.refreshStatus()),
      vscode.commands.registerCommand("remoteProxyControl.showLogs", async () => this.showLogs()),
      vscode.commands.registerCommand("remoteProxyControl.exportNode", async () => this.exportNode())
    ];
  }

  public async handleMessage(message: { type: string; value?: string }): Promise<void> {
    switch (message.type) {
      case "refresh":
        await this.refreshStatus();
        return;
      case "importSubscription":
        await this.importSubscription();
        return;
      case "installEnable":
        await this.installAndEnable();
        return;
      case "enable":
        await this.enable();
        return;
      case "disable":
        await this.disable();
        return;
      case "showLogs":
        await this.showLogs();
        return;
      case "exportNode":
        await this.exportNode();
        return;
      case "selectSubscription":
        await this.selectSubscription(message.value);
        return;
      default:
        return;
    }
  }

  public dispose(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
  }

  private async importSubscription(): Promise<void> {
    await this.withBusy("Importing subscription...", async () => {
      const record = await this.subscriptionService.promptAndImport();
      if (!record) {
        return;
      }

      const subscriptions = await this.subscriptionService.list();
      const preview = await this.subscriptionService.preview(record.id);
      await this.context.globalState.update(SELECTED_SUBSCRIPTION_KEY, record.id);
      this.state = {
        ...this.state,
        subscriptions,
        selectedSubscriptionId: record.id,
        subscriptionPreview: preview,
        lastAction: `Imported subscription ${record.label}.`
      };
      this.emit();
    });
  }

  private async installAndEnable(): Promise<void> {
    await this.withBusy("Installing sing-box and enabling proxy on the current server...", async () => {
      this.ensureRemoteReady();
      const environment = await this.remoteAgentService.inspectEnvironment();
      if (!environment.readyToInstall) {
        throw new Error(environment.note || "The current server is missing required tools for installation.");
      }

      const resolved = await this.resolveSelectedSubscription();
      const selectedNode = resolved.nodes[0];
      const configJson = this.configBuilder.buildOutboundProxyConfig(selectedNode);

      this.outputChannel.appendLine(`[install] remote=${this.state.remote.hostLabel} node=${selectedNode.tag}`);
      await this.remoteAgentService.install(configJson);
      const status = await this.remoteAgentService.enable();
      const root = await this.remoteAgentService.getResolvedRoot();
      const refreshedEnvironment = await this.remoteAgentService.inspectEnvironment();

      this.state = {
        ...this.state,
        environment: refreshedEnvironment,
        status,
        lastAction: `Installed agent under ${root} and enabled ${selectedNode.tag} on ${this.state.remote.hostLabel}.`,
        error: undefined
      };

      this.emit();
      await this.showLogs();
    });
  }

  private async enable(): Promise<void> {
    await this.withBusy("Enabling proxy on the current server...", async () => {
      this.ensureRemoteReady();
      const status = await this.remoteAgentService.enable();
      const environment = await this.remoteAgentService.inspectEnvironment();
      this.state = {
        ...this.state,
        environment,
        status,
        lastAction: `Enabled proxy on ${this.state.remote.hostLabel}.`,
        error: undefined
      };
      this.emit();
    });
  }

  private async disable(): Promise<void> {
    await this.withBusy("Disabling proxy on the current server...", async () => {
      this.ensureRemoteReady();
      const status = await this.remoteAgentService.disable();
      const environment = await this.remoteAgentService.inspectEnvironment();
      this.state = {
        ...this.state,
        environment,
        status,
        lastAction: `Disabled proxy on ${this.state.remote.hostLabel}.`,
        error: undefined
      };
      this.emit();
    });
  }

  private async refreshStatus(silent = false): Promise<void> {
    const task = async () => {
      this.ensureRemoteReady();
      const environment = await this.remoteAgentService.inspectEnvironment();
      const status = await this.remoteAgentService.status();
      this.state = {
        ...this.state,
        environment,
        status,
        lastAction: silent ? this.state.lastAction : `Refreshed status from ${this.state.remote.hostLabel}.`,
        error: undefined
      };
      this.emit();
    };

    if (silent) {
      try {
        await task();
      } catch (error) {
        this.outputChannel.appendLine(`[heartbeat/status] ${formatError(error)}`);
      }
      return;
    }

    await this.withBusy("Refreshing remote status...", task);
  }

  private async showLogs(): Promise<void> {
    await this.withBusy("Fetching sing-box logs from the current server...", async () => {
      this.ensureRemoteReady();
      const logs = await this.remoteAgentService.logs();
      this.outputChannel.clear();
      this.outputChannel.show(true);
      this.outputChannel.appendLine(logs || "No logs returned.");
      this.state = {
        ...this.state,
        lastLogs: logs || "No logs returned.",
        lastAction: `Fetched logs from ${this.state.remote.hostLabel}.`,
        error: undefined
      };
      this.emit();
    });
  }

  private async exportNode(): Promise<void> {
    await this.withBusy("Checking export status...", async () => {
      this.ensureRemoteReady();
      const exported = await this.remoteAgentService.exportNode();
      this.state = {
        ...this.state,
        lastLogs: exported,
        lastAction: "Inbound export is reserved for phase 2; current output explains the gap.",
        error: undefined
      };
      this.emit();
      await vscode.window.showInformationMessage(exported);
    });
  }

  private async selectSubscription(subscriptionId: string | undefined): Promise<void> {
    if (!subscriptionId) {
      return;
    }

    await this.context.globalState.update(SELECTED_SUBSCRIPTION_KEY, subscriptionId);
    const preview = await this.safeLoadSubscriptionPreview(subscriptionId);
    this.state = {
      ...this.state,
      selectedSubscriptionId: subscriptionId,
      subscriptionPreview: preview,
      error: undefined
    };
    this.emit();
  }

  private async withBusy<T>(label: string, work: () => Promise<T>): Promise<T | undefined> {
    this.state = {
      ...this.state,
      busy: true,
      error: undefined,
      lastAction: label
    };
    this.emit();

    try {
      return await work();
    } catch (error) {
      const message = formatError(error);
      this.outputChannel.appendLine(message);
      this.state = {
        ...this.state,
        error: message,
        lastAction: label
      };
      this.emit();
      await vscode.window.showErrorMessage(message);
      return undefined;
    } finally {
      this.state = {
        ...this.state,
        busy: false
      };
      this.emit();
    }
  }

  private async resolveSelectedSubscription(): Promise<{ record: SubscriptionRecord; nodes: ProxyNode[] }> {
    const selectedId = this.state.selectedSubscriptionId;
    if (!selectedId) {
      throw new Error("No subscription selected. Import a subscription first.");
    }

    const resolved = await this.subscriptionService.resolve(selectedId);
    return { record: resolved.record, nodes: resolved.nodes };
  }

  private ensureRemoteReady(): void {
    if (!this.state.remote.isRemoteSsh) {
      throw new Error("This extension must run inside a Remote-SSH window. Connect to a server first.");
    }
  }

  private async safeLoadSubscriptionPreview(subscriptionId: string | undefined) {
    try {
      return await this.subscriptionService.preview(subscriptionId);
    } catch (error) {
      this.outputChannel.appendLine(`[subscription-preview] ${formatError(error)}`);
      return undefined;
    }
  }

  private startHeartbeatLoop(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }

    const intervalSeconds = vscode.workspace
      .getConfiguration("remoteProxyControl")
      .get<number>("heartbeatIntervalSeconds", 60);

    this.heartbeatTimer = setInterval(async () => {
      if (!this.state.remote.isRemoteSsh || !this.state.status?.active) {
        return;
      }

      try {
        await this.remoteAgentService.heartbeat();
        await this.refreshStatus(true);
      } catch (error) {
        this.outputChannel.appendLine(`[heartbeat] ${formatError(error)}`);
      }
    }, intervalSeconds * 1000);
  }

  private emit(): void {
    this.onStateChanged();
  }
}

function detectRemoteContext(): RemoteContextInfo {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const authority = folder?.uri.authority;
  const remoteName = vscode.env.remoteName;

  if (remoteName === "ssh-remote") {
    return {
      isRemoteSsh: true,
      remoteName,
      authority,
      hostLabel: parseAuthorityLabel(authority) || "Current SSH Server"
    };
  }

  return {
    isRemoteSsh: false,
    remoteName,
    authority,
    hostLabel: "Not connected through Remote-SSH"
  };
}

function parseAuthorityLabel(authority: string | undefined): string | undefined {
  if (!authority) {
    return undefined;
  }

  const parts = authority.split("+");
  return decodeURIComponent(parts[parts.length - 1] || authority);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
