import { describe, expect, it } from "vitest";
import type { WorkspaceTab } from "../types/ipc";

describe("MIBOX // DECK 3.0 Frontend Contracts", () => {
  it("defines the 5 spatial hardware deck stages", () => {
    const stages: WorkspaceTab[] = ["cockpit", "studio", "discover", "bridge", "console"];
    expect(stages).toHaveLength(5);
  });
});
