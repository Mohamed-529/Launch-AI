/** The parts an advisor answer is made of. Models write light markdown; the app draws exactly these and nothing else. */
export type ReplyBlock =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] };

const BULLET = /^[-*•]\s+/;
const TABLE_LINE = /^\|.*\|$/;
/** The `|---|:--:|` line under a table head. */
const TABLE_RULE = /^\|(?:\s*:?-{2,}:?\s*\|)+$/;

function cells(line: string): string[] {
  return line.slice(1, -1).split("|").map((cell) => cell.trim());
}

/** Splits an answer into paragraphs, bullet lists and tables. A table that is cut off or malformed stays text. */
export function replyBlocks(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  for (const chunk of text.split(/\n{2,}/)) {
    const lines = chunk.split("\n").map((line) => line.trim()).filter(Boolean);
    let inside: ReplyBlock | null = null; // a blank line always starts a new block
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (TABLE_LINE.test(line) && TABLE_RULE.test(lines[i + 1] ?? "")) {
        const head = cells(line);
        const rows: string[][] = [];
        for (i += 2; i < lines.length && TABLE_LINE.test(lines[i]); i++) {
          const row = cells(lines[i]);
          rows.push(head.map((_, column) => row[column] ?? ""));
        }
        i--;
        blocks.push({ type: "table", head, rows });
        inside = null;
      } else if (BULLET.test(line)) {
        const item = line.replace(BULLET, "");
        if (inside?.type === "ul") inside.items.push(item);
        else blocks.push((inside = { type: "ul", items: [item] }));
      } else if (inside?.type === "p") {
        inside.text += ` ${line}`;
      } else {
        blocks.push((inside = { type: "p", text: line }));
      }
    }
  }
  return blocks;
}
