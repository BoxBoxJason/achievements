/**
 * In-editor achievement celebration: an animated card showing the mascot
 * sprite and the unlocked achievement, drawn next to the cursor.
 *
 * @module celebration
 * @author BoxBoxJason
 */

import * as vscode from "vscode";
import fs from "fs";
import path from "path";
import logger from "../utils/logger";

// ==================== TYPES ====================
export interface CelebratedAchievement {
  title: string;
  exp: number;
}

interface PendingCard {
  achievement: CelebratedAchievement;
  fallback: () => void;
}

// ==================== CONSTANTS ====================
/** Sprite displayed on the card, relative to the assets directory */
export const MASCOT_SPRITE = ["icons", "pusheen", "holding_trophy.svg"];

/** Time a card stays on screen, matching the SVG animation length */
export const CARD_DURATION_MS = 4200;

/** Cards waiting beyond this count fall back to a notification */
export const MAX_PENDING_CARDS = 3;

/** Titles longer than this are truncated with an ellipsis */
export const MAX_TITLE_LENGTH = 40;

/** Width of a monospace character relative to the font size */
const CHAR_WIDTH_RATIO = 0.6;

const CARD_HEIGHT = 84;
const SPRITE_WIDTH = 66;
const SPRITE_HEIGHT = 63;
const TEXT_X = 96;
const TITLE_CHAR_WIDTH = 8.6;
const HEADER_WIDTH = 186;
const CARD_PADDING = 24;
const CARD_INSET = 6;

// ==================== STATE ====================
let spriteDataUri: string | undefined;
let pending: PendingCard[] = [];
let showing = false;
let cardCounter = 0;

// ==================== MODULE FUNCTIONS ====================
/**
 * Loads the mascot sprite from the extension assets.
 *
 * @param context - The extension context
 */
export function activate(context: vscode.ExtensionContext): void {
  try {
    const spritePath = path.join(
      context.extensionPath,
      "assets",
      ...MASCOT_SPRITE,
    );
    const sprite = fs.readFileSync(spritePath).toString("base64");
    const mime =
      path.extname(spritePath) === ".svg" ? "image/svg+xml" : "image/png";
    spriteDataUri = `data:${mime};base64,${sprite}`;
  } catch (error) {
    spriteDataUri = undefined;
    logger.warn(`Could not load the mascot sprite: ${String(error)}`);
  }
}

/**
 * Queues the mascot card for an achievement.
 *
 * @param achievement - The unlocked achievement
 * @param fallback - Called instead of showing the card if the window loses
 *   focus, the active editor closes, or the card fails to render before or at
 *   the card's turn
 * @returns Whether the card was queued; false means the caller should
 *   announce the achievement another way
 */
export function celebrate(
  achievement: CelebratedAchievement,
  fallback: () => void,
): boolean {
  if (
    !spriteDataUri ||
    !vscode.window.state.focused ||
    !vscode.window.activeTextEditor ||
    pending.length >= MAX_PENDING_CARDS
  ) {
    return false;
  }
  pending.push({ achievement, fallback });
  if (!showing) {
    showNext();
  }
  return true;
}

function showNext(): void {
  const next = pending.shift();
  const editor = vscode.window.activeTextEditor;
  if (!next || !spriteDataUri || !editor || !vscode.window.state.focused) {
    fallBackAll(next);
    return;
  }

  showing = true;
  let decoration: vscode.TextEditorDecorationType | undefined;
  try {
    const card = buildCardSvg(next.achievement, spriteDataUri, ++cardCounter);
    const { anchor, above } = cardAnchor(editor, card.width);
    const shown = vscode.window.createTextEditorDecorationType({
      before: {
        contentText: "​",
        textDecoration: cardCss(card, above),
      },
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    });
    decoration = shown;
    editor.setDecorations(shown, [new vscode.Range(anchor, anchor)]);
    setTimeout(() => {
      shown.dispose();
      showNext();
    }, CARD_DURATION_MS);
  } catch (error) {
    logger.warn(`Could not show the mascot card: ${String(error)}`);
    decoration?.dispose();
    fallBackAll(next);
  }
}

/**
 * Empties the queue and announces every remaining achievement through its
 * fallback.
 *
 * @param next - The dequeued entry that could not be shown, if any
 */
function fallBackAll(next: PendingCard | undefined): void {
  showing = false;
  const remaining = next ? [next, ...pending] : pending;
  pending = [];
  for (const { fallback } of remaining) {
    fallback();
  }
}

