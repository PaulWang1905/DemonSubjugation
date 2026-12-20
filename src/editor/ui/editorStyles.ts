// BBK Maker's style sheets, loaded with the site's own rather than with
// BBK Maker's code (a part of the site loaded only when it is opened, see
// src/app/parts.tsx). They and styles.css set some of the same things with
// selectors of the same weight, so which one wins depends on the order the
// sheets come in: loaded later, with BBK Maker, they would change how it
// looks. Here they keep the order they have always had (after ui.css and
// the loading screens, before styles.css, and among themselves as below);
// a new sheet for BBK Maker goes here too.
import "./titleScreen.css";
import "./cards.css";
import "./authoring.css";
import "./pickers.css";
import "./round2.css";
import "./paletteNote.css";
import "./scriptVisual.css";
import "./world.css";
import "./worldmap.css";
import "./worldLabels.css";
import "./scriptNames.css";
import "./layout.css";
import "./exportSaved.css";
import "./starter.css";
import "./leftovers.css";
import "./addMenu.css";
