// electron/services/networkService.ts — Concurrent LAN ADB Discovery
import net from "node:net";
import os from "node:os";
import type { LanHostResult } from "../../src/types/ipc";

export function detectLocalSubnetPrefix(): string {
  const interfaces = os.networkInterfaces();
  for (const list of Object.values(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === "IPv4" && !iface.internal && !iface.address.startsWith("169.254.")) {
        const parts = iface.address.split(".");
        if (parts.length === 4) {
          return `${parts[0]}.${parts[1]}.${parts[2]}.`;
        }
      }
    }
  }
  return "192.168.1.";
}

function probeTcpPort(ip: string, port: number, timeoutMs: number): Promise<LanHostResult | null> {
  return new Promise((resolve) => {
    const start = performance.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (hit: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (hit) {
        resolve({
          ip,
          port,
          latencyMs: Math.max(1, Math.round(performance.now() - start))
        });
      } else {
        resolve(null);
      }
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
    socket.connect(port, ip);
  });
}

export async function scanLanAdbHosts(
  subnetPrefix: string,
  fromHost = 1,
  toHost = 254,
  port = 5555,
  concurrency = 42,
  timeoutMs = 380
): Promise<LanHostResult[]> {
  const cleanPrefix = subnetPrefix.trim().endsWith(".") ? subnetPrefix.trim() : `${subnetPrefix.trim()}.`;
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}\.$/.test(cleanPrefix)) {
    throw new Error("Geçerli bir yerel ağ öneki girin (örn. 192.168.1.).");
  }

  const start = Math.max(1, Math.min(254, Math.round(fromHost)));
  const end = Math.max(start, Math.min(254, Math.round(toHost)));
  const queue: string[] = [];
  for (let i = start; i <= end; i++) {
    queue.push(`${cleanPrefix}${i}`);
  }

  const found: LanHostResult[] = [];
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      const ip = queue[cursor++];
      const res = await probeTcpPort(ip, port, timeoutMs);
      if (res) found.push(res);
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, () => worker());
  await Promise.all(workers);

  return found.sort((a, b) => a.latencyMs - b.latencyMs);
}