/**
 * Picks the position the card is attached to: on the cursor line, ending at
 * the cursor, when the cursor is on screen; the top of the viewport otherwise.
 *
 * @param editor - The editor the card is drawn in
 * @param cardWidth - Width of the card in pixels
 * @returns The anchor position and whether the card goes above it
 */
function cardAnchor(
  editor: vscode.TextEditor,
  cardWidth: number,
): {
  anchor: vscode.Position;
  above: boolean;
} {
  const cursor = editor.selection.active;
  const ranges = editor.visibleRanges;
  const index = ranges.findIndex((range) => range.contains(cursor));
  if (index < 0) {
    const top = ranges[0]?.start ?? new vscode.Position(0, 0);
    return { anchor: new vscode.Position(top.line, 0), above: false };
  }
  let linesAbove = cursor.line - ranges[index].start.line;
  for (const range of ranges.slice(0, index)) {
    linesAbove += range.end.line - range.start.line + 1;
  }
  const { lineHeight, charWidth } = editorMetrics(editor);
  return {
    anchor: new vscode.Position(
      cursor.line,
      cardColumn(editor, cursor, cardWidth + charWidth, charWidth),
    ),
    above: linesAbove * lineHeight >= CARD_HEIGHT,
  };
}

/**
 * Finds the column on the cursor line where a card must start to end at the
 * cursor, or the start of the line when the text before the cursor is
 * narrower than the card.
 *
 * @param editor - The editor the card is drawn in
 * @param cursor - The cursor position
 * @param width - Horizontal space the card takes, in pixels
 * @param charWidth - Estimated width of one character, in pixels
 * @returns The column to anchor the card at
 */
