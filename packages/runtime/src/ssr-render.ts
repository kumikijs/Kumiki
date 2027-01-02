import { commonAttrDecls } from "./core/style.ts";
import { attrValue, getRenderingApp, POINTER_EVENTS, type TileNode } from "./core.ts";
import { type MarkdownNode, parseMarkdown } from "./markdown.ts";
import { linkHref } from "./router.ts";
import {
  bindAttr,
  box,
  controlAttrs,
  el,
  escapeAttr,
  escapeText,
  serializeAttrs,
  stringAttr,
  tileIdOf,
} from "./ssr-render/html.ts";
import { overlayLayerStyle, ownStyle } from "./ssr-render/style.ts";
import { editableAttrs, editableMode, valueKey } from "./tiles/input/_shared.ts";
import { drawnText } from "./tiles/input/editable.ts";
import { headingTag } from "./tiles/text/heading.ts";
import { markdownLink } from "./tiles/text/markdown.ts";
import { containerAttrs, containerTag } from "./tiles-layout.ts";
import { errorText } from "./tiles-status.ts";

/** The spinner a loading button carries, as the renderer builds it. */
const buttonSpinner = (): string =>
  `<span data-kumiki-tile="spinner" aria-hidden="true"${serializeAttrs(ownStyle("margin-right: 0.4em"))}></span>`;

function linkAttrs(node: Extract<TileNode, { kind: "link" }>): Record<string, string | undefined> {
  const external = node.props?.external === true;
  return {
    href: linkHref(node, getRenderingApp()?._base),
    "data-kumiki-tile": "link",
    target: external ? "_blank" : undefined,
    rel: external ? "noopener noreferrer" : undefined,
  };
}

function markdownHtml(node: MarkdownNode): string {
  if (typeof node === "string") return escapeText(node);
  const { tag, attrs, children } = node;
  const own =
    tag === "a"
      ? linkAttrs(markdownLink(node, getRenderingApp()?._base))
      : tag === "pre"
        ? ownStyle("overflow-x: auto;")
        : {};
  const open = `<${tag}${serializeAttrs({ ...own, ...attrs })}>`;
  if (tag === "br" || tag === "hr") return open;
  return `${open}${children.map(markdownHtml).join("")}</${tag}>`;
}

const tipHtml = (text: string, id: string | undefined): string =>
  `<span${serializeAttrs({ "data-kumiki-tile": "tooltip-text", role: "tooltip", id })}>${escapeText(text)}</span>`;

function renderChildren(children: TileNode[]): string {
  let out = "";
  for (const c of children) {
    if (c != null) out += renderTileToString(c);
  }
  return out;
}

