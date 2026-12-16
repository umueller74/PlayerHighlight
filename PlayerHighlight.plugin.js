/**
 * @name PlayerHighlight
 * @author Udo Mueller
 * @description Highlights players in game chat log lines like "[2026-11-02 18:33:32] Steam [Map] Player [Tribe]: text" (multiple name filters, each with its own color) and can hide parts of the prefix (time, platform, map, tribe).
 * @version 1.4.1
 */

const { React } = BdApi;
const h = React.createElement;

const PLATFORM = "Steam";
// [YYYY-MM-DD HH:MM:SS] Steam [map] <player>[ [tribe]]:
// Matched against the *rendered plain text* of a message (markdown such as
// **bold** already removed by Discord's parser, possibly split over several
// elements). Lazy name match stops at the optional " [tribe]" or the first
// ":"; translations may insert a space before ":".
// Groups: 1 "[date time] " | 2 date+" " | 3 ":SS" | 4 "Steam " | 5 "[map] " | 6 map suffix from the
// last "_" (e.g. "_WP") | 7 name | 8 " [tribe]"
const LINE_RE = new RegExp(
  String.raw`(\[(\d{4}-\d{2}-\d{2} )\d{2}:\d{2}(:\d{2})\] )(${PLATFORM} )(\[[^\]\n]*?(_[^_\]\n]*)?\] )([^\n]+?)( \[[^\]\n]*\])?\s*:`,
  "gd",
);
// Cheap pre-filter on raw message content (raw may contain markdown like "Steam **[").
const QUICK_RE = new RegExp(String.raw`\] ${PLATFORM} `);
const QUICK = `] ${PLATFORM} `;

const TIME_MODES = ["full", "time", "short", "hide"]; // full | HH:MM:SS | HH:MM | hidden
const MAP_MODES = ["full", "short", "hide"]; // full | without "_WP" suffix | hidden
const DEFAULT_STRIP = { time: "full", platform: false, map: "full", tribe: false };
const DEFAULTS = { filters: [], tint: true, strip: DEFAULT_STRIP };

/** "Playername", "Player*", "?layername" (case-insensitive, whole name) or "/regex/". */
function compile(pattern) {
  const p = (pattern || "").trim();
  if (!p) return null;
  try {
    if (p.length > 2 && p.startsWith("/") && p.endsWith("/"))
      return new RegExp(p.slice(1, -1), "i");
    const esc = p
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");
    return new RegExp(`^${esc}$`, "i");
  } catch {
    return null;
  }
}

function findRule(rules, name) {
  const n = name.trim();
  return rules.find((r) => r.re.test(n));
}

const stripActive = (st) =>
  !!st && (st.time !== "full" || st.platform || st.map !== "full" || st.tribe);

/** Concatenated text of all string leaves, in render order. */
function flatten(node) {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(flatten).join("");
  if (React.isValidElement(node) && node.props && node.props.children !== undefined)
    return flatten(node.props.children);
  return "";
}

/**
 * Find log lines in flat text. Returns one entry per line (flat offsets):
 * {ls, le, ns, ne, color|null, cut: [[s,e],...], title|null}
 */
function findHits(text, ctx) {
  const ms = [...text.matchAll(LINE_RE)];
  const strip = ctx.strip;
  const hits = [];
  ms.forEach((m, i) => {
    const rule = findRule(ctx.rules, m[7]);
    const cut = [];
    if (strip.time === "hide") cut.push(m.indices[1]);
    else {
      if (strip.time === "time" || strip.time === "short") cut.push(m.indices[2]);
      if (strip.time === "short") cut.push(m.indices[3]);
    }
    if (strip.platform) cut.push(m.indices[4]);
    if (strip.map === "hide") cut.push(m.indices[5]);
    else if (strip.map === "short" && m[6]) cut.push(m.indices[6]);
    if (strip.tribe && m[8]) cut.push(m.indices[8]);
    if (!rule && !cut.length) return;
    const nl = text.indexOf("\n", m.index);
    const next = i + 1 < ms.length ? ms[i + 1].index : text.length;
    const le = Math.min(nl < 0 ? text.length : nl, next);
    const [ns, ne] = m.indices[7];
    const title = cut.length
      ? [m[1].trim().slice(1, -1), m[4].trim(), m[5].trim().slice(1, -1), m[8] && m[8].trim().slice(1, -1)]
          .filter(Boolean)
          .join(" · ")
      : null;
    hits.push({ ls: m.index, le, ns, ne, color: rule ? rule.color : null, cut, title });
  });
  return hits;
}

