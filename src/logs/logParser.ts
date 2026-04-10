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
const GROUP_START_REGEX = /^##\[group\](.*)/;
const GROUP_END_REGEX = /^##\[endgroup\]/;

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

  const lines = raw.endsWith("\n") ? raw.slice(0, -1).split("\n") : raw.split("\n");
  const result: LogLine[] = [];
  let currentStyle: AnsiStyle | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const logLine: LogLine = { spans: [], lineNumber: i + 1 };

    const groupStartMatch = line.match(GROUP_START_REGEX);
    if (groupStartMatch) {
      logLine.groupStart = true;
      logLine.groupName = groupStartMatch[1];
    }
    if (GROUP_END_REGEX.test(line)) {
      logLine.groupEnd = true;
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
