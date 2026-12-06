// electron/services/snapshotService.ts — Atomic Package State Snapshot & Diff Engine
import fs from "node:fs";
import path from "node:path";
import type { PackageInfo, SnapshotDiffItem, SnapshotSummary } from "../../src/types/ipc";
import type { AdbEngine } from "./adbEngine";
import { lookupPackageMeta } from "./debloatDb";
import { ensureStorageDirs, SNAPSHOT_DIR } from "./paths";
import { isValidPackageName } from "./sanitize";

const PREFIX = "mibox-snapshot-";
const SUFFIX = ".json";

export interface SnapshotPackageState {
  enabled: boolean;
  installedUser0: boolean;
}

export interface SnapshotDocument {
  label: string;
  created: string;
  target: string;
  packages: Record<string, SnapshotPackageState>;
}

export function sanitizeSnapshotLabel(raw: string): string {
  const clean = String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return clean || "yedek";
}

export function computeSnapshotDiff(
  doc: SnapshotDocument,
  livePackages: PackageInfo[]
): SnapshotDiffItem[] {
  const liveMap = new Map<string, PackageInfo>();
  for (const p of livePackages) liveMap.set(p.pkg, p);

  const diffs: SnapshotDiffItem[] = [];
  for (const [pkg, desired] of Object.entries(doc.packages)) {
    if (!isValidPackageName(pkg)) continue;
    const meta = lookupPackageMeta(pkg);
    if (meta.category === "dokunma") continue;

    const current = liveMap.get(pkg);
    if (!current) continue;

    const curStateStr = !current.installedUser0 ? "Kaldırılmış" : current.enabled ? "Etkin" : "Devre Dışı";
    const desStateStr = !desired.installedUser0 ? "Kaldırılmış" : desired.enabled ? "Etkin" : "Devre Dışı";
    if (curStateStr === desStateStr) continue;

    let action: SnapshotDiffItem["action"];
    if (!desired.installedUser0) {
      action = "uninstall";
    } else if (!current.installedUser0) {
      action = "restore";
    } else if (desired.enabled) {
      action = "enable";
    } else {
      action = "disable";
    }

    diffs.push({
      pkg,
      name: current.name || meta.name,
      fromState: curStateStr,
      toState: desStateStr,
      action
    });
  }

  return diffs;
}

export class SnapshotService {
  list(): SnapshotSummary[] {
    ensureStorageDirs();
    const files = fs.readdirSync(SNAPSHOT_DIR).filter((f) => f.startsWith(PREFIX) && f.endsWith(SUFFIX));
    const out: SnapshotSummary[] = [];

    for (const fileName of files) {
      try {
        const doc = this.read(fileName);
        out.push({
          fileName,
          label: doc.label || fileName.slice(PREFIX.length, -SUFFIX.length),
          created: doc.created,
          target: doc.target,
          packageCount: Object.keys(doc.packages).length
        });
      } catch {
        // Skip malformed file
      }
    }
    return out.sort((a, b) => b.created.localeCompare(a.created));
  }

  private resolveSafePath(fileName: string): string {
    if (
      typeof fileName !== "string" ||
      fileName.includes("/") ||
      fileName.includes("\\") ||
      !fileName.startsWith(PREFIX) ||
      !fileName.endsWith(SUFFIX)
    ) {
      throw new Error("Geçersiz durum yedeği (snapshot) dosya adı.");
    }
    return path.join(SNAPSHOT_DIR, fileName);
  }

  read(fileName: string): SnapshotDocument {
    const full = this.resolveSafePath(fileName);
    const raw = JSON.parse(fs.readFileSync(full, "utf-8"));
    if (!raw || typeof raw !== "object" || !raw.packages || typeof raw.packages !== "object") {
      throw new Error("Bozuk durum yedeği şeması.");
    }
    return raw as SnapshotDocument;
  }

  async capture(adb: AdbEngine, rawLabel: string): Promise<SnapshotSummary> {
    ensureStorageDirs();
    const pkgs = await adb.listPackages();
    const label = sanitizeSnapshotLabel(rawLabel);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const fileName = `${PREFIX}${label}-${stamp}${SUFFIX}`;

    const packages: Record<string, SnapshotPackageState> = {};
    for (const p of pkgs) {
      packages[p.pkg] = {
        enabled: p.enabled,
        installedUser0: p.installedUser0
      };
    }

    const doc: SnapshotDocument = {
      label,
      created: new Date().toISOString(),
      target: adb.getTarget(),
      packages
    };

    const tmpPath = path.join(SNAPSHOT_DIR, `.tmp-${Date.now()}.json`);
    const finalPath = path.join(SNAPSHOT_DIR, fileName);
    fs.writeFileSync(tmpPath, JSON.stringify(doc, null, 2), "utf-8");
    fs.renameSync(tmpPath, finalPath);

    return {
      fileName,
      label,
      created: doc.created,
      target: doc.target,
      packageCount: pkgs.length
    };
  }

  delete(fileName: string): void {
    const full = this.resolveSafePath(fileName);
    if (fs.existsSync(full)) fs.unlinkSync(full);
  }

  async previewDiff(adb: AdbEngine, fileName: string): Promise<SnapshotDiffItem[]> {
    const doc = this.read(fileName);
    const live = await adb.listPackages();
    return computeSnapshotDiff(doc, live);
  }

  async apply(adb: AdbEngine, fileName: string): Promise<{ applied: number; failed: string[] }> {
    const diffs = await this.previewDiff(adb, fileName);
    let applied = 0;
    const failed: string[] = [];

    for (const item of diffs) {
      try {
        if (item.action === "restore") {
          await adb.restorePackage(item.pkg);
        } else if (item.action === "uninstall") {
          await adb.uninstallUser0(item.pkg);
        } else if (item.action === "enable") {
          await adb.setPackageEnabled(item.pkg, true);
        } else if (item.action === "disable") {
          await adb.setPackageEnabled(item.pkg, false);
        }
        applied++;
      } catch (err) {
        failed.push(`${item.pkg}: ${(err as Error).message}`);
      }
    }
    return { applied, failed };
  }
}
