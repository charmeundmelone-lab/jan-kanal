// Baut den Jan-Kanal: holt die Quell-Feeds, gibt pro Tag die nächsten Folgen frei
// und schreibt docs/feed.xml. Der Stand (was schon freigegeben ist) liegt in state.json.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";

const config = JSON.parse(readFileSync("config.json", "utf8"));
const STATE_FILE = "state.json";
const state = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, "utf8"))
  : { released: [] };
const now = new Date(process.env.JK_NOW || Date.now());

// ---------- kleine Helfer ----------
const decode = (s) =>
  s
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]).trim() : "";
};
const attr = (xml, name, a) => {
  const m = xml.match(new RegExp(`<${name}\\s[^>]*?${a}="([^"]*)"`));
  return m ? decode(m[1]) : "";
};
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (html, max = 600) => {
  const t = decode(html.replace(/<[^>]+>/g, " ")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max).replace(/\s\S*$/, "") + " …" : t;
};
// Typografische Apostrophe vereinheitlichen, damit Filter wie "Teacher's" greifen
const norm = (s) => s.replace(/[‘’]/g, "'");
const berlinDay = (d) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: config.timeZone }).format(d);
const berlinHour = (d) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: config.timeZone, hour: "2-digit", hourCycle: "h23" }).format(d));

// ---------- Quellen holen ----------
async function loadSource(id) {
  const src = config.sources[id];
  const res = await fetch(src.url, { headers: { "User-Agent": "jan-kanal/1.0 (+podcast feed builder)" } });
  if (!res.ok) throw new Error(`${src.name}: HTTP ${res.status}`);
  const xml = await res.text();
  const channelPart = xml.split("<item")[0];
  const cover = attr(channelPart, "itunes:image", "href") || tag(tag(channelPart, "image"), "url");
  const items = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([it]) => ({
    title: norm(tag(it, "title")),
    guid: tag(it, "guid") || attr(it, "enclosure", "url"),
    date: new Date(tag(it, "pubDate")),
    url: attr(it, "enclosure", "url"),
    length: attr(it, "enclosure", "length") || "0",
    type: attr(it, "enclosure", "type") || "audio/mpeg",
    duration: tag(it, "itunes:duration"),
    season: tag(it, "itunes:season"),
    episodeType: tag(it, "itunes:episodeType"),
    image: attr(it, "itunes:image", "href") || cover,
    description: plain(tag(it, "description") || tag(it, "itunes:summary")),
  })).filter((i) => i.url);
  return { ...src, id, cover, items };
}

const ids = new Set([...config.playlist, ...config.live].map((b) => b.source));
const sources = {};
for (const id of ids) {
  try {
    sources[id] = await loadSource(id);
    console.log(`geladen: ${sources[id].name} (${sources[id].items.length} Folgen)`);
  } catch (e) {
    console.warn(`FEHLER beim Laden: ${e.message}`);
  }
}

function pick(block) {
  const src = sources[block.source];
  if (!src) return null; // Quelle gerade nicht erreichbar
  const inc = block.include ? new RegExp(block.include, "i") : null;
  const exc = block.exclude ? new RegExp(block.exclude, "i") : null;
  const strip = block.strip ? new RegExp(block.strip, "i") : null;
  return src.items
    .filter((i) => (block.season ? i.season === block.season : true))
    .filter((i) => (inc ? inc.test(i.title) : true))
    .filter((i) => !(exc && (exc.test(i.title) || exc.test(i.episodeType))))
    .filter((i) => !/trailer/i.test(i.episodeType) && !/^trailer\b|\btrailer\s*\|/i.test(i.title))
    .sort((a, b) => a.date - b.date)
    .map((i, n) => {
      let clean = i.title;
      if (strip) clean = clean.replace(strip, "");
      clean = clean.replace(/^S\d+,\s*Ep\.\s*\d+\s*\|\s*/i, "").trim();
      return { ...i, key: `${block.source}:${i.guid}`, nr: n + 1, label: block.label, clean };
    });
}

// ---------- Freigeben ----------
const released = new Map(state.released.map((r) => [r.key, r]));
const catalog = new Map(); // key -> Folge (für das Schreiben des Feeds)
let allLoaded = true;

