import { startAutoFocus } from "./auto-focus.ts";
import { breakpointStyles } from "./breakpoints.ts";
import {
  type AppRuntime,
  type CoreParts,
  describePages,
  mountCore,
  reconcileKeyed,
  reportRejectedBatch,
  theming,
} from "./core.ts";
import { startEffects } from "./effects.ts";
import { installConfirm } from "./effects-confirm.ts";
import { installToast } from "./effects-toast.ts";
import { startFields } from "./fields.ts";
import { keepFocus } from "./keep-focus.ts";
import { takesKey } from "./keys.ts";
import { motion } from "./motion.ts";
import { listenPageEvents } from "./page-events.ts";
import { routeEvents } from "./route-events.ts";
import { createNavigation, routing } from "./router.ts";
import { keepEntries } from "./served-controls.ts";
import { applyStateStyles } from "./state-styles.ts";
import { styleElements } from "./style-elements.ts";
import { trackTileEvents } from "./tile-events.ts";
import { collectionPatchers, collectionTiles } from "./tiles-collection.ts";
import { inputPatchers, inputTiles } from "./tiles-input.ts";
import { layoutPatchers, layoutTiles } from "./tiles-layout.ts";
import { mediaPatchers, mediaTiles } from "./tiles-media.ts";
import { overlayPatchers, overlayTiles } from "./tiles-overlay.ts";
import { statusPatchers, statusTiles } from "./tiles-status.ts";
import { textPatchers, textTiles } from "./tiles-text.ts";

export const coreParts: CoreParts = {
  startEffects,
  createNavigation,
  keepFocus,
  startAutoFocus,
  motion,
  breakpointStyles,
  applyStateStyles,
  theming,
  styleElements,
  pageHead: describePages,
  reportRejectedBatch,
  reconcileKeyed,
  listenPageEvents,
  trackTileEvents,
  routeEvents,
  keepEntries,
  startFields,
  takesKey,
};

/** Every part there is, for an app that does not say which it uses. */
export const fullRuntime: AppRuntime = {
  ...coreParts,
  mountCore,
  tiles: {
    ...layoutTiles,
    ...textTiles,
    ...inputTiles,
    ...collectionTiles,
    ...overlayTiles,
    ...mediaTiles,
    ...statusTiles,
  },
  tilePatchers: {
    ...layoutPatchers,
    ...textPatchers,
    ...inputPatchers,
    ...collectionPatchers,
    ...overlayPatchers,
    ...mediaPatchers,
    ...statusPatchers,
  },
  routing,
  builtins: [installToast, installConfirm],
};
