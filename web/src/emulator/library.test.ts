import { describe, expect, it } from "vitest";
import { describeFailure, sizeWords, StorageBusy } from "./library";

describe("describeFailure", () => {
  it("calls only a browser that says it is full out of room", () => {
    expect(describeFailure(new DOMException("The quota has been exceeded.", "QuotaExceededError"))).toEqual({ kind: "room", name: "QuotaExceededError" });
  });

  it("says what else went wrong by the browser's own name, not as 'out of room'", () => {
    expect(describeFailure(new DOMException("The database connection is closing.", "InvalidStateError"))).toEqual({ kind: "other", name: "InvalidStateError" });
    expect(describeFailure(new DOMException("Internal error.", "UnknownError"))).toEqual({ kind: "other", name: "UnknownError" });
    expect(describeFailure("a string")).toEqual({ kind: "other", name: "Error" });
    expect(describeFailure(null)).toEqual({ kind: "other", name: "Error" });
  });

  it("tells another tab holding the storage apart", () => {
    expect(describeFailure(new StorageBusy()).kind).toBe("busy");
  });
});

describe("sizeWords", () => {
  it("reads in megabytes, then gigabytes", () => {
    expect(sizeWords(282_000_000)).toBe("282 MB");
    expect(sizeWords(900_000)).toBe("1 MB");
    expect(sizeWords(11_020_000_000)).toBe("11 GB");
    expect(sizeWords(4_500_000_000)).toBe("4.5 GB");
  });
});
