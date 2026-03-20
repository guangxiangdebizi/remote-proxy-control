import { spawn } from "node:child_process";

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class LocalCommandExecutor {
  public async run(command: string, args: string[]): Promise<CommandResult> {
    return new Promise<CommandResult>((resolve, reject) => {
      const child = spawn(command, args, {
        windowsHide: true
      });

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (chunk: Buffer | string) => {
        stdout += chunk.toString();
      });

      child.stderr.on("data", (chunk: Buffer | string) => {
        stderr += chunk.toString();
      });

      child.on("error", reject);
      child.on("close", (code) => {
        const result: CommandResult = {
          code: code ?? -1,
          stdout,
          stderr
        };

        if (result.code !== 0) {
          reject(new Error(stderr.trim() || stdout.trim() || `${command} exited with code ${result.code}`));
          return;
        }

        resolve(result);
      });
    });
  }

  public async runShell(script: string): Promise<CommandResult> {
    return this.run("bash", ["-lc", script]);
  }
}
