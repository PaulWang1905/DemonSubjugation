// A tile of the Games page's library: the game as a cartridge (its number,
// its file type, the name on an LCD label in the device's pixel type), what
// it is, and what can be done with it. Its four parts (cartridge, meta line,
// title, the rest) are rows of the grid it sits in, so the titles and Play
// buttons of a row line up when one meta line wraps.
import { Fragment, type ReactNode } from "react";
import { PixelText } from "./PixelText";

export const Arrow = () => (
  <span className="h-arrow" aria-hidden="true">
    →
  </span>
);

/**
 * A game file drawn as a cartridge: plastic with a cut corner, its number and
 * file type on top, the name on an LCD label. Decorative (the name is said
 * beside it). `wrap`: the label's line length, in 8-pixel cells.
 */
export function Cart({ no, tab, label, wrap = 16, className }: { no?: number; tab: string; label: string; wrap?: number; className?: string }) {
  return (
    <div className={`cart${className ? ` ${className}` : ""}`} aria-hidden="true">
      <div className="cart-top">
        <span className="cart-no">{no === undefined ? "" : String(no).padStart(2, "0")}</span>
        <span className="cart-tab">{tab}</span>
      </div>
      <div className="cart-label lcd">
        <PixelText text={label} wrap={wrap} />
      </div>
    </div>
  );
}

export function Tile({ no, art, tab, meta, title, children, className }: { no: number; art: string; tab: string; meta: string; title: string; children: ReactNode; className?: string }) {
  return (
    <li className={`g-tile${className ? ` ${className}` : ""}`}>
      <Cart no={no} tab={tab} label={art} className="g-art" />
      <div className="g-body">
        {/* (each part keeps together: a date does not break in two) */}
        <p className="h-meta">
          {meta.split(" · ").map((part, i) => (
            <Fragment key={i}>
              {i > 0 && " · "}
              <span className="g-meta-part">{part}</span>
            </Fragment>
          ))}
        </p>
        <h3 title={title}>{title}</h3>
        <div className="g-rest">{children}</div>
      </div>
    </li>
  );
}