function paintString(str, ctx, st) {
  const a = st.pos;
  const b = a + str.length;
  st.pos = b;
  const rel = st.hits.filter((x) => x.ls < b && x.le > a);
  if (!rel.length || !str) return str;
  const cuts = new Set([a, b]);
  const add = (c) => c > a && c < b && cuts.add(c);
  for (const x of rel) {
    [x.ls, x.le, x.ns, x.ne].forEach(add);
    for (const [s, e] of x.cut) add(s), add(e);
  }
  const pts = [...cuts].sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const x0 = pts[i];
    const piece = str.slice(x0 - a, pts[i + 1] - a);
    const hit = rel.find((x) => x.ls <= x0 && x0 < x.le);
    if (!hit) {
      out.push(piece);
      continue;
    }
    if (hit.cut.some(([s, e]) => s <= x0 && x0 < e)) continue; // stripped
    const isName = hit.ns <= x0 && x0 < hit.ne;
    const tint = ctx.tint && hit.color;
    const style = {};
    if (tint) {
      style.backgroundColor = hit.color + "33";
      if (!st.started.has(hit)) style.borderLeft = `3px solid ${hit.color}`;
    }
    const start = tint && !st.started.has(hit);
    st.started.add(hit);
    if (isName && hit.color) style.color = hit.color;
    const title = isName ? hit.title : null;
    if (!tint && !(isName && (hit.color || title))) {
      out.push(piece);
      continue;
    }
    out.push(
      h(
        "span",
        {
          key: `ph-${st.k++}`,
          className: [tint && "ph-line", start && "ph-start", isName && hit.color && "ph-name"]
            .filter(Boolean)
            .join(" ") || undefined,
          style,
          title: title || undefined,
        },
        piece,
      ),
    );
  }
  return out;
}

function paint(node, ctx, st) {
  if (typeof node === "string") return paintString(node, ctx, st);
  if (Array.isArray(node)) {
    let changed = false;
    const res = node.map((n) => {
      const v = paint(n, ctx, st);
      if (v !== n) changed = true;
      return v;
    });
    return changed ? res : node;
  }
  if (React.isValidElement(node) && node.props && node.props.children !== undefined) {
    const c = paint(node.props.children, ctx, st);
    return c === node.props.children ? node : React.cloneElement(node, { children: c });
  }
  return node;
}

/** Highlight player names / strip prefix parts in a rendered node tree (formatting-agnostic). */
function highlightNodes(nodes, ctx) {
  if (!ctx.rules.length && !stripActive(ctx.strip)) return nodes;
  const text = flatten(nodes);
  if (!text.includes(QUICK)) return nodes;
  const hits = findHits(text, ctx);
  if (!hits.length) return nodes;
  return paint(nodes, ctx, { pos: 0, hits, k: 0, started: new Set() });
}

function Highlight({ nodes, plugin }) {
  React.useSyncExternalStore(plugin.subscribe, plugin.getVersion);
  return highlightNodes(nodes, plugin.ctx);
}

