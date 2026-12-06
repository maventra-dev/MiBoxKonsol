// electron/services/streamService.ts — Live Logcat Stream & Screen Recording Controller
import { type ChildProcess, spawn } from "node:child_process";
import path from "node:path";
import type { AdbEngine } from "./adbEngine";
import { ensureStorageDirs, SCREENSHOT_DIR } from "./paths";

export class StreamService {
  private logcatProc: ChildProcess | null = null;
  private recordProc: ChildProcess | null = null;
  private remoteRecordPath = "";

  startLogcat(adb: AdbEngine, onLines: (lines: string[]) => void): void {
    this.stopLogcat();
    const bin = adb.getAdbPath();
    const target = adb.getTarget();
    if (!bin || !target) {
      throw new Error("Logcat akışı için önce cihaza bağlanın.");
    }

    const proc = spawn(bin, ["-s", target, "logcat", "-v", "time"], { windowsHide: true });
    this.logcatProc = proc;

    let buffer = "";
    let pendingLines: string[] = [];
    const flushTimer = setInterval(() => {
      if (pendingLines.length > 0) {
        const batch = pendingLines;
        pendingLines = [];
        onLines(batch);
      }
    }, 150);

    proc.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf-8");
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() || "";
      for (const line of parts) {
        if (line.trim()) pendingLines.push(line);
      }
      if (pendingLines.length > 600) {
        pendingLines = pendingLines.slice(-600);
      }
    });

    proc.on("close", () => {
      clearInterval(flushTimer);
      if (this.logcatProc === proc) this.logcatProc = null;
    });
    proc.on("error", () => {
      clearInterval(flushTimer);
      if (this.logcatProc === proc) this.logcatProc = null;
    });
  }

  stopLogcat(): void {
    if (this.logcatProc) {
      try { this.logcatProc.kill(); } catch { /* ignore */ }
      this.logcatProc = null;
    }
  }

  async clearLogcat(adb: AdbEngine): Promise<void> {
    await adb.runTargetAdb(["logcat", "-c"], 6000);
  }

  startScreenRecord(adb: AdbEngine, maxSeconds = 60): void {
    if (this.recordProc) {
      throw new Error("Ekran kaydı zaten devam ediyor.");
    }
    const bin = adb.getAdbPath();
    const target = adb.getTarget();
    if (!bin || !target) throw new Error("Cihaz bağlı değil.");

    const dur = Math.max(5, Math.min(180, Math.round(maxSeconds)));
    this.remoteRecordPath = `/sdcard/mibox-rec-${Date.now()}.mp4`;
    const proc = spawn(
      bin,
      ["-s", target, "shell", "screenrecord", "--bit-rate", "6000000", "--time-limit", String(dur), this.remoteRecordPath],
      { windowsHide: true }
    );
    this.recordProc = proc;
    proc.on("close", () => {
      if (this.recordProc === proc) this.recordProc = null;
    });
  }

  isRecording(): boolean {
    return Boolean(this.recordProc);
  }

  async stopAndPullScreenRecord(adb: AdbEngine): Promise<string> {
    const remote = this.remoteRecordPath;
    if (this.recordProc) {
      await adb.runShell("pkill -INT screenrecord 2>/dev/null || killall -2 screenrecord 2>/dev/null", 5000, false).catch(() => null);
      await new Promise((r) => setTimeout(r, 1200));
      if (this.recordProc) {
        try { this.recordProc.kill(); } catch { /* ignore */ }
        this.recordProc = null;
      }
    }
    if (!remote) throw new Error("Aktif ekran kaydı bulunamadı.");
    this.remoteRecordPath = "";

    ensureStorageDirs();
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const localMp4 = path.join(SCREENSHOT_DIR, `mibox-video-${stamp}.mp4`);
    await adb.pullFile(remote, localMp4);
    await adb.deleteRemote(remote).catch(() => null);
    return localMp4;
  }

  disposeAll(): void {
    this.stopLogcat();
    if (this.recordProc) {
      try { this.recordProc.kill(); } catch { /* ignore */ }
      this.recordProc = null;
    }
  }
}