// Hörreihenfolge
const queue = [];
for (const block of config.playlist) {
  const list = pick(block);
  if (!list) { allLoaded = false; continue; }
  list.forEach((i) => { catalog.set(i.key, i); queue.push(i); });
}

const today = berlinDay(now);
let todayCount = state.released.filter((r) => r.kind === "drip" && berlinDay(new Date(r.at)) === today).length;
// Ganz am Anfang sofort freigeben, danach jeden Tag ab releaseFromHour
const firstRun = state.released.filter((r) => r.kind === "drip").length === 0;
if (allLoaded && (firstRun || berlinHour(now) >= config.releaseFromHour)) {
  for (const i of queue) {
    if (todayCount >= config.perDay) break;
    if (released.has(i.key)) continue;
    // eine Minute Abstand, damit die Reihenfolge im Player stimmt
    const at = new Date(now.getTime() + todayCount * 60000).toISOString();
    const r = { key: i.key, kind: "drip", at, title: `${i.label} · Folge ${i.nr} · ${i.clean}` };
    released.set(i.key, r);
    state.released.push(r);
    todayCount++;
    console.log(`freigegeben: ${r.title}`);
  }
} else if (!allLoaded) {
  console.warn("Nicht alle Quellen erreichbar, heute keine neuen Serienfolgen freigegeben.");
}

// Live-Quellen: neue Folgen sofort, mit echtem Datum
for (const block of config.live) {
  const src = sources[block.source];
  if (!src) continue;
  const since = new Date(block.since);
  const exc = block.exclude ? new RegExp(block.exclude, "i") : null;
  for (const i of src.items) {
    if (i.date < since || (exc && exc.test(i.title)) || /trailer/i.test(i.episodeType)) continue;
    const key = `${block.source}:${i.guid}`;
    catalog.set(key, { ...i, key, label: block.label, clean: i.title });
    if (!released.has(key)) {
      const r = { key, kind: "live", at: i.date.toISOString(), title: `${block.label} · ${i.title}` };
      released.set(key, r);
      state.released.push(r);
      console.log(`neu (live): ${r.title}`);
    }
  }
}

// ---------- Feed schreiben ----------
const items = state.released
  .filter((r) => catalog.has(r.key)) // Folge ist im Quell-Feed noch vorhanden
  .sort((a, b) => new Date(b.at) - new Date(a.at))
  .map((r) => {
    const i = catalog.get(r.key);
    return `    <item>
      <title>${esc(r.title)}</title>
      <guid isPermaLink="false">${esc(r.key)}</guid>
      <pubDate>${new Date(r.at).toUTCString()}</pubDate>
      <enclosure url="${esc(i.url)}" length="${esc(i.length)}" type="${esc(i.type)}"/>
      ${i.duration ? `<itunes:duration>${esc(i.duration)}</itunes:duration>` : ""}
      <itunes:image href="${esc(i.image)}"/>
      <itunes:episodeType>full</itunes:episodeType>
      <description>${esc(`${i.label}. ${i.description}`)}</description>
    </item>`;
  });

const site = config.siteUrl;
const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(config.title)}</title>
    <link>${esc(site)}</link>
    <atom:link href="${esc(site)}feed.xml" rel="self" type="application/rss+xml"/>
    <language>de</language>
    <description>${esc(config.description)}</description>
    <itunes:author>Jan-Kanal</itunes:author>
    <itunes:image href="${esc(site)}cover.png"/>
    <image><url>${esc(site)}cover.png</url><title>${esc(config.title)}</title><link>${esc(site)}</link></image>
    <itunes:explicit>false</itunes:explicit>
    <itunes:block>yes</itunes:block>
    <lastBuildDate>${now.toUTCString()}</lastBuildDate>
${items.join("\n")}
  </channel>
</rss>
`;

mkdirSync("docs", { recursive: true });
writeFileSync("docs/feed.xml", feed);
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n");
const left = queue.filter((i) => !released.has(i.key)).length;
console.log(`Feed: ${items.length} Folgen drin, ${left} warten noch in der Reihe.`);
