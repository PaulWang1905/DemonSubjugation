// A section's head, set like a dictionary entry: the headword, and beside it
// the same word in the site's other language in the device's pixel type (the
// gloss, taken from that language's own text, so the two never drift), then
// a short line. The gloss is decoration: screen readers hear the headword.
import type { ReactNode } from "react";
import { PixelText } from "./PixelText";

/** The other language's title, as a gloss: no closing full stop, Latin in capitals. */
export const glossOf = (s: string) => s.replace(/[.。!！?？]+$/u, "").toUpperCase();

export function SecHead({ title, gloss, id, children }: { title: ReactNode; gloss?: string; id?: string; children?: ReactNode }) {
  return (
    <header className="h-sec-head">
      <div className="entry">
        <h2 id={id}>{title}</h2>
        {gloss && <PixelText className="gloss px-print" text={glossOf(gloss)} wrap={28} />}
      </div>
      {children && <p>{children}</p>}
    </header>
  );
}
