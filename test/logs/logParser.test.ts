import { describe, it, expect } from "vitest";
import { parseAnsiLog, type LogLine, type AnsiSpan } from "../../src/logs/logParser";

describe("parseAnsiLog", () => {
  it("parses plain text lines", () => {
    const result = parseAnsiLog("line one\nline two\n");
    expect(result).toHaveLength(2);
    expect(result[0].spans).toEqual([{ text: "line one", style: undefined }]);
    expect(result[1].spans).toEqual([{ text: "line two", style: undefined }]);
  });

  it("parses ANSI color codes", () => {
    const result = parseAnsiLog("\x1b[32mgreen text\x1b[0m normal");
    expect(result[0].spans).toHaveLength(2);
    expect(result[0].spans[0].text).toBe("green text");
    expect(result[0].spans[0].style?.foreground).toBe(2);
    expect(result[0].spans[1].text).toBe(" normal");
    expect(result[0].spans[1].style).toBeUndefined();
  });

  it("parses bold ANSI codes", () => {
    const result = parseAnsiLog("\x1b[1;31mred bold\x1b[0m");
    expect(result[0].spans[0].style?.bold).toBe(true);
    expect(result[0].spans[0].style?.foreground).toBe(1);
  });

  it("detects group markers", () => {
    const result = parseAnsiLog("##[group]Section Start\nsome content\n##[endgroup]");
    expect(result[0].groupStart).toBe(true);
    expect(result[0].groupName).toBe("Section Start");
    expect(result[2].groupEnd).toBe(true);
  });

  it("handles empty input", () => {
    const result = parseAnsiLog("");
    expect(result).toHaveLength(0);
  });

  it("handles lines with only ANSI codes (no text)", () => {
    const result = parseAnsiLog("\x1b[0m");
    expect(result).toHaveLength(1);
    expect(result[0].spans).toEqual([]);
  });

  it("parses 8-bit color codes", () => {
    const result = parseAnsiLog("\x1b[38;5;214morange\x1b[0m");
    expect(result[0].spans[0].style?.foreground256).toBe(214);
  });
});
