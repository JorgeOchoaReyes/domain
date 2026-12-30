import "@fontsource-variable/hanken-grotesk/wght.css";
import "@fontsource-variable/bricolage-grotesque/wght.css";
import "@fontsource-variable/noto-emoji/wght.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "@fontsource/caveat/700.css";
import { canDraw3d, showBroken, showNo3d } from "./crash.js";
import { fontsReady } from "./scene/toon.js";

// The office's signs, badges and boards are drawn on canvases, which don't
// redraw themselves when a font arrives: so the fonts (bundled — nothing's
// fetched from anywhere else) come first, then the office.
if (!canDraw3d()) showNo3d();
else void fontsReady().then(() => import("./main.js")).catch(showBroken);
