// ==========================
//  CONFIG — EDIT THESE ONLY
// ==========================
// The "Ice" spreadsheet: one tab per season plus AllData, which combines them.
// Readings dictated by phone land in the current season's tab; anything typed
// by hand goes in the same place.
const SHEET_ID = "1012ms_FIXpCG7HNW-EJgl8cTf3a_haNKsNlgpZhoxqo";

// The gid of the AllData tab (".../edit#gid=123456").
const GID = "969405456";

// Name of the tab that contains the combined dataset
const DATA_SHEET_NAME = "AllData";

const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${GID}`;

// Option B: Google Visualization JSON endpoint (sometimes blocked).
const GVIZ_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(DATA_SHEET_NAME)}`;

// Choose fetch mode for the live sheet: "csv" or "gviz"
const FETCH_MODE = "csv";

// The same observations as plain files on this site (see /data/). Used when
// the sheet cannot be reached, so the page never depends on Google alone.
const STATIC_DATA_URL = "data/ice-thickness.json";

// How long to wait for the sheet before falling back to the copy on this site.
const SHEET_TIMEOUT_MS = 12000;

// ==========================

const state = {
  rows: [],
  filtered: [],
  unit: localStorage.getItem("unit") || "in",
  lang: localStorage.getItem("lang") || "en",
  sortKey: "date",
  sortDir: "desc",
  lake: "",
  search: "",
  reports: [],
  reportDate: "",
  mapRange: localStorage.getItem("mapRange") || "all",
  mapFrom: localStorage.getItem("mapFrom") || "",
  mapTo: localStorage.getItem("mapTo") || "",
  latestMarkdown: "",
};

let map, markersLayer;

function setStatus(msg) {
  document.getElementById("statusLine").textContent = msg;
}

async function copyTextToClipboard(text) {
  if (!text) return false;
  // Modern API
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}

  // Fallback
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  } catch (_) {
    return false;
  }
}

function applyCellExpandButtonsToMarkdownTables(rootEl) {
  if (!rootEl) return;

  const tables = rootEl.querySelectorAll("table");
  tables.forEach((table) => {
    // Only touch tables inside your markdown renderer
    // (If your rootEl is already the md container, this is enough.)
    const tds = table.querySelectorAll("tbody td:last-child");
    tds.forEach((td) => {
      // Skip if we've already processed this cell
      if (td.querySelector(".cellClampText")) return;

      // Wrap existing content
      const wrap = document.createElement("div");
      wrap.className = "cellClampText";
      wrap.innerHTML = td.innerHTML;

      td.innerHTML = "";
      td.appendChild(wrap);

      // Add button (hidden unless clamped)
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cellExpandBtn";

      const EMOJI_EXPAND = "⤢";
      const EMOJI_COLLAPSE = "⤡";
      btn.textContent = EMOJI_EXPAND;
      btn.title = "Expand";
      btn.setAttribute("aria-label", "Expand");
      
      btn.addEventListener("click", () => {
        const expanded = td.classList.toggle("cellExpanded");
        btn.textContent = expanded ? EMOJI_COLLAPSE : EMOJI_EXPAND;
        btn.title = expanded ? "Collapse" : "Expand";
        btn.setAttribute("aria-label", btn.title);
      });

      td.appendChild(btn);

      // After layout, detect overflow and enable the button only when needed
      requestAnimationFrame(() => {
        // If content is taller than the clamped box, it's clamped
        const isOverflowing = wrap.scrollHeight > wrap.clientHeight + 1;
        if (isOverflowing) {
          td.classList.add("cellClamped");
        } else {
          // No need for button if not clamped
          btn.remove();
        }
      });
    });
  });
}

function buildLatestByLake(rows) {
  const latest = new Map();

  for (const row of rows) {
    const lake = row.lake;
    const date = new Date(row.date);

    if (!latest.has(lake) || date > latest.get(lake).date) {
      latest.set(lake, { ...row, date });
    }
  }

  return Array.from(latest.values());
}

function buildLatestDayRows(rows) {
  // "Latest" = all points from the most recent date present in the current filtered dataset,
  // PLUS the immediately previous date (1 day earlier). This supports multi-day measurement runs.
  let maxMs = null;

  for (const r of rows) {
    if (!r || !r.date_sort) continue;
    const ms = Number(r.date_sort);
    if (!isFinite(ms)) continue;
    if (maxMs === null || ms > maxMs) maxMs = ms;
  }

  if (maxMs == null) return [];

  const prevMs = maxMs - (24 * 60 * 60 * 1000); // 1 day earlier (date_sort is midnight-UTC)

  return rows.filter(r => {
    if (!r || !r.date_sort) return false;
    return r.date_sort === maxMs || r.date_sort === prevMs;
  });
}


function parseMixedFractionToInches(raw) {
  // Accepts: "5 5/8", "9 1/4", "3/8", "5", "8 7/8)", "9 1/8!!"
  if (!raw) return null;
  const s = String(raw).replace(/[^0-9\/\s.]/g, " ").trim(); // remove weird chars
  if (!s) return null;

  // If it's a plain decimal number:
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);

  // Mixed fraction: "A B/C"
  const parts = s.split(/\s+/).filter(Boolean);
  let whole = 0;
  let frac = 0;

  if (parts.length === 1 && parts[0].includes("/")) {
    const [n, d] = parts[0].split("/");
    if (d && Number(d) !== 0) frac = Number(n) / Number(d);
    return isFinite(frac) ? frac : null;
  }

  if (parts.length >= 1 && /^\d+$/.test(parts[0])) whole = Number(parts[0]);

  const fracPart = parts.find(p => p.includes("/"));
  if (fracPart) {
    const [n, d] = fracPart.split("/");
    if (d && Number(d) !== 0) frac = Number(n) / Number(d);
  }

  const val = whole + frac;
  return isFinite(val) ? val : null;
}

function inchesToCm(inches) {
  if (inches == null) return null;
  return inches * 2.54;
}

function formatThickness(row) {
  const inches = row.thickness_in;
  const cm = row.thickness_cm;

  if (state.unit === "in") {
    if (inches == null) return t(state.lang, "no_thickness");
    return `${inches.toFixed(2)} in`;
  } else {
    const v = (cm != null) ? cm : (inches != null ? inchesToCm(inches) : null);
    if (v == null) return t(state.lang, "no_thickness");
    return `${v.toFixed(2)} cm`;
  }
}

function parseCoords(raw) {
  // "44.96853° N, 93.28444° W"
  if (!raw) return null;
  const s = String(raw);

  const mLat = s.match(/(-?\d+(\.\d+)?)[^\d\-]*\s*°?\s*([NS])/i);
  const mLon = s.match(/(-?\d+(\.\d+)?)[^\d\-]*\s*°?\s*([EW])/i);

  // If it has two numbers but no N/S/E/W, try splitting by comma:
  if (!mLat || !mLon) {
    const nums = s.match(/-?\d+(\.\d+)?/g);
    if (nums && nums.length >= 2) {
      const lat = Number(nums[0]);
      const lon = Number(nums[1]);
      if (isFinite(lat) && isFinite(lon)) return { lat, lon };
    }
    return null;
  }

  let lat = Number(mLat[1]);
  let lon = Number(mLon[1]);
  const ns = mLat[3].toUpperCase();
  const ew = mLon[3].toUpperCase();

  if (ns === "S") lat = -Math.abs(lat);
  if (ns === "N") lat = Math.abs(lat);

  if (ew === "W") lon = -Math.abs(lon);
  if (ew === "E") lon = Math.abs(lon);

  if (!isFinite(lat) || !isFinite(lon)) return null;
  return { lat, lon };
}

function parseDate(raw) {
  // Your format is M-D-YYYY or MM-DD-YYYY (e.g., 12-23-2025)
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const mm = Number(m[1]);
  const dd = Number(m[2]);
  const yyyy = Number(m[3]);
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  return isFinite(d.getTime()) ? d : null;
}

function normalizeDashDate(s) {
  // Normalize "MM-DD-YYYY" or "M-D-YYYY" to "M-D-YYYY"
  if (!s) return "";
  const m = String(s).trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return String(s).trim();
  const mm = String(Number(m[1]));
  const dd = String(Number(m[2]));
  const yyyy = m[3];
  return `${mm}-${dd}-${yyyy}`;
}