const CSS = `
  .ph-line { padding: 0; }
  .ph-line.ph-start { padding-left: 3px; }
  .ph-name { font-weight: 700; }
  .ph-panel { color: var(--text-default); }
  .ph-help { font-size: 0.8rem; color: var(--text-muted); margin-bottom: 12px; line-height: 1.4; }
  .ph-help code { background: var(--background-mod-strong); padding: 0 3px; border-radius: 3px; }
  .ph-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .ph-row input[type="text"] {
    flex: 1; min-width: 0; padding: 6px 8px; border-radius: 4px;
    border: 1px solid var(--border-muted); background: var(--background-mod-muted);
    color: var(--text-default); font-size: 0.9rem;
  }
  .ph-row input[type="text"].ph-bad { border-color: var(--status-danger, #da373c); }
  .ph-row input[type="color"] {
    width: 36px; height: 30px; padding: 0; border: none; background: none; cursor: pointer;
  }
  .ph-btn {
    padding: 6px 12px; border-radius: 4px; border: none; cursor: pointer;
    background: var(--button-secondary-background, #4e5058); color: #fff; font-size: 0.85rem;
  }
  .ph-del { background: transparent; color: var(--text-muted); font-size: 1rem; padding: 4px 8px; }
  .ph-del:hover { color: var(--status-danger, #da373c); }
  .ph-opt { display: flex; align-items: center; gap: 8px; margin-top: 16px; font-size: 0.9rem; }
  .ph-section { margin-top: 20px; margin-bottom: 6px; font-weight: 600; font-size: 0.95rem; }
  .ph-opt + .ph-opt { margin-top: 8px; }
  .ph-select {
    margin-left: 4px; padding: 4px 6px; border-radius: 4px; border: 1px solid var(--border-muted);
    background: var(--background-mod-muted); color: var(--text-default); font-size: 0.85rem;
  }
  .ph-preview { margin-top: 16px; font-size: 0.9rem; }
  .ph-preview input { width: 100%; box-sizing: border-box; margin-top: 4px; padding: 6px 8px;
    border-radius: 4px; border: 1px solid var(--border-muted);
    background: var(--background-mod-muted); color: var(--text-default); }
  .ph-preview-out { margin-top: 6px; white-space: pre-wrap; }
`;

