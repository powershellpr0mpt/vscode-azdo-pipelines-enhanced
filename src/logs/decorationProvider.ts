import * as vscode from "vscode";
import { parseAnsiLog, type AnsiStyle } from "./logParser";

const ANSI_COLORS = [
  "#1e1e1e", "#cd3131", "#0dbc79", "#e5e510",
  "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
];

const DECORATION_CACHE_MAX = 100;
const decorationTypeCache = new Map<string, vscode.TextEditorDecorationType>();

function getColor(style: AnsiStyle): string | undefined {
  if (style.foreground256 !== undefined) {
    return ansi256ToHex(style.foreground256);
  }
  if (style.foreground !== undefined) {
    return ANSI_COLORS[style.foreground];
  }
  return undefined;
}

function ansi256ToHex(code: number): string {
  if (code < 8) {
    return ANSI_COLORS[code];
  }
  if (code < 16) {
    const bright = [
      "#666666", "#f14c4c", "#23d18b", "#f5f543",
      "#3b8eea", "#d670d6", "#29b8db", "#ffffff",
    ];
    return bright[code - 8];
  }
  if (code < 232) {
    const index = code - 16;
    const r = Math.floor(index / 36);
    const g = Math.floor((index % 36) / 6);
    const b = index % 6;
    const toHex = (v: number) => (v === 0 ? 0 : 55 + v * 40).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  const gray = 8 + (code - 232) * 10;
  const hex = gray.toString(16).padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

function styleKey(style: AnsiStyle): string {
  return JSON.stringify(style);
}

function getDecorationType(style: AnsiStyle): vscode.TextEditorDecorationType {
  const key = styleKey(style);
  let dt = decorationTypeCache.get(key);
  if (dt) {
    return dt;
  }

  const options: vscode.DecorationRenderOptions = {};
  const color = getColor(style);
  if (color) {
    options.color = color;
  }
  if (style.bold) {
    options.fontWeight = "bold";
  }
  if (style.italic) {
    options.fontStyle = "italic";
  }
  if (style.underline) {
    options.textDecoration = "underline";
  }

  if (decorationTypeCache.size >= DECORATION_CACHE_MAX) {
    const oldest = decorationTypeCache.keys().next().value;
    if (oldest !== undefined) {
      decorationTypeCache.get(oldest)?.dispose();
      decorationTypeCache.delete(oldest);
    }
  }
  dt = vscode.window.createTextEditorDecorationType(options);
  decorationTypeCache.set(key, dt);
  return dt;
}

/**
 * Apply ANSI color decorations to a log document.
 *
 * The raw log content (with ANSI codes) must be fetched separately from the
 * rawLogCache. The document text has ANSI codes stripped (by LogContentProvider),
 * so character offsets from the parsed spans map directly to document positions.
 */
export function applyLogDecorations(editor: vscode.TextEditor, rawLog: string): void {
  const document = editor.document;
  const parsed = parseAnsiLog(rawLog);

  const rangesByStyle = new Map<string, { type: vscode.TextEditorDecorationType; ranges: vscode.Range[] }>();

  for (const logLine of parsed) {
    const docLine = logLine.lineNumber - 1;
    if (docLine >= document.lineCount) {
      continue;
    }

    let charOffset = 0;
    for (const span of logLine.spans) {
      if (span.style) {
        const key = styleKey(span.style);
        if (!rangesByStyle.has(key)) {
          rangesByStyle.set(key, { type: getDecorationType(span.style), ranges: [] });
        }
        rangesByStyle.get(key)!.ranges.push(
          new vscode.Range(docLine, charOffset, docLine, charOffset + span.text.length)
        );
      }
      charOffset += span.text.length;
    }
  }

  for (const { type, ranges } of rangesByStyle.values()) {
    editor.setDecorations(type, ranges);
  }
}

export function disposeDecorationCache(): void {
  for (const dt of decorationTypeCache.values()) {
    dt.dispose();
  }
  decorationTypeCache.clear();
}
