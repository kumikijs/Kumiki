const START = "kumiki:";

/**
 * The `name` that a radio without a `group` is given for the browser alone: one for the `place` it
 * is bound to, in the view `view` of the page. A DOM may put it between quotes in a selector as it is.
 */
export const setNameOf = (place: string, view = ""): string =>
  `${START}${view}${place.replace(/["\\%]/g, encodeURIComponent)}`;

export const isSetName = (name: string): boolean => name.startsWith(START);
