// src/types/global.d.ts
import type { MiboxBridgeApi } from "../../electron/preload";

declare global {
  interface Window {
    mibox: MiboxBridgeApi;
  }
}

export {};
