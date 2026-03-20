import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { RemoteEnvironmentInfo, RemoteStatus } from "../types";
import { LocalCommandExecutor } from "./LocalCommandExecutor";

export class RemoteAgentService {
  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly commandExecutor: LocalCommandExecutor,
    private readonly outputChannel: vscode.OutputChannel
  ) {}

  public async install(configJson: string): Promise<void> {
    const paths = await this.resolvePaths();
    await fs.mkdir(paths.binDir, { recursive: true });
    await fs.mkdir(paths.stateDir, { recursive: true });
    await fs.mkdir(paths.logsDir, { recursive: true });

    const localAgentPath = this.context.asAbsolutePath(path.join("assets", "remote-agent.sh"));
    await fs.copyFile(localAgentPath, paths.agentPath);
    await fs.writeFile(paths.configPath, configJson, "utf8");
    await fs.chmod(paths.agentPath, 0o755);

    await this.commandExecutor.runShell(`"${paths.agentPath}" install && "${paths.agentPath}" validate-config`);
  }

  public async enable(): Promise<RemoteStatus> {
    const paths = await this.resolvePaths();
    await this.commandExecutor.runShell(`"${paths.agentPath}" enable && "${paths.agentPath}" heartbeat`);
    return this.status();
  }

  public async disable(): Promise<RemoteStatus> {
    const paths = await this.resolvePaths();
    await this.commandExecutor.runShell(`"${paths.agentPath}" disable`);
    return this.status();
  }

  public async heartbeat(): Promise<void> {
    const paths = await this.resolvePaths();
    await this.commandExecutor.runShell(`"${paths.agentPath}" heartbeat`);
  }

  public async status(): Promise<RemoteStatus> {
    const paths = await this.resolvePaths();
    const agentExists = await fileExists(paths.agentPath);
    if (!agentExists) {
      return {
        installed: false,
        active: false,
        enabled: false,
        configExists: await fileExists(paths.configPath),
        serviceMode: "unknown",
        heartbeatAgeSeconds: -1,
        heartbeatFresh: false,
        message: "Proxy agent is not installed on this server yet."
      };
    }

    const result = await this.commandExecutor.runShell(`"${paths.agentPath}" status`);
    try {
      return JSON.parse(result.stdout) as RemoteStatus;
    } catch {
      throw new Error(`Unexpected status response: ${result.stdout || result.stderr}`);
    }
  }

  public async logs(lines = 120): Promise<string> {
    const paths = await this.resolvePaths();
    const result = await this.commandExecutor.runShell(`"${paths.agentPath}" logs ${lines}`);
    return result.stdout.trim();
  }

  public async exportNode(): Promise<string> {
    const paths = await this.resolvePaths();
    const result = await this.commandExecutor.runShell(`"${paths.agentPath}" export-node`);
    return result.stdout.trim();
  }

  public async getResolvedRoot(): Promise<string> {
    return (await this.resolvePaths()).root;
  }

  public async inspectEnvironment(): Promise<RemoteEnvironmentInfo> {
    const paths = await this.resolvePaths();
    const result = await this.commandExecutor.runShell(`
      ROOT=${shellQuote(paths.root)}
      has() { command -v "$1" >/dev/null 2>&1 && printf true || printf false; }
      sudo_ok=false
      if command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
        sudo_ok=true
      fi
      cat <<EOF
{"remoteRoot":"$ROOT","bash":$(has bash),"curl":$(has curl),"python3":$(has python3),"systemctl":$(has systemctl),"sudoNoPassword":$sudo_ok,"agentInstalled":$([[ -x "${paths.agentPath}" ]] && printf true || printf false),"singBoxInstalled":$([[ -x "${paths.binDir}/sing-box" ]] && printf true || printf false)}
EOF
    `);

    const parsed = JSON.parse(result.stdout) as Omit<RemoteEnvironmentInfo, "readyToInstall" | "note">;
    const readyToInstall = parsed.bash && parsed.curl && parsed.python3 && parsed.systemctl;
    return {
      ...parsed,
      readyToInstall,
      note: readyToInstall
        ? (parsed.sudoNoPassword
          ? "Environment looks ready. System-level service install is available."
          : "Environment looks ready. The extension will fall back to user-level systemd if passwordless sudo is unavailable.")
        : "Missing one or more required tools: bash, curl, python3, systemctl."
    };
  }

  private async resolvePaths(): Promise<ResolvedPaths> {
    const configuredRoot = vscode.workspace.getConfiguration("remoteProxyControl").get<string>("remoteRoot", "~/.remote-proxy-control");
    const root = expandHome(configuredRoot);

    if (!path.isAbsolute(root)) {
      this.outputChannel.appendLine(`Configured remoteRoot is not absolute after expansion, defaulting under home: ${configuredRoot}`);
    }

    const finalRoot = path.isAbsolute(root) ? root : path.join(os.homedir(), root);
    return {
      root: finalRoot,
      binDir: path.join(finalRoot, "bin"),
      stateDir: path.join(finalRoot, "state"),
      logsDir: path.join(finalRoot, "logs"),
      agentPath: path.join(finalRoot, "bin", "agent.sh"),
      configPath: path.join(finalRoot, "sing-box.json")
    };
  }
}

interface ResolvedPaths {
  root: string;
  binDir: string;
  stateDir: string;
  logsDir: string;
  agentPath: string;
  configPath: string;
}

function expandHome(rawPath: string): string {
  if (rawPath === "~") {
    return os.homedir();
  }

  if (rawPath.startsWith("~/")) {
    return path.join(os.homedir(), rawPath.slice(2));
  }

  return rawPath;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\"'\"'`)}'`;
}
