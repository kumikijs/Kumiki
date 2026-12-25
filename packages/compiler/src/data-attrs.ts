/** Whether a prop is a `data-*` attribute of the element, rather than data for `$el` alone. */
export function isDataAttr(prop: string): boolean {
  return prop.startsWith("data-");
}

/** Whether a `data-*` attribute is one the runtime writes and reads back, as HTML compares names. */
export function isRuntimeAttr(prop: string): boolean {
  return prop.toLowerCase().startsWith("data-kumiki-");
}
