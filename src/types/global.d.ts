// src/types/global.d.ts
import type { MiboxBridgeApi } from "../bridge/tauriBridge";

declare global {
  interface Window {
    mibox: MiboxBridgeApi;
  }
}

export {};
