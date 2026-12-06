// electron/services/scrcpyService.ts — Official Scrcpy Detector, Installer & Launcher
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import AdmZip from "adm-zip";
import type { DownloadProgressEvent } from "../../src/types/ipc";
import { ensureStorageDirs, TOOLS_DIR } from "./paths";

const SCRCPY_VERSION = "v3.2";
const SCRCPY_WIN64_URL = `https://github.com/Genymobile/scrcpy/releases/download/${SCRCPY_VERSION}/scrcpy-win64-${SCRCPY_VERSION}.zip`;

export const SCRCPY_PROFILE_ARGS: Record<"smooth" | "weak_wifi" | "quality", string[]> = {
  smooth: ["--max-size=1280", "--max-fps=30", "--video-bit-rate=4M", "--no-audio"],
  weak_wifi: ["--max-size=1024", "--max-fps=30", "--video-bit-rate=2M", "--no-audio"],
  quality: ["--max-fps=60", "--video-bit-rate=8M"]
};

export function findScrcpyExecutable(): string | null {
  const candidates: string[] = [
    path.join(TOOLS_DIR, "scrcpy", "scrcpy.exe"),
    path.join(process.cwd(), "scrcpy", "scrcpy.exe"),
    path.join(path.dirname(process.execPath), "scrcpy", "scrcpy.exe")
  ];

  if (fs.existsSync(TOOLS_DIR)) {
    for (const entry of fs.readdirSync(TOOLS_DIR)) {
      if (entry.toLowerCase().startsWith("scrcpy")) {
        candidates.push(path.join(TOOLS_DIR, entry, "scrcpy.exe"));
      }
    }
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  const pathDirs = (process.env.PATH || "").split(path.delimiter);
  for (const dir of pathDirs) {
    if (!dir) continue;
    const p = path.join(dir, "scrcpy.exe");
    if (fs.existsSync(p)) return p;
  }

  return null;
}

function downloadFileHttps(
  urlStr: string,
  dest: string,
  onProgress: (dl: number, total: number) => void,
  redirects = 5
): Promise<void> {
  return new Promise((resolve, reject) => {
    https
      .get(urlStr, { headers: { "User-Agent": "MiBoxKonsol/2.0" }, timeout: 30000 }, (res) => {
        const code = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
          res.resume();
          if (redirects <= 0) return reject(new Error("Çok fazla yönlendirme."));
          const next = new URL(res.headers.location, urlStr).toString();
          downloadFileHttps(next, dest, onProgress, redirects - 1).then(resolve, reject);
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          return reject(new Error(`Scrcpy indirilemedi (HTTP ${code}).`));
        }
        const total = Number(res.headers["content-length"] || 0);
        let dl = 0;
        const out = fs.createWriteStream(dest);
        res.on("data", (chunk: Buffer) => {
          dl += chunk.length;
          onProgress(dl, total);
        });
        res.pipe(out);
        out.on("finish", () => out.close(() => resolve()));
        res.on("error", reject);
        out.on("error", reject);
      })
      .on("error", reject);
  });
}

export async function ensureScrcpyInstalled(
  onProgress: (ev: DownloadProgressEvent) => void
): Promise<string> {
  const existing = findScrcpyExecutable();
  if (existing) return existing;

  ensureStorageDirs();
  const zipPath = path.join(TOOLS_DIR, `scrcpy-${crypto.randomUUID().slice(0, 8)}.zip`);
  try {
    await downloadFileHttps(SCRCPY_WIN64_URL, zipPath, (dl, total) => {
      onProgress({
        taskId: "scrcpy",
        label: "Scrcpy Kurulum Paketi",
        downloadedBytes: dl,
        totalBytes: total,
        percent: total > 0 ? Math.round((dl / total) * 100) : 0
      });
    });

    const targetDir = path.join(TOOLS_DIR, "scrcpy");
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.mkdirSync(targetDir, { recursive: true });

    const zip = new AdmZip(zipPath);
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      // Flatten top-level folder inside official scrcpy zip
      const parts = entry.entryName.split("/").filter(Boolean);
      const rel = parts.length > 1 ? parts.slice(1).join(path.sep) : parts[0];
      const outFile = path.join(targetDir, rel);
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, entry.getData());
    }

    const exe = path.join(targetDir, "scrcpy.exe");
    if (!fs.existsSync(exe)) {
      throw new Error("İndirilen Scrcpy arşivinde scrcpy.exe bulunamadı.");
    }
    return exe;
  } finally {
    if (fs.existsSync(zipPath)) {
      try { fs.unlinkSync(zipPath); } catch { /* ignore */ }
    }
  }
}

export async function launchScrcpy(
  target: string,
  adbPath: string,
  profile: "smooth" | "weak_wifi" | "quality",
  onProgress: (ev: DownloadProgressEvent) => void
): Promise<void> {
  if (!target) throw new Error("Scrcpy başlatmak için önce TV'ye bağlanın.");
  const scrcpyExe = await ensureScrcpyInstalled(onProgress);
  const args = ["-s", target, "--window-title", `MiBox Konsol · ${target}`, ...SCRCPY_PROFILE_ARGS[profile]];

  const env = { ...process.env };
  if (adbPath && fs.existsSync(adbPath)) {
    env.ADB = adbPath;
  }

  const child = spawn(scrcpyExe, args, {
    cwd: path.dirname(scrcpyExe),
    env,
    detached: true,
    stdio: "ignore",
    windowsHide: false
  });
  child.unref();
}
