import { afterEach, describe, expect, it } from "vitest";
import { addSecret, log, redact, removeSecret, setLogSink, type LogKind } from "../src/log";

afterEach(() => setLogSink(null));

describe("redact", () => {
  it("replaces every registered secret, wherever it appears", () => {
    addSecret("phone-key-123456");
    expect(redact("key phone-key-123456 and again phone-key-123456")).toBe("key <redacted> and again <redacted>");
    removeSecret("phone-key-123456");
    expect(redact("phone-key-123456")).toBe("phone-key-123456");
  });

  it("ignores secrets too short to be real (they would blank out ordinary words)", () => {
    addSecret("abc");
    expect(redact("abc abcdef")).toBe("abc abcdef");
  });

  it("scrubs QR tickets and tokens in links even when they weren't registered", () => {
    expect(redact("open http://192.168.1.5:47800/#p=SECRETTICKET now")).toBe("open http://192.168.1.5:47800/#p=<redacted> now");
    expect(redact("GET /x?a=1&t=SECRET&b=2")).toBe("GET /x?a=1&t=<redacted>&b=2");
  });
});

describe("log", () => {
  it("sends redacted lines with their kind to the sink", () => {
    const got: [string, LogKind][] = [];
    setLogSink((text, kind) => got.push([text, kind]));
    addSecret("lcu-password-xyz");
    log.warn("login with", "lcu-password-xyz");
    log.plain("QR #p=abcdef");
    log.plain("QR #p=abcdef", true);
    removeSecret("lcu-password-xyz");
    expect(got[0]![1]).toBe("warn");
    expect(got[0]![0]).toMatch(/^\[\d\d:\d\d:\d\d\] WARN login with <redacted>$/);
    expect(got[1]).toEqual(["QR #p=<redacted>", "plain"]);
    expect(got[2]).toEqual(["QR #p=abcdef", "plain"]);
  });

  it("prints errors as their message and objects as JSON", () => {
    const got: string[] = [];
    setLogSink((text) => got.push(text));
    log.info(new Error("boom"), { a: 1 });
    expect(got[0]).toMatch(/ boom \{"a":1\}$/);
  });
});
