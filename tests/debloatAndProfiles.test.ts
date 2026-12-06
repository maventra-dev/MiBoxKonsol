import { describe, expect, it } from "vitest";
import { DEBLOAT_PROFILES, lookupPackageMeta, validateProfileSafety } from "../electron/services/debloatDb";
import { computeSnapshotDiff, sanitizeSnapshotLabel } from "../electron/services/snapshotService";
import type { PackageInfo } from "../src/types/ipc";

describe("Debloat DB, Profiles & Snapshot Diffing", () => {
  it("rejects critical/risky packages from automated profiles", () => {
    for (const prof of DEBLOAT_PROFILES) {
      const check = validateProfileSafety(prof.key);
      expect(check.rejected).toEqual([]);
      expect(check.valid.length).toBeGreaterThan(0);
    }
  });

  it("maps UAD tiers, vendor lists, and reverse dependencies properly", () => {
    const bluetooth = lookupPackageMeta("com.android.bluetooth");
    expect(bluetooth.category).toBe("dokunma");
    expect(bluetooth.uadRemoval).toBe("Unsafe");
    expect(bluetooth.uadList).toBe("Aosp");

    const tvCore = lookupPackageMeta("com.google.android.tv");
    expect(tvCore.neededBy).toContain("com.google.android.tvlauncher");
  });

  it("computes snapshot diffs while skipping critical `dokunma` packages", () => {
    expect(sanitizeSnapshotLabel("Temizlik Öncesi #1!")).toBe("Temizlik-ncesi-1");

    const live: PackageInfo[] = [
      {
        pkg: "com.xm.webcontent",
        name: "Xiaomi Web Reklam",
        description: "",
        isSystem: true,
        enabled: false,
        installedUser0: false,
        isProtected: false,
        category: "guvenli",
        uadRemoval: "Recommended",
        uadList: "Oem",
        neededBy: []
      },
      {
        pkg: "com.android.bluetooth",
        name: "Bluetooth",
        description: "",
        isSystem: true,
        enabled: true,
        installedUser0: true,
        isProtected: true,
        category: "dokunma",
        uadRemoval: "Unsafe",
        uadList: "Aosp",
        neededBy: []
      }
    ];

    const diffs = computeSnapshotDiff(
      {
        label: "ilk",
        created: "2026-12-06T00:00:00Z",
        target: "tv",
        packages: {
          "com.xm.webcontent": { enabled: true, installedUser0: true },
          "com.android.bluetooth": { enabled: false, installedUser0: false }
        }
      },
      live
    );

    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({
      pkg: "com.xm.webcontent",
      action: "restore"
    });
  });
});