function parseDateTokensFromSearch(s) {
  // If s is "12-31-2025,12-30-2025" -> ["12-31-2025","12-30-2025"]
  // Only returns tokens that look like dash dates.
  if (!s) return [];
  return String(s)
    .split(",")
    .map(x => normalizeDashDate(x))
    .map(x => x.trim())
    .filter(x => /^\d{1,2}-\d{1,2}-\d{4}$/.test(x));
}


function buildDateRegexFromSearch(s) {
  // Build a regex that matches ANY date found in the search text.
  // Accepts dates like 12-31-2025 or 12/31/2025 (also allows single-digit M/D).
  // If no date-like tokens are found, returns null.
  if (!s) return null;
  const text = String(s);

  const matches = [];
  const re = /(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const mm = Number(m[1]);
    const dd = Number(m[2]);
    const yyyy = m[3];
    if (!Number.isFinite(mm) || !Number.isFinite(dd)) continue;
    // Allow optional leading zeros and either "-" or "/"
    const mmPat = mm < 10 ? `0?${mm}` : `${mm}`;
    const ddPat = dd < 10 ? `0?${dd}` : `${dd}`;
    // Match the whole date cell, trimming whitespace
    matches.push(`\\s*${mmPat}[\\/-]${ddPat}[\\/-]${yyyy}\\s*`);
  }

  if (!matches.length) return null;
  // OR all date patterns together; anchored to full field
  return new RegExp(`^(?:${matches.join("|")})$`, "i");
}

// Lake names as the dataset spells them (same list as tools/build_data.py), so a name
// typed in the cold ("Kenilworth lagoon", "Kennilworth lagoon", "Powderhorn ") still
// counts as the same place.
const LAKE_NAMES = [
  "Lake of the Isles", "Bde Maka Ska", "Lake Harriet", "Cedar Lake", "Lake Nokomis", "Loring Pond",
  "Lake Hiawatha", "Powderhorn Lake", "Cedar Lake Channel", "Lake Street Bridge", "Kenilworth Lagoon",
  "Kenilworth Channel", "Midtown Greenway Bridge", "Dean Parkway Bridge", "Brownie Lake", "Brownie Tunnel",
  "East Lake of the Isles Parkway Bridge", "Burnham Bridge", "LRT Bridge", "Spring Lake",
  "Lake of the Isles Lagoon",
];
const LAKE_ALIASES = {
  "harriet": "Lake Harriet", "isles": "Lake of the Isles", "nokomis": "Lake Nokomis",
  "hiawatha": "Lake Hiawatha", "cedar": "Cedar Lake", "loring": "Loring Pond",
  "powderhorn": "Powderhorn Lake", "brownie": "Brownie Lake",
  "bde maka sa": "Bde Maka Ska", "bde maka ska lake": "Bde Maka Ska",
  "lake bde maka ska": "Bde Maka Ska", "calhoun": "Bde Maka Ska", "lake calhoun": "Bde Maka Ska",
  "east isles parkway bridge": "East Lake of the Isles Parkway Bridge",
  "isles lagoon": "Lake of the Isles Lagoon",
  "kennilworth lagoon": "Kenilworth Lagoon", "kennilworth channel": "Kenilworth Channel",
};
const LAKE_BY_LOWER = new Map(LAKE_NAMES.map(n => [n.toLowerCase(), n]));

function canonicalLake(raw) {
  const name = String(raw || "").replace(/\s+/g, " ").trim();
  if (!name) return "";
  const low = name.toLowerCase();
  return LAKE_ALIASES[low] || LAKE_BY_LOWER.get(low) || name;
}

