import * as vscode from "vscode";
import { RemoteProxyController } from "./controllers/RemoteProxyController";
import { LocalCommandExecutor } from "./services/LocalCommandExecutor";
import { RemoteAgentService } from "./services/RemoteAgentService";
import { SingBoxConfigBuilder } from "./services/SingBoxConfigBuilder";
import { SubscriptionService } from "./services/SubscriptionService";
import { SidebarViewProvider } from "./views/SidebarViewProvider";

let controller: RemoteProxyController | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const outputChannel = vscode.window.createOutputChannel("Remote Proxy Control");
  const commandExecutor = new LocalCommandExecutor();
  const subscriptionService = new SubscriptionService(context);
  const remoteAgentService = new RemoteAgentService(context, commandExecutor, outputChannel);
  const configBuilder = new SingBoxConfigBuilder();

  let sidebarProvider: SidebarViewProvider | undefined;

  controller = new RemoteProxyController(
    context,
    outputChannel,
    subscriptionService,
    remoteAgentService,
    configBuilder,
    () => sidebarProvider?.render()
  );

  sidebarProvider = new SidebarViewProvider(context.extensionUri, () => controller!.getState(), async (message) => {
    await controller?.handleMessage(message);
  });

  context.subscriptions.push(
    outputChannel,
    controller,
    vscode.window.registerWebviewViewProvider(SidebarViewProvider.viewType, sidebarProvider),
    ...controller.registerCommands()
  );

  await controller.initialize();
}

export function deactivate(): void {
  controller?.dispose();
}
