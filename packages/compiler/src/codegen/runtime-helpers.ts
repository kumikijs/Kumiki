export const RUNTIME_HELPERS = `
function _children(...xs) {
  const out = [];
  const add = (x) => {
    if (x === null || x === undefined) return;
    if (Array.isArray(x)) for (const y of x) add(y);
    else out.push(x);
  };
  for (const x of xs) add(x);
  return out;
}
// Beside nodes that have keys, a node without one is known by the written child it is.
function _childrenByPlace(...xs) {
  const lone = (x) => x !== null && x !== undefined && !Array.isArray(x);
  return _children(...xs.map((x, place) => (lone(x) ? { ...x, place } : x)));
}
function _attachProps(node, props) {
  if (node === null || node === undefined || !props) return node;
  if (Array.isArray(node)) return node.map((n) => _attachProps(n, props));
  if (typeof node !== "object" || typeof node.kind !== "string") return node;
  if (Object.keys(props).length === 0) return node;
  return { ...node, props: _mergeProps(node.props || {}, props) };
}
function _mergeProps(own, call, inEl) {
  const out = { ...own, ...call };
  if (own.aria && call.aria) out.aria = { ...own.aria, ...call.aria };
  if (!inEl && own.el && call.el) out.el = _mergeProps(own.el, call.el, true);
  return out;
}
function _named(node, name) {
  if (node === null || node === undefined) return node;
  if (Array.isArray(node)) return node.map((n) => _named(n, name));
  if (typeof node !== "object" || typeof node.kind !== "string") return node;
  const inner = node.props && node.props._tile;
  const tile = inner === undefined ? name : [name].concat(inner);
  return { ...node, props: { ...(node.props || {}), _tile: tile } };
}
// A \`for\` whose nodes read its key renders through this, so a nest of them adds one
// call and one function to the module a level, as deep as the parser lets them nest.
function _loop(loop, xs, render) {
  const keys = _s.loopKeys(xs, loop);
  return xs.map((x, i) => render(x, keys[i]));
}
// Nodes of equal elements differ only in the occurrence their keys count, so \`alike\` is the key
// without it: whichever of them the reconciler moves the least for may take another's element.
function _lk(node, key) {
  return _wk(node, key, key.replace(/\\|\\d+\\|/, "||"));
}
function _wk(node, key, alike) {
  if (node === null || node === undefined) return node;
  if (key === undefined || key === null || key === "") {
    throw new Error(
      "TileNode.key must be a non-empty string; got " +
        (key === "" ? '""' : String(key)) +
        ". A {key: expr} value evaluated to null / undefined / empty string, which would collapse distinct tiles onto a single identity in the keyed reconciler."
    );
  }
  if (Array.isArray(node)) {
    return _children(node).map((n, i) => {
      const under = (list, own) =>
        JSON.stringify([list, ...(typeof own === "string" ? _keySegments(own) : [i])]);
      const loose = alike !== undefined || n.alike !== undefined;
      return _wk(n, under(key, n.key), loose ? under(alike ?? key, n.alike ?? n.key) : undefined);
    });
  }
  return { ...node, key, alike };
}
// The place is a number, so no explicit key, which is always a string, can equal it.
function _place(nodes, place) {
  return Array.isArray(nodes) ? _wk(nodes, place) : nodes;
}
// Only a key spelled exactly as _wk spells a list key (an array of two or more,
// as JSON.stringify writes it) is split, so its elements give back that one key.
function _keySegments(k) {
  if (k.charAt(0) !== "[") return [k];
  let segments;
  try {
    segments = JSON.parse(k);
  } catch {
    return [k];
  }
  return Array.isArray(segments) && segments.length > 1 && JSON.stringify(segments) === k
    ? segments
    : [k];
}
`;
