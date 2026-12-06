export { default as basic } from "./basic.js";
export { default as circle } from "./circle.js";
export { default as neon } from "./neon.js";
export { default as blocks } from "./blocks.js";
export { default as bubbles } from "./bubbles.js";

import basic from "./basic.js";
import blocks from "./blocks.js";
import bubbles from "./bubbles.js";
import circle from "./circle.js";
import neon from "./neon.js";

/** Every built-in preset, keyed by id. */
export const presets = { basic, circle, neon, blocks, bubbles };
