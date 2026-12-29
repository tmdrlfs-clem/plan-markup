import { cx } from "./cx";

/** How many characters of the end always stay ("FS01 Rev C.pdf"). */
const TAIL = 14;
/** A name this short is not worth splitting: it fits, or loses little. */
const SHORT = TAIL * 2;

/**
 * A file name that gives way in the middle when its place is too narrow: drawings of one job share
 * their beginning and differ at the end, in the sheet and the revision (design review 2026-12-30).
 * With no room even for its end it is cut there, and never runs over what is beside it.
 * The whole name stays in the document for assistive technology; what is seen is drawn from it.
 */
export function MiddleTruncate({ text, className }: { text: string; className?: string }) {
  if (text.length <= SHORT) return <span className={cx("min-w-0 truncate", className)}>{text}</span>;
  return (
    <span className={cx("relative flex min-w-0 overflow-hidden", className)}>
      <span className="sr-only">{text}</span>
      <span
        aria-hidden="true"
        data-head={text.slice(0, -TAIL)}
        data-tail={text.slice(-TAIL)}
        className={
          "flex min-w-0 before:min-w-0 before:overflow-hidden before:text-ellipsis before:whitespace-pre before:content-[attr(data-head)] " +
          "after:shrink-0 after:whitespace-pre after:content-[attr(data-tail)]"
        }
      />
    </span>
  );
}
