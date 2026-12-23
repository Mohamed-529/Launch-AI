import { Fragment } from "react";
import { cx } from "@/components/blueprint/primitives";
import { replyBlocks } from "@/lib/replyBlocks";

/** Safe React inline formatter for **bold** segments (zero dangerouslySetInnerHTML). */
function renderInlineBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, idx) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={idx} className="font-semibold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

/** An advisor answer: paragraphs, **bold**, '- ' bullets and small comparison tables. Font size comes from the parent. */
export function AdvisorText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cx("space-y-2.5", className)}>
      {replyBlocks(text).map((block, idx) => {
        if (block.type === "p") return <p key={idx}>{renderInlineBold(block.text)}</p>;
        if (block.type === "ul") {
          return (
            <ul key={idx} className="space-y-1 pl-4">
              {block.items.map((item, i) => (
                <li
                  key={i}
                  className="relative pl-1 before:absolute before:-left-3 before:top-[0.62em] before:size-1.5 before:rounded-full before:bg-signal/70"
                >
                  {renderInlineBold(item)}
                </li>
              ))}
            </ul>
          );
        }
        return (
          // On a phone a wide table scrolls inside its own box instead of pushing the chat sideways.
          <div key={idx} className="overflow-x-auto border border-hairline">
            <table className="w-full border-collapse text-left text-[0.92em] leading-snug">
              <thead className="bg-subtle">
                <tr>
                  {block.head.map((cell, i) => (
                    <th key={i} scope="col" className="px-2 py-1.5 align-bottom font-semibold text-ink">
                      {renderInlineBold(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-t border-hairline">
                    {row.map((cell, i) => (
                      <td key={i} className={cx("px-2 py-1.5 align-top", i === 0 ? "text-ink-2" : "text-ink")}>
                        {renderInlineBold(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
