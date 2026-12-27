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
// Beside nodes that have keys, a node without one is known by the written child it is, and by the
// container that child is written in, since another one may be rendered where this one was.
function _childrenByPlace(container, ...xs) {
  const lone = (x) => x !== null && x !== undefined && !Array.isArray(x);
  return _children(...xs.map((x, i) => (lone(x) ? { ...x, place: container + "." + i } : x)));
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
  if (own["data-*"] && call["data-*"]) out["data-*"] = { ...own["data-*"], ...call["data-*"] };
  // Which tile it is, where its place may hold another, is both what was called and what that renders.
  if (own._at && call._at) out._at = call._at + " " + own._at;
  if (!inEl && own.el && call.el) out.el = _mergeProps(own.el, call.el, true);
  // A state's style is under a name with a ":". A call site's data of that name is no style.
  for (const k in own) if (k[0] === ":" && _isBlock(own[k]) && !_isBlock(call[k])) out[k] = own[k];
  return out;
}
function _isBlock(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !("_tag" in v);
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
  const marks = _s.loopMarks(xs, loop);
  return xs.map((x, i) => render(x, marks[i]));
}
// \`alike\` is what equal elements share where their keys tell them apart, so whichever of their
// nodes the reconciler moves the least for may take another's element.
function _lk(node, mark) {
  return _wk(node, mark.key, mark.alike, mark.row);
}
function _wk(node, key, alike, row) {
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
      return _wk(
        n,
        under(key, n.key),
        loose ? under(alike ?? key, n.alike ?? n.key) : undefined,
        n.row && { at: under(row ? row.at : key, n.row.at), shown: under(alike ?? key, n.row.shown) },
      );
    });
  }
  return { ...node, key, alike, row };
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
