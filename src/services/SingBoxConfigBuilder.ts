import { ProxyNode } from "../types";

export class SingBoxConfigBuilder {
  public buildOutboundProxyConfig(node: ProxyNode): string {
    const outboundTag = "selected-out";
    const config = {
      log: {
        level: "info",
        timestamp: true
      },
      dns: {
        strategy: "prefer_ipv4",
        independent_cache: true
      },
      inbounds: [
        {
          type: "mixed",
          tag: "local-mixed",
          listen: "127.0.0.1",
          listen_port: 7890,
          sniff: true,
          set_system_proxy: false
        }
      ],
      outbounds: [
        this.toOutbound(node, outboundTag),
        {
          type: "direct",
          tag: "direct"
        },
        {
          type: "block",
          tag: "block"
        }
      ],
      route: {
        auto_detect_interface: true,
        final: outboundTag
      }
    };

    return JSON.stringify(config, null, 2);
  }

  private toOutbound(node: ProxyNode, tag: string): Record<string, unknown> {
    switch (node.type) {
      case "ss":
        return {
          type: "shadowsocks",
          tag,
          server: node.server,
          server_port: node.serverPort,
          method: node.method,
          password: node.password
        };
      case "trojan":
        return {
          type: "trojan",
          tag,
          server: node.server,
          server_port: node.serverPort,
          password: node.password,
          tls: buildTls(node)
        };
      case "vmess":
        return {
          type: "vmess",
          tag,
          server: node.server,
          server_port: node.serverPort,
          uuid: node.uuid,
          security: "auto",
          tls: node.tls ? buildTls(node) : undefined,
          transport: buildTransport(node)
        };
      case "vless":
        return {
          type: "vless",
          tag,
          server: node.server,
          server_port: node.serverPort,
          uuid: node.uuid,
          tls: node.tls ? buildTls(node) : undefined,
          transport: buildTransport(node)
        };
      case "socks":
        return {
          type: "socks",
          tag,
          server: node.server,
          server_port: node.serverPort,
          username: node.method,
          password: node.password
        };
      case "http":
        return {
          type: "http",
          tag,
          server: node.server,
          server_port: node.serverPort,
          username: node.method,
          password: node.password
        };
      default:
        throw new Error(`Unsupported node type: ${(node as { type?: string }).type}`);
    }
  }
}

function buildTls(node: ProxyNode): Record<string, unknown> | undefined {
  if (!node.tls) {
    return undefined;
  }

  return {
    enabled: true,
    server_name: node.serverName
  };
}

function buildTransport(node: ProxyNode): Record<string, unknown> | undefined {
  if (!node.network || node.network === "tcp") {
    return undefined;
  }

  if (node.network === "ws") {
    return {
      type: "ws",
      path: node.path,
      headers: node.host ? { Host: node.host } : node.headers
    };
  }

  return {
    type: node.network,
    path: node.path
  };
}
