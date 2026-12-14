// Server-side page rendering for Fourdots Links. Every client page is built from the
// client's theme + an ordered list of blocks. Pure functions: data in, HTML out.
const { ICONS, guessIcon } = require("../icons.js");

const SUPA = process.env.SUPABASE_URL;
const IMG = p => !p ? "" : /^https?:\/\//.test(p) ? p : `${SUPA}/storage/v1/object/public/links/${p}`;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slugify = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/* ---------- theme ---------- */
const DEFAULT_THEME = {
  colors: { bg: "#0b0a0b", surface: "#161416", text: "#ffffff", muted: "#a69ea5", line: "#2b272b", accent: "#ff00a7", accent_text: "#ffffff", ink: "#0a0a0a" },
  fonts: {
    display: { source: "google", family: "Inter", weights: "600;700;800" },
    body: { source: "google", family: "Inter", weights: "400;500;600" },
  },
  radius: 14, button_shape: "pill", heading_case: "upper", heading_tracking: 0, texture: false, max_width: 460, card_style: "flat",
};
const okColor = c => typeof c === "string" && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|transparent)$/i.test(c.trim()) ? c.trim() : null;
const okFamily = f => typeof f === "string" && /^[\w \-.]{1,60}$/.test(f.trim()) ? f.trim() : null;
const okWeights = w => typeof w === "string" && /^\d{3}(;\d{3})*$/.test(w) ? w : null;
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function themeOf(t) {
  t = t || {};
  const c = Object.assign({}, DEFAULT_THEME.colors);
  for (const k of Object.keys(c)) { const v = okColor((t.colors || {})[k]); if (v) c[k] = v; }
  const font = role => {
    const d = DEFAULT_THEME.fonts[role] || DEFAULT_THEME.fonts.display, f = (t.fonts || {})[role] || {};
    return { source: ["google", "upload", "system"].includes(f.source) ? f.source : d.source, family: okFamily(f.family) || d.family,
      weights: okWeights(f.weights) || d.weights, italic: !!f.italic, width: num(f.width, 0, 200, 0), files: Array.isArray(f.files) ? f.files.filter(x => x && typeof x.url === "string").slice(0, 6) : [] };
  };
  const hf = (t.fonts || {}).heading, tf = (t.fonts || {}).tagline, af = (t.fonts || {}).accent;
  return {
    colors: c, display: font("display"), body: font("body"),
    // Optional third font for the header name/tagline and text headings (e.g. a serif); falls back to display.
    heading: hf && okFamily(hf.family) ? font("heading") : null,
    // Optional font for the header tagline only (e.g. a rounded display face); falls back to heading.
    tagline: tf && okFamily(tf.family) ? font("tagline") : null,
    // Optional script or accent font for small flourishes (the "festival" style's weekend kickers).
    accent: af && okFamily(af.family) ? font("accent") : null,
    radius: num(t.radius, 0, 32, DEFAULT_THEME.radius),
    button_shape: ["pill", "rounded", "square"].includes(t.button_shape) ? t.button_shape : DEFAULT_THEME.button_shape,
    heading_case: ["upper", "none"].includes(t.heading_case) ? t.heading_case : DEFAULT_THEME.heading_case,
    heading_tracking: num(t.heading_tracking, -0.05, 0.3, 0),
    texture: !!t.texture, max_width: num(t.max_width, 360, 640, 460),
    card_style: ["flat", "outline", "raised", "candy", "offset", "gallery", "clinic", "festival"].includes(t.card_style) ? t.card_style : "flat",
    // Background pattern drawn behind the page. "sprinkles" uses feature_colors.
    pattern: ["sprinkles", "spiral", "contour"].includes(t.pattern) ? t.pattern : "",
    // A wash of the background color laid over the pattern to quiet it (0 = none, 0.9 = almost hidden).
    pattern_overlay: Math.min(.9, Math.max(0, Number(t.pattern_overlay) || 0)),
    // "spiral": pattern_image drawn as a light tone-on-tone layer behind the page, turning very slowly.
    pattern_image: typeof t.pattern_image === "string" && /^[\w\-./:%]+$/.test(t.pattern_image) ? t.pattern_image : "",
    // Optional second background color: the page becomes a diagonal gradient from bg to bg2.
    bg2: okColor((t.colors || {}).bg2) || "",
    // What a featured card does: "sprinkles" (wobble + sprinkle burst), "glow" (a warm pulse around it)
    // or "glint" (a band of light passes over the photo, like light catching metal).
    feature_fx: ["sprinkles", "glow", "glint"].includes(t.feature_fx) ? t.feature_fx : "sprinkles",
    section_style: t.section_style === "label" ? "label" : "title",
    button_outline: !!t.button_outline,
    // Sprinkle colors for a featured card; falls back to the accent, text and surface colors.
    feature_colors: (Array.isArray(t.feature_colors) ? t.feature_colors : []).map(okColor).filter(Boolean).slice(0, 6),
    accent_image: typeof t.accent_image === "string" && /^[\w\-./:%]+$/.test(t.accent_image) ? t.accent_image : "",
  };
}

function fontHead(th) {
  const out = [], google = [];
  for (const f of [th.display, th.body, th.heading, th.tagline, th.accent].filter(Boolean)) {
    if (f.source === "google") google.push(f);
    if (f.source === "upload") for (const file of f.files) {
      const fmt = /\.woff2(\?|$)/i.test(file.url) ? "woff2" : /\.woff(\?|$)/i.test(file.url) ? "woff" : /\.otf(\?|$)/i.test(file.url) ? "opentype" : "truetype";
      out.push(`@font-face{font-family:"${f.family}";src:url("${encodeURI(IMG(file.url))}") format("${fmt}");font-weight:${num(file.weight, 100, 900, 400)};font-style:${file.style === "italic" ? "italic" : "normal"};font-display:swap}`);
    }
  }
  const seen = new Set();
  const links = google.filter(f => !seen.has(f.family) && seen.add(f.family))
    .map(f => { const ws = f.weights.split(";"), axis = f.width && !f.italic ? `wdth,wght@${ws.map(w => f.width + "," + w).join(";")}` : f.italic ? `ital,wght@${ws.map(w => "0," + w).concat(ws.map(w => "1," + w)).join(";")}` : `wght@${f.weights}`;
      return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.family).replace(/%20/g, "+")}:${axis}&display=swap">`; });
  return { links: (links.length ? '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' : "") + links.join(""), faces: out.join("") };
}

// Appended after BASE_CSS, so theme options override the base styles.
function themeCSS(th) {
  const c = th.colors, r = th.radius, btn = th.button_shape === "pill" ? "999px" : th.button_shape === "rounded" ? `${Math.max(8, r - 2)}px` : "2px";
  const fam = f => f.source === "system" ? f.family : `"${f.family}",system-ui,sans-serif`;
  const hd = th.heading ? fam(th.heading) : "var(--display)";
  const primary = ".btn.primary,.join .go";
  return `:root{--heading:${hd};--bg:${c.bg};--surface:${c.surface};--text:${c.text};--muted:${c.muted};--line:${c.line};--accent:${c.accent};--accent-text:${c.accent_text};--r:${r}px;--btn:${btn};--display:${fam(th.display)};--body:${fam(th.body)};--case:${th.heading_case === "upper" ? "uppercase" : "none"};--track:${th.heading_tracking}em;--w:${th.max_width}px}`
    + (th.texture ? `body{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .07 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}` : "")
    + (th.heading ? `.hd h1,.hd .tag,.txt h2,.join h3{font-family:var(--heading);text-transform:none;letter-spacing:0}.hd .tag{font-size:18px;font-style:italic}` : "")
    + (th.section_style === "label" ? `.sh{margin:16px 0 -4px;font-size:11.5px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);text-align:center;font-family:var(--display)}` : "")
    + (th.button_outline ? `.btn,.loc .act{border:1.5px solid var(--text)}.btn:hover,.loc .act:hover,.btn.primary,.loc .act.primary{border-color:var(--text)}.btn .i,.pl .i,.loc .act{color:var(--text)}.soc a{border:1.5px solid var(--text)}.soc a:hover{color:var(--text)}` : "")
    + (th.accent_image ? `${primary}{background:var(--accent) url("${encodeURI(IMG(th.accent_image))}") center/cover no-repeat}` : "")
    + (() => { const fc = th.feature_colors.length ? th.feature_colors : [c.accent, c.text, c.surface]; return `:root{${[0, 1, 2, 3, 4, 5].map(i => `--f${i + 1}:${fc[i % fc.length]}`).join(";")}}`; })()
    + (th.accent ? `:root{--accent-font:${fam(th.accent)}}` : "")
    + (th.display.width ? `:root{--stretch:${th.display.width}%}` : "")
    + (th.tagline ? `:root{--tagline:${fam(th.tagline)}}.hd .tag{font-family:var(--tagline);font-style:normal;text-transform:none;letter-spacing:0}` : "")
    + `:root{--ink:${c.ink}}`
    + (th.bg2 ? `body{background:linear-gradient(225deg,${th.bg2} 0%,${c.bg} 100%) fixed}` : "")
    + (th.pattern === "sprinkles" ? sprinkleBg(th) : "")
    + (th.pattern === "spiral" && th.pattern_image ? spiralBg(th) : "")
    + (th.pattern === "contour" ? contourBg(th) : "")
    + (th.pattern && th.pattern_overlay ? `body::after{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:${c.bg};opacity:${th.pattern_overlay}}` : "")
    + (th.card_style === "offset" ? OFFSET_CSS : "")
    + (th.card_style === "candy" ? CANDY_CSS : "")
    + (th.card_style === "gallery" ? GALLERY_CSS : "")
    + (th.card_style === "clinic" ? CLINIC_CSS : "")
    + (th.card_style === "festival" ? FESTIVAL_CSS : "")
    + (th.card_style === "outline" ? `.surf:not(.primary){background:transparent!important;border:1px solid var(--line)!important}` : th.card_style === "raised" ? `.surf{box-shadow:0 10px 30px -14px rgba(0,0,0,.45)}` : "");
}

