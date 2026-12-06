// electron/services/sanitize.ts — Privacy-Safe Log & Diagnostics Sanitizer
import os from "node:os";

const IPV4_PORT_RE = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g;
const SERIAL_TOKEN_RE = /\b[A-Z0-9]{10,20}\b/g;

export function sanitizeText(input: string, extraSecrets: string[] = []): string {
  if (!input) return "";
  let out = String(input);

  const username = os.userInfo().username;
  if (username && username.length >= 2) {
    const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "<kullanici>");
  }

  for (const secret of extraSecrets) {
    if (secret && secret.trim().length >= 3) {
      const esc = secret.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(esc, "gi"), "<cihaz>");
    }
  }

  out = out.replace(IPV4_PORT_RE, (match) => {
    if (match === "127.0.0.1" || match === "0.0.0.0" || match === "8.8.8.8" || match === "1.1.1.1") {
      return match;
    }
    const hasPort = match.includes(":");
    return hasPort ? "<yerel-ip>:<port>" : "<yerel-ip>";
  });

  out = out.replace(SERIAL_TOKEN_RE, (tok) => {
    if (/^[A-Z]+$/.test(tok)) return tok; // Normal uppercase words likeSELFTEST_OK
    return "<seri-no>";
  });

  return out;
}

export function isValidPackageName(pkg: string): boolean {
  if (typeof pkg !== "string") return false;
  const trimmed = pkg.trim();
  if (!trimmed || trimmed.length > 180 || trimmed.includes(":")) return false;
  return /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(trimmed);
}

export function isValidHostOrTarget(target: string): boolean {
  if (typeof target !== "string") return false;
  const t = target.trim();
  if (!t || t.length > 255) return false;
  return /^[A-Za-z0-9._:-]+$/.test(t);
}
