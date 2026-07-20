export interface AnsiStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  foreground?: number;
  background?: number;
  foreground256?: number;
  background256?: number;
}

export interface AnsiSpan {
  text: string;
  style: AnsiStyle | undefined;
}

export interface LogLine {
  spans: AnsiSpan[];
  groupStart?: boolean;
  groupEnd?: boolean;
  groupName?: string;
  lineNumber: number;
}

const ANSI_REGEX = /\x1b\[([0-9;]*)m/g;

// Azure DevOps stored logs don't use ANSI escape codes for structure — instead
// every line is prefixed with an ISO-8601 timestamp and important lines carry a
// "##[<kind>]" command marker (e.g. "2026-07-18T19:39:02.35Z ##[section]Starting...").
// These markers drive both the colouring and the collapsible group folding.
const MARKER_KINDS = "section|command|warning|error|debug|group|endgroup";
const MARKER_DETECT = new RegExp(`##\\[(${MARKER_KINDS})\\](.*)$`);
const MARKER_STRIP = new RegExp(`##\\[(?:${MARKER_KINDS})\\]`, "g");

// Per-marker line colours, expressed against the shared 16-colour ANSI palette
// used by the decoration provider (indices 0-7, plus 8-bit codes for greys).
const MARKER_STYLES: Record<string, AnsiStyle> = {
  section: { foreground: 6, bold: true }, // cyan, bold
  group: { foreground: 6, bold: true }, // cyan, bold
  command: { foreground: 4 }, // blue
  warning: { foreground: 3 }, // yellow
  error: { foreground: 1, bold: true }, // red, bold
  debug: { foreground256: 245 }, // grey
  endgroup: { foreground256: 245 }, // grey
};

function stripAnsiCodes(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

/**
 * Remove Azure DevOps "##[<kind>]" command markers from log text, leaving the
 * surrounding timestamp and message intact. The document content provider and
 * the decoration parser must strip identically so character offsets stay aligned.
 */
export function stripCommandMarkers(text: string): string {
  return text.replace(MARKER_STRIP, "");
}

function parseStyle(codes: number[]): Partial<AnsiStyle> {
  const style: AnsiStyle = {};
  let i = 0;
  while (i < codes.length) {
    const code = codes[i];
    if (code === 0) {
      return {};
    } else if (code === 1) {
      style.bold = true;
    } else if (code === 3) {
      style.italic = true;
    } else if (code === 4) {
      style.underline = true;
    } else if (code >= 30 && code <= 37) {
      style.foreground = code - 30;
    } else if (code >= 40 && code <= 47) {
      style.background = code - 40;
    } else if (code === 38 && codes[i + 1] === 5) {
      style.foreground256 = codes[i + 2];
      i += 2;
    } else if (code === 48 && codes[i + 1] === 5) {
      style.background256 = codes[i + 2];
      i += 2;
    }
    i++;
  }
  return style;
}

function mergeStyle(current: AnsiStyle | undefined, update: Partial<AnsiStyle>): AnsiStyle | undefined {
  if (Object.keys(update).length === 0) {
    return undefined;
  }
  if (!current) {
    return { ...update } as AnsiStyle;
  }
  return { ...current, ...update };
}

function hasStyleProperties(style: AnsiStyle | undefined): boolean {
  if (!style) {
    return false;
  }
  return Object.keys(style).length > 0;
}

export function parseAnsiLog(raw: string): LogLine[] {
  if (!raw) {
    return [];
  }

  // Azure DevOps logs use Windows (CRLF) line endings. Split on "\n" and drop a
  // trailing "\r" so each line matches VS Code's document line text (which excludes
  // the terminator) — otherwise marker detection and decoration offsets break.
  const body = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
  const lines = body.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  const result: LogLine[] = [];
  let currentStyle: AnsiStyle | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const logLine: LogLine = { spans: [], lineNumber: i + 1 };

    // Azure DevOps command markers take precedence: they colour the whole
    // message and drive group folding. They also reset any open ANSI style.
    const markerMatch = line.match(MARKER_DETECT);
    if (markerMatch) {
      const kind = markerMatch[1];
      const markerStyle = MARKER_STYLES[kind];
      if (kind === "group") {
        logLine.groupStart = true;
        logLine.groupName = stripAnsiCodes(markerMatch[2]).trim();
      } else if (kind === "endgroup") {
        logLine.groupEnd = true;
      }

      const markerIndex = markerMatch.index ?? 0;
      const prefix = stripAnsiCodes(line.slice(0, markerIndex));
      const suffix = stripAnsiCodes(line.slice(markerIndex).replace(MARKER_STRIP, ""));
      if (prefix) {
        logLine.spans.push({ text: prefix, style: undefined });
      }
      if (suffix) {
        logLine.spans.push({ text: suffix, style: markerStyle ? { ...markerStyle } : undefined });
      }

      currentStyle = undefined;
      result.push(logLine);
      continue;
    }

    let lastIndex = 0;
    ANSI_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = ANSI_REGEX.exec(line)) !== null) {
      if (match.index > lastIndex) {
        const text = line.slice(lastIndex, match.index);
        logLine.spans.push({
          text,
          style: hasStyleProperties(currentStyle) ? { ...currentStyle! } : undefined,
        });
      }

      const codes = match[1].split(";").filter(Boolean).map(Number);
      const styleUpdate = parseStyle(codes);
      currentStyle = mergeStyle(currentStyle, styleUpdate);

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < line.length) {
      logLine.spans.push({
        text: line.slice(lastIndex),
        style: hasStyleProperties(currentStyle) ? { ...currentStyle! } : undefined,
      });
    }

    result.push(logLine);
  }

  return result;
}