module.exports = class PlayerHighlight {
  constructor(meta) {
    this.api = new BdApi(meta.name);
    this.version = 0;
    this.listeners = new Set();
    this.subscribe = (cb) => {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    };
    this.getVersion = () => this.version;
    const saved = this.api.Data.load("settings") || {};
    this.settings = {
      filters: Array.isArray(saved.filters) ? saved.filters : DEFAULTS.filters,
      tint: saved.tint ?? DEFAULTS.tint,
      strip: { ...DEFAULT_STRIP, ...(saved.strip || {}) },
    };
    const sp = this.settings.strip;
    if (!TIME_MODES.includes(sp.time)) sp.time = "full";
    if (sp.map === true) sp.map = "hide"; // migrate 1.3.0 boolean
    if (!MAP_MODES.includes(sp.map)) sp.map = "full";
    this.rebuild();
  }

  rebuild() {
    this.ctx = {
      tint: this.settings.tint,
      strip: this.settings.strip,
      rules: this.settings.filters
        .filter((f) => f.enabled !== false)
        .map((f) => ({ re: compile(f.pattern), color: f.color || "#ff9900" }))
        .filter((r) => r.re),
    };
    this.version++;
    for (const cb of this.listeners) cb();
  }

  save(patch) {
    Object.assign(this.settings, patch);
    this.api.Data.save("settings", this.settings);
    this.rebuild();
  }

  start() {
    this.api.DOM.addStyle(CSS);
    this.wait = new AbortController();
    BdApi.Webpack.waitForModule(
      (e) => {
        const s = e?.type?.toString();
        return s?.includes("SEND_FAILED") && s.includes("contentRef") && e.compare;
      },
      { signal: this.wait.signal },
    ).then((MessageContent) => {
      if (!MessageContent || this.wait.signal.aborted) return;
      this.api.Patcher.after(MessageContent, "type", (_, [props], ret) => {
        const msg = props?.message;
        if (!msg?.id || !QUICK_RE.test(msg.content || "")) return;
        this.hookAutoTranslate();
        const kids = ret?.props?.children;
        if (!Array.isArray(kids)) return;
        ret.props.children = kids.map((k) => this.wrap(k, 0));
      });
    });
  }

  /**
   * AutoTranslate re-parses translated messages from the raw string in its
   * render() (translation + hover original), bypassing the content we wrapped.
   * Patch that method on the current AutoTranslate instance (re-checked on every
   * render, so a reloaded AutoTranslate gets patched again).
   */
  hookAutoTranslate() {
    const inst = BdApi.Plugins.get("AutoTranslate")?.instance;
    if (!inst || inst === this.atInst || typeof inst.render !== "function") return;
    this.atInst = inst;
    this.api.Patcher.after(inst, "render", (_, [t], ret) => {
      if (!ret || !QUICK_RE.test(t?.raw || "")) return ret;
      // Shape: span.at-outer > [span.at-trans > [text, tag, ...extras], span.at-orig > [raw, tag, ...extras]].
      // Only highlight the first child (the message text) so the "(translated)" tag stays untinted.
      const parts = ret.props?.children;
      const ok =
        Array.isArray(parts) &&
        parts.every((p) => React.isValidElement(p) && Array.isArray(p.props?.children));
      if (!ok) return h(Highlight, { key: "ph-at", nodes: ret, plugin: this });
      return React.cloneElement(ret, {
        children: parts.map((p, i) => {
          const [text, ...rest] = p.props.children;
          return React.cloneElement(p, {
            key: p.key ?? `ph-at-${i}`,
            children: [h(Highlight, { key: "ph-at", nodes: text, plugin: this }), ...rest],
          });
        }),
      });
    });
  }

  /**
   * Discord (late Nov 2026) no longer passes the parsed content as an array child:
   * it renders an element with props {message, options, parsed}. Highlight its
   * `parsed` array in place, so the element keeps its type and `parsed` prop
   * (AutoTranslate looks for that prop, whichever plugin patches first).
   */
  wrapParsed(node) {
    const parsed = node.props.parsed;
    if (parsed.length === 1 && parsed[0]?.key === "ph-parsed") return node; // already wrapped
    const hl = h(Highlight, { key: "ph-parsed", nodes: parsed, plugin: this });
    const EB = BdApi.Components?.ErrorBoundary;
    const inner = EB ? h(EB, { key: "ph-parsed", name: "PlayerHighlight", fallback: parsed }, hl) : hl;
    return React.cloneElement(node, { parsed: [inner] });
  }

  /** Wrap the parsed content array; also reach into AutoTranslate's `original` prop. */
  wrap(node, depth) {
    if (Array.isArray(node)) return [h(Highlight, { key: "ph", nodes: node, plugin: this })];
    if (depth > 3 || !React.isValidElement(node) || !node.props) return node;
    if (Array.isArray(node.props.parsed)) return this.wrapParsed(node);
    if (Array.isArray(node.props.original))
      return React.cloneElement(node, {
        original: [h(Highlight, { key: "ph", nodes: node.props.original, plugin: this })],
      });
    const o = node.props.original;
    if (React.isValidElement(o) && Array.isArray(o.props?.parsed))
      return React.cloneElement(node, { original: this.wrapParsed(o) });
    const c = node.props.children;
    if (React.isValidElement(c)) {
      const w = this.wrap(c, depth + 1);
      return w === c ? node : React.cloneElement(node, { children: w });
    }
    return node;
  }

  stop() {
    this.wait?.abort();
    this.api.Patcher.unpatchAll();
    this.atInst = null;
    this.api.DOM.removeStyle();
    this.listeners.clear();
  }

  getSettingsPanel() {
    const self = this;
    const newId = () => Math.random().toString(36).slice(2, 10);

    function Panel() {
      const [filters, setFilters] = React.useState(self.settings.filters);
      const [tint, setTint] = React.useState(self.settings.tint);
      const [strip, setStrip] = React.useState(self.settings.strip);
      const editStrip = (patch) => {
        const next = { ...strip, ...patch };
        setStrip(next);
        self.save({ strip: next });
      };
      const [sample, setSample] = React.useState(
        "[2026-11-02 18:33:32] Steam [Astraeos_WP] Playername [Tribe of Playername]: hello",
      );
      React.useSyncExternalStore(self.subscribe, self.getVersion);

      const commit = (next) => {
        setFilters(next);
        self.save({ filters: next });
      };
      const edit = (id, patch) => commit(filters.map((f) => (f.id === id ? { ...f, ...patch } : f)));

      const rows = filters.map((f) =>
        h(
          "div",
          { className: "ph-row", key: f.id },
          h("input", {
            type: "checkbox",
            checked: f.enabled !== false,
            title: "Enabled",
            onChange: (e) => edit(f.id, { enabled: e.target.checked }),
          }),
          h("input", {
            type: "text",
            value: f.pattern,
            placeholder: "Player name, e.g. Playername or Player* or /^play/",
            className: f.pattern && !compile(f.pattern) ? "ph-bad" : undefined,
            onChange: (e) => edit(f.id, { pattern: e.target.value }),
          }),
          h("input", {
            type: "color",
            value: f.color,
            title: "Pick color",
            onChange: (e) => edit(f.id, { color: e.target.value }),
          }),
          h(
            "button",
            { className: "ph-btn ph-del", title: "Remove", onClick: () => commit(filters.filter((x) => x.id !== f.id)) },
            "✕",
          ),
        ),
      );

      return h(
        "div",
        { className: "ph-panel" },
        h(
          "div",
          { className: "ph-help" },
          "Matches lines like ",
          h("code", null, "[time] Steam [map] Player [tribe]: …"),
          " and colors the player name. Filters match the whole name, case-insensitive. ",
          h("code", null, "*"), " = any characters, ", h("code", null, "?"),
          " = one character, ", h("code", null, "/…/"), " = regular expression. First matching filter wins.",
        ),
        rows,
        h(
          "button",
          {
            className: "ph-btn",
            onClick: () =>
              commit([...filters, { id: newId(), pattern: "", color: "#ff9900", enabled: true }]),
          },
          "+ Add filter",
        ),
        h(
          "label",
          { className: "ph-opt" },
          h("input", {
            type: "checkbox",
            checked: tint,
            onChange: (e) => {
              setTint(e.target.checked);
              self.save({ tint: e.target.checked });
            },
          }),
          "Tint the whole line (otherwise only the name is colored)",
        ),
        h("div", { className: "ph-section" }, "Compact display"),
        h(
          "div",
          { className: "ph-help" },
          "Hide parts of the prefix on all matching lines (display only; the message itself and what AutoTranslate sends are unchanged). Hidden parts are shown as a tooltip on the player name.",
        ),
        h(
          "label",
          { className: "ph-opt" },
          "Time",
          h(
            "select",
            { className: "ph-select", value: strip.time, onChange: (e) => editStrip({ time: e.target.value }) },
            h("option", { value: "full" }, "Full ([2026-11-02 18:33:32])"),
            h("option", { value: "time" }, "Time only ([18:33:32])"),
            h("option", { value: "short" }, "Short ([18:33])"),
            h("option", { value: "hide" }, "Hidden"),
          ),
        ),
        h(
          "label",
          { className: "ph-opt" },
          "Map",
          h(
            "select",
            { className: "ph-select", value: strip.map, onChange: (e) => editStrip({ map: e.target.value }) },
            h("option", { value: "full" }, "Full ([LostColony_WP])"),
            h("option", { value: "short" }, "Short ([LostColony])"),
            h("option", { value: "hide" }, "Hidden"),
          ),
        ),
        ...[
          ["platform", `Hide "${PLATFORM}"`],
          ["tribe", "Hide tribe ([Tribe of …])"],
        ].map(([k, label]) =>
          h(
            "label",
            { className: "ph-opt", key: k },
            h("input", { type: "checkbox", checked: !!strip[k], onChange: (e) => editStrip({ [k]: e.target.checked }) }),
            label,
          ),
        ),
        h(
          "div",
          { className: "ph-preview" },
          "Preview",
          h("input", { type: "text", value: sample, onChange: (e) => setSample(e.target.value) }),
          h("div", { className: "ph-preview-out" }, highlightNodes(sample, self.ctx)),
        ),
      );
    }
    return h(Panel);
  }
};