function cardColumn(
  editor: vscode.TextEditor,
  cursor: vscode.Position,
  width: number,
  charWidth: number,
): number {
  const text = editor.document.lineAt(cursor.line).text;
  const tabSize =
    typeof editor.options.tabSize === "number" ? editor.options.tabSize : 4;
  let column = Math.min(cursor.character, text.length);
  let room = width;
  while (column > 0 && room > 0) {
    column--;
    if (isLowSurrogate(text.charCodeAt(column)) && column > 0) {
      column--;
    }
    room -= (text[column] === "\t" ? tabSize : 1) * charWidth;
  }
  return column;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Estimates the editor line height and character width in pixels from the
 * `editor.lineHeight` and `editor.fontSize` settings, the way VS Code derives
 * the line height.
 *
 * @param editor - The editor whose settings are read
 * @returns The line height and the width of one character, in pixels
 */
function editorMetrics(editor: vscode.TextEditor): {
  lineHeight: number;
  charWidth: number;
} {
  const settings = vscode.workspace.getConfiguration("editor", editor.document);
  const fontSize = settings.get<number>("fontSize", 14);
  const setting = settings.get<number>("lineHeight", 0);
  let lineHeight: number;
  if (setting <= 0) {
    lineHeight = Math.round(
      fontSize * (process.platform === "darwin" ? 1.5 : 1.35),
    );
  } else {
    lineHeight = setting < 8 ? setting * fontSize : setting;
  }
  return { lineHeight, charWidth: fontSize * CHAR_WIDTH_RATIO };
}

/**
 * Builds the decoration `textDecoration` value that floats the card over the
 * editor text: `none` for the property itself, followed by the declarations
 * that position the pseudo-element.
 *
 * @param card - The card, as returned by buildCardSvg
 * @param above - Whether the card goes above the anchor line
 * @returns The value for the decoration's `textDecoration` option
 */
export function cardCss(
  card: { svg: string; width: number; height: number },
  above: boolean,
): string {
  const image = Buffer.from(card.svg).toString("base64");
  return [
    "none",
    "position: absolute",
    "z-index: 100",
    "pointer-events: none",
    "display: inline-block",
    `width: ${card.width}px`,
    `height: ${card.height}px`,
    above ? "bottom: 100%" : "top: 100%",
    "margin-left: 1ch",
    `background: url("data:image/svg+xml;base64,${image}") no-repeat`,
    "background-size: contain",
  ].join("; ");
}

/**
 * Builds the animated SVG card announcing an achievement.
 *
 * @param achievement - The unlocked achievement
 * @param sprite - Data URI of the mascot sprite
 * @param id - Number embedded in the SVG to make each card's image distinct
 * @returns The SVG markup and its size in pixels
 */
export function buildCardSvg(
  achievement: CelebratedAchievement,
  sprite: string,
  id: number,
): { svg: string; width: number; height: number } {
  const title = truncate(achievement.title, MAX_TITLE_LENGTH);
  const textWidth = Math.max(HEADER_WIDTH, title.length * TITLE_CHAR_WIDTH);
  const width = Math.ceil(TEXT_X + textWidth + CARD_PADDING);
  const height = CARD_HEIGHT;
  const duration = CARD_DURATION_MS / 1000;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><!-- ${id} -->
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d2347"/><stop offset="1" stop-color="#17132a"/></linearGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a3"/><stop offset="0.5" stop-color="#f5c542"/><stop offset="1" stop-color="#c98a1b"/></linearGradient>
<linearGradient id="shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="clip"><rect x="${CARD_INSET}" y="${CARD_INSET}" width="${width - 2 * CARD_INSET}" height="${height - 2 * CARD_INSET}" rx="14"/></clipPath>
</defs>
<style>
.card{transform-box:fill-box;transform-origin:center;animation:card ${duration}s ease-out forwards}
.mascot{transform-box:fill-box;transform-origin:center bottom;animation:hop .9s ease-in-out .35s 3}
.shine{animation:shine 1.1s ease-in-out .45s 1 both}
.spark{transform-box:fill-box;transform-origin:center;animation:spark 1.2s ease-in-out infinite both}
.s2{animation-delay:.4s}.s3{animation-delay:.8s}
text{font-family:"Segoe UI",system-ui,-apple-system,Helvetica,Arial,sans-serif}
@keyframes card{0%{opacity:0;transform:translateY(12px) scale(.6)}8%{opacity:1;transform:translateY(-2px) scale(1.03)}13%{transform:translateY(0) scale(1)}88%{opacity:1;transform:translateY(0) scale(1)}100%{opacity:0;transform:translateY(-10px) scale(.96)}}
@keyframes hop{0%,100%{transform:translateY(0) scaleY(1)}20%{transform:translateY(0) scaleY(.88)}45%{transform:translateY(-5px) scaleY(1.06)}70%{transform:translateY(0) scaleY(.95)}}
@keyframes shine{from{transform:translateX(-120px)}to{transform:translateX(${width + 60}px)}}
@keyframes spark{0%,100%{opacity:0;transform:scale(.2) rotate(0)}50%{opacity:1;transform:scale(1) rotate(45deg)}}
@media (prefers-reduced-motion:reduce){.mascot,.shine,.spark{animation:none}.spark{opacity:.8}}
</style>
<g class="card">
<rect x="${CARD_INSET}" y="${CARD_INSET}" width="${width - 2 * CARD_INSET}" height="${height - 2 * CARD_INSET}" rx="14" fill="url(#bg)" stroke="url(#gold)" stroke-width="2.5"/>
<g clip-path="url(#clip)"><rect class="shine" x="0" y="0" width="70" height="${height}" fill="url(#shine)" transform="skewX(-20)"/></g>
<circle cx="48" cy="44" r="30" fill="#f5c542" opacity="0.14"/>
<image class="mascot" x="${48 - SPRITE_WIDTH / 2}" y="${height - SPRITE_HEIGHT - 12}" width="${SPRITE_WIDTH}" height="${SPRITE_HEIGHT}" href="${sprite}" style="image-rendering:pixelated"/>
<path class="spark" d="M18 14 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="#ffe9a3"/>
<path class="spark s2" d="M78 10 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5z" fill="#fff"/>
<path class="spark s3" d="M82 58 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5z" fill="#ffe9a3"/>
<text x="${TEXT_X}" y="27" font-size="11" font-weight="700" letter-spacing="2" fill="url(#gold)">ACHIEVEMENT UNLOCKED</text>
<text x="${TEXT_X}" y="50" font-size="16" font-weight="700" fill="#ffffff">${escapeXml(title)}</text>
<text x="${TEXT_X}" y="68" font-size="12" font-weight="600" fill="#f5c542">+${achievement.exp} exp</text>
</g>
</svg>`;

  return { svg, width, height };
}

function truncate(text: string, maxLength: number): string {
  const chars = Array.from(text);
  return chars.length > maxLength
    ? `${chars.slice(0, maxLength - 1).join("")}…`
    : text;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