export function renderTileToString(node: TileNode): string {
  switch (node.kind) {
    case "page":
    case "column":
    case "row":
    case "card":
    case "box":
    case "grid":
    case "stack":
    case "region":
    case "scroll":
    case "panel": {
      const tag = containerTag(node.props);
      return el(
        node,
        tag,
        { "data-kumiki-tile": node.kind, ...containerAttrs(tag) },
        renderChildren(node.children),
      );
    }
    case "fieldset": {
      const legend = attrValue(node.props?.legend);
      return el(
        node,
        "fieldset",
        { "data-kumiki-tile": "fieldset" },
        `${legend === undefined ? "" : `<legend>${escapeText(String(legend))}</legend>`}${renderChildren(node.children)}`,
      );
    }
    case "overlay": {
      // The z-axis: the first child stays in normal flow and every later one gets its own absolutely-positioned layer, placed by `align`.
      const align = typeof node.props?.align === "string" ? node.props.align : "center";
      const layer = overlayLayerStyle(align);
      const inner = node.children
        .filter((c): c is TileNode => c != null)
        .map((child, i) =>
          // The layer index counts the children that survive the filter, as the renderer's does: a `when` that renders nothing must not consume the base-layer slot.
          i === 0
            ? renderTileToString(child)
            : `<div data-kumiki-tile="overlay-layer"${serializeAttrs(ownStyle(layer))}><div${serializeAttrs(ownStyle(`display: contents; pointer-events: ${POINTER_EVENTS}`))}>${renderTileToString(child)}</div></div>`,
        )
        .join("");
      return el(node, "div", { "data-kumiki-tile": "overlay" }, inner);
    }
    case "heading":
      return el(
        node,
        headingTag(node.props?.level),
        { "data-kumiki-tile": "heading" },
        escapeText(node.text),
      );
    case "text":
      return el(node, "span", { "data-kumiki-tile": "text" }, escapeText(node.text));
    case "label":
      return el(
        node,
        "label",
        {
          "data-kumiki-tile": "label",
          // The renderer reads `for` off the props and sets `htmlFor`; without it a server-painted form has no label association until hydration.
          for: typeof node.props?.for === "string" ? node.props.for : undefined,
        },
        escapeText(node.text),
      );
    case "button": {
      const loading = node.props?.loading === true;
      const variant = node.props?.variant;
      return el(
        node,
        "button",
        {
          type: stringAttr(node.type),
          "data-kumiki-tile": "button",
          disabled: loading || node.props?.disabled === true,
          "aria-busy": loading ? "true" : undefined,
          "data-kumiki-variant": attrValue(variant),
          id: tileIdOf(node),
        },
        `${loading ? buttonSpinner() : ""}${escapeText(node.text)}`,
      );
    }
    case "input": {
      const bind = bindAttr(node);
      return el(
        node,
        "input",
        {
          type: node.type ?? "text",
          value: node.value ?? "",
          placeholder: stringAttr(node.placeholder),
          id: tileIdOf(node),
          accept: stringAttr(node.accept),
          multiple: node.multiple,
          min: stringAttr(node.min),
          max: stringAttr(node.max),
          step: stringAttr(node.step),
          pattern: stringAttr(node.pattern),
          ...controlAttrs(node.props, { readonly: true, required: true }),
          "data-kumiki-tile": "input",
          "data-kumiki-bind": bind,
        },
        "",
      );
    }
    case "textarea": {
      const bind = bindAttr(node);
      return el(
        node,
        "textarea",
        {
          rows: node.rows ? node.rows : undefined,
          placeholder: stringAttr(node.placeholder),
          id: tileIdOf(node),
          ...controlAttrs(node.props, { readonly: true, required: true }),
          "data-kumiki-tile": "textarea",
          "data-kumiki-bind": bind,
        },
        escapeText(node.value ?? ""),
      );
    }
    case "check":
      return box(node, { type: "checkbox", checked: node.checked });
    case "switch":
      return box(node, { type: "checkbox", role: "switch", checked: node.checked });
    case "radio":
      return box(node, {
        type: "radio",
        // Until the script runs, only a `name` makes a browser clear the others as one is chosen.
        name: stringAttr(node.group) ?? node.set,
        // The key the mounted radio writes, as an `<option>` carries its value's key.
        value: node.value === undefined ? undefined : valueKey(node.value),
        checked: node.selected,
      });
    case "select": {
      const bind = bindAttr(node);
      // A variant or record option is never the very object the slot holds, so
      // only the structural key the mounted `<select>` uses can match them.
      const currentKey = valueKey(node.value);
      let matched = false;
      const opts = (node.options ?? [])
        .map((o) => {
          const k = valueKey(o.value);
          matched ||= k === currentKey;
          return `<option value="${escapeAttr(k)}"${k === currentKey ? " selected" : ""}>${escapeText(String(o.label))}</option>`;
        })
        .join("");
      return el(
        node,
        "select",
        {
          "data-kumiki-tile": "select",
          "data-kumiki-bind": bind,
          id: tileIdOf(node),
          ...controlAttrs(node.props, { required: true }),
        },
        // The placeholder is selected by the client's rule too: when no option is. Without one, an
        // option that no list shows keeps the browser from choosing the first.
        node.placeholder !== undefined
          ? `<option value="" disabled${matched ? "" : " selected"}>${escapeText(node.placeholder)}</option>${opts}`
          : `${"value" in node && !matched ? '<option value="" disabled selected hidden></option>' : ""}${opts}`,
      );
    }
    case "slider": {
      const bind = bindAttr(node);
      return el(
        node,
        "input",
        {
          type: "range",
          value: node.value,
          min: node.min,
          max: node.max,
          step: node.step,
          ...controlAttrs(node.props, { readonly: true }),
          "data-kumiki-tile": "slider",
          "data-kumiki-bind": bind,
          id: tileIdOf(node),
        },
        "",
      );
    }
    case "form":
      return el(
        node,
        "form",
        {
          "data-kumiki-tile": "form",
          novalidate: node.props?.novalidate === true,
          autocomplete: stringAttr(node.props?.auto_complete),
        },
        renderChildren(node.children),
      );
    case "link":
      return el(node, "a", linkAttrs(node), escapeText(node.text));
    case "markdown":
      return el(
        node,
        "div",
        { "data-kumiki-tile": "markdown" },
        parseMarkdown(node.text ?? "")
          .map(markdownHtml)
          .join(""),
      );
    case "image":
      // `alt` is read from the props, not hardcoded empty: a served page whose stated purpose is that a screen reader and a crawler see something is the last place to throw the alt text away.
      return el(
        node,
        "img",
        {
          src: node.src,
          "data-kumiki-tile": "image",
          alt: typeof node.props?.alt === "string" ? node.props.alt : undefined,
          // The box the image will occupy. Serving it is the whole point: an image with no dimensions moves everything below it when it loads.
          width: attrValue(node.props?.width),
          height: attrValue(node.props?.height),
          loading:
            node.props?.loading === "lazy" || node.props?.loading === "eager"
              ? node.props.loading
              : undefined,
          id: tileIdOf(node),
        },
        "",
      );
    case "icon": {
      return el(
        node,
        "span",
        { "data-kumiki-tile": "icon", "data-kumiki-icon-name": node.name },
        "",
      );
    }
    case "divider":
      return el(
        node,
        "hr",
        {
          "data-kumiki-tile": "divider",
          "aria-orientation": node.props?.orientation === "vertical" ? "vertical" : undefined,
        },
        "",
      );
    case "code":
      // `data-lang` belongs to the `<code>`, which is what the renderer marks and what its patcher reads.
      return el(
        node,
        "pre",
        { "data-kumiki-tile": "code" },
        `<code${serializeAttrs({ "data-lang": node.lang || undefined })}>${escapeText(node.text)}</code>`,
      );
    case "video":
      return el(
        node,
        "video",
        {
          src: stringAttr(node.src),
          controls: node.controls,
          autoplay: node.autoplay,
          "data-kumiki-tile": "video",
        },
        "",
      );
    case "list":
      return el(
        node,
        node.ordered ? "ol" : "ul",
        { "data-kumiki-tile": "list" },
        renderChildren(node.children),
      );
    case "list-item":
      return el(node, "li", { "data-kumiki-tile": "list-item" }, renderChildren(node.children));
    case "table": {
      const caption = attrValue(node.props?.caption);
      const shown =
        caption === undefined ? "" : `<caption>${escapeText(String(caption))}</caption>`;
      return el(
        node,
        "table",
        { "data-kumiki-tile": "table" },
        shown + renderChildren(node.children),
      );
    }
    case "table-head":
      return el(node, "thead", { "data-kumiki-tile": "table-head" }, renderChildren(node.children));
    case "table-body":
      return el(node, "tbody", { "data-kumiki-tile": "table-body" }, renderChildren(node.children));
    case "table-row":
      return el(node, "tr", { "data-kumiki-tile": "table-row" }, renderChildren(node.children));
    case "table-cell":
      return el(
        node,
        node.header ? "th" : "td",
        {
          scope: node.header ? node.header : undefined,
          colspan: node.colspan ? node.colspan : undefined,
          rowspan: node.rowspan ? node.rowspan : undefined,
          "data-kumiki-tile": "table-cell",
        },
        renderChildren(node.children),
      );
    case "modal":
    case "drawer":
    case "popover": {
      const title = attrValue(node.title);
      const inner =
        `<div data-kumiki-tile="${node.kind}-content">` +
        `${title === undefined ? "" : `<h2>${escapeText(String(title))}</h2>`}` +
        `${renderChildren(node.children)}</div>`;
      const isDialog = node.kind !== "popover";
      return el(
        node,
        isDialog ? "dialog" : "div",
        {
          "data-kumiki-tile": node.kind,
          "data-kumiki-surface": node.kind,
          role: isDialog ? "dialog" : undefined,
          tabindex: isDialog ? -1 : undefined,
          "aria-label": title,
          "data-side": node.side === "right" ? "right" : undefined,
          "data-placement": stringAttr(node.placement),
        },
        inner,
      );
    }
    case "tooltip":
      return el(
        node,
        "span",
        {
          "data-kumiki-tile": "tooltip",
          "data-placement": stringAttr(node.placement),
        },
        `${node.text ? tipHtml(node.text, node.tip) : ""}${renderChildren(node.children)}`,
      );
    case "toast":
      return el(
        node,
        "div",
        {
          "data-kumiki-tile": "toast",
          "data-level": stringAttr(node.level),
        },
        escapeText(node.text ?? ""),
      );
    case "progress":
      return el(
        node,
        "progress",
        { value: node.value, max: node.max, "data-kumiki-tile": "progress" },
        "",
      );
    case "spinner":
      return el(
        node,
        "span",
        {
          "data-kumiki-tile": "spinner",
          role: "status",
          "aria-label": "Loading",
        },
        "",
      );
    case "skeleton":
      return el(node, "div", { "data-kumiki-tile": "skeleton", "aria-busy": "true" }, "");
    case "error":
      return el(
        node,
        "span",
        {
          "data-kumiki-tile": "error",
          "data-field": node.field,
          role: "alert",
          "aria-live": "assertive",
        },
        escapeText(errorText(node)),
      );
    case "route-outlet":
      return el(node, "div", { "data-kumiki-tile": "route-outlet" }, renderChildren(node.children));
    case "details": {
      const { tab_stop, ...props } = node.props ?? {};
      const focus = serializeAttrs(Object.fromEntries(commonAttrDecls({ tab_stop })));
      const summary = `<summary${focus}>${escapeText(node.summary)}</summary>`;
      const attrs = { "data-kumiki-tile": "details", open: node.open };
      return el({ ...node, props }, "details", attrs, summary + renderChildren(node.children));
    }
    case "editable": {
      const bind = bindAttr(node);
      return el(
        node,
        "div",
        {
          "data-kumiki-tile": "editable",
          contenteditable: editableMode(node.props),
          ...editableAttrs(node.props),
          "data-kumiki-bind": bind,
          // What a visitor's edit is told by, as an element keeps no record of the text it came with.
          "data-kumiki-text": node.text ?? "",
        },
        escapeText(drawnText(node.text ?? "")),
      );
    }
  }
}
