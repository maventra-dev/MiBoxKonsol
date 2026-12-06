import { describe, expect, it } from "vitest";
import {
  canSafelyDisableStockLauncher,
  parseAdbDevices,
  parseBluetoothDevices,
  parseDfData,
  parseDisplayInfo,
  parseDumpsysPackage,
  parseGetPropMap,
  parseLsLa,
  parseMemInfo,
  parseTopProcesses,
  shQuote
} from "../electron/services/adbEngine";
import { isValidHostOrTarget, isValidPackageName, sanitizeText } from "../electron/services/sanitize";

describe("ADB Output Parsers & Sanitizer", () => {
  it("parses `adb devices -l` accurately", () => {
    const raw = [
      "List of devices attached",
      "192.168.1.45:5555      device product:oneday model:MIBOX4 device:oneday transport_id:3",
      "emulator-5554          unauthorized"
    ].join("\n");

    const list = parseAdbDevices(raw);
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({
      serial: "192.168.1.45:5555",
      state: "device",
      model: "MIBOX4",
      product: "oneday",
      transportId: "3"
    });
    expect(list[1].state).toBe("unauthorized");
  });

  it("parses `getprop`, `/proc/meminfo`, and `df -k /data`", () => {
    const props = parseGetPropMap("[ro.product.model]: [Mi Box S]\n[ro.build.version.release]: [12]");
    expect(props["ro.product.model"]).toBe("Mi Box S");
    expect(props["ro.build.version.release"]).toBe("12");

    const mem = parseMemInfo("MemTotal:        2048000 kB\nMemFree:          200000 kB\nMemAvailable:     921600 kB\n");
    expect(mem.totalMb).toBe(2000);
    expect(mem.availMb).toBe(900);
    expect(mem.usedMb).toBe(1100);
    expect(mem.percent).toBe(55);

    const df = parseDfData("Filesystem     1K-blocks    Used Available Use% Mounted on\n/dev/block/dm-2  5767168 2883584   2883584  50% /data");
    expect(df.totalGb).toBe(5.5);
    expect(df.usedGb).toBe(2.75);
    expect(df.percent).toBe(50);
  });

  it("parses `ls -la` directory entries and sorts directories first", () => {
    const ls = [
      "total 24",
      "drwxrwx--x  2 root sdcard_rw    4096 2026-10-01 12:00 .",
      "drwxrwx--x 12 root sdcard_rw    4096 2026-10-01 12:00 ..",
      "-rw-rw----  1 root sdcard_rw 1048576 2026-10-02 15:30 test.apk",
      "drwxrwx--x  4 root sdcard_rw    4096 2026-10-02 14:10 Download"
    ].join("\n");

    const entries = parseLsLa(ls, "/sdcard");
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ name: "Download", path: "/sdcard/Download", isDir: true });
    expect(entries[1]).toMatchObject({ name: "test.apk", path: "/sdcard/test.apk", isDir: false, sizeBytes: 1048576 });
  });

  it("parses display resolution, DPI and refresh rate", () => {
    const disp = parseDisplayInfo(
      "Physical size: 3840x2160\nOverride size: 1920x1080",
      "Physical density: 320",
      "  mBaseDisplayInfo=DisplayInfo{..., fps=59.94006, ...}"
    );
    expect(disp.physicalRes).toBe("3840x2160");
    expect(disp.activeRes).toBe("1920x1080");
    expect(disp.activeDpi).toBe("320 dpi");
    expect(disp.refreshRate).toBe("60 Hz");
  });

  it("validates package/host names and sanitizes private IPs", () => {
    expect(isValidPackageName("org.smarttube.stable")).toBe(true);
    expect(isValidPackageName("com.android.shell;rm -rf")).toBe(false);
    expect(isValidHostOrTarget("192.168.1.25:5555")).toBe(true);
    expect(isValidHostOrTarget("bad host; echo")).toBe(false);
    expect(shQuote("a'b")).toBe("'a'\\''b'");

    const masked = sanitizeText("Connected to 192.168.1.88:5555 on device", ["MYSECRET99"]);
    expect(masked).toContain("<yerel-ip>:<port>");
    expect(masked).not.toContain("192.168.1.88");
  });

  it("parses `ps` RSS memory table and strips kernel/daemon threads", () => {
    const rawPs = [
      "PID   USER     RSS    NAME",
      "2     root     0      [kthreadd]",
      "410   system   18432  /system/bin/surfaceflinger",
      "2811  u0_a84   245760 org.xbmc.kodi:service",
      "3102  u0_a71   131072 com.spocky.projengmenu"
    ].join("\n");

    const procs = parseTopProcesses(rawPs);
    expect(procs).toHaveLength(2);
    expect(procs[0]).toEqual({ pid: 2811, user: "u0_a84", rssKb: 245760, pkg: "org.xbmc.kodi" });
    expect(procs[1]).toEqual({ pid: 3102, user: "u0_a71", rssKb: 131072, pkg: "com.spocky.projengmenu" });
  });

  it("enforces stock launcher lockout safety guard before disabling Google TV Launcher", () => {
    expect(
      canSafelyDisableStockLauncher([
        { pkg: "com.google.android.tvlauncher", isStock: true, enabled: true },
        { pkg: "com.spocky.projengmenu", isStock: false, enabled: false }
      ])
    ).toBe(false);

    expect(
      canSafelyDisableStockLauncher([
        { pkg: "com.google.android.tvlauncher", isStock: true, enabled: true },
        { pkg: "com.spocky.projengmenu", isStock: false, enabled: true }
      ])
    ).toBe(true);
  });

  it("parses `dumpsys package` X-Ray version, SDK, APK size, and runtime permissions", () => {
    const dump = [
      "Packages:",
      "  Package [org.smarttube.stable] (abc123):",
      "    versionCode=795 minSdk=21 targetSdk=34",
      "    versionName=25.40",
      "    installerPackageName=null",
      "    firstInstallTime=2026-08-12 19:10:00",
      "    lastUpdateTime=2026-11-30 21:05:10",
      "    runtime permissions:",
      "      android.permission.RECORD_AUDIO: granted=true, flags=[ USER_SET ]",
      "      android.permission.READ_EXTERNAL_STORAGE: granted=false, flags=[]"
    ].join("\n");

    const info = parseDumpsysPackage(
      "org.smarttube.stable",
      "SmartTube",
      dump,
      "package:/data/app/org.smarttube.stable/base.apk\n",
      "26214400\n"
    );

    expect(info.versionName).toBe("25.40");
    expect(info.versionCode).toBe("795");
    expect(info.minSdk).toBe("21");
    expect(info.targetSdk).toBe("34");
    expect(info.installer).toBe("ADB / Sideload");
    expect(info.apkSizeMb).toBe(25);
    expect(info.grantedPermissions).toContain("android.permission.RECORD_AUDIO");
    expect(info.deniedPermissions).toContain("android.permission.READ_EXTERNAL_STORAGE");
  });

  it("parses `dumpsys bluetooth_manager` bonded and connected accessories", () => {
    const btRaw = [
      "Bluetooth Status",
      "  enabled: true",
      "  state: ON",
      "Bonded devices:",
      "  AA:11:22:33:44:55 [BR/EDR] Xiaomi Voice Remote (connected)",
      "  BB:66:77:88:99:00 [LE] Xbox Wireless Controller"
    ].join("\n");

    const bt = parseBluetoothDevices(btRaw);
    expect(bt.enabled).toBe(true);
    expect(bt.devices).toHaveLength(2);
    expect(bt.devices[0]).toMatchObject({
      mac: "AA:11:22:33:44:55",
      name: "Xiaomi Voice Remote",
      connected: true
    });
    expect(bt.devices[1].connected).toBe(false);
  });
});
