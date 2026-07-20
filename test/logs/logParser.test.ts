import { describe, it, expect } from "vitest";
import { parseAnsiLog, stripCommandMarkers, type LogLine, type AnsiSpan } from "../../src/logs/logParser";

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

  it("colors ##[section] markers and strips the marker, keeping the timestamp uncolored", () => {
    const result = parseAnsiLog("2026-07-18T19:39:02.35Z ##[section]Starting: Build");
    expect(result[0].spans).toEqual([
      { text: "2026-07-18T19:39:02.35Z ", style: undefined },
      { text: "Starting: Build", style: { foreground: 6, bold: true } },
    ]);
  });

  it("colors ##[command] (blue), ##[warning] (yellow), ##[error] (red) markers", () => {
    const result = parseAnsiLog(
      "ts ##[command]/usr/bin/bash\nts ##[warning]careful\nts ##[error]boom"
    );
    expect(result[0].spans[1].style).toEqual({ foreground: 4 });
    expect(result[1].spans[1].style).toEqual({ foreground: 3 });
    expect(result[2].spans[1].style).toEqual({ foreground: 1, bold: true });
  });

  it("detects group markers even when prefixed by a timestamp", () => {
    const result = parseAnsiLog(
      "2026-07-18T19:39:02.35Z ##[group]Build and Deploy Job\n2026-07-18T19:39:04.87Z ##[endgroup]"
    );
    expect(result[0].groupStart).toBe(true);
    expect(result[0].groupName).toBe("Build and Deploy Job");
    expect(result[1].groupEnd).toBe(true);
  });

  it("handles Windows CRLF line endings (real Azure DevOps logs)", () => {
    const result = parseAnsiLog(
      "2026-07-18T19:39:02.35Z ##[section]Starting: Build\r\n2026-07-18T19:39:03.00Z ##[group]My Group\r\n"
    );
    // Section colored, marker stripped, trailing \r removed so offsets align.
    expect(result[0].spans).toEqual([
      { text: "2026-07-18T19:39:02.35Z ", style: undefined },
      { text: "Starting: Build", style: { foreground: 6, bold: true } },
    ]);
    // Group detection must survive the CRLF terminator.
    expect(result[1].groupStart).toBe(true);
    expect(result[1].groupName).toBe("My Group");
  });
});

describe("stripCommandMarkers", () => {
  it("removes ##[...] markers but keeps surrounding text", () => {
    expect(stripCommandMarkers("ts ##[section]Starting")).toBe("ts Starting");
    expect(stripCommandMarkers("ts ##[group]Name")).toBe("ts Name");
    expect(stripCommandMarkers("ts ##[endgroup]")).toBe("ts ");
  });

  it("leaves lines without markers untouched", () => {
    expect(stripCommandMarkers("just a normal log line")).toBe("just a normal log line");
  });
});
