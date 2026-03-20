export interface SubscriptionRecord {
  id: string;
  label: string;
  kind: "url" | "raw";
  secretKey: string;
  importedAt: string;
  preview?: string;
}

export interface ProxyNode {
  type: "ss" | "trojan" | "vmess" | "vless" | "socks" | "http";
  tag: string;
  server: string;
  serverPort: number;
  method?: string;
  password?: string;
  uuid?: string;
  network?: string;
  tls?: boolean;
  serverName?: string;
  alpn?: string[];
  transportType?: string;
  path?: string;
  host?: string;
  headers?: Record<string, string>;
}

export interface ResolvedSubscription {
  record: SubscriptionRecord;
  content: string;
  nodes: ProxyNode[];
}

export interface SubscriptionPreview {
  recordId?: string;
  recordLabel?: string;
  nodeCount: number;
  firstNodeTag?: string;
  firstNodeType?: string;
  note?: string;
}

export interface RemoteStatus {
  installed: boolean;
  active: boolean;
  enabled: boolean;
  configExists: boolean;
  serviceMode: "system" | "user" | "unknown";
  heartbeatAgeSeconds?: number;
  heartbeatFresh: boolean;
  message?: string;
}

export interface RemoteEnvironmentInfo {
  remoteRoot?: string;
  bash: boolean;
  curl: boolean;
  python3: boolean;
  systemctl: boolean;
  sudoNoPassword: boolean;
  agentInstalled: boolean;
  singBoxInstalled: boolean;
  readyToInstall: boolean;
  note?: string;
}

export interface RemoteContextInfo {
  isRemoteSsh: boolean;
  remoteName?: string;
  hostLabel: string;
  authority?: string;
}

export interface SidebarState {
  remote: RemoteContextInfo;
  subscriptions: SubscriptionRecord[];
  selectedSubscriptionId?: string;
  subscriptionPreview?: SubscriptionPreview;
  environment?: RemoteEnvironmentInfo;
  status?: RemoteStatus;
  busy: boolean;
  lastAction?: string;
  lastLogs?: string;
  error?: string;
}
