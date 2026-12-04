/* MiniSheet — a small Excel-like spreadsheet for practice, with a formula engine and task checking.
   Data shape: { rows, cols, cells: { "A1": { v, b, f, bd, cur, al, mg } } }
     v = raw input (formulas start with "="), b = bold, f = fill colour, bd = borders,
     cur = ₹ currency format, al = "center", mg = merged across N columns (horizontal only). */
(() => {
  /* ───────────── addresses ───────────── */
  const colName = (c) => { let s = ""; c += 1; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
  const colNum = (s) => { let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const addr = (r, c) => colName(c) + (r + 1);
  const parseAddr = (a) => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(String(a).toUpperCase().trim()); return m ? { r: +m[2] - 1, c: colNum(m[1]) } : null; };
  function expandRange(spec) {
    const out = [];
    String(spec).split(",").forEach((part) => {
      const [a, b] = part.trim().split(":");
      const p = parseAddr(a), q = parseAddr(b || a);
      if (!p || !q) return;
      for (let r = Math.min(p.r, q.r); r <= Math.max(p.r, q.r); r++)
        for (let c = Math.min(p.c, q.c); c <= Math.max(p.c, q.c); c++) out.push(addr(r, c));
    });
    return out;
  }

  /* ───────────── formula engine ───────────── */
  class Err { constructor(e) { this.e = e; } toString() { return this.e; } }
  const isErr = (v) => v instanceof Err;

  function tokenize(src) {
    const re = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|"((?:[^"]|"")*)"|(\$?[A-Za-z]{1,3}\$?\d+)(?![A-Za-z0-9_(])|([A-Za-z_][A-Za-z0-9_.]*)|(<=|>=|<>|[-+*/^&=<>(),:%]))/y;
    const toks = [];
    re.lastIndex = 0;
    while (re.lastIndex < src.length) {
      if (/^\s*$/.test(src.slice(re.lastIndex))) break;
      const start = re.lastIndex;
      const m = re.exec(src);
      if (!m || re.lastIndex === start) throw new Err("#ERROR!");
      if (m[1] != null) toks.push({ t: "num", v: parseFloat(m[1]) });
      else if (m[2] != null) toks.push({ t: "str", v: m[2].replace(/""/g, '"') });
      else if (m[3] != null) toks.push({ t: "ref", v: m[3].toUpperCase() });
      else if (m[4] != null) toks.push({ t: "id", v: m[4].toUpperCase() });
      else toks.push({ t: "op", v: m[5] });
    }
    return toks;
  }

  const parseCache = new Map();
  function parse(src) {
    if (parseCache.has(src)) return parseCache.get(src);
    const toks = tokenize(src);
    let i = 0;
    const peek = () => toks[i];
    const isOp = (v) => toks[i] && toks[i].t === "op" && toks[i].v === v;
    const expect = (v) => { if (!isOp(v)) throw new Err("#ERROR!"); i++; };

    function comparison() {
      let a = concat();
      while (peek() && peek().t === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(peek().v)) { const op = toks[i++].v; a = { k: "bin", op, a, b: concat() }; }
      return a;
    }
    function concat() { let a = additive(); while (isOp("&")) { i++; a = { k: "bin", op: "&", a, b: additive() }; } return a; }
    function additive() { let a = term(); while (isOp("+") || isOp("-")) { const op = toks[i++].v; a = { k: "bin", op, a, b: term() }; } return a; }
    function term() { let a = power(); while (isOp("*") || isOp("/")) { const op = toks[i++].v; a = { k: "bin", op, a, b: power() }; } return a; }
    function power() { let a = unary(); while (isOp("^")) { i++; a = { k: "bin", op: "^", a, b: unary() }; } return a; }
    function unary() {
      if (isOp("-")) { i++; return { k: "neg", a: unary() }; }
      if (isOp("+")) { i++; return unary(); }
      let a = primary();
      while (isOp("%")) { i++; a = { k: "pct", a }; }
      return a;
    }
    function primary() {
      const t = toks[i++];
      if (!t) throw new Err("#ERROR!");
      if (t.t === "num") return { k: "n", v: t.v };
      if (t.t === "str") return { k: "s", v: t.v };
      if (t.t === "ref") {
        const p = parseAddr(t.v);
        if (isOp(":")) {
          i++;
          const t2 = toks[i++];
          if (!t2 || t2.t !== "ref") throw new Err("#ERROR!");
          const q = parseAddr(t2.v);
          return { k: "rng", r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) };
        }
        return { k: "ref", r: p.r, c: p.c };
      }
      if (t.t === "id") {
        if (isOp("(")) {
          i++;
          const args = [];
          if (!isOp(")")) { args.push(comparison()); while (isOp(",")) { i++; args.push(comparison()); } }
          expect(")");
          return { k: "fn", name: t.v, args };
        }
        if (t.v === "TRUE") return { k: "b", v: true };
        if (t.v === "FALSE") return { k: "b", v: false };
        throw new Err("#NAME?");
      }
      if (t.t === "op" && t.v === "(") { const e = comparison(); expect(")"); return e; }
      throw new Err("#ERROR!");
    }
    const ast = comparison();
    if (i < toks.length) throw new Err("#ERROR!");
    parseCache.set(src, ast);
    return ast;
  }

  function literal(raw) {
    if (raw == null) return null;
    const s = String(raw).trim();
    if (s === "") return null;
    if (/^-?[\d,]*\.?\d+$/.test(s) && /\d/.test(s)) { const n = Number(s.replace(/,/g, "")); if (!isNaN(n)) return n; }
    if (/^-?\d+(\.\d+)?%$/.test(s)) return Number(s.slice(0, -1)) / 100;
    if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
    return String(raw);
  }

  // criteria like ">100", "Pune", "<>Done", 50 for COUNTIF / SUMIF
  function makeCrit(c) {
    if (typeof c === "number") return (v) => typeof v === "number" && v === c;
    const s = String(c ?? "");
    const m = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(s);
    const op = m[1] || "=", rhs = m[2];
    const num = rhs.trim() !== "" && !isNaN(Number(rhs)) ? Number(rhs) : null;
    const cmp = (a, b) => ({ "=": a === b, "<>": a !== b, "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b }[op]);
    return (v) => {
      if (isErr(v)) return false;
      if (num !== null) {
        if (typeof v === "number") return cmp(v, num);
        if (op === "<>") return true;
        return false;
      }
      return cmp(String(v ?? "").toLowerCase(), rhs.toLowerCase());
    };
  }
  const sameKey = (a, b) => (typeof a === "number" || typeof b === "number" ? Number(a) === Number(b) && a !== null && b !== null && a !== "" && b !== "" : String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase());

  function toNum(v) {
    if (isErr(v)) throw v;
    if (v == null) return 0;
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    const n = literal(v);
    if (typeof n === "number") return n;
    throw new Err("#VALUE!");
  }
  const toStr = (v) => { if (isErr(v)) throw v; if (v == null) return ""; if (typeof v === "boolean") return v ? "TRUE" : "FALSE"; return String(v); };
  const truthy = (v) => (typeof v === "string" ? (() => { throw new Err("#VALUE!"); })() : toNum(v) !== 0);

  class Engine {
    constructor(data) { this.data = data; this.cache = new Map(); this.stack = new Set(); }
    raw(a) { const c = this.data.cells[a]; return c && c.v != null ? String(c.v) : ""; }
    value(a) {
      if (this.cache.has(a)) return this.cache.get(a);
      const raw = this.raw(a);
      let v;
      if (raw.startsWith("=")) {
        if (this.stack.has(a)) return new Err("#CYCLE!");
        this.stack.add(a);
        try { v = this.ev(parse(raw.slice(1))); if (Array.isArray(v)) v = v.length === 1 ? v[0] : new Err("#VALUE!"); if (v == null) v = 0; }
        catch (e) { v = isErr(e) ? e : new Err("#ERROR!"); }
        this.stack.delete(a);
      } else v = literal(raw);
      this.cache.set(a, v);
      return v;
    }
    ev(n) {
      switch (n.k) {
        case "n": case "s": case "b": return n.v;
        case "ref": { const v = this.value(addr(n.r, n.c)); if (isErr(v)) throw v; return v; }
        case "rng": {
          const out = [];
          for (let r = n.r1; r <= n.r2; r++) for (let c = n.c1; c <= n.c2; c++) out.push(this.value(addr(r, c)));
          return out;
        }
        case "neg": return -toNum(this.scalar(n.a));
        case "pct": return toNum(this.scalar(n.a)) / 100;
        case "bin": {
          const a = this.scalar(n.a), b = this.scalar(n.b);
          switch (n.op) {
            case "+": return toNum(a) + toNum(b);
            case "-": return toNum(a) - toNum(b);
            case "*": return toNum(a) * toNum(b);
            case "/": { const d = toNum(b); if (d === 0) throw new Err("#DIV/0!"); return toNum(a) / d; }
            case "^": return Math.pow(toNum(a), toNum(b));
            case "&": return toStr(a) + toStr(b);
            default: {
              if (isErr(a)) throw a; if (isErr(b)) throw b;
              let x = a ?? (typeof b === "string" ? "" : 0), y = b ?? (typeof a === "string" ? "" : 0);
              if (typeof x === "string" && typeof y === "string") { x = x.toLowerCase(); y = y.toLowerCase(); }
              else if (typeof x === "string" || typeof y === "string") { x = String(x).toLowerCase(); y = String(y).toLowerCase(); }
              return { "=": x === y, "<>": x !== y, "<": x < y, ">": x > y, "<=": x <= y, ">=": x >= y }[n.op];
            }
          }
        }
        case "fn": return this.fn(n);
      }
      throw new Err("#ERROR!");
    }
    scalar(node) { const v = this.ev(node); if (Array.isArray(v)) { if (v.length === 1) return v[0]; throw new Err("#VALUE!"); } return v; }
    nums(args) {
      const out = [];
      for (const a of args) {
        const v = this.ev(a);
        if (Array.isArray(v)) v.forEach((x) => { if (isErr(x)) throw x; if (typeof x === "number") out.push(x); });
        else out.push(toNum(v));
      }
      return out;
    }
    grid(node) {
      if (node.k !== "rng") { const v = this.scalar(node); return { rows: 1, cols: 1, at: () => v }; }
      return { rows: node.r2 - node.r1 + 1, cols: node.c2 - node.c1 + 1, at: (i, j) => this.value(addr(node.r1 + i, node.c1 + j)) };
    }
    flat(node) { const g = this.grid(node); const out = []; for (let i = 0; i < g.rows; i++) for (let j = 0; j < g.cols; j++) out.push(g.at(i, j)); return out; }
    str(node) { return toStr(this.scalar(node)); }
    fn(n) {
      const A = n.args;
      switch (n.name) {
        case "COUNTIF": { const crit = makeCrit(this.scalar(A[1])); return this.flat(A[0]).filter(crit).length; }
        case "SUMIF": case "AVERAGEIF": {
          const crit = makeCrit(this.scalar(A[1]));
          const keys = this.flat(A[0]), vals = A[2] ? this.flat(A[2]) : keys;
          const xs = keys.map((k, i) => (crit(k) && typeof vals[i] === "number" ? vals[i] : null)).filter((x) => x !== null);
          if (n.name === "SUMIF") return xs.reduce((a, b) => a + b, 0);
          if (!xs.length) throw new Err("#DIV/0!");
          return xs.reduce((a, b) => a + b, 0) / xs.length;
        }
        case "VLOOKUP": {
          const key = this.scalar(A[0]); if (isErr(key)) throw key;
          const g = this.grid(A[1]);
          const col = Math.floor(toNum(this.scalar(A[2])));
          if (col < 1 || col > g.cols) throw new Err("#REF!");
          const approx = A[3] ? truthy(this.scalar(A[3])) : true;
          let hit = -1;
          for (let i = 0; i < g.rows; i++) {
            const k = g.at(i, 0);
            if (sameKey(k, key)) { hit = i; break; }
            if (approx && typeof k === "number" && typeof key === "number" && k <= key) hit = i;
          }
          if (hit < 0) throw new Err("#N/A");
          const v = g.at(hit, col - 1); if (isErr(v)) throw v; return v ?? 0;
        }
        case "XLOOKUP": {
          const key = this.scalar(A[0]); if (isErr(key)) throw key;
          const look = this.flat(A[1]), ret = this.flat(A[2]);
          const i = look.findIndex((k) => sameKey(k, key));
          if (i < 0) { if (A[3]) return this.scalar(A[3]); throw new Err("#N/A"); }
          const v = ret[i]; if (isErr(v)) throw v; return v ?? 0;
        }
        case "UPPER": return this.str(A[0]).toUpperCase();
        case "LOWER": return this.str(A[0]).toLowerCase();
        case "PROPER": return this.str(A[0]).toLowerCase().replace(/(^|[^a-z])([a-z])/g, (m, a, b) => a + b.toUpperCase());
        case "TRIM": return this.str(A[0]).replace(/\s+/g, " ").trim();
        case "LEN": return this.str(A[0]).length;
        case "LEFT": return this.str(A[0]).slice(0, A[1] ? toNum(this.scalar(A[1])) : 1);
        case "RIGHT": { const t = this.str(A[0]); const k = A[1] ? toNum(this.scalar(A[1])) : 1; return k ? t.slice(-k) : ""; }
        case "CONCAT": return A.map((a) => this.flat(a).map(toStr).join("")).join("");
        case "SUM": return this.nums(A).reduce((s, x) => s + x, 0);
        case "AVERAGE": { const xs = this.nums(A); if (!xs.length) throw new Err("#DIV/0!"); return xs.reduce((s, x) => s + x, 0) / xs.length; }
        case "MIN": { const xs = this.nums(A); return xs.length ? Math.min(...xs) : 0; }
        case "MAX": { const xs = this.nums(A); return xs.length ? Math.max(...xs) : 0; }
        case "COUNT": { let k = 0; A.forEach((a) => { const v = this.ev(a); (Array.isArray(v) ? v : [v]).forEach((x) => { if (typeof x === "number") k++; }); }); return k; }
        case "COUNTA": { let k = 0; A.forEach((a) => { const v = this.ev(a); (Array.isArray(v) ? v : [v]).forEach((x) => { if (x != null && x !== "") k++; }); }); return k; }
        case "ROUND": { const x = toNum(this.scalar(A[0])), d = A[1] ? toNum(this.scalar(A[1])) : 0; const p = Math.pow(10, d); return Math.round(x * p) / p; }
        case "ABS": return Math.abs(toNum(this.scalar(A[0])));
        case "IF": { if (A.length < 2) throw new Err("#ERROR!"); return truthy(this.scalar(A[0])) ? this.scalar(A[1]) : A[2] ? this.scalar(A[2]) : false; }
        case "AND": return A.every((a) => truthy(this.scalar(a)));
        case "OR": return A.some((a) => truthy(this.scalar(a)));
        case "NOT": return !truthy(this.scalar(A[0]));
        default: throw new Err("#NAME?");
      }
    }
  }

  /* ───────────── formula text helpers ───────────── */
  // Apply fn to every cell reference outside string literals. fn(r, c, absR, absC) → {r, c} or null (= #REF!)
  function transformRefs(formula, fn) {
    return formula.split(/("(?:[^"]|"")*")/).map((part, i) => {
      if (i % 2 === 1) return part;
      return part.replace(/(?<![A-Z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Z0-9_(])/g, (m, ac, col, ar, row) => {
        const res = fn(+row - 1, colNum(col), !!ar, !!ac);
        if (!res || res.r < 0 || res.c < 0) return "#REF!";
        return `${ac}${colName(res.c)}${ar}${res.r + 1}`;
      });
    }).join("");
  }
  const shiftFormula = (f, dr, dc) => transformRefs(f, (r, c, absR, absC) => ({ r: absR ? r : r + dr, c: absC ? c : c + dc }));
  const normalizeFormula = (s) => s.split(/("(?:[^"]|"")*")/).map((p, i) => (i % 2 ? p : p.toUpperCase())).join("");

  function display(v, cell) {
    if (v == null) return "";
    if (isErr(v)) return v.e;
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    if (typeof v === "number") {
      if (cell && cell.cur) return "₹" + v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (cell && cell.pc) return String(Math.round(v * 10000) / 100) + "%";
      return String(Math.round(v * 1e9) / 1e9);
    }
    return String(v);
  }

  /* ───────────── sort / filter helpers ───────────── */
  function currentRegion(data, r, c) {
    const filled = (rr, cc) => rr >= 0 && cc >= 0 && rr < data.rows && cc < data.cols && data.cells[addr(rr, cc)]?.v != null && data.cells[addr(rr, cc)].v !== "";
    let r1 = r, r2 = r, c1 = c, c2 = c, grew = true;
    while (grew) {
      grew = false;
      const rowHas = (rr) => { for (let cc = c1 - 1; cc <= c2 + 1; cc++) if (filled(rr, cc)) return true; return false; };
      const colHas = (cc) => { for (let rr = r1 - 1; rr <= r2 + 1; rr++) if (filled(rr, cc)) return true; return false; };
      if (r1 > 0 && rowHas(r1 - 1)) { r1--; grew = true; }
      if (r2 < data.rows - 1 && rowHas(r2 + 1)) { r2++; grew = true; }
      if (c1 > 0 && colHas(c1 - 1)) { c1--; grew = true; }
      if (c2 < data.cols - 1 && colHas(c2 + 1)) { c2++; grew = true; }
    }
    return { r1, r2, c1, c2 };
  }
  function hiddenRows(data, eng) {
    const hidden = new Set();
    const f = data.filter;
    if (!f || !f.by) return hidden;
    eng = eng || new Engine(data);
    for (let r = f.r1 + 1; r <= f.r2; r++) {
      for (const [col, allowed] of Object.entries(f.by)) {
        const a = addr(r, +col);
        const shown = display(eng.value(a), data.cells[a]);
        if (!allowed.includes(shown)) { hidden.add(r); break; }
      }
    }
    return hidden;
  }

  /* ───────────── task checking ───────────── */
  const normText = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  function checkTask(data, task) {
    if (Array.isArray(task.all)) return task.all.length > 0 && task.all.every((t) => checkTask(data, t));
    const eng = new Engine(data);
    if (task.filterExists && !data.filter) return false;
    if (task.filterExists && !task.cells && !task.hidden && !task.visible) return true;
    if (task.filterOn && !(data.filter && data.filter.by && Object.keys(data.filter.by).length)) return false;
    if (task.hidden || task.visible) {
      const hid = hiddenRows(data, eng);
      if (task.hidden && !expandRange(task.hidden).every((a) => hid.has(parseAddr(a).r))) return false;
      if (task.visible && !expandRange(task.visible).every((a) => !hid.has(parseAddr(a).r))) return false;
      if (!task.cells) return true;
    }
    if (task.filterOn && !task.cells) return true;
    const cells = expandRange(task.cells || "");
    if (!cells.length) return false;
    return cells.every((a, i) => {
      const cell = data.cells[a] || {};
      const raw = cell.v != null ? String(cell.v) : "";
      const pick = (x) => (Array.isArray(x) ? x[i] : x);
      if (task.text != null && normText(raw) !== normText(pick(task.text))) return false;
      if (task.value != null) {
        const v = eng.value(a);
        const want = pick(task.value);
        const wants = Array.isArray(want) ? want : [want]; // a nested array means "any of these"
        if (typeof v !== "number" || !wants.some((w) => Math.abs(v - w) < 1e-6)) return false;
      }
      if (task.formula && !raw.startsWith("=")) return false;
      if (task.shows != null && normText(display(eng.value(a), cell)) !== normText(pick(task.shows))) return false;
      if (task.has != null) {
        const f = raw.toUpperCase().replace(/\s+/g, "");
        const list = Array.isArray(task.has) ? task.has : [task.has];
        if (!list.some((h) => f.includes(String(h).toUpperCase().replace(/\s+/g, "")))) return false;
      }
      if (task.notEmpty && raw === "") return false;
      if (task.bold && !cell.b) return false;
      if (task.fill && !cell.f) return false;
      if (task.border && !cell.bd) return false;
      if (task.currency && !cell.cur) return false;
      if (task.percent && !cell.pc) return false;
      if (task.center && cell.al !== "center") return false;
      if (task.merged && !((cell.mg || 1) >= task.merged)) return false;
      return true;
    });
  }

  /* ───────────── UI ───────────── */
  const FILLS = [["", "No colour"], ["#fff3b0", "Yellow"], ["#dbeafe", "Blue"], ["#dcfce7", "Green"], ["#fce7f3", "Pink"], ["#e5e7eb", "Grey"]];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  class MiniSheet {
    constructor(container, opts = {}) {
      this.el = container;
      this.readOnly = !!opts.readOnly;
      this.onChange = opts.onChange || (() => {});
      this.onMessage = opts.onMessage || (() => {});
      this.data = MiniSheet.clean(opts.data);
      this.sel = { r: 0, c: 0, r2: 0, c2: 0 };
      this.editing = null;
      this.undoStack = [];
      this.build();
      this.render();
    }

    static clean(d) {
      const data = JSON.parse(JSON.stringify(d || {}));
      data.rows = Math.max(data.rows || 15, 5);
      data.cols = Math.max(data.cols || 6, 3);
      data.cells = data.cells || {};
      return data;
    }

    setData(d) { this.data = MiniSheet.clean(d); this.editing = null; this.render(); }
    getData() { return JSON.parse(JSON.stringify(this.data)); }

    /* ── structure ── */
    build() {
      this.el.classList.add("ms");
      this.el.innerHTML = `
        ${this.readOnly ? "" : `<div class="ms-toolbar">
          <button data-act="bold" title="Bold (Ctrl+B)"><b>B</b> Bold</button>
          <span class="ms-dd"><button data-act="filltoggle" title="Fill Color">🪣 Fill Color ▾</button>
            <span class="ms-palette" hidden>${FILLS.map(([c, n]) => `<button data-fill="${c}" title="${n}" style="background:${c || "#fff"}">${c ? "" : "✕"}</button>`).join("")}</span></span>
          <button data-act="borders" title="All Borders">▦ Borders</button>
          <button data-act="currency" title="Currency ₹ (Ctrl+1)">₹ Currency</button>
          <button data-act="percent" title="Percent Style">% Percent</button>
          <button data-act="center" title="Center">≡ Center</button>
          <button data-act="merge" title="Merge & Center">⇔ Merge &amp; Center</button>
          <button data-act="autosum" title="AutoSum">Σ AutoSum</button>
          <button data-act="sortasc" title="Sort A to Z (smallest to largest)">↑ Sort A→Z</button>
          <button data-act="sortdesc" title="Sort Z to A (largest to smallest)">↓ Sort Z→A</button>
          <button data-act="filter" title="Filter">▼ Filter</button>
          <button data-act="insertrow" title="Insert row above">＋ Insert row</button>
          <button data-act="undo" title="Undo (Ctrl+Z)">↶ Undo</button>
        </div>`}
        <div class="ms-fbar"><input class="ms-name" readonly aria-label="Name Box" /><span class="ms-fx">fx</span>
          <input class="ms-formula" aria-label="Formula bar" ${this.readOnly ? "readonly" : ""} /></div>
        <div class="ms-grid" tabindex="0"><table class="ms-table"></table></div>
        <div class="ms-menu" hidden></div>
        <div class="ms-dialog" hidden></div>`;
      this.$table = this.el.querySelector(".ms-table");
      this.$grid = this.el.querySelector(".ms-grid");
      this.$name = this.el.querySelector(".ms-name");
      this.$fx = this.el.querySelector(".ms-formula");
      this.$menu = this.el.querySelector(".ms-menu");
      this.$dialog = this.el.querySelector(".ms-dialog");
      this.bind();
    }

    bounds() { const s = this.sel; return { r1: Math.min(s.r, s.r2), r2: Math.max(s.r, s.r2), c1: Math.min(s.c, s.c2), c2: Math.max(s.c, s.c2) }; }
    selAddrs() { const b = this.bounds(); const out = []; for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) out.push(addr(r, c)); return out; }

    coveredMap() {
      const covered = new Map();
      for (const [a, cell] of Object.entries(this.data.cells)) {
        if (cell.mg > 1) { const p = parseAddr(a); for (let k = 1; k < cell.mg; k++) covered.set(addr(p.r, p.c + k), a); }
      }
      return covered;
    }

    render() {
      const eng = new Engine(this.data);
      const hid = hiddenRows(this.data, eng);
      const flt = this.data.filter;
      const b = this.bounds();
      const covered = this.coveredMap();
      const fill = this.fillPreview;
      let html = `<thead><tr><th class="ms-corner"></th>${Array.from({ length: this.data.cols }, (_, c) => `<th class="${c >= b.c1 && c <= b.c2 ? "hl" : ""}">${colName(c)}</th>`).join("")}</tr></thead><tbody>`;
      for (let r = 0; r < this.data.rows; r++) {
        if (hid.has(r)) continue;
        const fRow = flt && hid.size && r > flt.r1 && r <= flt.r2;
        html += `<tr><th class="ms-rowh ${r >= b.r1 && r <= b.r2 ? "hl" : ""} ${fRow ? "frow" : ""}" data-row="${r}">${r + 1}</th>`;
        for (let c = 0; c < this.data.cols; c++) {
          const a = addr(r, c);
          if (covered.has(a)) continue;
          const cell = this.data.cells[a] || {};
          const span = cell.mg > 1 ? Math.min(cell.mg, this.data.cols - c) : 1;
          const inSel = r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2;
          const isAct = r === this.sel.r && c === this.sel.c;
          const inFill = fill && r >= fill.r1 && r <= fill.r2 && c >= fill.c1 && c <= fill.c2;
          const v = eng.value(a);
          const isNum = typeof v === "number";
          const cls = ["ms-c", inSel ? "sel" : "", isAct ? "act" : "", inFill ? "fillprev" : "", cell.bd ? "bd" : "", cell.b ? "b" : "",
            cell.al === "center" ? "ctr" : isNum ? "num" : "", isErr(v) ? "err" : ""].filter(Boolean).join(" ");
          const style = cell.f ? `background:${cell.f}` : "";
          let inner;
          if (this.editing && this.editing.r === r && this.editing.c === c) inner = `<input class="ms-edit" value="${esc(this.editing.text)}" />`;
          else inner = `<span>${esc(display(v, cell))}</span>`;
          const handle = !this.readOnly && !this.editing && r === b.r2 && c + span - 1 >= b.c2 && c <= b.c2 ? `<i class="ms-handle" title="Fill handle — drag to copy"></i>` : "";
          const fbtn = flt && r === flt.r1 && c >= flt.c1 && c <= flt.c2 ? `<b class="ms-fbtn ${flt.by && flt.by[c] ? "on" : ""}" data-fcol="${c}" title="Filter this column">${flt.by && flt.by[c] ? "⏷" : "▾"}</b>` : "";
          html += `<td class="${cls}${fbtn ? " hasf" : ""}" style="${style}" data-a="${a}" data-r="${r}" data-c="${c}" ${span > 1 ? `colspan="${span}"` : ""}>${inner}${fbtn}${handle}</td>`;
        }
        html += `</tr>`;
      }
      this.$table.innerHTML = html + `</tbody>`;
      const act = addr(this.sel.r, this.sel.c);
      this.$name.value = act;
      if (document.activeElement !== this.$fx) this.$fx.value = this.editing ? this.editing.text : this.data.cells[act]?.v ?? "";
      const ed = this.$table.querySelector(".ms-edit");
      if (ed) {
        ed.focus();
        const n = ed.value.length;
        ed.setSelectionRange(n, n);
        ed.addEventListener("input", () => { this.editing.text = ed.value; this.$fx.value = ed.value; });
        ed.addEventListener("keydown", (e) => this.editKey(e));
        ed.addEventListener("blur", () => setTimeout(() => { if (this.editing && document.activeElement !== this.$fx) this.commit(); }, 0));
      }
    }

    /* ── mutations ── */
    snapshot() { this.undoStack.push(JSON.stringify(this.data)); if (this.undoStack.length > 60) this.undoStack.shift(); }
    changed() { this.render(); this.onChange(this.getData()); }
    undo() { const s = this.undoStack.pop(); if (!s) return this.onMessage("Nothing to undo"); this.data = JSON.parse(s); this.editing = null; this.changed(); }

    setRaw(a, text) {
      let v = String(text ?? "");
      if (v.startsWith("=")) v = normalizeFormula(v);
      const cell = { ...(this.data.cells[a] || {}) };
      if (v === "") delete cell.v; else cell.v = v;
      if (/^-?\d+(\.\d+)?%$/.test(v.trim())) cell.pc = true;
      if (Object.keys(cell).length) this.data.cells[a] = cell; else delete this.data.cells[a];
    }

    startEdit(text) {
      if (this.readOnly) return;
      const a = addr(this.sel.r, this.sel.c);
      this.editing = { r: this.sel.r, c: this.sel.c, text: text != null ? text : this.data.cells[a]?.v ?? "" };
      this.render();
    }
    commit(move) {
      if (!this.editing) return;
      const { r, c, text } = this.editing;
      const a = addr(r, c);
      this.editing = null;
      const before = this.data.cells[a]?.v ?? "";
      if (String(before) !== String(text)) { this.snapshot(); this.setRaw(a, text); }
      if (move) this.move(move[0], move[1], false, true);
      if (String(before) !== String(text)) this.changed(); else this.render();
      this.$grid.focus({ preventScroll: true });
    }
    cancelEdit() { this.editing = null; this.render(); this.$grid.focus({ preventScroll: true }); }

    move(dr, dc, extend, quiet) {
      const s = this.sel;
      if (extend) { s.r2 = Math.max(0, Math.min(this.data.rows - 1, s.r2 + dr)); s.c2 = Math.max(0, Math.min(this.data.cols - 1, s.c2 + dc)); }
      else {
        const cell = this.data.cells[addr(s.r, s.c)];
        const step = dc > 0 && cell?.mg > 1 ? cell.mg : 1;
        s.r = Math.max(0, Math.min(this.data.rows - 1, s.r + dr));
        s.c = Math.max(0, Math.min(this.data.cols - 1, s.c + dc * step));
        if (s.r === this.data.rows - 1 && dr > 0) this.data.rows++;
        s.r2 = s.r; s.c2 = s.c;
      }
      if (!quiet) this.render();
      const td = this.$table.querySelector(`td[data-a="${addr(s.r2, s.c2)}"]`);
      td?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    format(fn) {
      if (this.readOnly) return;
      this.snapshot();
      const addrs = this.selAddrs();
      const cells = addrs.map((a) => this.data.cells[a] || {});
      fn(cells, addrs);
      addrs.forEach((a, i) => { if (Object.keys(cells[i]).length) this.data.cells[a] = cells[i]; else delete this.data.cells[a]; });
      this.changed();
      this.$grid.focus({ preventScroll: true });
    }
    toggle(prop, val = true) {
      this.format((cells) => {
        const allOn = cells.every((c) => c[prop] === val);
        cells.forEach((c) => { if (allOn) delete c[prop]; else c[prop] = val; });
      });
    }
    setFill(color) { this.format((cells) => cells.forEach((c) => { if (color) c.f = color; else delete c.f; })); }

    merge() {
      const b = this.bounds();
      const a = addr(b.r1, b.c1);
      const cur = this.data.cells[a];
      if (cur?.mg > 1 && b.r1 === b.r2 && b.c2 === b.c1 + cur.mg - 1) {
        this.snapshot();
        delete this.data.cells[a].mg;
        this.sel = { r: b.r1, c: b.c1, r2: b.r1, c2: b.c1 };
        this.changed();
        return this.$grid.focus({ preventScroll: true });
      }
      if (b.r1 !== b.r2) return this.onMessage("Select cells in one row to merge, e.g. A1 to D1.");
      if (b.c1 === b.c2) return this.onMessage("Select two or more cells in a row first.");
      this.snapshot();
      for (let c = b.c1 + 1; c <= b.c2; c++) delete this.data.cells[addr(b.r1, c)];
      this.data.cells[a] = { ...(this.data.cells[a] || {}), mg: b.c2 - b.c1 + 1, al: "center" };
      this.sel = { r: b.r1, c: b.c1, r2: b.r1, c2: b.c2 };
      this.changed();
      this.$grid.focus({ preventScroll: true });
    }

    autosum() {
      const { r, c } = this.sel;
      const eng = new Engine(this.data);
      const isNum = (rr, cc) => rr >= 0 && cc >= 0 && typeof eng.value(addr(rr, cc)) === "number";
      let text = "=SUM()";
      if (isNum(r - 1, c)) { let top = r - 1; while (isNum(top - 1, c)) top--; text = `=SUM(${addr(top, c)}:${addr(r - 1, c)})`; }
      else if (isNum(r, c - 1)) { let left = c - 1; while (isNum(r, left - 1)) left--; text = `=SUM(${addr(r, left)}:${addr(r, c - 1)})`; }
      this.sel.r2 = r; this.sel.c2 = c;
      this.startEdit(text);
      this.onMessage("Check the range, then press Enter");
    }

    insertRow(at, del = false) {
      this.snapshot();
      const cells = {};
      for (const [a, cell] of Object.entries(this.data.cells)) {
        const p = parseAddr(a);
        if (del && p.r === at) continue;
        const nr = del ? (p.r > at ? p.r - 1 : p.r) : p.r >= at ? p.r + 1 : p.r;
        cells[addr(nr, p.c)] = cell;
      }
      for (const cell of Object.values(cells)) {
        if (typeof cell.v === "string" && cell.v.startsWith("=")) {
          cell.v = transformRefs(cell.v, (r, c) => (del ? (r === at ? null : { r: r > at ? r - 1 : r, c }) : { r: r >= at ? r + 1 : r, c }));
        }
      }
      this.data.cells = cells;
      this.data.rows += del ? 0 : 1;
      const f = this.data.filter;
      if (f) {
        if (f.r1 >= at) f.r1 += del ? -1 : 1;
        if (f.r2 >= at) f.r2 += del ? -1 : 1;
        if (f.r2 <= f.r1) delete this.data.filter;
      }
      this.changed();
    }

    clearSel() { this.snapshot(); this.selAddrs().forEach((a) => this.setRaw(a, "")); this.changed(); }

    doFill(target) {
      const b = this.bounds();
      const h = b.r2 - b.r1 + 1, w = b.c2 - b.c1 + 1;
      this.snapshot();
      for (let r = target.r1; r <= target.r2; r++) {
        for (let c = target.c1; c <= target.c2; c++) {
          if (r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2) continue;
          const sr = b.r1 + (((r - b.r1) % h) + h) % h, sc = b.c1 + (((c - b.c1) % w) + w) % w;
          const src = this.data.cells[addr(sr, sc)];
          const a = addr(r, c);
          if (!src) { delete this.data.cells[a]; continue; }
          const copy = { ...src };
          delete copy.mg;
          if (typeof copy.v === "string" && copy.v.startsWith("=")) copy.v = shiftFormula(copy.v, r - sr, c - sc);
          this.data.cells[a] = copy;
        }
      }
      this.sel = { r: target.r1, c: target.c1, r2: target.r2, c2: target.c2 };
      this.changed();
    }

    sort(desc) {
      if (this.readOnly) return;
      let b = this.bounds();
      const auto = b.r1 === b.r2 && b.c1 === b.c2;
      if (auto) b = currentRegion(this.data, b.r1, b.c1);
      const eng = new Engine(this.data);
      const keyCol = Math.min(Math.max(this.sel.c, b.c1), b.c2);
      const isText = (r, c) => { const v = eng.value(addr(r, c)); return typeof v === "string" && v !== ""; };
      let firstRowText = true;
      for (let c = b.c1; c <= b.c2; c++) if (this.data.cells[addr(b.r1, c)]?.v != null && !isText(b.r1, c)) firstRowText = false;
      let numBelow = false;
      for (let r = b.r1 + 1; r <= b.r2; r++) if (typeof eng.value(addr(r, keyCol)) === "number") numBelow = true;
      // like Excel: guess whether the first row is a heading row
      const header = firstRowText && (auto || !!this.data.cells[addr(b.r1, keyCol)]?.b || numBelow);
      const start = header ? b.r1 + 1 : b.r1;
      if (b.r2 - start < 1) return this.onMessage("Click a cell inside your table first.");
      const rows = [];
      for (let r = start; r <= b.r2; r++) {
        const cells = {};
        for (let c = b.c1; c <= b.c2; c++) cells[c] = this.data.cells[addr(r, c)];
        rows.push({ r, key: eng.value(addr(r, keyCol)), cells });
      }
      const rank = (v) => (v == null || v === "" ? 2 : typeof v === "number" ? 0 : 1);
      rows.sort((x, y) => {
        const rx = rank(x.key), ry = rank(y.key);
        if (rx !== ry) return rx - ry;
        if (rx === 2) return 0;
        let d = rx === 0 ? x.key - y.key : String(x.key).localeCompare(String(y.key), undefined, { sensitivity: "base" });
        return desc ? -d : d;
      });
      this.snapshot();
      rows.forEach((row, i) => {
        const nr = start + i;
        for (let c = b.c1; c <= b.c2; c++) {
          const src = row.cells[c];
          const a = addr(nr, c);
          if (!src) { delete this.data.cells[a]; continue; }
          const copy = { ...src };
          if (typeof copy.v === "string" && copy.v.startsWith("=") && nr !== row.r) copy.v = shiftFormula(copy.v, nr - row.r, 0);
          this.data.cells[a] = copy;
        }
      });
      this.sel = { r: this.sel.r, c: this.sel.c, r2: this.sel.r2, c2: this.sel.c2 };
      this.changed();
      this.onMessage(desc ? "Sorted Z → A (largest first)" : "Sorted A → Z (smallest first)");
      this.$grid.focus({ preventScroll: true });
    }

    toggleFilter() {
      if (this.readOnly) return;
      this.snapshot();
      if (this.data.filter) { delete this.data.filter; this.changed(); return this.onMessage("Filter removed"); }
      const b = currentRegion(this.data, this.sel.r, this.sel.c);
      if (b.r2 <= b.r1) { this.undoStack.pop(); return this.onMessage("Click a cell inside your table first."); }
      this.data.filter = { r1: b.r1, r2: b.r2, c1: b.c1, c2: b.c2, by: {} };
      this.changed();
      this.onMessage("Filter is on. Click ▾ in a heading to choose what to show.");
    }

    filterMenu(col, x, y) {
      const f = this.data.filter;
      const eng = new Engine(this.data);
      const vals = [];
      for (let r = f.r1 + 1; r <= f.r2; r++) { const a = addr(r, col); const d = display(eng.value(a), this.data.cells[a]); if (!vals.includes(d)) vals.push(d); }
      vals.sort((p, q) => p.localeCompare(q, undefined, { numeric: true }));
      const cur = f.by && f.by[col];
      const rect = this.el.getBoundingClientRect();
      this.$menu.style.left = `${x - rect.left}px`;
      this.$menu.style.top = `${y - rect.top}px`;
      this.$menu.innerHTML = `<div class="ms-flist"><label class="opt"><input type="checkbox" data-fall ${!cur ? "checked" : ""}/> (Select All)</label>
        ${vals.map((v) => `<label class="opt"><input type="checkbox" data-fv="${esc(v)}" ${!cur || cur.includes(v) ? "checked" : ""}/> ${v === "" ? "(Blanks)" : esc(v)}</label>`).join("")}</div>
        <div class="row" style="justify-content:flex-end;padding:4px"><button data-fok class="primary">OK</button></div>`;
      this.$menu.hidden = false;
      const boxes = [...this.$menu.querySelectorAll("[data-fv]")];
      this.$menu.querySelector("[data-fall]").onchange = (e) => boxes.forEach((bx) => (bx.checked = e.target.checked));
      this.$menu.onclick = null;
      this.$menu.querySelector("[data-fok]").onclick = () => {
        const chosen = boxes.filter((bx) => bx.checked).map((bx) => bx.dataset.fv);
        this.$menu.hidden = true;
        if (!chosen.length) return this.onMessage("Tick at least one value.");
        this.snapshot();
        this.data.filter.by = this.data.filter.by || {};
        if (chosen.length === vals.length) delete this.data.filter.by[col]; else this.data.filter.by[col] = chosen;
        this.changed();
      };
    }

    formatDialog() {
      if (this.readOnly) return;
      const anyCur = this.selAddrs().some((a) => this.data.cells[a]?.cur);
      this.$dialog.innerHTML = `<div class="ms-dlg"><b>Format Cells</b><div class="small muted">Number</div>
        <label class="opt"><input type="radio" name="msfmt" value="gen" ${anyCur ? "" : "checked"}/> General</label>
        <label class="opt"><input type="radio" name="msfmt" value="cur" ${anyCur ? "checked" : ""}/> Currency (₹)</label>
        <div class="row" style="justify-content:flex-end"><button data-dlg="cancel">Cancel</button><button class="primary" data-dlg="ok">OK</button></div></div>`;
      this.$dialog.hidden = false;
      this.$dialog.querySelector("[data-dlg=ok]").onclick = () => {
        const cur = this.$dialog.querySelector("input[value=cur]").checked;
        this.$dialog.hidden = true;
        this.format((cells) => cells.forEach((c) => { if (cur) c.cur = true; else delete c.cur; }));
      };
      this.$dialog.querySelector("[data-dlg=cancel]").onclick = () => { this.$dialog.hidden = true; this.$grid.focus(); };
    }

    /* ── events ── */
    cellFromPoint(x, y) { const el = document.elementFromPoint(x, y)?.closest?.("td.ms-c"); return el && this.$table.contains(el) ? { r: +el.dataset.r, c: +el.dataset.c } : null; }

    bind() {
      const tb = this.el.querySelector(".ms-toolbar");
      if (tb) tb.addEventListener("click", (e) => {
        const btn = e.target.closest("button");
        if (!btn) return;
        if (this.editing) this.commit();
        const pal = tb.querySelector(".ms-palette");
        if (btn.dataset.fill != null) { pal.hidden = true; return this.setFill(btn.dataset.fill); }
        switch (btn.dataset.act) {
          case "bold": return this.toggle("b");
          case "filltoggle": pal.hidden = !pal.hidden; return;
          case "borders": return this.toggle("bd");
          case "currency": return this.toggle("cur");
          case "percent": return this.toggle("pc");
          case "sortasc": return this.sort(false);
          case "sortdesc": return this.sort(true);
          case "filter": return this.toggleFilter();
          case "center": return this.toggle("al", "center");
          case "merge": return this.merge();
          case "autosum": return this.autosum();
          case "insertrow": return this.insertRow(Math.min(this.sel.r, this.sel.r2));
          case "undo": return this.undo();
        }
      });

      // selecting + fill handle
      this.$table.addEventListener("pointerdown", (e) => {
        if (e.button === 2) return;
        if (e.target.classList.contains("ms-handle")) {
          e.preventDefault();
          const b = this.bounds();
          const onMove = (ev) => {
            const p = this.cellFromPoint(ev.clientX, ev.clientY);
            if (!p) return;
            const down = p.r - b.r2, right = p.c - b.c2;
            let t = null;
            if (down > 0 && down >= right) t = { r1: b.r1, r2: p.r, c1: b.c1, c2: b.c2 };
            else if (right > 0) t = { r1: b.r1, r2: b.r2, c1: b.c1, c2: p.c };
            this.fillPreview = t;
            this.render();
          };
          const onUp = () => {
            document.removeEventListener("pointermove", onMove);
            document.removeEventListener("pointerup", onUp);
            const t = this.fillPreview;
            this.fillPreview = null;
            if (t) this.doFill(t); else this.render();
          };
          document.addEventListener("pointermove", onMove);
          document.addEventListener("pointerup", onUp);
          return;
        }
        if (e.target.classList.contains("ms-fbtn")) {
          e.preventDefault();
          e.stopPropagation(); // keep the page-wide "close menu" listener from closing it straight away
          if (!this.readOnly) this.filterMenu(+e.target.dataset.fcol, e.clientX, e.clientY);
          return;
        }
        const td = e.target.closest("td.ms-c");
        if (!td || e.target.classList.contains("ms-edit")) return;
        if (this.editing) this.commit();
        const r = +td.dataset.r, c = +td.dataset.c;
        if (e.shiftKey) { this.sel.r2 = r; this.sel.c2 = c; }
        else this.sel = { r, c, r2: r, c2: c + ((this.data.cells[addr(r, c)]?.mg || 1) - 1) };
        this.render();
        this.$grid.focus({ preventScroll: true });
        if (e.pointerType === "mouse") {
          const onMove = (ev) => {
            const p = this.cellFromPoint(ev.clientX, ev.clientY);
            if (p && (p.r !== this.sel.r2 || p.c !== this.sel.c2)) { this.sel.r2 = p.r; this.sel.c2 = p.c; this.render(); }
          };
          const onUp = () => { document.removeEventListener("pointermove", onMove); document.removeEventListener("pointerup", onUp); };
          document.addEventListener("pointermove", onMove);
          document.addEventListener("pointerup", onUp);
        }
      });
      this.$table.addEventListener("dblclick", (e) => { if (e.target.closest("td.ms-c") && !this.editing) this.startEdit(); });

      // row header right-click menu
      this.$table.addEventListener("contextmenu", (e) => {
        if (this.readOnly) return;
        const th = e.target.closest("th.ms-rowh");
        const td = e.target.closest("td.ms-c");
        if (!th && !td) return;
        e.preventDefault();
        const row = th ? +th.dataset.row : +td.dataset.r;
        if (th) this.sel = { r: row, c: 0, r2: row, c2: this.data.cols - 1 };
        this.render();
        const rect = this.el.getBoundingClientRect();
        this.$menu.style.left = `${e.clientX - rect.left}px`;
        this.$menu.style.top = `${e.clientY - rect.top}px`;
        this.$menu.innerHTML = `<button data-m="ins">Insert row above</button><button data-m="del">Delete row ${row + 1}</button>`;
        this.$menu.hidden = false;
        this.$menu.onclick = (ev) => {
          const m = ev.target.dataset.m;
          this.$menu.hidden = true;
          if (m === "ins") this.insertRow(row);
          if (m === "del") this.insertRow(row, true);
        };
      });
      document.addEventListener("pointerdown", (e) => { if (!this.$menu.contains(e.target)) this.$menu.hidden = true; });

      // keyboard
      this.$grid.addEventListener("keydown", (e) => {
        if (this.editing || e.target !== this.$grid) return;
        const ctrl = e.ctrlKey || e.metaKey;
        const k = e.key;
        if (ctrl && k.toLowerCase() === "b") { e.preventDefault(); return this.toggle("b"); }
        if (ctrl && k.toLowerCase() === "z") { e.preventDefault(); return this.undo(); }
        if (ctrl && k === "1") { e.preventDefault(); return this.formatDialog(); }
        if (ctrl) return;
        const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        if (moves[k]) { e.preventDefault(); return this.move(...moves[k], e.shiftKey); }
        if (k === "Enter") { e.preventDefault(); return this.move(e.shiftKey ? -1 : 1, 0); }
        if (k === "Tab") { e.preventDefault(); return this.move(0, e.shiftKey ? -1 : 1); }
        if (this.readOnly) return;
        if (k === "Delete" || k === "Backspace") { e.preventDefault(); return this.clearSel(); }
        if (k === "F2") { e.preventDefault(); return this.startEdit(); }
        if (k.length === 1) { e.preventDefault(); this.sel.r2 = this.sel.r; this.sel.c2 = this.sel.c; return this.startEdit(k); }
      });

      // formula bar
      this.$fx.addEventListener("focus", () => { if (!this.readOnly && !this.editing) this.editing = { r: this.sel.r, c: this.sel.c, text: this.$fx.value, fromBar: true }; });
      this.$fx.addEventListener("input", () => { if (this.editing) this.editing.text = this.$fx.value; });
      this.$fx.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); this.commit([1, 0]); }
        if (e.key === "Escape") { e.preventDefault(); this.cancelEdit(); }
      });
      this.$fx.addEventListener("blur", () => { if (this.editing?.fromBar) this.commit(); });
    }

    editKey(e) {
      if (e.key === "Enter") { e.preventDefault(); this.commit(e.shiftKey ? [-1, 0] : [1, 0]); }
      else if (e.key === "Tab") { e.preventDefault(); this.commit(e.shiftKey ? [0, -1] : [0, 1]); }
      else if (e.key === "Escape") { e.preventDefault(); this.cancelEdit(); }
    }
  }

  if (typeof window !== "undefined") window.MiniSheet = MiniSheet;
  if (typeof window !== "undefined") window.SheetKit = { Engine, checkTask, hiddenRows, currentRegion, expandRange, shiftFormula, transformRefs, display, parseAddr, addr, colName };
  if (typeof module !== "undefined") module.exports = { Engine, checkTask, hiddenRows, currentRegion, MiniSheet, expandRange, shiftFormula, transformRefs, display, parseAddr, addr, colName };
})();