// A 240px tile of sprinkles in the theme's feature colors, laid behind the page and drifting slowly.
// Positions are fixed (not random per request) so the page looks the same on every load.
const SPRINKLE_TILE = [[18, 22, 30], [70, 12, -50], [128, 30, 75], [196, 18, -20], [40, 74, 110], [104, 84, 15], [170, 70, -70],
  [222, 96, 45], [12, 130, -35], [76, 140, 60], [140, 124, -100], [206, 150, 20], [34, 192, 80], [98, 206, -15], [160, 186, 40],
  [214, 214, -60], [56, 236, 5], [124, 168, 95]];
function sprinkleBg(th) {
  const fc = th.feature_colors.length ? th.feature_colors : [th.colors.accent, th.colors.text, th.colors.surface];
  const rects = SPRINKLE_TILE.map(([x, y, r], i) => `<rect x='${x - 8}' y='${y - 3}' width='16' height='6' rx='3' fill='${fc[i % fc.length]}' transform='rotate(${r} ${x} ${y})'/>`).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><g opacity='.62'>${rects}</g></svg>`;
  const url = "data:image/svg+xml," + encodeURIComponent(svg).replace(/'/g, "%27");
  return `body::before{content:"";position:fixed;inset:-240px;z-index:-1;pointer-events:none;background:url("${url}") 0 0/240px 240px;animation:sprinkle-drift 90s linear infinite}`
    + `@keyframes sprinkle-drift{to{transform:translate(240px,240px)}}@media (prefers-reduced-motion:reduce){body::before{animation:none}}`;
}

// "candy": thick ink outlines and hard drop shadows, like stickers you can press.
const CANDY_CSS = `.btn,.banner,.card,.loc,.txt,.pl,.join{border:2.5px solid var(--text)!important;box-shadow:0 5px 0 var(--text)}
.btn,.banner,.card{transition:transform .12s,box-shadow .12s}
.btn:hover,.banner:hover,.card:not(.feat):hover{transform:translateY(-2px);box-shadow:0 7px 0 var(--text)}
.btn:active,.banner:active,.card:not(.feat):active{transform:translateY(4px);box-shadow:0 1px 0 var(--text)}
.btn{padding:12px 14px 12px 20px;font-size:15px}
.btn .i{width:34px;height:34px;place-items:center;border-radius:50%;background:var(--accent);color:var(--accent-text);border:2px solid var(--text)}.btn .i svg{width:14px;height:14px}
.card .tab{background:var(--surface);color:var(--text);clip-path:none;border-radius:0 16px 0 0;border:solid var(--text);border-width:2.5px 2.5px 0 0;padding:10px 16px 9px 14px;max-width:60%}
.card .tab small{color:var(--text);opacity:.8}
.card .cta{border:2px solid var(--text);box-shadow:0 3px 0 var(--text)}
.card .chip{border:2px solid var(--text);transform:rotate(-4deg);box-shadow:0 3px 0 var(--text)}
.card.feat img{border-radius:calc(var(--r) - 3px)}.card.feat .tab{border-bottom-left-radius:calc(var(--r) - 3px)}
.hd{gap:14px}
.hd .logo{height:80px;max-height:none;max-width:none;width:auto;padding:12px 26px;background:var(--surface);border-radius:999px;border:2.5px solid var(--text);box-shadow:0 5px 0 var(--text)}
.hd .tag{font-family:var(--tagline,var(--heading));font-weight:400;font-style:normal;font-size:21px;line-height:1.2;max-width:26ch;opacity:1;text-wrap:balance}
.sh{text-align:center;font-family:var(--heading);font-weight:400;font-size:28px;text-transform:none;letter-spacing:0;margin-top:22px}
.sh::before,.sh::after{content:"";display:inline-block;width:20px;height:7px;border-radius:3px;margin:0 12px;vertical-align:middle;background:var(--f2);transform:rotate(-28deg)}
.sh::after{background:var(--f1);transform:rotate(28deg)}
.soc a{background:var(--surface);border:2.5px solid var(--text);box-shadow:0 4px 0 var(--text)}.soc a:hover{color:var(--text);border-color:var(--text)}`;

// The client's artwork (e.g. a packaging spiral) as a faint, lighter tone of the background,
// centred and turning once every few minutes. Inverted then screened, so dark ink reads as light.
function spiralBg(th) {
  return `body::before{content:"";position:fixed;left:50%;top:50%;width:180vmax;height:180vmax;margin:-90vmax 0 0 -90vmax;z-index:-1;pointer-events:none;background:url("${encodeURI(IMG(th.pattern_image))}") center/cover no-repeat;filter:grayscale(1) invert(1);mix-blend-mode:screen;opacity:.16;animation:spiral-turn 240s linear infinite}`
    + `@keyframes spiral-turn{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){body::before{animation:none}}`;
}

// "offset": cream-on-red buttons and cards with hard ink shadows down and to the right, like a
// stamped box. Buttons invert (text color fill, background color type).
const OFFSET_CSS = `.btn,.banner,.card,.loc,.txt,.pl,.join{border:0!important;box-shadow:5px 6px 0 var(--ink)}
.btn,.banner,.card{transition:transform .12s,box-shadow .12s}
.btn:hover,.banner:hover,.card:not(.feat):hover{transform:translate(-1px,-2px);box-shadow:6px 8px 0 var(--ink)}
.btn:active,.banner:active,.card:not(.feat):active{transform:translate(4px,5px);box-shadow:1px 1px 0 var(--ink)}
.btn{background:var(--text)!important;color:var(--bg);font-family:var(--body);font-weight:800;text-transform:uppercase;letter-spacing:.07em;font-size:13.5px;padding:17px 22px}
.btn small{color:var(--bg);opacity:.8;text-transform:none;letter-spacing:0;font-weight:500}.btn .i{color:var(--bg)}
.card .tab{background:var(--text);color:var(--bg);clip-path:none;border-radius:0 14px 0 0;padding:10px 16px 9px 14px;font-style:italic;font-size:16px;max-width:56%}
.card .tab small{color:var(--bg);font-style:normal;opacity:.85}
.card .cta{background:var(--accent);color:var(--accent-text);box-shadow:3px 3px 0 var(--ink);font-family:var(--body);font-weight:800;letter-spacing:.05em;text-transform:uppercase;font-size:11.5px}
.card .chip{background:var(--accent);color:var(--accent-text);box-shadow:3px 3px 0 var(--ink);font-family:var(--body);font-weight:800;letter-spacing:.06em;transform:rotate(-3deg)}
.card.feat img{border-radius:var(--r)}.card.feat .tab{border-bottom-left-radius:var(--r)}
.hd .logo{max-width:250px;max-height:120px}
.hd .tag{font-family:var(--display);font-style:italic;font-size:27px;line-height:1.08;max-width:16ch;text-wrap:balance;opacity:1}
.hd .sub{color:var(--text);opacity:.85;border:1.5px solid var(--text);border-radius:999px;padding:7px 14px;font-family:var(--body);font-weight:700;letter-spacing:.1em;font-size:11px}
.sh{font-style:italic;font-size:30px;font-weight:400;line-height:1.05;text-align:center;margin-top:20px}
.soc a{background:var(--text);color:var(--bg);border:0;box-shadow:3px 4px 0 var(--ink)}.soc a:hover{color:var(--bg)}
.loc .act{border-color:var(--text)}.loc .act.primary{background:var(--text);border-color:var(--text);color:var(--bg);box-shadow:4px 4px 0 var(--ink)}`;

// "gallery": an editorial, jeweller's-window look. Photos sit square-cornered with the caption
// underneath on the page (not over the image), hairline rules, square outlined buttons that fill on
// hover, and blocks that rise in gently as they scroll into view.
const GALLERY_CSS = `.wrap{gap:20px}
.hd{gap:12px;margin:6px 0 14px}.hd .logo{max-width:236px;max-height:110px}
.hd .tag{font-family:var(--body);font-style:normal;font-weight:300;font-size:18px;letter-spacing:.01em;text-transform:none;opacity:1}
.hd .sub{font-family:var(--heading);font-weight:400;letter-spacing:.2em;font-size:11.5px;color:var(--muted);padding-top:12px;border-top:1px solid var(--line)}
.sh{display:flex;align-items:center;gap:14px;margin:22px 0 -2px;font-size:21px;font-weight:300;letter-spacing:.02em;line-height:1;text-align:left}
.sh::after{content:"";flex:1;height:1px;background:var(--line)}
.btn{background:transparent;border:1px solid var(--text);border-radius:0;font-family:var(--display);font-weight:400;font-size:13.5px;letter-spacing:.09em;padding:16px 20px;transition:background .25s,color .25s}
.btn:hover{transform:none;background:var(--text);color:var(--bg)}.btn:hover small,.btn:hover .i{color:var(--bg)}
.btn small{font-weight:300;font-size:13px;letter-spacing:.01em}.btn .i{color:var(--text)}
.banner{border-radius:0}.banner:hover{transform:none}.banner img{transition:filter .4s}.banner:hover img{filter:brightness(1.06)}
.card{display:grid;grid-template-columns:1fr auto;align-items:end;gap:14px 16px;background:none;border-radius:0;overflow:visible;padding-bottom:20px;border-bottom:1px solid var(--line)}
.card:hover{transform:none}
.card img{grid-row:1;grid-column:1/-1;aspect-ratio:5/4;border-radius:0;transition:filter .5s}.card:hover img{filter:brightness(1.06)}
.card .tab{position:static;grid-row:2;grid-column:1;background:none;clip-path:none;padding:0;max-width:none;color:var(--text);font-family:var(--display);font-weight:300;font-size:19px;line-height:1.15;letter-spacing:.02em}
.card .tab small{font-weight:300;font-size:13.5px;line-height:1.35;color:var(--muted);opacity:1;margin-top:5px}
.card .cta{position:static;grid-row:2;grid-column:2;background:transparent;color:var(--text);border:1px solid var(--text);border-radius:0;font-weight:400;font-size:11.5px;letter-spacing:.1em;padding:11px 14px;transition:background .25s,color .25s}
.card:hover .cta{background:var(--text);color:var(--bg)}
.card .chip{top:12px;left:12px;background:var(--bg);color:var(--text);border-radius:0;font-family:var(--heading);font-weight:400;font-size:11px;letter-spacing:.16em;padding:7px 10px}
.loc{background:none;border-radius:0;border-color:var(--line)}.loc .act{border-radius:0;border-color:var(--text);font-weight:400;letter-spacing:.06em}
.loc .act.primary{background:var(--text);border-color:var(--text);color:var(--bg)}.loc .act.primary:hover{background:transparent;color:var(--text)}
.soc a{border-color:var(--text)}.soc a:hover{background:var(--text);color:var(--bg);border-color:var(--text)}
@supports (animation-timeline:view()){.wrap>.card:not(.feat),.wrap>.btn,.wrap>.banner,.wrap>.loc{animation:rise linear both;animation-timeline:view();animation-range:entry 0% entry 55%}}
@keyframes rise{from{opacity:0;translate:0 22px}}
.card.feat.fx-glint{row-gap:22px}.card .mat,.card .glint{position:relative;inset:auto;grid-row:1;grid-column:1/-1;align-self:stretch}.card .mat{margin:-7px}
@media (prefers-reduced-motion:reduce){.wrap>*{animation:none!important}}`;

// Fine contour lines (as on the clinic's own site) in the first feature color, flowing sideways very slowly.
function contourBg(th) {
  const stroke = th.feature_colors[0] || th.colors.line;
  const d = ["M-20 120C80 60 160 180 260 120S420 60 460 110", "M-20 150C80 90 160 210 260 150S420 90 460 140", "M-20 180C80 120 160 240 260 180S420 120 460 170",
    "M-20 300C90 250 170 350 270 300S420 250 460 290", "M-20 330C90 280 170 380 270 330S420 280 460 320", "M-20 360C90 310 170 410 270 360S420 310 460 350"];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='420' height='420'><g fill='none' stroke='${stroke}' stroke-width='.8'>${d.map(x => `<path d='${x}'/>`).join("")}</g></svg>`;
  const url = "data:image/svg+xml," + encodeURIComponent(svg).replace(/'/g, "%27");
  return `body::before{content:"";position:fixed;inset:0 -420px 0 -420px;z-index:-1;pointer-events:none;opacity:.55;background:url("${url}") 0 0/420px 420px;animation:contour-flow 140s linear infinite}`
    + `@keyframes contour-flow{to{transform:translateX(420px)}}@media (prefers-reduced-motion:reduce){body::before{animation:none}}`;
}

// "clinic": calm, premium medical-aesthetics look. Serif headings with a gold italic accent, gold
// hairlines, pill buttons with ringed icons, photo cards with a soft dark fade and frosted tags.
// Uses --f1 (line gold) and --f2 (text gold) from feature_colors.
const CLINIC_CSS = `.wrap{gap:14px}
.hd{gap:12px;margin-bottom:14px}.hd .logo{max-width:250px;max-height:110px}
.hd .tag{font-family:var(--heading);font-style:normal;font-weight:500;font-size:32px;line-height:1.06;letter-spacing:-.005em;max-width:18ch;text-wrap:balance;color:var(--accent);opacity:1;text-transform:none}
.hd .tag em{font-style:italic;color:var(--f2)}
.hd .sub{display:flex;align-items:center;gap:10px;font-family:var(--display);font-weight:500;font-size:10.5px;letter-spacing:.18em;color:var(--f2)}
.hd .sub::before,.hd .sub::after{content:"";width:24px;height:1px;background:var(--f1)}
.sh{display:flex;align-items:center;justify-content:center;gap:14px;margin:18px 0 0;font-family:var(--heading);font-weight:500;font-size:29px;line-height:1;text-transform:none;letter-spacing:0;color:var(--accent)}
.sh::before,.sh::after{content:"";width:30px;height:1px;background:var(--f1)}
.btn{border-radius:999px;background:color-mix(in srgb,var(--bg) 72%,transparent);border:1px solid var(--f1);color:var(--accent);font-family:var(--display);font-weight:600;font-size:11.5px;letter-spacing:.14em;text-transform:uppercase;padding:11px 11px 11px 24px;transition:border-color .25s,background .25s}
.btn small{font-family:var(--heading);font-style:italic;font-weight:500;font-size:16.5px;letter-spacing:0;text-transform:none;color:var(--muted);margin-top:2px}
.btn .i{width:40px;height:40px;place-items:center;border-radius:50%;border:1px solid var(--f1);color:var(--f2);transition:background .25s,color .25s,border-color .25s}
.btn:hover{transform:none;border-color:var(--f2)}.btn:hover .i{background:var(--accent);border-color:var(--accent);color:var(--bg)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--bg);box-shadow:0 16px 30px -20px var(--accent)}.btn.primary small{color:var(--f1);opacity:1}
.btn.primary .i{border-color:color-mix(in srgb,var(--f1) 65%,transparent);color:var(--f1)}.btn.primary:hover .i{background:var(--f1);border-color:var(--f1);color:var(--accent)}
.card{box-shadow:0 20px 40px -28px var(--accent)}.card img{aspect-ratio:4/3}
.card::after{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit;pointer-events:none;background:linear-gradient(to top,rgba(16,28,23,.84) 0%,rgba(16,28,23,.38) 36%,transparent 62%)}
.card .tab{left:20px;right:122px;bottom:18px;background:none;clip-path:none;padding:0;max-width:none;color:var(--bg);font-family:var(--heading);font-weight:500;font-size:26px;line-height:1.02;text-transform:none;letter-spacing:0}
.card .tab small{font-family:var(--display);font-weight:400;font-size:12px;line-height:1.35;letter-spacing:.02em;opacity:.86;margin-top:6px}
.card .cta{right:16px;bottom:18px;background:var(--bg);color:var(--accent);border-radius:999px;font-family:var(--display);font-weight:600;font-size:10.5px;letter-spacing:.14em;padding:11px 15px;transition:background .25s,color .25s}
.card:hover .cta{background:var(--f1)}
.card .chip{top:16px;left:16px;background:rgba(16,28,23,.38);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);border:1px solid color-mix(in srgb,var(--f1) 75%,transparent);color:var(--bg);font-family:var(--display);font-weight:500;font-size:10.5px;letter-spacing:.15em;padding:8px 13px}
.loc{border:1px solid var(--f1);background:color-mix(in srgb,var(--bg) 80%,transparent)}
.loc .act{border-radius:999px;border-color:var(--f1);font-family:var(--display);font-weight:600;font-size:11px;letter-spacing:.14em}.loc .act svg{color:var(--f2)}
.loc .act.primary{background:var(--accent);border-color:var(--accent);color:var(--bg)}.loc .act.primary svg{color:var(--f1)}
.soc a{border-color:var(--f1);color:var(--f2);background:color-mix(in srgb,var(--bg) 70%,transparent)}.soc a:hover{background:var(--accent);border-color:var(--accent);color:var(--bg)}`;

// "festival": Exodus Las Vegas. Black page, very wide heavy uppercase type (Archivo at 125% width via
// fonts.display.width), hot pink buttons, a pink-to-teal panel for the signup, full-bleed photo cards with
// a script kicker (fonts.accent, e.g. Yellowtail) above a wide title. Uses --f1 (pink) and --f2 (teal).
const FESTIVAL_CSS = `.wrap{gap:12px}
.d,.btn,.sh,.card .tab,.card .cta,.join .go,.loc .act{font-stretch:var(--stretch,100%)}
.hd{align-items:center;text-align:center;gap:12px;margin:4px 0 8px}.hd .badge{width:112px;height:112px}.hd .logo{max-width:190px;max-height:none;height:auto}
.hd .tag{font-family:var(--display);font-stretch:var(--stretch,100%);font-weight:800;font-style:normal;font-size:clamp(26px,8vw,32px);line-height:.95;letter-spacing:-.01em;text-transform:uppercase;color:var(--text);opacity:1;max-width:none;text-wrap:balance}
.hd .sub{font-size:13px;font-weight:600;color:var(--text);opacity:.9;letter-spacing:0;text-transform:none}
.sh{margin:16px 0 4px;text-align:center;font-family:var(--display);font-weight:800;font-size:20px;line-height:1;text-transform:uppercase;letter-spacing:0}
.btn{border-radius:var(--btn);background:transparent;border:1.5px solid color-mix(in srgb,var(--text) 22%,transparent);padding:12px 20px 12px 24px;font-family:var(--display);font-weight:800;font-size:12px;letter-spacing:.04em;text-transform:uppercase}
.btn small{font-family:var(--body);font-stretch:100%;font-weight:500;font-size:12px;letter-spacing:0;text-transform:none;color:var(--muted)}
.btn:hover{border-color:var(--f1)}.btn .i{color:var(--f1)}
.btn.primary{background:var(--f1);border-color:var(--f1);color:#fff;box-shadow:0 14px 34px -14px var(--f1)}.btn.primary small{color:#fff;opacity:.85}.btn.primary .i{color:#fff}
.card{border-radius:var(--r);aspect-ratio:auto}.card img{aspect-ratio:16/10}
.card::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(to top,rgba(0,0,0,.88) 0%,rgba(0,0,0,.35) 45%,transparent 70%)}
.card .chip{top:auto;bottom:62px;left:18px;background:none;box-shadow:none;border:0;padding:0;transform:none;font-family:var(--accent-font,var(--body));font-weight:400;font-size:20px;letter-spacing:0;text-transform:none;color:var(--f3,#ff8cc6)}
.card .tab{left:18px;right:18px;bottom:16px;background:none;clip-path:none;padding:0;max-width:none;color:#fff;font-family:var(--display);font-weight:800;font-size:20px;line-height:.95;text-transform:uppercase;letter-spacing:0}
.card .tab small{font-family:var(--body);font-stretch:100%;font-weight:600;font-size:12px;line-height:1.35;letter-spacing:0;text-transform:none;opacity:.92;margin-top:8px}
.card .cta{right:14px;top:14px;bottom:auto;background:var(--f1);color:#fff;border-radius:var(--btn);font-family:var(--display);font-weight:800;font-size:12px;letter-spacing:.06em;padding:12px 16px;gap:8px}
.join{background:linear-gradient(135deg,var(--f1) 0%,color-mix(in srgb,var(--f1) 55%,var(--f2)) 55%,color-mix(in srgb,var(--f2) 78%,#000) 100%)!important;border:0!important;color:#fff;padding:20px}
.join h3{font-family:var(--display);font-weight:800;font-size:20px;line-height:.95;text-transform:uppercase}
.join p,.join .k,.join .skip{color:rgba(255,255,255,.88)}.join .fine{color:#fff;font-size:11px}.join p{font-size:13px}.join .steps i{background:rgba(255,255,255,.3)}.join .steps i.on{background:#fff}
.join input{background:rgba(0,0,0,.28);border-color:rgba(255,255,255,.35);color:#fff}.join input::placeholder{color:rgba(255,255,255,.65)}.join input:focus{border-color:#fff}
.join .go{background:#0b1b22;color:#fff;font-weight:800;letter-spacing:.06em}.join .age input{accent-color:#0b1b22}.join .err{color:#fff;font-weight:600}
.soc a{border-color:color-mix(in srgb,var(--text) 22%,transparent)}.soc a:hover{border-color:var(--f1);color:var(--f1)}
.foot{opacity:.55}`;

const BASE_CSS = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background-color:var(--bg);color:var(--text);font-family:var(--body);font-size:15px;line-height:1.5;padding:max(28px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(56px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
a{color:inherit;text-decoration:none}button,input{font:inherit;color:inherit}:focus-visible{outline:2px solid var(--accent);outline-offset:3px}[hidden]{display:none!important}
.wrap{max-width:var(--w);margin:0 auto;display:flex;flex-direction:column;gap:14px}
.gap{height:10px}
.d{font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track)}
.back{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--muted);align-self:flex-start;padding:6px 0}
.hd{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;margin-bottom:10px}
.hd .badge{width:136px;height:136px;border-radius:50%;background:var(--badge,var(--accent));display:flex;align-items:center;justify-content:center;flex:none;box-shadow:0 0 0 3px var(--bg),0 0 0 4px var(--line)}.hd .badge img{width:82%;height:auto;display:block}
.hd .av{width:104px;height:104px;border-radius:50%;object-fit:cover;background:var(--surface);box-shadow:0 0 0 3px var(--bg),0 0 0 4px var(--line)}
.hd .logo{max-width:220px;max-height:96px;width:auto;height:auto;object-fit:contain}
.hd .logo.dark{filter:brightness(0);opacity:.88}.hd .logo.light{filter:brightness(0) invert(1)}
.hd h1{margin:2px 0 0;font-size:26px;line-height:1.05;font-weight:700}
.hd .tag{margin:0;white-space:pre-line;color:var(--text);opacity:.9;font-size:15px;max-width:34ch}
.hd .sub{margin:0;color:var(--muted);font-size:12px;letter-spacing:.12em;text-transform:uppercase;font-weight:600}
.sh{margin:14px 0 0;font-size:19px;font-weight:700;line-height:1.1}
.btn{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:15px 20px;border-radius:var(--btn);background:var(--surface);border:1px solid var(--line);font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track);font-weight:600;font-size:14px;line-height:1.2;transition:transform .15s,border-color .15s;cursor:pointer;text-align:left}
.btn:hover{border-color:var(--accent);transform:translateY(-1px)}
.btn small{display:block;font-family:var(--body);text-transform:none;letter-spacing:0;font-weight:400;color:var(--muted);font-size:12.5px;margin-top:2px}
.btn .i{flex:none;display:grid;color:var(--accent)}.btn .i svg{width:16px;height:16px}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}.btn.primary small{color:var(--accent-text);opacity:.85}.btn.primary .i{color:var(--accent-text)}
.banner{display:block;border-radius:var(--r);overflow:hidden;background:var(--surface);transition:transform .2s}.banner:hover{transform:translateY(-2px)}.banner img{display:block;width:100%;height:auto}
.card{position:relative;display:block;border-radius:var(--r);overflow:hidden;background:var(--surface);isolation:isolate;transition:transform .2s}
.card:hover{transform:translateY(-2px)}.card img{display:block;width:100%;aspect-ratio:16/10;height:auto;object-fit:cover;object-position:center}
.card .noimg{aspect-ratio:4/3;display:grid;place-items:center;font-family:var(--display);font-size:46px;color:var(--muted);opacity:.4}
.card .chip{position:absolute;top:12px;left:12px;z-index:2;font-family:var(--display);font-size:12px;font-weight:600;line-height:1;text-transform:uppercase;padding:8px 13px;border-radius:999px;background:var(--accent);color:var(--accent-text)}
.card .tab{position:absolute;left:0;bottom:0;z-index:2;font-family:var(--display);font-size:14px;font-weight:700;line-height:1.1;text-transform:var(--case);letter-spacing:var(--track);color:#fff;background:rgba(0,0,0,.82);padding:11px 24px 11px 14px;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 100%,0 100%);max-width:70%}
.card .tab small{display:block;font-family:var(--body);text-transform:none;font-weight:500;font-size:11.5px;opacity:.85;letter-spacing:0}
.card .cta{position:absolute;right:12px;bottom:12px;z-index:2;display:inline-flex;align-items:center;gap:7px;font-family:var(--display);font-size:12px;font-weight:600;text-transform:var(--case);line-height:1;padding:10px 14px;border-radius:var(--btn);background:var(--accent);color:var(--accent-text)}
.card .cta svg{width:11px;height:11px}
.card.out img{filter:grayscale(1) brightness(.6)}.card.out .cta{background:var(--line);color:var(--muted)}
.pl{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:14px;padding:12px;border-radius:var(--r);background:var(--surface);border:1px solid var(--line);transition:border-color .15s}
.pl:hover{border-color:var(--accent)}.pl img{width:64px;height:64px;border-radius:calc(var(--r) - 4px);object-fit:cover}
.pl b{display:block;font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track);font-size:15px;line-height:1.15}.pl span{font-size:13px;color:var(--muted)}.pl .i{color:var(--accent)}.pl .i svg{width:16px;height:16px}
.pl.noimg{grid-template-columns:1fr auto;padding:16px 18px}
.txt{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:20px}.txt h2{margin:0 0 8px;font-size:20px;line-height:1.1}
.txt p{margin:0 0 10px}.txt p:last-child,.txt ul:last-child{margin-bottom:0}.txt ul{margin:0 0 10px;padding-left:20px}.txt li{margin:3px 0}
.soc{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:14px}
.soc a{display:grid;place-items:center;width:50px;height:50px;border-radius:50%;border:1px solid var(--line);transition:border-color .15s,color .15s}.soc a:hover{border-color:var(--accent);color:var(--accent)}.soc svg{width:22px;height:22px}
.loc{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
.loc .seg{display:flex;padding:5px;gap:5px;border-bottom:1px solid var(--line)}
.loc .seg button{flex:1;border:0;background:none;padding:10px 8px;border-radius:calc(var(--r) - 5px);font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track);font-weight:600;font-size:13px;color:var(--muted);cursor:pointer;line-height:1.15}
.loc .seg button small{display:block;font-family:var(--body);text-transform:none;letter-spacing:0;font-weight:400;font-size:11px}
.loc .seg button.on{background:var(--accent);color:var(--accent-text)}
.loc .map{display:block;width:calc(100% + 32px);height:210px;margin:-16px -16px 0;border:0;border-bottom:1px solid var(--line);background:var(--bg)}
.loc .note{margin:0;font-size:13.5px;color:var(--text);white-space:pre-line}
.loc .pan{padding:16px;display:flex;flex-direction:column;gap:12px}
.loc .meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:13px;color:var(--muted)}
.loc .open{display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--text)}
.loc .dot{width:8px;height:8px;border-radius:50%;background:var(--muted)}.loc .dot.on{background:#3ddc84;box-shadow:0 0 8px #3ddc84}
.loc .acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.loc .act{display:flex;align-items:center;gap:10px;padding:13px 14px;border-radius:var(--btn);border:1px solid var(--line);font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track);font-weight:600;font-size:13px;line-height:1.1;cursor:pointer;background:none;text-align:left}
.loc .act svg{width:17px;height:17px;flex:none}.loc .act:hover{border-color:var(--accent)}
.loc .act.primary{grid-column:1/-1;justify-content:center;background:var(--accent);border-color:var(--accent);color:var(--accent-text);padding:15px}
.weekbar{position:sticky;top:0;z-index:20;display:flex;gap:4px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px 12px;background:#111;color:#fff;font:600 12px/1 system-ui,sans-serif}.weekbar span{opacity:.6;margin-right:6px;text-transform:uppercase;letter-spacing:.1em;font-size:10px}.weekbar a{color:#fff;text-decoration:none;padding:7px 9px;border-radius:6px;border:1px solid #333}.weekbar a[aria-current]{background:#fff;color:#111;border-color:#fff}
.loc .rsv{grid-column:1/-1;display:flex;flex-direction:column;gap:8px}
.loc .rsel{display:grid;grid-template-columns:.8fr 1.2fr 1fr;gap:6px}
.loc .rsel label{display:flex;flex-direction:column;gap:3px;font-size:10.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.loc .rsel select,.loc .rsel .dbtn{appearance:none;-webkit-appearance:none;width:100%;background:var(--bg);border:1px solid var(--line);border-radius:var(--btn);padding:11px 10px;font-size:15px;font-family:var(--body);letter-spacing:0;text-transform:none;color:var(--text);background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);background-position:calc(100% - 14px) 50%,calc(100% - 9px) 50%;background-size:5px 5px;background-repeat:no-repeat}
.loc .rsel .dbtn{text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:normal}
.loc .rsel select:focus,.loc .rsel .dbtn:focus,.loc .rsel .dbtn[aria-expanded=true]{border-color:var(--accent);outline:none}
.loc .rcal{border:1px solid var(--line);border-radius:var(--r);background:var(--bg);padding:10px 8px}
.loc .rcal .ch{display:flex;align-items:center;justify-content:space-between;margin:0 2px 6px;font-weight:700;font-size:14px;color:var(--text)}
.loc .rcal .ch button{width:36px;height:36px;border:1px solid var(--line);border-radius:50%;background:none;color:var(--text);font-size:16px;line-height:1;cursor:pointer}
.loc .rcal .ch button:disabled{opacity:.3;cursor:default}
.loc .rcal .g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}
.loc .rcal .wd{font-size:10.5px;font-weight:700;letter-spacing:.1em;color:var(--muted);padding:4px 0}
.loc .rcal .g button{height:38px;border:0;border-radius:var(--btn);background:none;color:var(--text);font-family:var(--body);font-size:14px;cursor:pointer;padding:0}
.loc .rcal .g button:disabled{color:var(--muted);opacity:.35;cursor:default}
.loc .rcal .g button.now{box-shadow:inset 0 0 0 1px var(--line)}
.loc .rcal .g button:not(:disabled):hover{box-shadow:inset 0 0 0 1px var(--accent)}
.loc .rcal .g button.sel{background:var(--accent);color:var(--accent-text);box-shadow:none}.loc .rsv .act.disabled{opacity:.5;pointer-events:none}
.loc details{font-size:13px;color:var(--muted)}.loc summary{cursor:pointer;font-weight:600;color:var(--text)}
.loc table{width:100%;border-collapse:collapse;margin-top:8px}.loc td{padding:3px 0}.loc td+td{text-align:right}.loc tr.today td{color:var(--text);font-weight:600}
.join{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);padding:22px 20px;display:flex;flex-direction:column;gap:12px}
.join .top{display:flex;justify-content:space-between;align-items:center;gap:10px}
.join .k{font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.join .steps{display:flex;gap:5px}.join .steps i{width:22px;height:4px;border-radius:2px;background:var(--line)}.join .steps i.on{background:var(--accent)}
.join h3{margin:0;font-size:24px;line-height:1.05}.join p{margin:0;color:var(--muted);font-size:14px}
.join form{display:flex;flex-direction:column;gap:10px}
.join input{width:100%;background:var(--bg);border:1px solid var(--line);border-radius:var(--btn);padding:14px 18px;font-size:16px}
.join input:focus{border-color:var(--accent);outline:none}
.join .acts{display:flex;gap:8px;align-items:center}
.join .go{flex:1;border:0;border-radius:var(--btn);padding:14px 20px;background:var(--accent);color:var(--accent-text);font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track);font-weight:700;font-size:14px;cursor:pointer}
.join .go[disabled]{opacity:.6}.join .skip{background:none;border:0;color:var(--muted);padding:12px 8px;cursor:pointer;font-weight:600}
.join .fine{font-size:11.5px;color:var(--muted);line-height:1.45}.join .age{display:flex;gap:10px;align-items:center;font-size:13.5px;font-weight:600;cursor:pointer}.join .age input{width:20px;height:20px;padding:0;flex:none;accent-color:var(--accent)}.join .err{color:#ff7a7a;font-size:13px}
.hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
.sheet-bg{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:50;opacity:0;transition:opacity .2s}.sheet-bg.on{opacity:1}
.sheet{position:fixed;left:0;right:0;bottom:0;z-index:51;max-width:640px;margin:0 auto;height:min(88vh,820px);background:var(--bg);border-radius:18px 18px 0 0;display:flex;flex-direction:column;transform:translateY(100%);transition:transform .28s ease;box-shadow:0 -20px 60px rgba(0,0,0,.4)}
.sheet.on{transform:none}.sheet .bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}
.sheet .bar b{font-family:var(--display);text-transform:var(--case);letter-spacing:var(--track);font-size:14px}.sheet .bar a{font-size:12.5px;color:var(--muted);text-decoration:underline}
.sheet .x{border:0;background:var(--surface);width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:18px;line-height:1}
.sheet iframe{flex:1;width:100%;border:0;background:#fff}
.foot{margin-top:18px;text-align:center;font-size:11px;color:var(--muted);opacity:.7}
/* Featured card: a dessert-style wobble every few seconds and a burst of sprinkles from behind the card. */
.card.feat{overflow:visible;z-index:1;margin:10px 0 6px;animation:jig 4.8s cubic-bezier(.3,.7,.4,1) 1.2s infinite;transform-origin:50% 100%}
.card.feat img{border-radius:var(--r)}.card.feat .tab{border-bottom-left-radius:var(--r)}
.card.feat .sprk{position:absolute;inset:0;z-index:-1;pointer-events:none}
.card.feat .sprk i{position:absolute;width:16px;height:6px;border-radius:3px;opacity:0;animation:sprk 4.8s cubic-bezier(.15,.75,.35,1) 1.2s infinite}
.card.feat .sprk i:nth-child(6n+1){background:var(--f1)}.card.feat .sprk i:nth-child(6n+2){background:var(--f2)}.card.feat .sprk i:nth-child(6n+3){background:var(--f3)}
.card.feat .sprk i:nth-child(6n+4){background:var(--f4)}.card.feat .sprk i:nth-child(6n+5){background:var(--f5)}.card.feat .sprk i:nth-child(6n){background:var(--f6)}
@keyframes jig{0%,56%,86%,100%{transform:none}60%{transform:scale(1.035,.965)}66%{transform:scale(.975,1.03)}72%{transform:scale(1.015,.985)}78%{transform:scale(.995,1.008)}}
@keyframes sprk{0%,57%{opacity:0;transform:translate(0,0) rotate(0) scale(.3)}61%{opacity:1}82%{opacity:1;transform:translate(var(--x),var(--y)) rotate(var(--r)) scale(1)}94%,100%{opacity:0;transform:translate(calc(var(--x) * 1.08),calc(var(--y) * 1.08 + 14px)) rotate(var(--r)) scale(.9)}}
/* Featured card, "glow": a warm pulse around the card, like it just came out of the fryer. */
.card.feat.fx-glow{animation:heat 3.2s ease-in-out infinite}
@keyframes heat{0%,100%{box-shadow:5px 6px 0 var(--ink),0 0 0 0 color-mix(in srgb,var(--accent) 0%,transparent)}50%{box-shadow:5px 6px 0 var(--ink),0 0 34px 6px color-mix(in srgb,var(--accent) 55%,transparent)}}
/* Featured card, "glint": every few seconds a soft band of light passes over the photo, like light
   catching polished metal, and the photo sits in a thin mat line in the first feature color. */
.card.feat.fx-glint{animation:none;margin:8px 0 4px}
.card .mat{position:absolute;inset:-7px;z-index:0;border-radius:calc(var(--r) + min(var(--r),7px));padding:1.5px;pointer-events:none;
  background:conic-gradient(from var(--ga),color-mix(in srgb,var(--f1) 45%,var(--bg)) 0deg 250deg,var(--f1) 300deg,color-mix(in srgb,var(--f1) 70%,#000) 318deg,var(--f1) 336deg,color-mix(in srgb,var(--f1) 45%,var(--bg)) 360deg);
  -webkit-mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);
  animation:mat-run 7s linear infinite}
@property --ga{syntax:"<angle>";inherits:false;initial-value:0deg}
@keyframes mat-run{to{--ga:360deg}}
.card .glint{position:absolute;inset:0;z-index:1;overflow:hidden;border-radius:var(--r);pointer-events:none}
.card .glint::after{content:"";position:absolute;top:-10%;bottom:-10%;left:0;width:60%;background:linear-gradient(105deg,transparent 0%,rgba(255,255,255,.1) 30%,rgba(255,255,255,.7) 50%,rgba(255,255,255,.1) 70%,transparent 100%);mix-blend-mode:screen;transform:translateX(-120%) skewX(-8deg);animation:glint 6s cubic-bezier(.45,.05,.3,1) 1.4s infinite}
@keyframes glint{0%{transform:translateX(-120%) skewX(-8deg)}28%,100%{transform:translateX(220%) skewX(-8deg)}}
@media (prefers-reduced-motion:reduce){.card.feat{animation:none}.card.feat .sprk,.card .glint{display:none}.card .mat{animation:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

/* ---------- links ---------- */
// Outbound links get UTM tags (per-client settings) and any per-domain params (e.g. a ticketing referrer id).
function linkFor(url, ctx, label) {
  let u = String(url || "").trim();
  if (!u) return "#";
  if (/^(mailto|tel|sms):/i.test(u)) return u;
  if (u.startsWith("/")) return ctx.base + (u === "/" ? "" : u);
  try {
    const x = new URL(u), s = ctx.settings;
    for (const rule of Array.isArray(s.link_params) ? s.link_params : []) {
      if (rule && rule.match && x.hostname.includes(String(rule.match))) for (const [k, v] of Object.entries(rule.params || {})) if (!x.searchParams.has(k)) x.searchParams.set(k, String(v));
    }
    const utm = s.utm || {};
    if (utm.enabled !== false && !x.searchParams.has("utm_source") && !(ctx.domains || []).includes(x.hostname)) {
      x.searchParams.set("utm_source", utm.source || "instagram");
      x.searchParams.set("utm_medium", utm.medium || "social");
      x.searchParams.set("utm_campaign", utm.campaign || "link_in_bio");
      if (label) x.searchParams.set("utm_content", slugify(label));
    }
    return x.toString();
  } catch { return "#"; }
}

/* ---------- day-based specials ---------- */
// Cards can be limited to some weekdays (days), pushed to the top on others (feature_days),
// and tied to locations (locs). Runs of cards are re-ranked for "today" in the client's time zone;
// client.js repeats this when the visitor switches location.
const dayList = v => (Array.isArray(v) ? v : []).map(Number).filter(n => n >= 0 && n <= 6);
const locList = v => (Array.isArray(v) ? v : []).map(String).filter(Boolean);
function todayIn(tz) {
  try { return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date())); }
  catch { return new Date().getDay(); }
}
function cardRank(b, day) {
  const d = b.data || {}, feat = dayList(d.feature_days);
  return feat.includes(day) ? 2 : 0;
}
function orderCards(blocks, day) {
  const out = blocks.slice();
  for (let i = 0; i < out.length;) {
    if (out[i].type !== "card") { i++; continue; }
    let j = i; while (j < out.length && out[j].type === "card") j++;
    const run = out.slice(i, j).map((b, k) => ({ b, k, r: cardRank(b, day) })).sort((x, y) => y.r - x.r || x.k - y.k).map(x => x.b);
    out.splice(i, j - i, ...run); i = j;
  }
  return out;
}

/* Client review link (?week=1): a bar to flip the page through each weekday. Preview only, never indexed. */
function weekBar(day, path) {
  const N = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return `<nav class="weekbar" aria-label="Preview day"><span>Preview</span>${N.map((n, i) => `<a href="${esc(path)}?week=1&day=${i}"${i === day ? ' aria-current="true"' : ""}>${n}</a>`).join("")}</nav>`;
}

/* ---------- small helpers ---------- */
const arrow = ICONS.arrow.s;
const sched = b => (b.start_at ? ` data-s="${esc(b.start_at)}"` : "") + (b.end_at ? ` data-e="${esc(b.end_at)}"` : "");
const isShown = (b, now) => (!b.start_at || Date.parse(b.start_at) <= now) && (!b.end_at || Date.parse(b.end_at) > now);
const ext = u => /^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : "";
function mdLite(src) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="text-decoration:underline">$1</a>');
  const out = []; let list = null;
  for (const line of String(src || "").split(/\r?\n/)) {
    const m = line.match(/^\s*[-•]\s+(.*)$/);
    if (m) { (list = list || []).push(`<li>${inline(m[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join("")}</ul>`); list = null; }
    if (line.trim()) out.push(`<p>${inline(line.trim())}</p>`);
  }
  if (list) out.push(`<ul>${list.join("")}</ul>`);
  return out.join("");
}

const ACTION_ICONS = { reserve: "calendar", book: "calendar", order: "bag", delivery: "truck", menu: "menu", directions: "maps", call: "phone", gift: "gift", web: "web", reviews: "star" };
const ACTION_EVENTS = { reserve: "Schedule", book: "Schedule", order: "InitiateCheckout", delivery: "InitiateCheckout", call: "Contact", directions: "FindLocation" };

// Featured-card sprinkles: [left %, top %, fly x px, fly y px, end rotation deg]. Each starts on the
// card's edge, hidden behind it, and flies outward.
const SPRINKLES = [[4, 20, -34, -22, -40], [0, 55, -40, 6, 70], [6, 92, -30, 28, -110], [22, 0, -14, -34, 25], [40, 2, -4, -40, -60],
  [62, 0, 8, -38, 95], [80, 4, 22, -32, -25], [97, 22, 36, -20, 50], [100, 60, 40, 8, -80], [94, 94, 30, 28, 120], [30, 100, -10, 36, -140], [70, 100, 14, 34, 40]]
  .map(([l, t, x, y, r], i) => `<i style="left:${l}%;top:${t}%;--x:${x}px;--y:${y}px;--r:${r}deg;animation-delay:${(1.2 + (i % 4) * 0.035).toFixed(3)}s"></i>`).join("");

/* ---------- blocks ---------- */
function block(b, ctx) {
  const d = b.data || {}, id = esc(b.id), attrs = ` data-b="${id}"${sched(b)}${isShown(b, ctx.now) ? "" : " hidden"}`;
  switch (b.type) {
    case "header": {
      const badgeColor = /^#[0-9a-f]{3,8}$/i.test(String(d.badge_color || "")) ? d.badge_color : "";
      const img = d.image_path && d.image_style === "badge" ? `<span class="badge"${badgeColor ? ` style="--badge:${badgeColor}"` : ""}><img src="${esc(IMG(d.image_path))}" alt="${esc(d.title || ctx.client.name)}"></span>` : d.image_path ? (d.image_style === "logo" ? `<img class="logo ${d.tint === "dark" ? "dark" : d.tint === "light" ? "light" : ""}" src="${esc(IMG(d.image_path))}" alt="${esc(d.title || ctx.client.name)}">` : `<img class="av" src="${esc(IMG(d.image_path))}" alt="${esc(d.title || ctx.client.name)}">`) : "";
      return `<header class="hd"${attrs}>${img}${d.title ? `<h1 class="d">${esc(d.title)}</h1>` : ""}${d.tagline ? `<p class="tag">${esc(d.tagline).replace(/\*([^*\n]+)\*/g, "<em>$1</em>")}</p>` : ""}${d.sub ? `<p class="sub">${esc(d.sub)}</p>` : ""}</header>`;
    }
    case "heading":
      return `<h2 class="sh d"${attrs}>${esc(d.text)}</h2>`;
    case "button": {
      const href = linkFor(d.url, ctx, d.label), ev = d.event || (d.kind && ACTION_EVENTS[d.kind]) || "";
      if (d.style === "banner" && d.image_path) return `<a class="banner"${attrs} href="${esc(href)}"${ext(href)} data-ev="${esc(ev)}"><img src="${esc(IMG(d.image_path))}" alt="${esc(d.label)}" loading="lazy"></a>`;
      // App buttons: url is the App Store link, android_url the Play Store one; client.js swaps on Android.
      const andr = d.android_url ? ` data-android="${esc(linkFor(d.android_url, ctx, d.label))}"` : "";
      return `<a class="btn surf ${d.style === "primary" ? "primary" : ""}"${attrs} href="${esc(href)}"${ext(href)}${andr} data-ev="${esc(ev)}"><span>${esc(d.label)}${d.note ? `<small>${esc(d.note)}</small>` : ""}</span><span class="i">${(ICONS[d.icon] || ICONS.arrow).s}</span></a>`;
    }
    case "card": {
      const href = linkFor(d.url, ctx, d.title || d.date_tab), focus = { top: "50% 15%", bottom: "50% 85%", "high-top": "50% 0%", "low-bottom": "50% 100%" }[d.focus], img = d.image_path ? `<img src="${esc(IMG(d.image_path))}" alt="${esc(d.title || d.date_tab || "")}" loading="lazy"${focus ? ` style="object-position:${focus}"` : ""}>` : `<div class="noimg">${esc((d.title || d.date_tab || "").slice(0, 3))}</div>`;
      const chip = d.chip ? `<span class="chip"${okColor(d.chip_color) ? ` style="background:${okColor(d.chip_color)}"` : ""}>${esc(d.chip)}</span>` : "";
      const tab = d.date_tab ? `<span class="tab">${esc(d.date_tab)}${d.sub ? `<small>${esc(d.sub)}</small>` : ""}</span>` : "";
      const cta = d.soldout ? `<span class="cta">Sold out</span>` : d.cta ? `<span class="cta">${esc(d.cta)}${arrow}</span>` : "";
      const days = dayList(d.days), feat = dayList(d.feature_days), locs = locList(d.locs);
      const dayAttrs = (days.length ? ` data-days="${days.join(",")}"` : "") + (feat.length ? ` data-feat="${feat.join(",")}"` : "") + (locs.length ? ` data-at="${esc(locs.join(","))}"` : "");
      const offToday = days.length && !days.includes(ctx.day) && !/ hidden$/.test(attrs) ? " hidden" : "";
      const fx = !d.featured ? "" : ctx.fx === "sprinkles" ? `<span class="sprk" aria-hidden="true">${SPRINKLES}</span>` : ctx.fx === "glint" && d.image_path ? `<span class="glint" aria-hidden="true"></span><span class="mat" aria-hidden="true"></span>` : "";
      return `<a class="card ${d.soldout ? "out" : ""}${d.featured ? (ctx.fx === "glow" || ctx.fx === "glint" ? ` feat fx-${ctx.fx}` : " feat") : ""}"${attrs}${dayAttrs}${offToday} href="${esc(href)}"${ext(href)} data-ev="${esc(d.event || "")}">${fx}${img}${chip}${tab}${cta}</a>`;
    }
    case "page_link": {
      const href = `${ctx.base}/${encodeURIComponent(d.page_slug || "")}`;
      return `<a class="pl surf ${d.image_path ? "" : "noimg"}"${attrs} href="${esc(href)}">${d.image_path ? `<img src="${esc(IMG(d.image_path))}" alt="" loading="lazy">` : ""}<div><b>${esc(d.title)}</b>${d.sub ? `<span>${esc(d.sub)}</span>` : ""}</div><span class="i">${arrow}</span></a>`;
    }
    case "text":
      return `<section class="txt surf"${attrs}>${d.heading ? `<h2 class="d">${esc(d.heading)}</h2>` : ""}${mdLite(d.body)}</section>`;
    case "socials": {
      const items = (d.items || []).filter(x => x && x.url);
      return `<nav class="soc"${attrs}>${items.map(x => { const ic = ICONS[x.icon] || ICONS[guessIcon(x)]; const href = /^(mailto|tel):/i.test(x.url) ? x.url : linkFor(x.url, { ...ctx, settings: { ...ctx.settings, utm: { enabled: false } } }); return `<a href="${esc(href)}"${ext(href)} aria-label="${esc(ic.n)}" title="${esc(ic.n)}">${ic.s}</a>`; }).join("")}</nav>`;
    }
    case "booking": {
      const href = linkFor(d.url, ctx, d.label);
      const sheet = d.mode !== "link" && /^https:/i.test(href);
      return `<a class="btn surf ${d.style === "outline" ? "" : "primary"}"${attrs} href="${esc(href)}"${sheet ? ` data-sheet="${esc(d.sheet_title || d.label)}"` : ext(href)} data-ev="${esc(d.event || "Schedule")}"><span>${esc(d.label || "Book")}${d.note ? `<small>${esc(d.note)}</small>` : ""}</span><span class="i">${ICONS.calendar.s}</span></a>`;
    }
    case "signup":
    {
      const ml = (ctx.settings.signup_via || "") === "mailerlite";
      const mlAttrs = ml ? ` data-via="ml" data-consent="${esc(d.consent || ctx.settings.consent_text || `I agree to get emails from ${ctx.client.name}. Unsubscribe anytime.`)}"${d.age_gate ? ` data-age="${esc(d.age_label || "I am 21 or older")}"` : ""}` : "";
      return `<div class="join surf"${attrs} data-signup="${id}"${mlAttrs} data-title="${esc(d.title || "Stay in the loop")}" data-body="${esc(d.body || "")}" data-done-title="${esc(d.done_title || "You're in.")}" data-done="${esc(d.done_text || (ml ? "Check your inbox to confirm." : "Thanks. Watch your texts."))}"></div>`;
    }
    case "locations": {
      const items = (d.items || []).filter(x => x && x.name);
      if (!items.length) return "";
      const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const seg = items.length > 1 ? `<div class="seg" role="tablist">${items.map((l, i) => `<button type="button" role="tab" data-loc="${esc(l.key || i)}" class="${i ? "" : "on"}">${esc(l.name)}${l.area ? `<small>${esc(l.area)}</small>` : ""}</button>`).join("")}</div>` : "";
      const pans = items.map((l, i) => {
        const acts = (l.actions || []).filter(a => a && (a.url || a.kind === "directions" || a.kind === "call")).map((a, j) => {
          let u = a.url;
          if (!u && a.kind === "directions" && l.address) u = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(l.address);
          if (!u && a.kind === "call" && l.phone) u = "tel:" + String(l.phone).replace(/[^\d+]/g, "");
          if (!u) return "";
          const href = linkFor(u, ctx, `${l.name} ${a.label || a.kind}`), ic = ICONS[ACTION_ICONS[a.kind] || "arrow"];
          const sheet = a.sheet && /^https:/i.test(href);
          // Reservation picker: party, day and time chosen here, then the booking site opens with them filled in.
          if (a.picker && /^https:/i.test(href)) return `<form class="rsv ${j === 0 ? "first" : ""}" data-rsv="${esc(href)}" data-label="${esc(a.label || "Reserve")}">
            <div class="rsel"><label><span>Guests</span><select name="p" aria-label="Guests"></select></label><label><span>Day</span><button type="button" class="dbtn" aria-label="Day" aria-expanded="false"></button></label><label><span>Time</span><select name="t" aria-label="Time"></select></label></div>
            <div class="rcal" role="dialog" aria-label="Choose a day" hidden></div>
            <a class="act primary" href="${esc(href)}"${ext(href)} data-ev="Schedule">${ic.s}<span>${esc(a.label || "Reserve")}</span></a></form>`;
          return `<a class="act ${j === 0 ? "primary" : ""}" href="${esc(href)}"${sheet ? ` data-sheet="${esc(a.label)}"` : ext(href)} data-ev="${esc(ACTION_EVENTS[a.kind] || "")}">${ic.s}<span>${esc(a.label || a.kind)}</span></a>`;
        }).join("");
        const hours = Array.isArray(l.hours) ? l.hours : [], hasHours = hours.some(Boolean);
        const map = l.map && l.address ? `<iframe class="map" src="https://www.google.com/maps?q=${encodeURIComponent(l.map_query || l.address)}&output=embed" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Map: ${esc(l.address)}"></iframe>` : "";
        const rows = days.map((n, k) => `<tr data-day="${k}"><td>${n}</td><td>${esc(hours[k] || "Closed")}</td></tr>`).join("");
        return `<div class="pan" data-pan="${esc(l.key || i)}" data-hours="${esc(JSON.stringify(hours))}" data-tag="${esc(l.tag || "")}" ${i ? "hidden" : ""}>${map}
          <div class="meta">${hasHours ? `<span class="open"><i class="dot"></i><span class="ot">Hours</span></span>` : ""}${l.address ? `<span>${esc(l.address)}</span>` : ""}</div>
          ${l.note ? `<p class="note">${esc(l.note)}</p>` : ""}
          <div class="acts">${acts}</div>
          ${hasHours ? `<details><summary>All hours</summary><table>${rows}</table></details>` : ""}</div>`;
      }).join("");
      return `<section class="loc surf"${attrs} data-locs>${seg}${pans}</section>`;
    }
    default: return "";
  }
}

function pixel(id) {
  if (!/^\d{6,20}$/.test(String(id || ""))) return "";
  return `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');</script><noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"/></noscript>`;
}

function renderPage(data, opts) {
  const { client, page } = data, s = client.settings || {}, th = themeOf(client.theme), f = fontHead(th);
  const ctx = { client, settings: s, fx: th.feature_fx, base: opts.base, now: Date.now(), domains: s.domains_for_utm || [], day: Number.isInteger(opts.day) ? opts.day : todayIn(s.tz || "America/Toronto") };
  const blocks = orderCards(data.blocks || [], ctx.day).map(b => block(b, ctx)).join("\n");
  const isHome = !page.slug;
  const parent = !isHome ? (page.parent_slug ? `${ctx.base}/${page.parent_slug}` : (ctx.base || "/")) : "";
  const title = isHome ? (s.seo_title || client.name) : `${page.title || page.slug} · ${client.name}`;
  const desc = (isHome ? s.seo_description : page.description) || s.seo_description || "";
  const og = s.og_image_path ? IMG(s.og_image_path) : "";
  const cfg = { c: client.id, p: page.slug, ...(Number.isInteger(opts.day) ? { day: opts.day } : {}), tz: s.tz || "America/Toronto", consent: s.consent_text || `By continuing you agree to get texts and emails from ${client.name}. Msg & data rates may apply. Reply STOP to opt out anytime.` };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>${desc ? `<meta name="description" content="${esc(desc)}">` : ""}<meta property="og:title" content="${esc(title)}">${desc ? `<meta property="og:description" content="${esc(desc)}">` : ""}${og ? `<meta property="og:image" content="${esc(og)}">` : ""}
<meta name="theme-color" content="${th.colors.bg}">${s.favicon_path ? `<link rel="icon" href="${esc(IMG(s.favicon_path))}">` : ""}${client.is_live === false || opts.preview ? '<meta name="robots" content="noindex">' : ""}
${f.links}<style>${f.faces}${BASE_CSS}${themeCSS(th)}</style>${pixel(s.pixel_id)}</head>
<body>${opts.week ? weekBar(ctx.day, opts.path || ctx.base || "/") : ""}<main class="wrap">${parent ? `<a class="back" href="${esc(parent)}">← Back</a>` : ""}
${blocks}
${s.hide_footer ? "" : `<p class="foot">Made by <a href="https://fourdots.io?utm_source=links&utm_medium=referral&utm_content=${esc(client.slug)}" target="_blank" rel="noopener">Fourdots</a></p>`}
</main>
<script>window.LINKS=${JSON.stringify(cfg).replace(/</g, "\\u003c")}</script><script src="/client.js" defer></script><script src="https://hub.fourdots.io/proof-embed.js" async></script></body></html>`;
}

function notFound(msg) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><meta name="robots" content="noindex"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#fff;font:15px system-ui,sans-serif}p{color:#9a9aa3}</style></head><body><div style="text-align:center"><h1 style="margin:0 0 6px">Page not found</h1><p>${esc(msg || "Check the link and try again.")}</p></div><script src="https://hub.fourdots.io/proof-embed.js" async></script></body></html>`;
}

module.exports = { renderPage, notFound, themeOf, DEFAULT_THEME, linkFor, esc };