// Winter a reading belongs to, by the year it starts in (July to June), like the data export.
function seasonStartYear(ms) {
  if (!ms) return null;
  const d = new Date(ms);
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

function isoToDashDate(raw) {
  // "2026-12-05T14:22:11" or "2026-12-05" -> "12-5-2026" (the form the page uses everywhere)
  const m = String(raw || "").trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  return m ? `${Number(m[2])}-${Number(m[3])}-${m[1]}` : null;
}

function numberOrNull(v) {
  if (v === "" || v == null) return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  return isFinite(n) ? n : null;
}

function normRow(obj) {
  // Flexible header matching. Two layouts are understood: the current sheet
  // (datetime, lake, Coordinates, Thickness_mm, Comment, Thickness_in) and the
  // older one (Date, Lake, Coordinates, Thickness (Inches), Info, Thickness (cm)).
  let dateRaw = obj["Date"] ?? obj["date"] ?? obj["DATE"] ?? obj["datetime"] ?? "";
  const dashed = isoToDashDate(dateRaw);
  if (dashed) dateRaw = dashed;
  else if (dateRaw) dateRaw = String(dateRaw).trim().replace(/\//g, "-").split(/\s+/)[0];

  const lake = canonicalLake(obj["Lake"] ?? obj["lake"] ?? "");
  const coordsRaw = obj["Coordinates"] ?? obj["coords"] ?? obj["Coordinate"] ?? "";
  const info = (obj["Info"] ?? obj["info"] ?? obj["Comment"] ?? obj["comment"] ?? "").toString().trim();

  const mm = numberOrNull(obj["Thickness_mm"] ?? obj["thickness_mm"]);
  const thicknessInRaw = obj["Thickness (Inches)"] ?? obj["Thickness_in"] ?? obj["thickness_in"] ?? obj["Thickness"] ?? obj["thickness"] ?? "";
  const thicknessCmRaw = obj["Thickness (cm)"] ?? obj["Thickness_cm"] ?? obj["Thickness (cm) "] ?? obj["thickness_cm"] ?? "";

  const dateObj = parseDate(dateRaw);
  const coords = parseCoords(coordsRaw);

  // Millimetres are what is recorded now; inches and centimetres follow from them.
  const thickness_in = mm != null ? mm / 25.4 : parseMixedFractionToInches(thicknessInRaw);
  const thickness_cm = mm != null ? mm / 10
    : (thicknessCmRaw !== "" && thicknessCmRaw != null && isFinite(Number(thicknessCmRaw)))
      ? Number(thicknessCmRaw)
      : (thickness_in != null ? inchesToCm(thickness_in) : null);

  return {
    date_raw: dateRaw ? String(dateRaw).trim() : "",
    date: dateObj,
    date_sort: dateObj ? dateObj.getTime() : 0,
    lake,
    coords_raw: coordsRaw ? String(coordsRaw).trim() : "",
    coords,
    info,
    thickness_in,
    thickness_cm,
    thickness_in_raw: (thicknessInRaw!=null?String(thicknessInRaw).trim():""),
    thickness_cm_raw: (thicknessCmRaw!=null?String(thicknessCmRaw).trim():"")
  };
}

function csvToObjects(csvText) {
  // RFC 4180: quoted fields may contain commas, doubled quotes and line breaks.
  const text = String(csvText || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const records = [];
  let field = "", record = [], inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { record.push(field); field = ""; }
    else if (ch === "\n") { record.push(field); field = ""; records.push(record); record = []; }
    else field += ch;
  }
  if (field !== "" || record.length) { record.push(field); records.push(record); }

  const rows = records.filter(r => r.some(c => String(c).trim().length));
  if (!rows.length) return [];
  const headers = rows[0].map(h => String(h).trim());
  return rows.slice(1).map(cols => {
    const obj = {};
    headers.forEach((h, idx) => obj[h] = cols[idx] ?? "");
    return obj;
  });
}

async function fetchSheetRows() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHEET_TIMEOUT_MS);
  try {
    if (FETCH_MODE === "csv") {
      const resp = await fetch(CSV_URL + `&_=${Date.now()}`, { cache: "no-store", signal: controller.signal });
      if (!resp.ok) throw new Error("CSV fetch failed");
      return csvToObjects(await resp.text());
    }
    const resp = await fetch(GVIZ_URL + `&_=${Date.now()}`, { cache: "no-store", signal: controller.signal });
    if (!resp.ok) throw new Error("GVIZ fetch failed");
    const text = await resp.text();
    const json = JSON.parse(text.substring(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const table = json.table;
    const headers = table.cols.map(c => c.label);
    return table.rows.map(r => {
      const obj = {};
      r.c.forEach((cell, i) => obj[headers[i]] = cell ? (cell.v ?? "") : "");
      return obj;
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchStaticRows() {
  // The copy published on this site: data/ice-thickness.json
  const resp = await fetch(STATIC_DATA_URL, { cache: "no-cache" });
  if (!resp.ok) throw new Error("static data fetch failed");
  const list = await resp.json();
  return list.map(o => ({
    datetime: o.date,
    lake: o.lake,
    Coordinates: (o.latitude != null && o.longitude != null) ? `${o.latitude}, ${o.longitude}` : "",
    Thickness_mm: o.thickness_mm == null ? "" : o.thickness_mm,
    Comment: o.comment || "",
  }));
}

function usableRows(rawRows) {
  return rawRows
    .map(normRow)
    // A row needs a date, and either a place or a position, to be shown.
    .filter(r => r.date && (r.lake || r.coords));
}

async function fetchData() {
  setStatus(t(state.lang, "status_loading"));

  let rows = [];
  try {
    rows = usableRows(await fetchSheetRows());
    // A sheet that answers with a handful of rows is a broken read, not the archive.
    if (rows.length < 50) throw new Error("sheet returned too little");
  } catch (e) {
    console.warn("Live sheet unavailable, using the published copy:", e);
    try {
      rows = usableRows(await fetchStaticRows());
    } catch (e2) {
      console.error(e2);
      rows = [];
    }
  }

  // Sort newest first by default
  rows.sort((a,b) => b.date_sort - a.date_sort);
  state.rows = rows;
  setStatus(rows.length ? t(state.lang, "status_loaded", rows.length) : t(state.lang, "status_error"));
}

function lakeColor(thicknessIn) {
  // Basic scale: 0 -> red, 12+ -> green-ish; clamp
  if (thicknessIn == null) return "#94a3b8";
  const v = Math.max(0, Math.min(12, thicknessIn));
  const pct = v / 12;
  // interpolate red->yellow->green
  const r = pct < 0.5 ? 255 : Math.round(255 * (1 - (pct - 0.5) * 2));
  const g = pct < 0.5 ? Math.round(255 * (pct * 2)) : 255;
  const b = 70;
  return `rgb(${r},${g},${b})`;
}

function updateLegend() {
  const el = document.getElementById("legend");
  el.innerHTML = `
    <div><span class="badge">●</span> Marker color roughly follows thickness (thin = red, thick = green).</div>
    <div style="margin-top:6px;">Tip: click markers to see details.</div>
  `;
}

function initMap() {
  map = L.map("map", { preferCanvas: true }).setView([44.96, -93.27], 11);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);

  markersLayer = L.layerGroup().addTo(map);
  updateLegend();
}

function renderMap(rows) {
  markersLayer.clearLayers();

  const pts = rows.filter(r => r.coords && isFinite(r.coords.lat) && isFinite(r.coords.lon));

  for (const r of pts) {
    const color = lakeColor(r.thickness_in);
    const thicknessLabel = formatThickness(r);
    const popup = `
      <div style="font-weight:800;margin-bottom:4px;">${escapeHtml(r.lake || "—")}</div>
      <div><b>${escapeHtml(r.date_raw || "—")}</b></div>
      <div>${escapeHtml(thicknessLabel)}</div>
      <div style="color:#94a3b8;margin-top:6px;line-height:1.35;">
        ${escapeHtml(r.info || "")}
      </div>
      <div style="color:#94a3b8;margin-top:6px;">
        ${escapeHtml(r.coords_raw || "")}
      </div>
    `;

    const marker = L.circleMarker([r.coords.lat, r.coords.lon], {
      radius: 7,
      weight: 2,
      color: color,
      fillColor: color,
      fillOpacity: 0.35
    }).bindPopup(popup);

    marker.addTo(markersLayer);
  }

  if (pts.length) {
    const bounds = L.latLngBounds(pts.map(r => [r.coords.lat, r.coords.lon]));
    map.fitBounds(bounds.pad(0.18));
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"
  }[m]));
}

function renderLakeOptions(rows) {
  const lakes = Array.from(new Set(rows.map(r => r.lake).filter(Boolean))).sort();
  const sel = document.getElementById("lakeFilter");
  const keep = state.lake;
  sel.innerHTML = `<option value="">All</option>` + lakes.map(l => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join("");
  sel.value = keep;
}

function applyFilters() {
  const lake = state.lake;
  const dateTokens = parseDateTokensFromSearch(state.search);
  const q = state.search.toLowerCase().trim();

  let out = state.rows.slice();

  if (lake) out = out.filter(r => r.lake === lake);

  if (q) {
    const dateRe = buildDateRegexFromSearch(state.search);
    const hasComma = state.search.includes(",");
    const tokenCount = parseDateTokensFromSearch(state.search).length;

    if (dateRe && (hasComma || tokenCount >= 2)) {
      // Regex-based multi-date match against the date field (accepts "-" or "/")
      out = out.filter(r => dateRe.test(String(r.date_raw || "")));
    } else {
      out = out.filter(r =>
        (r.lake || "").toLowerCase().includes(q) ||
        (r.info || "").toLowerCase().includes(q) ||
        (r.date_raw || "").toLowerCase().includes(q)
      );
    }
  }

  // sort
  out.sort((a,b) => {
    let av, bv;
    switch (state.sortKey) {
      case "lake": av = a.lake; bv = b.lake; break;
      case "info": av = a.info; bv = b.info; break;
      case "coords": av = a.coords_raw; bv = b.coords_raw; break;
      case "thickness":
        av = (state.unit === "in") ? (a.thickness_in ?? -1) : (a.thickness_cm ?? -1);
        bv = (state.unit === "in") ? (b.thickness_in ?? -1) : (b.thickness_cm ?? -1);
        break;
      case "date":
      default:
        av = a.date_sort; bv = b.date_sort;
    }

    if (typeof av === "number" && typeof bv === "number") {
      return state.sortDir === "asc" ? av - bv : bv - av;
    }
    av = (av ?? "").toString();
    bv = (bv ?? "").toString();
    return state.sortDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
  });

  state.filtered = out;
}

function renderTable(rows) {
  const tbody = document.querySelector("#dataTable tbody");
  tbody.innerHTML = "";

  for (const r of rows) {
    const tr = document.createElement("tr");

    const thickness = formatThickness(r);
    const coords = r.coords_raw ? r.coords_raw : t(state.lang, "no_coords");

    tr.innerHTML = `
      <td>${escapeHtml(r.date_raw || "—")}</td>
      <td>${escapeHtml(r.lake || "—")}</td>
      <td><span class="badge">${escapeHtml(thickness)}</span></td>
      <td>${escapeHtml(r.info || "")}</td>
      <td>${escapeHtml(coords)}</td>
    `;

    tbody.appendChild(tr);
  }
}

// ---------------------------
// Two-week "Latest" summary + "Outdated points"
// ---------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const TWO_WEEKS_MS = 14 * DAY_MS;

function roundToEighth(inches) {
  if (inches == null || !isFinite(inches)) return null;
  return Math.round(inches * 8) / 8;
}

function inchesToMixedFraction(inches) {
  // Converts decimal inches to a mixed fraction rounded to nearest 1/8.
  // Examples: 13 -> "13", 13.25 -> "13 1/4", 0.125 -> "1/8"
  const v = roundToEighth(inches);
  if (v == null) return "—";
  const whole = Math.floor(v + 1e-9);
  const frac = v - whole;
  const n = Math.round(frac * 8);

  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  if (n === 0) return String(whole);
  if (whole === 0) {
    const g = gcd(n, 8);
    return `${n / g}/${8 / g}`;
  }
  const g = gcd(n, 8);
  return `${whole} ${n / g}/${8 / g}`;
}

function formatDeltaInches(delta) {
  if (delta == null || !isFinite(delta)) return "N/A";
  if (Math.abs(delta) < 1e-9) return "0";
  const sign = delta > 0 ? "+" : "−";
  return `${sign}${inchesToMixedFraction(Math.abs(delta))}`;
}

function isHazardRow(r) {
  const t = r?.thickness_in;
  const info = String(r?.info || "").toLowerCase();
  // Treat <= 1/4" or explicit hazards as unsafe for averaging.
  if (t == null || !isFinite(t)) return true;
  if (t <= 0.25) return true;
  if (info.includes("portage")) return true;
  if (info.includes("hole")) return true;
  if (info.includes("open water")) return true;
  if (info.includes("leak")) return true;
  if (info.includes("thin")) return true;
  if (info.trim() === "!") return true;
  return false;
}

function mean(nums) {
  const arr = nums.filter(v => v != null && isFinite(v));
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function summarizeNotesForDate(rowsOnDate) {
  const infos = rowsOnDate
    .map(r => String(r.info || "").trim())
    .filter(Boolean)
    .filter(x => x !== "!");

  const hazards = rowsOnDate.filter(isHazardRow);
  const hazardInfo = hazards.map(r => String(r.info || "").trim()).filter(Boolean);

  // Keep notes short: first 2 unique signals.
  const uniq = (xs) => {
    const out = [];
    const seen = new Set();
    for (const x of xs) {
      const k = x.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(x);
    }
    return out;
  };

  const bits = [];
  if (hazards.length) {
    // Prefer explicit hazard notes when present
    const h = uniq(hazardInfo);
    if (h.length) bits.push(...h.slice(0, 2));
    else bits.push("⚠️ Hazard / thin spot");
  }

  const clean = uniq(infos);
  for (const x of clean) {
    if (bits.length >= 2) break;
    bits.push(x);
  }

  return bits.join("; ");
}

function computeLatestSummary(rows) {
  const dated = rows.filter(r => r.date_sort);
  if (!dated.length) return { latest: [], outdated: [], latestDate: null, cutoff: null };

  const mostRecent = Math.max(...dated.map(r => r.date_sort));
  const latestDate = new Date(mostRecent);
  const cutoff = mostRecent - TWO_WEEKS_MS;
  const season = seasonStartYear(mostRecent);

  // Group all rows by lake/location
  const byLake = new Map();
  for (const r of dated) {
    if (!r.lake) continue;
    // Only this winter: last season's final readings say nothing about the ice now.
    if (seasonStartYear(r.date_sort) !== season) continue;
    const arr = byLake.get(r.lake) || [];
    arr.push(r);
    byLake.set(r.lake, arr);
  }

  const latest = [];
  const outdated = [];

  for (const [lake, lakeRows] of byLake.entries()) {
    lakeRows.sort((a, b) => b.date_sort - a.date_sort);
    const rLatestAny = lakeRows[0];
    if (!rLatestAny) continue;

    // Outdated points = latest measurement older than 14 days from global most recent date
    if (rLatestAny.date_sort < cutoff) {
      outdated.push(rLatestAny);
      continue;
    }

    // Latest date for this lake (within last 14 days)
    const latestDateRaw = rLatestAny.date_raw;
    const latestSort = rLatestAny.date_sort;
    const rowsLatestDate = lakeRows.filter(r => r.date_sort === latestSort);

    // Previous measurement day for the change (the prior day with >=1 valid thickness, same season)
    const prevSort = lakeRows.find(r => r.date_sort < latestSort &&
      lakeRows.some(x => x.date_sort === r.date_sort && !isHazardRow(x)))?.date_sort;
    const rowsPrevDate = prevSort ? lakeRows.filter(r => r.date_sort === prevSort) : [];

    const validLatest = rowsLatestDate.filter(r => !isHazardRow(r));
    const validPrev = rowsPrevDate.filter(r => !isHazardRow(r));

    const latestVals = validLatest.map(r => r.thickness_in).filter(v => v != null && isFinite(v));
    const prevVals = validPrev.map(r => r.thickness_in).filter(v => v != null && isFinite(v));

    const minV = latestVals.length ? Math.min(...latestVals) : null;
    const maxV = latestVals.length ? Math.max(...latestVals) : null;
    const avgV = mean(latestVals);
    const prevAvg = mean(prevVals);
    const delta = (avgV != null && prevAvg != null) ? (avgV - prevAvg) : null;

    latest.push({
      lake,
      date_raw: latestDateRaw,
      samples: latestVals.length,
      min: minV,
      max: maxV,
      avg: avgV,
      delta,
      notes: summarizeNotesForDate(rowsLatestDate),
      sortKey: rLatestAny.date_sort,
    });
  }

  // Sort latest summary: newest lakes first, then name
  latest.sort((a, b) => (b.sortKey - a.sortKey) || a.lake.localeCompare(b.lake));
  // Sort outdated: oldest first (more urgent to update), then name
  outdated.sort((a, b) => (a.date_sort - b.date_sort) || (a.lake || "").localeCompare(b.lake || ""));

  return { latest, outdated, latestDate, cutoff: new Date(cutoff) };
}

function renderLatestSummaryTable(summaryRows) {
  const tbody = document.querySelector("#latestSummaryTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  for (const s of summaryRows) {
    const tr = document.createElement("tr");

    const minS = (s.min == null) ? "—" : inchesToMixedFraction(s.min);
    const maxS = (s.max == null) ? "—" : inchesToMixedFraction(s.max);
    const avgS = (s.avg == null) ? "⚠️" : inchesToMixedFraction(s.avg);
    const dS = (s.delta == null) ? "N/A" : formatDeltaInches(s.delta);

    tr.innerHTML = `
      <td><b>${escapeHtml(s.lake)}</b></td>
      <td style="text-align:right;">${escapeHtml(String(s.samples || 0))}</td>
      <td style="text-align:right;">${escapeHtml(minS)}</td>
      <td style="text-align:right;">${escapeHtml(maxS)}</td>
      <td style="text-align:right;"><b>${escapeHtml(avgS)}</b></td>
      <td style="text-align:right;"><b>${escapeHtml(dS)}</b></td>
      <td>${escapeHtml(s.notes || "")}</td>
    `;
    tbody.appendChild(tr);
  }
}

function renderOutdatedPointsTable(rows) {
  const tbody = document.querySelector("#outdatedPointsTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  for (const r of rows) {
    const tr = document.createElement("tr");
    const thickness = formatThickness(r);
    const coords = r.coords_raw ? r.coords_raw : t(state.lang, "no_coords");
    tr.innerHTML = `
      <td>${escapeHtml(r.date_raw || "—")}</td>
      <td>${escapeHtml(r.lake || "—")}</td>
      <td><span class="badge">${escapeHtml(thickness)}</span></td>
      <td>${escapeHtml(r.info || "")}</td>
      <td>${escapeHtml(coords)}</td>
    `;
    tbody.appendChild(tr);
  }
}

function buildLatestMarkdown(summary, outdatedRows, latestDate, cutoffDate) {
  const fmtDash = (d) => {
    if (!d) return "—";
    const mm = d.getUTCMonth() + 1;
    const dd = d.getUTCDate();
    const yyyy = d.getUTCFullYear();
    return `${mm}-${dd}-${yyyy}`;
  };

  const titleDate = fmtDash(latestDate);
  const cutoff = fmtDash(cutoffDate);

  // ---- unit-aware formatting for markdown ----
  const fmtCm = (cm) => {
    if (cm == null || !isFinite(cm)) return "—";
    // 1 decimal, trim trailing .0
    const v = Math.round(cm * 10) / 10;
    return (Math.abs(v - Math.round(v)) < 1e-9) ? String(Math.round(v)) : String(v);
  };

  const fmtMeasure = (inches) => {
    if (inches == null || !isFinite(inches)) return "—";
    if (state.unit === "cm") return fmtCm(inchesToCm(inches));
    return inchesToMixedFraction(inches);
  };

  const fmtDelta = (deltaInches) => {
    if (deltaInches == null || !isFinite(deltaInches)) return t(state.lang, "t_md_na");
    if (Math.abs(deltaInches) < 1e-9) return "0";

    const sign = deltaInches > 0 ? "+" : "−";
    if (state.unit === "cm") {
      const dcm = Math.abs(deltaInches) * 2.54;
      return `${sign}${fmtCm(dcm)}`;
    }
    return `${sign}${inchesToMixedFraction(Math.abs(deltaInches))}`;
  };

  const unitLabel = (state.unit === "cm") ? t(state.lang, "t_centimeters") : t(state.lang, "t_inches");

  const lines = [];
  //lines.push(`## 🧊 ${t(state.lang, "t_md_latest_title")}`);
  lines.push(`**${t(state.lang, "t_md_as_of")}** ${titleDate} (${t(state.lang, "t_md_includes_back_to")} ${cutoff})`);
  lines.push(`**${t(state.lang, "t_md_units")}** ${unitLabel}`);
  lines.push(``);
  lines.push(`| ${t(state.lang, "t_col_lake_location")} | ${t(state.lang, "t_col_samples")} | ${t(state.lang, "t_col_min")} | ${t(state.lang, "t_col_max")} | ${t(state.lang, "t_col_avg")} | ${t(state.lang, "t_col_change")} | ${t(state.lang, "t_col_notes")} |`);
  lines.push(`|---|---:|---:|---:|---:|---:|---|`);

  for (const s of summary) {
    const minS = (s.min == null) ? "—" : fmtMeasure(s.min);
    const maxS = (s.max == null) ? "—" : fmtMeasure(s.max);

    // Keep your "⚠️" rule for avg if you were doing that
    const avgS = (s.avg == null) ? "⚠️" : fmtMeasure(s.avg);

    const dS = (s.delta == null) ? t(state.lang, "t_md_na") : fmtDelta(s.delta);
    const notes = (s.notes || "").replace(/\|/g, "/"); // don't break markdown table
    lines.push(`| **${s.lake}** | ${s.samples || 0} | ${minS} | ${maxS} | **${avgS}** | **${dS}** | ${notes} |`);
  }

  return lines.join("\n");
}

function renderLatestAndOutdated() {
  const { latest, outdated, latestDate, cutoff } = computeLatestSummary(state.rows);
  renderLatestSummaryTable(latest);
  renderOutdatedPointsTable(outdated);

    
  // Console markdown (copy/paste for Reddit) + store for copy button
  const md = buildLatestMarkdown(latest, outdated, latestDate, cutoff);
  state.latestMarkdown = md;

  const renderedEl = document.getElementById("latestMarkdownRendered");
  if (renderedEl) {
    const html = marked.parse(md, { gfm: true, breaks: false });
    renderedEl.innerHTML = DOMPurify.sanitize(html);
    applyCellExpandButtonsToMarkdownTables(renderedEl);
  }
  
  // Enable copy button once we have markdown
  const copyBtn = document.getElementById("copyLatestMarkdownBtn");
  if (copyBtn) copyBtn.disabled = !md;

  console.log("\n" + md + "\n");  
  
  if (copyBtn) copyBtn.disabled = !md;
  console.log("\n" + md + "\n");
}

function renderLatestPerLake(rows) {
  const container = document.getElementById("latestList");
  if (!container) return;

  container.innerHTML = "";

  const PREFERRED_ORDER = [
    "Loring Pond",
    "Cedar Lake",
    "Lake of the Isles",
    "Bde Maka Ska",
    "Lake Harriet",
    "Lake Nokomis",
    "Lake Hiawatha",
  ];

  // Latest per lake = its most recent day with a reading THIS season, all holes that day.
  // A lake not measured yet this season says so, with the date of its last reading,
  // instead of showing last spring's ice as if it were today's.
  const allRows = (rows || []).filter(r => r && r.lake && r.date_sort);
  const newest = allRows.reduce((m, r) => Math.max(m, r.date_sort), 0);
  const season = seasonStartYear(newest);

  const byLake = new Map();
  for (const r of allRows) {
    const arr = byLake.get(r.lake) || [];
    arr.push(r);
    byLake.set(r.lake, arr);
  }

  const fmtOne = (inches, cm) => formatThickness({ thickness_in: inches, thickness_cm: cm });
  const entries = [];
  for (const [lake, lakeRows] of byLake.entries()) {
    const now = lakeRows.filter(r => seasonStartYear(r.date_sort) === season);
    const lastAny = lakeRows.reduce((m, r) => (r.date_sort > m.date_sort ? r : m), lakeRows[0]);
    if (!now.length) {
      entries.push({ lake, current: false, date_sort: lastAny.date_sort, date_raw: lastAny.date_raw,
        thickness: t(state.lang, "t_not_this_season"),
        info: `${t(state.lang, "t_last_reading")} ${lastAny.date_raw || "—"}` });
      continue;
    }
    const measured = now.filter(r => r.thickness_in != null && isFinite(r.thickness_in));
    const daySort = (measured.length ? measured : now).reduce((m, r) => Math.max(m, r.date_sort), 0);
    const day = now.filter(r => r.date_sort === daySort);
    const vals = day.filter(r => r.thickness_in != null && isFinite(r.thickness_in));
    let thickness;
    if (!vals.length) thickness = t(state.lang, "no_thickness");
    else if (vals.length === 1) thickness = fmtOne(vals[0].thickness_in, vals[0].thickness_cm);
    else {
      const lo = vals.reduce((m, r) => (r.thickness_in < m.thickness_in ? r : m), vals[0]);
      const hi = vals.reduce((m, r) => (r.thickness_in > m.thickness_in ? r : m), vals[0]);
      thickness = (lo.thickness_in === hi.thickness_in)
        ? `${fmtOne(lo.thickness_in, lo.thickness_cm)} (${vals.length} ${t(state.lang, "t_holes")})`
        : `${fmtOne(lo.thickness_in, lo.thickness_cm).replace(/ (in|cm)$/, "")}–${fmtOne(hi.thickness_in, hi.thickness_cm)} (${vals.length} ${t(state.lang, "t_holes")})`;
    }
    entries.push({ lake, current: true, date_sort: daySort, date_raw: day[0].date_raw,
      thickness, info: summarizeNotesForDate(day) });
  }

  const renderItem = (e) => {
    const div = document.createElement("div");
    div.className = "latestItem" + (e.current ? "" : " latestOld");
    div.innerHTML = `
      <div class="row1">
        <div>${escapeHtml(e.lake || "—")}</div>
        <div>${escapeHtml(e.thickness)}</div>
      </div>
      <div class="row2">
        <div><b>${escapeHtml(e.current ? (e.date_raw || "—") : "")}</b></div>
        <div>${escapeHtml(e.info || "")}</div>
      </div>
    `;
    return div;
  };

  // Shown: the main lakes in their usual order, then anything else measured this season
  // (newest first). Behind the ➕: other places not measured yet this season.
  const preferred = entries.filter(e => PREFERRED_ORDER.includes(e.lake))
    .sort((a, b) => PREFERRED_ORDER.indexOf(a.lake) - PREFERRED_ORDER.indexOf(b.lake));
  const byNewest = (a, b) => (b.date_sort - a.date_sort) || String(a.lake).localeCompare(String(b.lake));
  const otherNow = entries.filter(e => !PREFERRED_ORDER.includes(e.lake) && e.current).sort(byNewest);
  const others = entries.filter(e => !PREFERRED_ORDER.includes(e.lake) && !e.current).sort(byNewest);

  for (const e of preferred) container.appendChild(renderItem(e));
  for (const e of otherNow) container.appendChild(renderItem(e));
  for (const e of others) {
    const el = renderItem(e);
    el.classList.add("latestExtra", "isHidden");
    container.appendChild(el);
  }

  // Expand / collapse control
  if (others.length > 0) {
    const wrap = document.createElement("div");
    wrap.className = "latestMoreWrap";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "latestMoreBtn";
    btn.textContent = "➕";

    let expanded = false;
    btn.addEventListener("click", () => {
      expanded = !expanded;
      btn.textContent = expanded ? "➖" : "➕";
      container
        .querySelectorAll(".latestExtra")
        .forEach((el) => el.classList.toggle("isHidden", !expanded));
    });

    wrap.appendChild(btn);
    container.appendChild(wrap);
  }
}



function wireUI() {
  document.getElementById("unitSelect").value = state.unit;
  document.getElementById("langSelect").value = state.lang;

  document.getElementById("unitSelect").addEventListener("change", (e) => {
    state.unit = e.target.value;
    localStorage.setItem("unit", state.unit);
    rerenderAll();
  });

  document.getElementById("langSelect").addEventListener("change", (e) => {
    state.lang = e.target.value;
    localStorage.setItem("lang", state.lang);
    applyTranslations(state.lang);
    rerenderAll();
  });
  
    // Map range UI init
  const mapRangeSelect = document.getElementById("mapRangeSelect");
  const customWrap = document.getElementById("customRangeWrap");
  const mapFrom = document.getElementById("mapFrom");
  const mapTo = document.getElementById("mapTo");

  mapRangeSelect.value = state.mapRange;
  mapFrom.value = state.mapFrom;
  mapTo.value = state.mapTo;
  customWrap.style.display = (state.mapRange === "custom") ? "flex" : "none";

  mapRangeSelect.addEventListener("change", () => {
    state.mapRange = mapRangeSelect.value;
    localStorage.setItem("mapRange", state.mapRange);
    customWrap.style.display = (state.mapRange === "custom") ? "flex" : "none";
    rerenderAll();
  });

  mapFrom.addEventListener("change", () => {
    state.mapFrom = mapFrom.value;
    localStorage.setItem("mapFrom", state.mapFrom);
    rerenderAll();
  });

  mapTo.addEventListener("change", () => {
    state.mapTo = mapTo.value;
    localStorage.setItem("mapTo", state.mapTo);
    rerenderAll();
  });

  document.getElementById("lakeFilter").addEventListener("change", (e) => {
    state.lake = e.target.value;
    rerenderAll();
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    rerenderAll();
  });

  document.getElementById("refreshBtn").addEventListener("click", async () => {
    await loadAndRender();
  });

  document.querySelectorAll("#dataTable thead th").forEach(th => {
    th.addEventListener("click", () => {
      const key = th.getAttribute("data-key");
      if (!key) return;
      if (state.sortKey === key) {
        state.sortDir = (state.sortDir === "asc") ? "desc" : "asc";
      } else {
        state.sortKey = key;
        state.sortDir = (key === "date") ? "desc" : "asc";
      }
      rerenderAll();
    });
  });

  const copyBtn = document.getElementById("copyLatestMarkdownBtn");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      const md = state.latestMarkdown || "";
      if (!md) return;

      try {
        await navigator.clipboard.writeText(md);
        // optional tiny UX feedback:
        copyBtn.classList.add("copied");
        setTimeout(() => copyBtn.classList.remove("copied"), 700);
      } catch (e) {
        // fallback if clipboard is blocked
        const ta = document.createElement("textarea");
        ta.value = md;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
    });
  }
}

function rerenderAll() {
  applyFilters();
  renderTable(state.filtered);

  // Map uses date range + current table filters (lake/search) by default:
  let mapRows;
  if (state.mapRange === "latest") {
    // Show ALL points from the most recent measurement date in the current filtered dataset
    mapRows = buildLatestDayRows(state.filtered);
  } else {
    mapRows = filterRowsForMap(state.filtered);
  }
  renderMap(mapRows);

  renderLatestPerLake(state.rows);

  // Two-week summary tables + console markdown output
  renderLatestAndOutdated();

  // Keep the URL updated so people can share exactly what they're viewing.
  syncShareURLFromState();
}

function hydrateShareStateFromURL() {
  const url = new URL(window.location.href);
  const p = url.searchParams;

  // Table filters
  const dates = p.get("dates");
  const q = p.get("q");
  const lake = p.get("lake");
  // Prefer dates= over q= if present
  if (dates !== null) state.search = dates;
  else if (q !== null) state.search = q;
  if (lake !== null) state.lake = lake;

  // Map range
  //const mr = p.get("mr");
  const from = p.get("from");
  const to = p.get("to");
  // if (mr) state.mapRange = mr;
  if (from) state.mapFrom = from;
  if (to) state.mapTo = to;
  const params = new URLSearchParams(window.location.search);

  // Map range default logic
  if (!params.has("mr")) {
    state.mapRange = "latest";   // DEFAULT for direct visits
  } else {
    state.mapRange = params.get("mr");
  }

  // UI prefs
  // UI prefs (support both `units` and legacy `unit`)
  let unit = p.get("units") || p.get("unit");  // <-- accept both
  const lang = p.get("lang");
  
  if (unit) {
    unit = String(unit).toLowerCase().trim();
    // normalize a few possible variants
    if (unit === "cm" || unit === "centimeters" || unit === "centimetres") state.unit = "cm";
    else state.unit = "in"; // treat anything else as inches
  }
  
  if (lang) state.lang = lang;
}

function syncShareURLFromState() {
  const url = new URL(window.location.href);
  const p = url.searchParams;

  // Only include non-default values so the URL stays clean.
  const dateTokens = parseDateTokensFromSearch(state.search);
  if (dateTokens.length >= 2) {
    p.set("dates", dateTokens.join(","));
    p.delete("q");
  } else {
    p.delete("dates");
    if (state.search) p.set("q", state.search); else p.delete("q");
  }
  if (state.lake) p.set("lake", state.lake); else p.delete("lake");

  // Map range: keep URL clean when using default "latest"
  if (state.mapRange === "latest") {
    p.delete("mr");
  } else if (state.mapRange) {
    p.set("mr", state.mapRange);
  } else {
    p.delete("mr");
  }

  if (state.mapRange === "custom") {
    if (state.mapFrom) p.set("from", state.mapFrom); else p.delete("from");
    if (state.mapTo) p.set("to", state.mapTo); else p.delete("to");
  } else {
    p.delete("from");
    p.delete("to");
  }

  p.delete("unit"); // legacy cleanup

  if (state.unit === "cm") {
    p.set("units", "cm");
  } else {
    p.delete("units");
  }
  
  if (state.lang && state.lang !== "en") p.set("lang", state.lang); else p.delete("lang");

  const qs = p.toString();
  const newUrl = url.pathname + (qs ? `?${qs}` : "") + url.hash;
  window.history.replaceState({}, "", newUrl);
}



// ---------------------------
// Reddit ice reports (direct from Reddit, no caching)
// ---------------------------
// NOTE: Reddit may block some requests in some environments. If it fails,
// the rest of the app still works.
const REDDIT_USERNAME = "stevenglasford"; // change if needed
const REDDIT_FETCH_LIMIT = 100;
// Report titles changed over the years ("Ice Report ...", "Chain of Lakes Ice Report ...",
// "Minneapolis Frozen Lakes Report ...", "Frozen Lake Report ..."). Match the name anywhere in the
// title, singular or plural, so a new wording does not silently hide the latest report.
const REDDIT_REPORT_TITLE_RE = /\b(?:frozen\s+lakes?(?:\s+report)?|ice\s+report)\b/i;

function normalizeDashOrSlashDateToDash(s) {
  // Accept 12-31-2025 or 12/31/2025 -> 12-31-2025 (no leading zeros requirement)
  if (!s) return "";
  const m = String(s).trim().match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (!m) return "";
  const mm = String(Number(m[1]));
  const dd = String(Number(m[2]));
  const yyyy = m[3];
  return `${mm}-${dd}-${yyyy}`;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

function extractDashDateFromTitle(title, createdUtc) {
  // The report date as M-D-YYYY. Accepts 12-21-2026, 12/21/2026, 12.21.2026, 12/21/26,
  // 2026-12-21, "December 21, 2026", "Dec 21 2026", "21 December 2026", and a bare
  // "12/21" or "Dec 21" (year from when the post was made). Falls back to the post's own
  // date (Minneapolis time), so a report with no date in its title is still listed.
  const t = String(title || "");
  const posted = createdUtc ? new Date(createdUtc * 1000) : null;
  const postedParts = posted ? new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "numeric", day: "numeric" })
    .formatToParts(posted).reduce((o, x) => (o[x.type] = x.value, o), {}) : null;
  const ok = (m, d, y) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100) ? `${m}-${d}-${y}` : "";
  const fullYear = y => (y < 100 ? 2000 + y : y);
  const guessYear = (m) => {
    if (!postedParts) return 0;
    let y = Number(postedParts.year);
    if (m === 12 && Number(postedParts.month) === 1) y -= 1;      // "Dec 31" posted on Jan 1
    return y;
  };
  let m;
  if ((m = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) return ok(+m[2], +m[3], +m[1]);
  if ((m = t.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})\b/))) return ok(+m[1], +m[2], fullYear(+m[3]));
  const mon = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";
  if ((m = t.match(new RegExp(`\\b${mon}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "i")))) return ok(MONTHS[m[1].toLowerCase()], +m[2], +m[3]);
  if ((m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${mon},?\\s+(\\d{4})\\b`, "i")))) return ok(MONTHS[m[2].toLowerCase()], +m[1], +m[3]);
  if ((m = t.match(new RegExp(`\\b${mon}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "i")))) { const mm = MONTHS[m[1].toLowerCase()]; return ok(mm, +m[2], guessYear(mm)); }
  if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})\b/))) return ok(+m[1], +m[2], guessYear(+m[1]));
  if (postedParts) return ok(Number(postedParts.month), Number(postedParts.day), Number(postedParts.year));
  return "";
}

function ensureReportsUI() {
  // Create a report card at the top of <main class="grid"> without changing HTML.
  if (document.getElementById('reportSelect')) return;

  const main = document.querySelector('main.grid');
  if (!main) return;

  const section = document.createElement('section');
  section.className = 'card reportCard';

  section.innerHTML = `
    <div class="cardHeader">
      <div>
        <div class="cardTitle" id="t_reports">Frozen Lakes Report</div>
        <div class="cardMeta" id="t_reports_hint">Latest Reddit report (select a date)</div>
      </div>
      <div class="filters" style="gap:10px; align-items:center;">
        <label class="control">
          <span id="t_reports_date">Date</span>
          <select id="reportSelect"></select>
        </label>
        <a id="reportLink" class="btn" target="_blank" rel="noreferrer" style="display:none; text-decoration:none;"><span id="t_reports_open">Open</span></a>
      </div>
    </div>
    <div id="reportBody" class="reportBody" style="padding:12px 16px;">
      <div id="reportStatus" class="cardMeta" style="margin-bottom:8px;"></div>
      <div id="reportText" class="reportText"></div>
      <div id="reportPermalink" class="cardMeta" style="margin-top:10px;"></div>
      <div style="margin-top:10px;">
        <button id="reportToggle" class="btn" type="button" style="display:none;"></button>
      </div>
      <div id="reportMedia" style="margin-top:12px;"></div>
    </div>
  `;

  // Insert as first card in grid
  main.insertBefore(section, main.firstChild);

  // Translate newly inserted nodes
  if (typeof applyTranslations === 'function') applyTranslations(state.lang);
}

function extractMediaFromPost(p) {
  const items = [];

  // Gallery posts
  if (p && p.is_gallery && p.gallery_data && p.media_metadata) {
    const arr = (p.gallery_data.items || []);
    for (const it of arr) {
      const meta = p.media_metadata[it.media_id];
      const u = decodeHtmlEntities(meta?.s?.u || "");
      if (u) items.push({ type: "image", url: u });
    }
  }

  // Single image
  const uod = p?.url_overridden_by_dest || "";
  if (p?.post_hint === "image" && uod) items.push({ type: "image", url: uod });

  // Preview images (fallback)
  const prev = p?.preview?.images?.[0]?.source?.url;
  if (prev) items.push({ type: "image", url: decodeHtmlEntities(prev) });

  // Reddit hosted video
  const v = p?.media?.reddit_video?.fallback_url;
  if (v) items.push({ type: "video", url: v });

  // Remove duplicates
  const seen = new Set();
  return items.filter(it => {
    if (!it.url) return false;
    const k = `${it.type}|${it.url}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Reddit refuses anonymous requests now, so the publisher on the home server copies
// the posts into data/reddit-posts.json (same listing shape). Read that first and
// only try Reddit directly if the copy is missing.
async function fetchRedditListing() {
  const sources = [
    'data/reddit-posts.json',
    `https://www.reddit.com/user/${encodeURIComponent(REDDIT_USERNAME)}/submitted.json?limit=${REDDIT_FETCH_LIMIT}&raw_json=1`,
  ];
  let lastErr = null;
  for (const url of sources) {
    try {
      const resp = await fetch(url, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
      const json = await resp.json();
      if (json && json.data && Array.isArray(json.data.children) && json.data.children.length) return json;
      throw new Error(`no posts in ${url}`);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('no Reddit source');
}

async function fetchRedditReports() {
  const json = await fetchRedditListing();
  const posts = (json && json.data && json.data.children ? json.data.children : []).map(c => c && c.data).filter(Boolean);

  const reports = [];
  for (const p of posts) {
    const title = p.title || '';
    if (!REDDIT_REPORT_TITLE_RE.test(title)) continue;
    const date = extractDashDateFromTitle(title, p.created_utc);
    if (!date) continue;
    reports.push({
      date,
      title,
      permalink: p.permalink ? `https://www.reddit.com${p.permalink}` : '',
      selftext: p.selftext || '',
      created_utc: p.created_utc || 0,
      media: extractMediaFromPost(p),
    });
  }

  // Deduplicate by date (keep newest post for that date)
  const byDate = new Map();
  for (const r of reports) {
    const prev = byDate.get(r.date);
    if (!prev || (r.created_utc || 0) > (prev.created_utc || 0)) byDate.set(r.date, r);
  }

  // Sort by date desc
  const out = Array.from(byDate.values()).sort((a, b) => {
    const da = parseDate(a.date)?.getTime() || 0;
    const db = parseDate(b.date)?.getTime() || 0;
    if (db !== da) return db - da;
    return (b.created_utc || 0) - (a.created_utc || 0);
  });

  state.reports = out;
  return out;
}

function firstNWords(text, n) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  return {
    preview: words.slice(0, n).join(" "),
    truncated: words.length > n,
  };
}

function decodeHtmlEntities(s) {
  // Reddit gallery URLs sometimes contain &amp;
  return String(s || "").replaceAll("&amp;", "&");
}

function setReportSelection(date) {
  const sel = document.getElementById('reportSelect');
  if (!sel) return;

  const report = (state.reports || []).find(r => r.date === date) || null;
  state.reportDate = report ? report.date : '';

  // Sync URL param report= (shareable), without disturbing existing q/dates filters
  try {
    const u = new URL(window.location.href);
    const p = u.searchParams;
    if (state.reportDate) p.set('report', state.reportDate);
    else p.delete('report');
    u.search = p.toString();
    window.history.replaceState({}, '', u.toString());
  } catch (_) {}

  const status = document.getElementById('reportStatus');
  const text = document.getElementById('reportText');
  const link = document.getElementById('reportLink');
  const pl = document.getElementById("reportPermalink");
  
  if (pl) {
    if (report.permalink) {
      const href = report.permalink;
      pl.innerHTML = `<a href="${href}" target="_blank" rel="noreferrer">${href}</a>`;
    } else {
      pl.textContent = "";
    }
  }
  

  if (!report) {
    if (status) status.textContent = (typeof t === 'function') ? t(state.lang, 't_reports_none') : '';
    if (text) text.textContent = '';
    if (link) link.style.display = 'none';
    const mediaBox = document.getElementById("reportMedia");
    if (mediaBox) { mediaBox.innerHTML = ""; mediaBox.style.display = "none"; }
    return;
  }

  if (status) status.textContent = report.title;
  // --- Text rendering: 100 words + Read more toggle ---
  const full = (report.selftext || "").trim();
  const cut = firstNWords(full, 25);
  
  const toggleBtn = document.getElementById("reportToggle");
  const expandedKey = `reportExpanded:${report.date}`;
  const expanded = (sessionStorage.getItem(expandedKey) === "1");
  
  // --- Media: only show when expanded ---
  const mediaBox = document.getElementById("reportMedia");
  if (mediaBox) {
    if (!expanded) {
      // Hide media when collapsed
      mediaBox.innerHTML = "";
      mediaBox.style.display = "none";
    } else {
      mediaBox.style.display = "";
      mediaBox.innerHTML = "";
  
      const media = report.media || [];
      for (const m of media) {
        if (m.type === "image") {
          const img = document.createElement("img");
          img.src = m.url;
          img.loading = "lazy";
          img.style.maxWidth = "100%";
          img.style.display = "block";
          img.style.marginTop = "10px";
          mediaBox.appendChild(img);
        } else if (m.type === "video") {
          const a = document.createElement("a");
          a.href = m.url;
          a.target = "_blank";
          a.rel = "noreferrer";
          a.textContent = m.url;
          a.style.display = "block";
          a.style.marginTop = "10px";
          mediaBox.appendChild(a);
        }
      }
    }
  }
  const shown = expanded ? full : cut.preview;
  
  // Render markdown if available (see section E)
  if (text) {
    if (window.marked && typeof window.marked.parse === "function") {
      text.innerHTML = window.marked.parse(shown || "");
    } else {
      // fallback (still readable)
      text.textContent = shown || "";
      text.style.whiteSpace = "pre-wrap";
    }
  }
  
  if (toggleBtn) {
    if (cut.truncated) {
      toggleBtn.style.display = "";
      toggleBtn.textContent = expanded
        ? ((typeof t === "function") ? t(state.lang, "t_show_less") : "Show less")
        : ((typeof t === "function") ? t(state.lang, "t_read_more") : "Read more");
  
      toggleBtn.onclick = () => {
        sessionStorage.setItem(expandedKey, expanded ? "0" : "1");
        setReportSelection(report.date);
      };
    } else {
      toggleBtn.style.display = "none";
    }
  }
    if (link) {
      link.href = report.permalink || '#';
      link.style.display = report.permalink ? '' : 'none';
    }
  
}

function ensureMarkedLoaded() {
  return new Promise((resolve) => {
    if (window.marked && typeof window.marked.parse === "function") return resolve(true);
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/marked/marked.min.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false); // fail gracefully
    document.head.appendChild(s);
  });
}

async function loadRedditReports() {
  ensureReportsUI();

  const status = document.getElementById('reportStatus');
  if (status) status.textContent = (typeof t === 'function') ? t(state.lang, 't_reports_loading') : 'Loading…';

  try {
    const reports = await fetchRedditReports();

    await ensureMarkedLoaded();

    const sel = document.getElementById('reportSelect');
    if (!sel) return;

    sel.innerHTML = '';

    for (let i = 0; i < reports.length; i++) {
      const r = reports[i];
      const opt = document.createElement('option');
      opt.value = r.date;
    
      const latestTag = (typeof t === 'function')
        ? t(state.lang, 't_latest_tag')
        : '(latest)';
    
      opt.textContent = (i === 0) ? `${r.date} ${latestTag}` : r.date;
      sel.appendChild(opt);
    }

    // Determine selected report from URL (?report=) else default to latest.
    const p = new URLSearchParams(window.location.search);
    const fromUrl = normalizeDashOrSlashDateToDash(p.get('report') || '') || '';
    const pick = fromUrl || (reports[0] ? reports[0].date : '');

    sel.value = pick || '';
    setReportSelection(sel.value);

    // When user changes report date
    sel.addEventListener('change', () => {
      setReportSelection(sel.value);
    });

    if (status) status.textContent = '';
  } catch (err) {
    console.warn('Reddit reports failed:', err);
    const status = document.getElementById('reportStatus');
    if (status) status.textContent = (typeof t === 'function') ? t(state.lang, 't_reports_error') : 'Could not load Reddit reports.';
  }
}
async function loadAndRender() {
  await fetchData();
  renderLakeOptions(state.rows);
  rerenderAll();
}

(function init() {
  // Sheet link
  const sheetLink = document.getElementById("sheetLink");
  sheetLink.href = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;
  sheetLink.textContent = `docs.google.com/spreadsheets/d/${SHEET_ID}`;

  // If the URL includes filters (e.g. ?q=12-23-2025), hydrate state first so UI + data match.
  hydrateShareStateFromURL();

  applyTranslations(state.lang);
  initMap();
  wireUI();
  loadAndRender();
  // Load Reddit reports (non-blocking)
  loadRedditReports();
})();

function toISODateStringUTC(d) {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getSeasonStartUTC() {
  // “This season” = Nov 1 of current season year.
  // If today is before Nov 1, season started Nov 1 of previous year.
  const now = new Date();
  const y = now.getUTCFullYear();
  const nov1ThisYear = Date.UTC(y, 10, 1); // month 10 = November
  const seasonYear = (now.getTime() >= nov1ThisYear) ? y : (y - 1);
  return new Date(Date.UTC(seasonYear, 10, 1));
}

function getNowUTCDateFloor() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function computeMapDateWindow() {
  const mode = state.mapRange;
  const now = getNowUTCDateFloor();

  if (mode === "all") return { start: null, end: null };

  if (mode === "season") {
    const start = getSeasonStartUTC();
    return { start, end: null };
  }

  const daysMap = { "7d": 7, "14d": 14, "30d": 30 };
  if (daysMap[mode]) {
    const days = daysMap[mode];
    const start = new Date(now.getTime() - (days * 24 * 60 * 60 * 1000));
    return { start, end: null };
  }

  if (mode === "custom") {
    const start = state.mapFrom ? new Date(state.mapFrom + "T00:00:00Z") : null;
    const end = state.mapTo ? new Date(state.mapTo + "T23:59:59Z") : null;
    return { start: start && isFinite(start) ? start : null, end: end && isFinite(end) ? end : null };
  }

  return { start: null, end: null };
}

function filterRowsForMap(rows) {
  const { start, end } = computeMapDateWindow();
  if (!start && !end) return rows;

  return rows.filter(r => {
    if (!r.date || !r.date_sort) return false; // no date => don’t show on map
    const t = r.date_sort;
    if (start && t < start.getTime()) return false;
    if (end && t > end.getTime()) return false;
    return true;
  });
}

function getQueryParam(name) {
  const url = new URL(window.location.href);
  return url.searchParams.get(name) || "";
}

function setQueryParam(name, value, { push = false } = {}) {
  const url = new URL(window.location.href);

  if (value && value.trim() !== "") {
    url.searchParams.set(name, value.trim());
  } else {
    url.searchParams.delete(name);
  }

  if (push) {
    window.history.pushState({}, "", url.toString());
  } else {
    window.history.replaceState({}, "", url.toString());
  }
}

// ===============================
// Hamburger menu (Units + Language)
// ===============================
(function () {
  function findLabelFor(selectEl) {
    if (!selectEl) return null;
    return selectEl.closest('label');
  }

  function initMenu() {
    const menuBtn = document.getElementById('menuBtn');
    const menuPanel = document.getElementById('menuPanel');
    const unitSelect = document.getElementById('unitSelect');
    const langSelect = document.getElementById('langSelect');

    if (!menuBtn || !menuPanel || !unitSelect || !langSelect) return;

    // Move the existing controls into the floating panel (keeps event listeners intact)
    const unitLabel = findLabelFor(unitSelect);
    const langLabel = findLabelFor(langSelect);

    // Only move if they are not already inside the panel
    if (unitLabel && !menuPanel.contains(unitLabel)) menuPanel.appendChild(unitLabel);
    if (langLabel && !menuPanel.contains(langLabel)) menuPanel.appendChild(langLabel);

    function setOpen(open) {
      if (open) {
        menuPanel.classList.add('open');
        menuPanel.setAttribute('aria-hidden', 'false');
      } else {
        menuPanel.classList.remove('open');
        menuPanel.setAttribute('aria-hidden', 'true');
      }
    }

    // Toggle on click
    menuBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isOpen = menuPanel.classList.contains('open');
      setOpen(!isOpen);
    });

    // Close when clicking outside
    document.addEventListener('click', (e) => {
      if (!menuPanel.classList.contains('open')) return;
      if (menuPanel.contains(e.target) || menuBtn.contains(e.target)) return;
      setOpen(false);
    });

    // Close on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setOpen(false);
    });
  }

  // Your script runs at end of body; still, init on next tick to ensure wireUI() already ran
  setTimeout(initMenu, 0);
})();