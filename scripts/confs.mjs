#!/usr/bin/env node
/**
 * Helper for the galleries under v/confs/<ORG>/<YEAR>/<month>/ and
 * v/sessions/<YEAR>/<month>/. /v/ is the entry point for every recorded video.
 *
 * Usage:
 *   node scripts/confs.mjs list
 *   node scripts/confs.mjs landing-pages [--dry-run] [--conf KERI/2026/apr]...
 *   node scripts/confs.mjs sync-subtitles [--dry-run] [--conf KERI/2026/apr]...
 *   node scripts/confs.mjs audio [--dry-run] [--conf KERI/2026/apr]...
 *   node scripts/confs.mjs verify [--remote https://keri.foundation] [--conf KERI/2026/apr]...
 *   node scripts/confs.mjs unused [--conf KERI/2026/apr]...
 *   node scripts/confs.mjs verify-videos [--conf KERI/2026/apr]...
 *   node scripts/confs.mjs sitemap [--dry-run]
 *   node scripts/confs.mjs check-redirects [--remote https://keri.foundation] [--conf KERI/2026/apr]...
 *
 * Gallery ids: conferences are ORG/YEAR/month, sessions are sessions/YEAR/month.
 * --conf also accepts v/confs/..., v/sessions/..., and the old confs/... and vids/... forms.
 *
 * list            Print every gallery id that has an index.json.
 * landing-pages   Inline index.css / index.js (and overview.css / overview.js) into
 *                 the shared HTML shells, copy the gallery shell into every gallery,
 *                 and stamp title / description / canonical URL into the social
 *                 meta tags from that gallery's index.json. Site name, icons, share image, wave, and
 *                 colors come from template-presentations-landingpage/brand.json
 *                 (a gallery index.json "brand" object overrides that gallery).
 *                 Speaker headshots come from speaker-photos.json (a gallery
 *                 index.json "speakerPhotos" object is an overlay for that gallery).
 *                 Also writes the page header into the HTML as real content.
 *                 The shared top-left links (KF Home, Videos Home, Conference
 *                 index, Other videos) come from brand.json galleryLinks. Talk / interview /
 *                 PDF links are discovered from transcripts/html/ and
 *                 transcripts/pdf/ and appended (stamped as
 *                 DISCOVERED_TRANSCRIPT_LINKS for the client). Optional
 *                 page.transcriptLinks are extra items for that gallery only.
 *                 Stamps DISCOVERED_SUBTITLE_LANGS with sibling caption
 *                 files (`foo.nl.srt` next to `foo.srt`) so the page does not
 *                 probe for them. Stamps DISCOVERED_SUBTITLE_MTIMES with each
 *                 referenced .srt file's filesystem mtime (ISO) for the
 *                 transcript panel. An omitted `subtitle` means the English file
 *                 is the media basename with `.srt` (`talks/foo.mp4` →
 *                 `talks/foo.srt`) when that file exists. Stamps optional talk
 *                 summaries from a sibling Markdown file (`talks/foo.mp4` →
 *                 `talks/foo.md`, any media folder). A missing file is omitted.
 *                 Then writes v/index.html (every gallery), v/confs/index.html,
 *                 and v/sessions/index.html from
 *                 template-presentations-landingpage/overview.html, using each
 *                 overview.json for page copy and each gallery index.json
 *                 for the cards and the talk inventory. Talk links are the
 *                 existing gallery URL plus videos[].slug. An overview.json
 *                 "lists" array becomes Start here selections on that page
 *                 (?list=id). The /v/ page also gets a transcript search backed by
 *                 v/search.json (English cue text from every gallery, rebuilt
 *                 with that page). --conf limits which tree overview is rewritten
 *                 (v/index.html is always rewritten).
 * sync-subtitles  Copy curated .srt files from the source folders listed in
 *                 scripts/subtitle-sources.tsv into the conference folders. Only
 *                 subtitles referenced by that conference's index.json are copied
 *                 (English `subtitle` or the same-named `.srt` beside the media,
 *                 optional `subtitles` map, plus sibling language files
 *                 `foo.nl.srt` next to `foo.srt` in the source).
 *                 Sources are matched recursively by exact basename.
 * audio           For each local gallery video, write talks/foo.mp3 from talks/foo.mp4
 *                 when that MP3 is not already there. Spoken-word encode: mono,
 *                 44.1 kHz, 64 kbps CBR MP3 (about 28 MB per hour). Needs ffmpeg
 *                 with libmp3lame. An MP4 that is not on disk is skipped.
 * verify          Check that every file the gallery page reaches exists (index.json
 *                 media / mp3 / subtitles / slides / posters / photos / transcript
 *                 pages, plus stamped talk / interview / PDF nav links) and list
 *                 files that nothing references. With --remote, also HEAD-request
 *                 each file on the live site. Does not run encode checks
 *                 (see verify-videos).
 * unused          List gallery files that nothing on the gallery page references
 *                 (index.json fields plus stamped talk / interview / PDF nav links;
 *                 same rules as the unused lines from verify). Does not check missing
 *                 references.
 * verify-videos   Optional: for each local gallery MP4 referenced by index.json, check
 *                 the VIDEO_SUBMISSION_GUIDE.md technical rules with ffprobe (codec,
 *                 High profile level 3.1–4.2, 720p, bitrate, size/hour, AAC stereo,
 *                 fast start). Missing MP4s are skipped. Not part of build/deploy.
 *                 Needs ffprobe (ships with ffmpeg).
 * sitemap         Write v/sitemap.xml: the three overviews, gallery pages, transcript
 *                 indexes, and transcript HTML.
 *                 --conf is ignored: the sitemap is always the full tree.
 * check-redirects HEAD-request the pre-/v/ URL (/confs/..., /vids/...) of every file
 *                 each gallery page references, plus scripts/legacy-redirects.tsv.
 *                 Each must answer with one 301 to the /v/ URL, which must return
 *                 200. Defaults to the live site; --remote points it elsewhere.
 */

import { readFile, readdir, stat, copyFile, mkdir, writeFile, rename, unlink, open } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { absoluteAsset, brandThemeStyle, loadBrand, mergeBrand } from "./brand.mjs";
import { summaryMarkdownRel, summaryParagraphsFor } from "./talk-summary.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = resolve(SCRIPT_DIR, "..");
const V_ROOT = join(SITE_ROOT, "v");
const CONFS_ROOT = join(V_ROOT, "confs");
const SESSIONS_ROOT = join(V_ROOT, "sessions");
const SOURCES_FILE = join(SCRIPT_DIR, "subtitle-sources.tsv");
const LEGACY_REDIRECTS_FILE = join(SCRIPT_DIR, "legacy-redirects.tsv");
const LANDING_TEMPLATE_DIR = join(CONFS_ROOT, "template-presentations-landingpage");
const LANDING_TEMPLATE = join(LANDING_TEMPLATE_DIR, "index.html");
const OVERVIEW_TEMPLATE = join(LANDING_TEMPLATE_DIR, "overview.html");
const SPEAKER_PHOTOS_FILE = join(LANDING_TEMPLATE_DIR, "speaker-photos.json");
const SITE_URL = (process.env.SITE_URL || "https://keri.foundation").replace(/\/+$/, "");

function asPhotoMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const [name, src] of Object.entries(value)) {
    const key = String(name || "").trim();
    const href = String(src || "").trim();
    if (key && href) out[key] = href;
  }
  return out;
}

function mergeSpeakerPhotos(base, extra) {
  return { ...asPhotoMap(base), ...asPhotoMap(extra) };
}

let speakerPhotosCache = null;
function loadSpeakerPhotos() {
  if (speakerPhotosCache) return speakerPhotosCache;
  if (!existsSync(SPEAKER_PHOTOS_FILE)) {
    throw new Error(`Missing speaker photos: ${SPEAKER_PHOTOS_FILE}`);
  }
  speakerPhotosCache = asPhotoMap(JSON.parse(readFileSync(SPEAKER_PHOTOS_FILE, "utf8")));
  for (const [name, href] of Object.entries(speakerPhotosCache)) {
    if (!href.startsWith("/v/") || href.includes("..")) {
      throw new Error(`speaker-photos.json: ${name} must be a /v/… path (got ${href})`);
    }
    if (!existsSync(join(SITE_ROOT, href.slice(1)))) {
      throw new Error(`speaker-photos.json: missing ${href} (${name})`);
    }
  }
  return speakerPhotosCache;
}

/** Central map plus optional gallery overlay (`index.json` → `speakerPhotos`). */
function speakerPhotosFor(config) {
  return mergeSpeakerPhotos(loadSpeakerPhotos(), config?.speakerPhotos);
}

function isRemoteAsset(url) {
  return /^(https?:)?\/\//i.test(url);
}

function indentEmbeddedAsset(source, spaces = 8) {
  const pad = " ".repeat(spaces);
  return source.split("\n").map((line) => (line.length ? pad + line : "")).join("\n");
}

function localTemplateAssetPath(templateDir, rel) {
  if (!rel || rel.includes("\0") || rel.startsWith("/") || rel.split(/[\\/]/).includes("..")) {
    throw new Error(`landing-pages: invalid local asset path ${rel}`);
  }
  return join(templateDir, rel);
}

/** Inline relative CSS/JS next to the template so generated pages stay self-contained. */
async function embedLocalAssets(html, templateDir) {
  let out = html;
  const cssTags = [...out.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)">/gi)];
  for (const match of cssTags) {
    const href = match[1];
    if (isRemoteAsset(href)) continue;
    const abs = localTemplateAssetPath(templateDir, href);
    if (!existsSync(abs)) throw new Error(`landing-pages: missing stylesheet ${abs}`);
    const css = (await readFile(abs, "utf8")).replace(/\s+$/, "");
    const cssBlock = `<style>\n${indentEmbeddedAsset(css)}\n    </style>`;
    out = out.replace(match[0], () => cssBlock);
  }
  const jsTags = [...out.matchAll(/<script\s+src="([^"]+)"><\/script>/gi)];
  for (const match of jsTags) {
    const src = match[1];
    if (isRemoteAsset(src)) continue;
    const abs = localTemplateAssetPath(templateDir, src);
    if (!existsSync(abs)) throw new Error(`landing-pages: missing script ${abs}`);
    const js = (await readFile(abs, "utf8")).replace(/\s+$/, "");
    const jsBlock = `<script>\n${indentEmbeddedAsset(js)}\n    </script>`;
    out = out.replace(match[0], () => jsBlock);
  }
  return out;
}

async function loadTemplate(templatePath) {
  if (!existsSync(templatePath)) {
    throw new Error(`Missing template: ${templatePath}`);
  }
  const html = await readFile(templatePath, "utf8");
  return embedLocalAssets(html, dirname(templatePath));
}

const ORG_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
const YEAR_RE = /^\d{4}$/;
const IGNORED_FILES = new Set([".DS_Store", ".gitkeep", "index.html", "index.json"]);

/**
 * Gallery id as used everywhere else: ORG/YEAR/month or sessions/YEAR/month.
 * Also accepts site paths (v/confs/KERI/2026/apr, v/sessions/2026/jul) and the
 * pre-/v/ forms (confs/KERI/2026/apr, vids/2026/jul).
 */
function normalizeGalleryId(raw) {
  let id = String(raw || "").trim().replace(/^\/+|\/+$/g, "");
  id = id.replace(/^v\//, "");
  if (id.startsWith("confs/")) return id.slice("confs/".length);
  if (id.startsWith("vids/")) return `sessions/${id.slice("vids/".length)}`;
  return id;
}

function parseArgs(argv) {
  const opts = { command: argv[0], confs: [], dryRun: false, remote: null };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--conf") opts.confs.push(normalizeGalleryId(argv[++i]));
    else if (a === "--dry-run" || a === "-n") opts.dryRun = true;
    else if (a === "--remote") opts.remote = argv[++i].replace(/\/+$/, "");
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

function setTagContent(html, pattern, value) {
  if (!pattern.test(html)) {
    throw new Error(`landing-pages: template missing match for ${pattern}`);
  }
  return html.replace(pattern, (match, prefix, _old, suffix) => `${prefix}${value}${suffix}`);
}

const SUBTITLE_LANG_MARKER = "/*__DISCOVERED_SUBTITLE_LANGS__*/{}";
const SUBTITLE_MTIME_MARKER = "/*__DISCOVERED_SUBTITLE_MTIMES__*/{}";
const TRANSCRIPT_LINKS_MARKER = "/*__DISCOVERED_TRANSCRIPT_LINKS__*/[]";
const SITE_BRAND_MARKER = "/*__SITE_BRAND__*/ null";
const SITE_SPEAKER_PHOTOS_MARKER = "/*__SITE_SPEAKER_PHOTOS__*/{}";
const BRAND_THEME_RE = /<style id="brand-theme">[\s\S]*?<\/style>/;
const V_SITE_NAV_MARKER = "<!--__V_SITE_NAV__-->";
const GALLERY_HEADER_MARKER = "<!--__GALLERY_HEADER__-->";
const TALK_SUMMARIES_MARKER = "<!--__TALK_SUMMARIES__-->";
const OVERVIEW_INTRO_MARKER = "<!--__OVERVIEW_INTRO__-->";
const OVERVIEW_CATALOG_MARKER = "<!--__OVERVIEW_CATALOG__-->";
const OVERVIEW_EVENTS_MARKER = "<!--__OVERVIEW_EVENTS__-->";
const OVERVIEW_FOOTER_MARKER = "<!--__OVERVIEW_FOOTER__-->";
const MONTH_INDEX = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};
const MONTH_NAME = {
  jan: "January",
  feb: "February",
  mar: "March",
  apr: "April",
  may: "May",
  jun: "June",
  jul: "July",
  aug: "August",
  sep: "September",
  oct: "October",
  nov: "November",
  dec: "December",
};
const YOUTUBE_ICON =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9ImN1cnJlbnRDb2xvciIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik0xMiA4djggbC00LTIuNXYtMy4yTDggMTJ6Ii8+PC9zdmc+";

/** English `subtitle` path as stored in index.json, or null. */
function explicitEnglishSubtitle(video) {
  if (typeof video?.subtitle === "string" && video.subtitle.trim()) return toPosix(video.subtitle.trim());
  if (video?.subtitle && typeof video.subtitle === "object" && video.subtitle.src) {
    return toPosix(String(video.subtitle.src));
  }
  return null;
}

/** `talks/foo.mp4` or `talks/foo.mp3` → `talks/foo.srt`. External paths are left alone. */
function conventionalSubtitleRel(video) {
  const media = toPosix(String(video?.path || ""));
  if (!media || isExternal(media) || media.startsWith("/")) return null;
  if (!/\.(mp4|mp3)$/i.test(media)) return null;
  return media.replace(/\.(mp4|mp3)$/i, ".srt");
}

function siblingSubtitleExists(confDir, rel) {
  if (!confDir || !rel) return false;
  return existsSync(join(confDir, ...toPosix(rel).split("/")));
}

/**
 * English subtitle path.
 * An explicit `subtitle` wins. Otherwise the media file with `.srt` is used
 * when that file is in the gallery. With no confDir (sync-subtitles), the
 * conventional path is returned so the source copy can still be found.
 */
function englishSubtitleRel(video, confDir = null) {
  const explicit = explicitEnglishSubtitle(video);
  if (explicit) return explicit;
  const conventional = conventionalSubtitleRel(video);
  if (!conventional) return null;
  if (!confDir) return conventional;
  return siblingSubtitleExists(confDir, conventional) ? conventional : null;
}

/**
 * Map of English subtitle path → { lang: sibling path } for files that exist
 * in the gallery (`foo.srt` → `foo.nl.srt`). Only real files are included.
 */
function discoveredSubtitleLangs(config, confDir) {
  const map = {};
  for (const video of config.videos || []) {
    const english = englishSubtitleRel(video, confDir);
    if (!english || isExternal(english) || english.startsWith("/")) continue;
    const key = toPosix(english);
    const langs = {};
    for (const rel of discoverLanguageSubtitlePaths(key, confDir)) {
      const match = basename(rel).match(/\.([a-z]{2,3})\.srt$/i);
      if (!match) continue;
      const lang = match[1].toLowerCase();
      if (lang === "en") continue;
      langs[lang] = rel;
    }
    const codes = Object.keys(langs).sort();
    if (!codes.length) continue;
    map[key] = Object.fromEntries(codes.map((code) => [code, langs[code]]));
  }
  const sorted = {};
  for (const key of Object.keys(map).sort()) sorted[key] = map[key];
  return sorted;
}

/**
 * Map of gallery-relative .srt path → ISO mtime for every subtitle a video
 * references (English, optional JSON map, and discovered language siblings).
 */
async function discoveredSubtitleMtimes(config, confDir) {
  const map = {};
  for (const video of config.videos || []) {
    for (const rel of collectSubtitlePaths(video, confDir)) {
      if (!rel || isExternal(rel) || rel.startsWith("/")) continue;
      const key = toPosix(rel);
      if (map[key]) continue;
      const abs = join(confDir, ...key.split("/"));
      if (!existsSync(abs)) continue;
      try {
        map[key] = (await stat(abs)).mtime.toISOString();
      } catch {
        // Skip unreadable paths; the transcript panel just omits the date.
      }
    }
  }
  const sorted = {};
  for (const key of Object.keys(map).sort()) sorted[key] = map[key];
  return sorted;
}

function embedJson(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function escapeText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Same escaping as escHtml() in the gallery template. */
function escHtml(value) {
  return escapeText(value).replace(/"/g, "&quot;");
}

/** Same filter as renderTranscriptLinks() in the gallery template. */
function transcriptLinkItems(links) {
  const list = Array.isArray(links) ? links : [];
  return list.filter(
    (item) =>
      item &&
      typeof item.href === "string" &&
      item.href.trim() &&
      typeof item.label === "string" &&
      item.label.trim()
  );
}

/** True when transcripts/html/<kind>/ has an index or at least one talk page. */
function transcriptHtmlKindExists(confDir, kind) {
  if (!confDir) return false;
  const dir = join(confDir, "transcripts", "html", kind);
  if (!existsSync(dir)) return false;
  try {
    return readdirSync(dir).some((name) => name.toLowerCase().endsWith(".html"));
  } catch {
    return false;
  }
}

/**
 * Prefer `{gallery-id-with-dashes}-Transcripts.pdf`, else any *-Transcripts.pdf,
 * else the first .pdf under transcripts/pdf/talks/.
 */
function discoverTranscriptPdfHref(confDir, galleryId) {
  if (!confDir) return null;
  const dir = join(confDir, "transcripts", "pdf", "talks");
  if (!existsSync(dir)) return null;
  let names;
  try {
    names = readdirSync(dir).filter((name) => name.toLowerCase().endsWith(".pdf"));
  } catch {
    return null;
  }
  if (!names.length) return null;
  const preferred = galleryId
    ? `${String(galleryId).replace(/[\\/]+/g, "-")}-Transcripts.pdf`
    : null;
  const pick =
    (preferred && names.includes(preferred) && preferred) ||
    names.find((name) => /-Transcripts\.pdf$/i.test(name)) ||
    names.sort()[0];
  return `transcripts/pdf/talks/${pick}`;
}

/** Shared top-left links from brand.json. Same on every gallery and overview. */
function siteGalleryLinks(brand) {
  return transcriptLinkItems(brand && brand.galleryLinks);
}

/**
 * Auto links from files on disk. Talks / interviews / concatenated PDF only.
 */
function discoverTranscriptLinks(confDir, galleryId = null) {
  const links = [];
  if (transcriptHtmlKindExists(confDir, "talks")) {
    links.push({ label: "Talk transcripts", href: "transcripts/html/talks/" });
  }
  if (transcriptHtmlKindExists(confDir, "interviews")) {
    links.push({ label: "Interview transcripts", href: "transcripts/html/interviews/" });
  }
  const pdf = discoverTranscriptPdfHref(confDir, galleryId);
  if (pdf) links.push({ label: "All Transcripts (PDF)", href: pdf });
  return links;
}

/** Site links, then optional page.transcriptLinks, then discovered links. Dedupe by href. */
function mergeTranscriptLinks(page, confDir = null, galleryId = null, brand = null) {
  const site = siteGalleryLinks(brand);
  const manual = transcriptLinkItems(page && page.transcriptLinks);
  const discovered = discoverTranscriptLinks(confDir, galleryId);
  const seen = new Set();
  const out = [];
  for (const item of [...site, ...manual, ...discovered]) {
    const href = item.href.trim();
    if (seen.has(href)) continue;
    seen.add(href);
    out.push({ label: item.label.trim(), href });
  }
  return out;
}

function normalizeUrlPath(path) {
  return String(path || "").replace(/\/+$/, "") || "/";
}

function pathFromPageUrl(pageUrl) {
  try {
    return normalizeUrlPath(new URL(pageUrl).pathname);
  } catch {
    return "/";
  }
}

function ariaCurrentForHref(href, pageUrl) {
  try {
    const itemPath = normalizeUrlPath(new URL(href, pageUrl).pathname);
    if (itemPath === pathFromPageUrl(pageUrl)) return ' aria-current="page"';
  } catch {
    // Ignore invalid href values from config.
  }
  return "";
}

const NAV_LABEL_KF_HOME = "KF Home";
const NAV_LABEL_VIDEOS_HOME = "Videos Home";
const NAV_LABEL_SPEAKERS = "Speakers";
const NAV_LABEL_CONFERENCE_VIDEOS = "Conference videos";
const NAV_LABEL_OTHER_VIDEOS = "Other videos";
const SPEAKER_PLACEHOLDERS = new Set(["Legislative Panel", "Speaker Name"]);

function galleryBreadcrumbs(galleryId, page) {
  const crumbs = [{ label: NAV_LABEL_VIDEOS_HOME, href: "/v/" }];
  if (isSessionsGallery(galleryId)) {
    crumbs.push({ label: NAV_LABEL_OTHER_VIDEOS, href: "/v/sessions/" });
    const parts = galleryId.split("/");
    const year = parts[1];
    if (year) crumbs.push({ label: year, href: `/v/sessions/${year}/` });
  } else {
    crumbs.push({ label: NAV_LABEL_CONFERENCE_VIDEOS, href: "/v/confs/" });
  }
  const heading = (page && (page.heading || page.title)) || galleryWhen(galleryId);
  const href = (page && page.headingHref) || `/${galleryPrefix(galleryId)}/`;
  crumbs.push({ label: heading, href, current: true });
  return crumbs;
}

function overviewBreadcrumbs(scope) {
  const crumbs = [{ label: NAV_LABEL_VIDEOS_HOME, href: "/v/" }];
  if (scope === "confs") crumbs.push({ label: NAV_LABEL_CONFERENCE_VIDEOS, href: "/v/confs/", current: true });
  else if (scope === "sessions") crumbs.push({ label: NAV_LABEL_OTHER_VIDEOS, href: "/v/sessions/", current: true });
  else if (scope === "speakers") crumbs.push({ label: NAV_LABEL_SPEAKERS, href: "/v/speakers/", current: true });
  else crumbs[0].current = true;
  return crumbs;
}

function defaultNavPanel(pageUrl, galleryId, scope) {
  // Gallery pages: never auto-open a panel (saves space, especially on mobile).
  if (galleryId) return "";
  const path = pathFromPageUrl(pageUrl);
  if (scope === "confs" || path === "/v/confs") return "confs";
  if (scope === "sessions" || path === "/v/sessions") return "sessions";
  return "";
}

/** Which primary nav control matches this URL (for bold “you are here”). */
function activeNavSection(pageUrl, galleryId, scope) {
  if (galleryId) {
    return { section: isSessionsGallery(galleryId) ? "sessions" : "confs" };
  }
  const path = pathFromPageUrl(pageUrl);
  if (scope === "speakers" || path === "/v/speakers") return { section: "speakers" };
  if (scope === "confs" || path === "/v/confs") return { section: "confs" };
  if (scope === "sessions" || path === "/v/sessions") return { section: "sessions" };
  return { section: "" };
}

function navTriggerClass(panel, active) {
  return panel === active.section ? "v-site-nav-trigger is-active" : "v-site-nav-trigger";
}

function siteNavBreadcrumbList(galleryId, page, scope) {
  if (galleryId) return galleryBreadcrumbs(galleryId, page);
  if (scope && scope !== "all") return overviewBreadcrumbs(scope);
  return null;
}

function renderInlineBreadcrumbs(galleryId, page, scope, pageUrl) {
  const crumbs = siteNavBreadcrumbList(galleryId, page, scope);
  if (!crumbs) return "";
  return `<nav class="v-site-breadcrumbs" aria-label="Breadcrumb">${renderSiteNavCrumbs(crumbs, pageUrl)}</nav>`;
}

/** Transcript / PDF links for the gallery header (not the site-wide top nav). */
function galleryTranscriptLinks(page, confDir, galleryId, brand) {
  const siteHrefs = new Set(siteGalleryLinks(brand).map((item) => item.href.trim()));
  const merged = mergeTranscriptLinks(page, confDir, galleryId, brand);
  return merged.filter((item) => !siteHrefs.has(item.href.trim()));
}

function catalogGalleryPaths(catalog) {
  const paths = new Set();
  for (const item of [...(catalog?.confs || []), ...(catalog?.sessions || [])]) {
    try {
      paths.add(normalizeUrlPath(new URL(item.href, SITE_URL).pathname));
    } catch {
      // Ignore invalid href values from config.
    }
  }
  return paths;
}

/** page.nav items that are not another gallery already listed in the site nav. */
function galleryHeaderNavItems(page, pageUrl, catalog) {
  const catalogPaths = catalogGalleryPaths(catalog);
  const pagePath = pathFromPageUrl(pageUrl);
  const out = [];
  for (const item of Array.isArray(page?.nav) ? page.nav : []) {
    if (!item?.href || !item.label) continue;
    try {
      const itemPath = normalizeUrlPath(new URL(item.href, pageUrl).pathname);
      if (itemPath === pagePath) continue;
      if (catalogPaths.has(itemPath)) continue;
    } catch {
      // Ignore invalid href values from config.
    }
    out.push(item);
  }
  return out;
}

function renderGalleryHeaderNavItem(item, pageUrl) {
  const openInNewTab = item.external === true;
  const target = openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : "";
  let label = escHtml(item.label || "");
  if (item.icon === "youtube") {
    label = `<img src="${YOUTUBE_ICON}" alt="" width="24" height="24" style="vertical-align: middle; margin-right: 5px;">${label}`;
  }
  const prefix = item.prefix ? `${escHtml(item.prefix)} ` : "";
  const hint = openInNewTab ? ' <span class="visually-hidden">(opens in a new tab)</span>' : "";
  return `${prefix}<a href="${escHtml(item.href)}"${target}>${label}${hint}</a>`;
}

function renderGalleryHeaderLinks(transcripts, relatedNav, pageUrl) {
  if (!transcripts.length && !relatedNav.length) return "";
  const parts = [];
  transcripts.forEach((item, i) => {
    if (i > 0) parts.push('<span class="sep" aria-hidden="true">|</span>');
    parts.push(`<a href="${escHtml(item.href)}">${escHtml(item.label)}</a>`);
  });
  relatedNav.forEach((item, i) => {
    if (parts.length || i > 0) parts.push('<span class="sep" aria-hidden="true">|</span>');
    parts.push(renderGalleryHeaderNavItem(item, pageUrl));
  });
  return `<nav class="gallery-header-links" aria-label="Transcripts and related links">${parts.join("")}</nav>`;
}

function renderPrimaryNavLink(item, pageUrl) {
  const current = item.current ? ' aria-current="page"' : ariaCurrentForHref(item.href, pageUrl);
  return `<a href="${escapeAttr(item.href)}"${current}>${escapeText(item.label)}</a>`;
}

function renderSiteNavLink(item, pageUrl) {
  const openInNewTab = item.external === true;
  const target = openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : "";
  const current = item.current ? ' aria-current="page"' : ariaCurrentForHref(item.href, pageUrl);
  const hint = openInNewTab
    ? ' <span class="visually-hidden">(opens in a new tab)</span>'
    : "";
  return `<a class="v-site-nav-link" href="${escapeAttr(item.href)}"${target}${current}>${escapeText(item.label)}${hint}</a>`;
}

function renderSiteNavCrumbs(crumbs, pageUrl) {
  const parts = [];
  crumbs.forEach((crumb, i) => {
    if (i > 0) parts.push('<span class="v-site-nav-crumb-sep" aria-hidden="true">›</span>');
    if (crumb.current) {
      parts.push(`<span class="v-site-nav-crumb-current" aria-current="location">${escapeText(crumb.label)}</span>`);
    } else {
      parts.push(renderSiteNavLink(crumb, pageUrl));
    }
  });
  return `<div class="v-site-nav-crumbs">${parts.join("")}</div>`;
}

function renderSessionsPanel(sessions, pageUrl) {
  const chunks = [
    `<a class="v-site-nav-link v-site-nav-index" href="/v/sessions/"${ariaCurrentForHref("/v/sessions/", pageUrl)}>Other videos index</a>`,
  ];
  const byYear = new Map();
  for (const item of sessions) {
    const match = String(item.href).match(/\/v\/sessions\/(\d{4})\//);
    const year = match ? match[1] : "";
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(item);
  }
  for (const year of [...byYear.keys()].sort((a, b) => Number(b) - Number(a))) {
    chunks.push(
      `<span class="v-site-nav-group-label"><a href="/v/sessions/${escapeAttr(year)}/">${escapeText(year)}</a></span>`
    );
    for (const item of byYear.get(year)) chunks.push(renderSiteNavLink(item, pageUrl));
  }
  return chunks.join("");
}

function renderConfsPanel(confs, pageUrl) {
  const chunks = [
    `<a class="v-site-nav-link v-site-nav-index" href="/v/confs/"${ariaCurrentForHref("/v/confs/", pageUrl)}>Conference index</a>`,
  ];
  const byYear = new Map();
  for (const item of confs) {
    const match = String(item.href).match(/\/v\/confs\/[^/]+\/(\d{4})\//);
    const year = match ? match[1] : "";
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(item);
  }
  for (const year of [...byYear.keys()].sort((a, b) => Number(b) - Number(a))) {
    chunks.push(`<span class="v-site-nav-group-label">${escapeText(year)}</span>`);
    for (const item of byYear.get(year)) chunks.push(renderSiteNavLink(item, pageUrl));
  }
  return chunks.join("");
}

function renderSiteNavHtml({ page, pageUrl, galleryId, scope, confs, sessions, defaultPanel }) {
  const active = activeNavSection(pageUrl, galleryId, scope);
  const primary = [];
  primary.push(renderPrimaryNavLink({ label: NAV_LABEL_KF_HOME, href: "/" }, pageUrl));
  primary.push(renderPrimaryNavLink({ label: NAV_LABEL_VIDEOS_HOME, href: "/v/" }, pageUrl));
  primary.push(renderPrimaryNavLink({ label: NAV_LABEL_SPEAKERS, href: "/v/speakers/" }, pageUrl));
  primary.push(
    `<button type="button" id="vNavTriggerConfs" class="${navTriggerClass("confs", active)}" data-panel="confs" aria-expanded="false" aria-controls="vNavPanelConfs" aria-haspopup="true">${NAV_LABEL_CONFERENCE_VIDEOS}</button>`
  );
  primary.push(
    `<button type="button" id="vNavTriggerSessions" class="${navTriggerClass("sessions", active)}" data-panel="sessions" aria-expanded="false" aria-controls="vNavPanelSessions" aria-haspopup="true">${NAV_LABEL_OTHER_VIDEOS}</button>`
  );

  const confsPanel = renderConfsPanel(confs, pageUrl);

  const sessionsPanel = renderSessionsPanel(sessions, pageUrl);

  const defaultAttr = defaultPanel ? ` data-default-panel="${escapeAttr(defaultPanel)}"` : "";
  const breadcrumbs = renderInlineBreadcrumbs(galleryId, page, scope, pageUrl);

  const navBlock = `<nav class="v-site-nav" id="vSiteNav" aria-label="Video library navigation"${defaultAttr}>
    <button type="button" class="v-site-nav-mobile-toggle" id="vNavMobileToggle" aria-expanded="false" aria-controls="vSiteNavBody">Menu</button>
    <div class="v-site-nav-body" id="vSiteNavBody">
      <div class="v-site-nav-bar">
        <div class="v-site-nav-primary">${primary.join("")}</div>
      </div>
      <div class="v-site-nav-panels">
        <div class="v-site-nav-panel" id="vNavPanelConfs" data-panel="confs" role="region" aria-labelledby="vNavTriggerConfs" hidden>${confsPanel}</div>
        <div class="v-site-nav-panel" id="vNavPanelSessions" data-panel="sessions" role="region" aria-labelledby="vNavTriggerSessions" hidden>${sessionsPanel}</div>
      </div>
    </div>
  </nav>`;
  return breadcrumbs ? `${navBlock}${breadcrumbs}` : navBlock;
}

/** Site nav submenu labels; strip trailing “Videos” from page titles when present. */
function siteNavGalleryLabel(page, id) {
  const raw =
    page?.heading ||
    page?.title ||
    (isSessionsGallery(id) ? galleryWhen(id) : `${galleryOrg(id)} ${galleryWhen(id)}`.trim());
  return String(raw)
    .replace(/\s+videos\s*$/i, "")
    .trim();
}

async function buildSiteNavCatalog() {
  const ids = await findConferences();
  const confs = [];
  const sessions = [];
  for (const id of ids) {
    const config = await loadConfig(id);
    const copy = config.page || {};
    const label = siteNavGalleryLabel(copy, id);
    const entry = { href: `/${galleryPrefix(id)}/`, label, sortKey: gallerySortKey(id) };
    if (isSessionsGallery(id)) sessions.push(entry);
    else confs.push(entry);
  }
  confs.sort((a, b) => b.sortKey - a.sortKey || a.label.localeCompare(b.label));
  sessions.sort((a, b) => b.sortKey - a.sortKey || a.label.localeCompare(b.label));
  return { confs, sessions };
}

function stampSiteNav(
  html,
  { page, pageUrl, galleryId = null, scope = null, confDir = null, brand = null, catalog = null }
) {
  if (!html.includes(V_SITE_NAV_MARKER)) {
    throw new Error("landing-pages: template missing site nav marker");
  }
  const cat = catalog || { confs: [], sessions: [] };
  const defaultPanel = defaultNavPanel(pageUrl, galleryId, scope);
  const navHtml = renderSiteNavHtml({
    page,
    pageUrl,
    galleryId,
    scope,
    confs: cat.confs,
    sessions: cat.sessions,
    defaultPanel,
  });
  let out = html.replace(V_SITE_NAV_MARKER, navHtml);
  const discovered = confDir && galleryId ? discoverTranscriptLinks(confDir, galleryId) : [];
  if (out.includes(TRANSCRIPT_LINKS_MARKER)) {
    out = out.replace(TRANSCRIPT_LINKS_MARKER, embedJson(discovered));
  }
  return out;
}

/** Same header markup as renderPageChrome() in the gallery template. */
function renderGalleryHeader(page, pageUrl, options = {}) {
  const heading = page.heading || page.title || "";
  const href = page.headingHref || "./";
  let html = `<h1><a href="${escHtml(href)}">${escHtml(heading)}</a></h1>`;
  if (page.statusNotice) {
    html += `<div class="status-notice" role="status">${escHtml(page.statusNotice)}</div>`;
  }
  if (page.subtitle) {
    html += `<p class="subtitle">${escHtml(page.subtitle)}</p>`;
  }
  const { confDir, galleryId, brand, catalog } = options;
  if (confDir && galleryId) {
    const transcripts = galleryTranscriptLinks(page, confDir, galleryId, brand);
    const relatedNav = galleryHeaderNavItems(page, pageUrl, catalog);
    html += renderGalleryHeaderLinks(transcripts, relatedNav, pageUrl);
  }
  return html;
}

/**
 * Optional summaries, one article per video that has a sibling .md.
 * The gallery script moves each article onto its card. With JavaScript off,
 * this section is the readable copy. Search engines get the text either way.
 */
function renderTalkSummaries(config, confDir) {
  const videos = Array.isArray(config?.videos) ? config.videos : [];
  const articles = [];
  for (const video of videos) {
    const { paragraphs } = summaryParagraphsFor(confDir, video);
    if (!paragraphs.length || !video?.path) continue;
    const body = paragraphs.map((paragraph) => `        <p>${escHtml(paragraph)}</p>`).join("\n");
    articles.push(
      `    <article class="talk-summary" data-media="${escHtml(video.path)}">\n` +
        `      <h3 class="talk-summary-title">${escHtml(video.title || "")}</h3>\n` +
        `      <div class="talk-summary-body">\n${body}\n      </div>\n` +
        `    </article>`
    );
  }
  if (!articles.length) return "";
  return (
    `\n    <h2 id="talkSummariesHeading">Talk summaries</h2>\n` +
    articles.join("\n") +
    "\n    "
  );
}

function stampTalkSummaries(html, config, confDir) {
  if (!html.includes(TALK_SUMMARIES_MARKER)) {
    throw new Error("landing-pages: template missing talk summaries marker");
  }
  // Replacer function so a "$" in a summary is not treated as a replacement pattern.
  return html.replace(TALK_SUMMARIES_MARKER, () => renderTalkSummaries(config, confDir));
}

function stampGalleryHeader(html, page, pageUrl, options = {}) {
  if (!html.includes(GALLERY_HEADER_MARKER)) {
    throw new Error("landing-pages: template missing gallery header marker");
  }
  return html.replace(GALLERY_HEADER_MARKER, renderGalleryHeader(page, pageUrl, options));
}

function originOf(pageUrl) {
  try {
    return new URL(pageUrl).origin;
  } catch {
    return SITE_URL;
  }
}

function setIf(html, pattern, value) {
  if (value == null || String(value).trim() === "") return html;
  return setTagContent(html, pattern, escapeAttr(value));
}

/** Absolute share/icon URLs for meta tags. The wave stays as authored for CSS. */
function clientBrand(brand, origin) {
  return {
    ...brand,
    colors: { ...(brand.colors || {}) },
    favicon32: absoluteAsset(origin, brand.favicon32),
    favicon192: absoluteAsset(origin, brand.favicon192),
    appleTouchIcon: absoluteAsset(origin, brand.appleTouchIcon),
    msTile: absoluteAsset(origin, brand.msTile),
    image: absoluteAsset(origin, brand.image),
  };
}

function stampLandingMeta(templateHtml, { title, description, url, brand }) {
  const b = brand || {};
  const origin = originOf(url);
  const abs = (value) => absoluteAsset(origin, value);
  const t = escapeAttr(title);
  const d = escapeAttr(description);
  const u = escapeAttr(url);
  let html = templateHtml;
  html = setTagContent(html, /(<title>)([\s\S]*?)(<\/title>)/i, t);
  html = setTagContent(html, /(<meta\s+name="description"\s+content=")([^"]*)(")/i, d);
  html = setTagContent(html, /(<link\s+rel="canonical"\s+href=")([^"]*)(")/i, u);
  html = setTagContent(html, /(<meta\s+property="og:title"\s+content=")([^"]*)(")/i, t);
  html = setTagContent(html, /(<meta\s+property="og:description"\s+content=")([^"]*)(")/i, d);
  html = setTagContent(html, /(<meta\s+property="og:url"\s+content=")([^"]*)(")/i, u);
  html = setTagContent(html, /(<meta\s+name="twitter:title"\s+content=")([^"]*)(")/i, t);
  html = setTagContent(html, /(<meta\s+name="twitter:description"\s+content=")([^"]*)(")/i, d);
  html = setIf(html, /(<meta\s+property="og:site_name"\s+content=")([^"]*)(")/i, b.siteName);
  html = setIf(html, /(<link\s+rel="icon"\s+href=")([^"]*)("\s+sizes="32x32")/i, abs(b.favicon32));
  html = setIf(html, /(<link\s+rel="icon"\s+href=")([^"]*)("\s+sizes="192x192")/i, abs(b.favicon192));
  html = setIf(html, /(<link\s+rel="apple-touch-icon"\s+href=")([^"]*)(")/i, abs(b.appleTouchIcon));
  html = setIf(html, /(<meta\s+name="msapplication-TileImage"\s+content=")([^"]*)(")/i, abs(b.msTile));
  html = setIf(html, /(<meta\s+property="og:image"\s+content=")([^"]*)(")/i, abs(b.image));
  html = setIf(html, /(<meta\s+property="og:image:secure_url"\s+content=")([^"]*)(")/i, abs(b.image));
  html = setIf(html, /(<meta\s+property="og:image:alt"\s+content=")([^"]*)(")/i, b.imageAlt);
  html = setIf(html, /(<meta\s+property="og:image:width"\s+content=")([^"]*)(")/i, b.imageWidth);
  html = setIf(html, /(<meta\s+property="og:image:height"\s+content=")([^"]*)(")/i, b.imageHeight);
  html = setIf(html, /(<meta\s+name="twitter:image"\s+content=")([^"]*)(")/i, abs(b.image));
  html = setIf(html, /(<meta\s+name="twitter:image:alt"\s+content=")([^"]*)(")/i, b.imageAlt);
  if (!BRAND_THEME_RE.test(html)) {
    throw new Error("landing-pages: template missing #brand-theme");
  }
  html = html.replace(BRAND_THEME_RE, brandThemeStyle(b));
  if (html.includes(SITE_BRAND_MARKER)) {
    html = html.replace(SITE_BRAND_MARKER, embedJson(clientBrand(b, origin)));
  }
  return html;
}

async function cmdLandingPages(opts) {
  const templateHtml = await loadTemplate(LANDING_TEMPLATE);
  const siteBrand = loadBrand();
  const siteSpeakerPhotos = loadSpeakerPhotos();
  if (!templateHtml.includes(SITE_SPEAKER_PHOTOS_MARKER)) {
    throw new Error("landing-pages: template missing SITE_SPEAKER_PHOTOS marker");
  }
  if (!templateHtml.includes(SUBTITLE_LANG_MARKER)) {
    throw new Error("landing-pages: template missing DISCOVERED_SUBTITLE_LANGS marker");
  }
  if (!templateHtml.includes(SUBTITLE_MTIME_MARKER)) {
    throw new Error("landing-pages: template missing DISCOVERED_SUBTITLE_MTIMES marker");
  }
  if (!templateHtml.includes(TRANSCRIPT_LINKS_MARKER)) {
    throw new Error("landing-pages: template missing DISCOVERED_TRANSCRIPT_LINKS marker");
  }
  if (!templateHtml.includes(V_SITE_NAV_MARKER)) {
    throw new Error("landing-pages: template missing site nav marker");
  }
  if (!templateHtml.includes(GALLERY_HEADER_MARKER)) {
    throw new Error("landing-pages: template missing gallery header marker");
  }
  if (!templateHtml.includes(TALK_SUMMARIES_MARKER)) {
    throw new Error("landing-pages: template missing talk summaries marker");
  }
  let updated = 0;
  let unchanged = 0;
  const navCatalog = await buildSiteNavCatalog();
  for (const id of await selectedConferences(opts)) {
    const config = await loadConfig(id);
    const page = config.page || {};
    const brand = mergeBrand(siteBrand, config.brand);
    const title = page.title || page.heading || brand.titleFallback || "Videos";
    const description =
      page.subtitle || page.description || brand.descriptionFallback || "Presentations and talks.";
    const url = `${SITE_URL}/${galleryPrefix(id)}/`;
    const confDir = galleryDir(id);
    const langMap = discoveredSubtitleLangs(config, confDir);
    const mtimeMap = await discoveredSubtitleMtimes(config, confDir);
    const html = stampTalkSummaries(
      stampGalleryHeader(
        stampSiteNav(
          stampLandingMeta(templateHtml, { title, description, url, brand })
            .replace(SITE_SPEAKER_PHOTOS_MARKER, embedJson(siteSpeakerPhotos))
            .replace(SUBTITLE_LANG_MARKER, embedJson(langMap))
            .replace(SUBTITLE_MTIME_MARKER, embedJson(mtimeMap)),
          { page, pageUrl: url, galleryId: id, confDir, brand, catalog: navCatalog }
        ),
        page,
        url,
        { confDir, galleryId: id, brand, catalog: navCatalog }
      ),
      config,
      confDir
    );
    const dest = join(galleryDir(id), "index.html");
    let previous = null;
    try {
      previous = await readFile(dest, "utf8");
    } catch {
      previous = null;
    }
    if (previous === html) {
      console.log(`unchanged ${id}/index.html`);
      unchanged++;
      continue;
    }
    if (opts.dryRun) {
      console.log(`[dry-run] would update ${id}/index.html`);
    } else {
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, html, "utf8");
      console.log(`updated  ${id}/index.html`);
    }
    updated++;
  }
  console.log(
    `\nlanding-pages: ${updated} updated, ${unchanged} unchanged` +
      (opts.dryRun ? " (dry-run)" : "")
  );
}

/**
 * Overview pages. scope must match the "scope" in that overview.json.
 * "all" is the /v/ entry point listing every gallery; the other two list one tree.
 */
const OVERVIEW_PAGES = [
  {
    scope: "all",
    urlPath: "v/",
    configPath: join(V_ROOT, "overview.json"),
    dest: join(V_ROOT, "index.html"),
  },
  {
    scope: "confs",
    urlPath: "v/confs/",
    configPath: join(CONFS_ROOT, "overview.json"),
    dest: join(CONFS_ROOT, "index.html"),
  },
  {
    scope: "sessions",
    urlPath: "v/sessions/",
    configPath: join(SESSIONS_ROOT, "overview.json"),
    dest: join(SESSIONS_ROOT, "index.html"),
  },
];

function inOverviewScope(scope, id) {
  if (scope === "all") return true;
  return scope === "sessions" ? isSessionsGallery(id) : !isSessionsGallery(id);
}

function overviewScopesFor(opts) {
  if (!opts.confs.length) return new Set(OVERVIEW_PAGES.map((page) => page.scope));
  const scopes = new Set(["all"]);
  for (const id of opts.confs) scopes.add(isSessionsGallery(id) ? "sessions" : "confs");
  return scopes;
}

function gallerySortKey(id) {
  // sessions/YEAR/month or ORG/YEAR/month — year and month are always parts[1]/[2]
  const parts = id.split("/");
  const year = Number(parts[1]);
  const month = MONTH_INDEX[String(parts[2] || "").toLowerCase()] || 0;
  return year * 100 + month;
}

function galleryWhen(id) {
  const parts = id.split("/");
  const month = MONTH_NAME[String(parts[2] || "").toLowerCase()] || parts[2] || "";
  return `${month} ${parts[1]}`.trim();
}

function galleryOrg(id) {
  return isSessionsGallery(id) ? "" : id.split("/")[0];
}

function countLabel(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** "24 talks, 16 interviews" from videos[].path prefixes. */
function videoCountLabel(videos) {
  const list = Array.isArray(videos) ? videos : [];
  let talks = 0;
  let interviews = 0;
  let other = 0;
  for (const video of list) {
    const path = String(video?.path || "");
    if (path.startsWith("interviews/")) interviews++;
    else if (path.startsWith("talks/")) talks++;
    else other++;
  }
  const parts = [];
  if (talks) parts.push(countLabel(talks, "talk", "talks"));
  if (interviews) parts.push(countLabel(interviews, "interview", "interviews"));
  if (other) parts.push(countLabel(other, "video", "videos"));
  return parts.length ? parts.join(", ") : "No videos yet";
}

/** Turn a gallery-relative or absolute asset path into a site-root URL. */
function resolveGalleryAsset(id, raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value) || value.startsWith("/")) return value;
  const rel = toPosix(value.replace(/^\.\//, ""));
  if (!existsSync(join(galleryDir(id), rel))) return "";
  return `/${galleryPrefix(id)}/${rel}`;
}

/** First usable poster: promo, defaultPoster, a video poster, then a speaker photo. */
function galleryPosterUrl(config, id) {
  const candidates = [];
  if (config.promo && config.promo.poster) candidates.push(config.promo.poster);
  if (config.defaultPoster) candidates.push(config.defaultPoster);
  for (const video of config.videos || []) {
    if (video && video.poster) candidates.push(video.poster);
  }
  const photos = speakerPhotosFor(config);
  for (const video of config.videos || []) {
    for (const name of videoSpeakers(video)) {
      if (photos[name]) candidates.push(photos[name]);
    }
  }
  for (const raw of candidates) {
    const url = resolveGalleryAsset(id, raw);
    if (url) return url;
  }
  return "";
}

/**
 * Same poster order as the gallery player: video.poster, speakerPhotos for
 * videos[].speakers, a name found in the title or filename, then defaultPoster.
 */
function videoPosterUrl(config, id, video) {
  const photos = speakerPhotosFor(config);
  const candidates = [];
  if (video?.poster) candidates.push(video.poster);
  for (const name of videoSpeakers(video)) {
    if (photos[name]) candidates.push(photos[name]);
  }
  const fromTitle = longestSpeakerPhotoMatch(video?.title || "", photos);
  if (fromTitle) candidates.push(fromTitle);
  const fromPath = longestSpeakerPhotoMatch(filenameToSearchText(video?.path || ""), photos);
  if (fromPath) candidates.push(fromPath);
  if (config.defaultPoster) candidates.push(config.defaultPoster);
  for (const raw of candidates) {
    const url = resolveGalleryAsset(id, raw);
    if (url) return url;
  }
  return "";
}

function speakerThumbUrls(config, id, video, limit = 3) {
  const photos = speakerPhotosFor(config);
  const seen = new Set();
  const urls = [];
  for (const name of videoSpeakers(video)) {
    const raw = photos[name];
    if (!raw) continue;
    const url = resolveGalleryAsset(id, raw);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
    if (urls.length >= limit) break;
  }
  return urls;
}

function filenameToSearchText(path) {
  const stem = String(path || "").split("/").pop() || "";
  return stem
    .replace(/\.[^.]+$/i, "")
    .replace(/[^\p{L}\p{N}'’]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function longestSpeakerPhotoMatch(text, photos) {
  if (!text) return "";
  const haystack = text.toLowerCase();
  let bestSrc = "";
  let bestLen = 0;
  for (const [name, src] of Object.entries(photos || {})) {
    if (!name) continue;
    const needle = name.toLowerCase();
    if (needle.length > bestLen && haystack.includes(needle)) {
      bestSrc = src;
      bestLen = needle.length;
    }
  }
  return bestSrc;
}

function normName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function monthName(month) {
  const key = Object.keys(MONTH_INDEX).find((name) => MONTH_INDEX[name] === month);
  return key ? MONTH_NAME[key] : "";
}

/** Calendar day from a media basename, when it starts with a real date in this gallery's month. */
function preciseDay(path, year, month) {
  const base = String(path || "").split("/").pop() || "";
  const iso = base.match(/(20\d{2})-(\d{2})-(\d{2})/);
  const compact = !iso && base.match(/(20\d{2})(\d{2})(\d{2})/);
  const hit = iso || compact;
  if (!hit) return 0;
  const y = Number(hit[1]);
  const m = Number(hit[2]);
  const d = Number(hit[3]);
  if (y !== year || m !== month || d < 1 || d > 31) return 0;
  return d;
}

function videoKind(path, presentation = "") {
  const value = String(path || "");
  if (value.startsWith("interviews/")) return "interview";
  const hasSlides = Boolean(String(presentation || "").trim());
  if (value.startsWith("talks/")) return hasSlides ? "talk-slides" : "talk-no-slides";
  return hasSlides ? "video-slides" : "video";
}

/** Names on `videos[].speakers`. The overview filter and poster lookup use this list. */
function videoSpeakers(video) {
  if (!Array.isArray(video?.speakers)) return [];
  return video.speakers.map((name) => String(name || "").replace(/\s+/g, " ").trim()).filter(Boolean);
}

function galleryYearMonth(id) {
  const parts = id.split("/");
  const year = Number(parts[1]);
  const month = MONTH_INDEX[String(parts[2] || "").toLowerCase()] || 0;
  return {
    year,
    month,
    whenKey: year * 100 + month,
    whenLabel: galleryWhen(id),
  };
}

/** Program label such as "Day 1" or "Morning Session". Skip labels that only restate the date. */
function programDay(day) {
  const value = String(day || "").trim();
  if (!value || /\b20\d{2}\b/.test(value)) return "";
  return value;
}

function talksForGallery(config, id) {
  const { year, month, whenKey, whenLabel } = galleryYearMonth(id);
  const event = String(config.page?.heading || config.page?.title || id).trim();
  const href = `/${galleryPrefix(id)}/`;
  const videos = Array.isArray(config.videos) ? config.videos : [];
  const items = [];
  videos.forEach((video, seq) => {
    const title = String(video?.title || "").trim();
    if (!title) return;
    const speakers = videoSpeakers(video);
    const dayNum = preciseDay(video?.path, year, month);
    const monthLabel = monthName(month);
    const dateLabel = dayNum ? `${dayNum} ${monthLabel} ${year}` : whenLabel;
    const session = programDay(video?.day);
    const kind = videoKind(video?.path, video?.presentation);
    const slug = generateVideoId(video);
    items.push({
      title,
      speakers,
      event,
      eventId: id,
      href,
      slug,
      talkHref: `${href}#${slug}`,
      poster: videoPosterUrl(config, id, video),
      thumbs: speakerThumbUrls(config, id, video),
      whenKey,
      whenValue: `${year}-${String(month).padStart(2, "0")}`,
      whenLabel,
      dayNum,
      dateLabel,
      session,
      kind,
      duration: String(video?.duration || "").trim(),
      order: Number(video?.order) || seq + 1,
      seq,
    });
  });
  return items;
}

function isInterviewKind(kind) {
  return kind === "interview";
}

/** Stable key for a talk on an overview: gallery id + videos[].slug. */
function talkKey(item) {
  return `${item.eventId}#${item.slug}`;
}

const WATCH_LIST_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Curated, ordered selections from overview.json "lists".
 * Each video is "galleryId#slug", the same key stamped on the row.
 */
function normalizeWatchLists(raw, items) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error("overview lists must be an array");
  const known = new Set(items.map((item) => talkKey(item)));
  const seenIds = new Set();
  return raw.map((list, index) => {
    if (!list || typeof list !== "object") throw new Error(`lists[${index}] must be an object`);
    const id = String(list.id || "").trim();
    const label = String(list.label || "").trim();
    const description = String(list.description || "").trim();
    if (!WATCH_LIST_ID_RE.test(id)) {
      throw new Error(`lists[${index}].id must be lowercase words separated by hyphens`);
    }
    if (seenIds.has(id)) throw new Error(`duplicate list id: ${id}`);
    seenIds.add(id);
    if (!label) throw new Error(`list ${id}: missing label`);
    if (!description) throw new Error(`list ${id}: missing description`);
    if (!Array.isArray(list.videos) || !list.videos.length) {
      throw new Error(`list ${id}: videos must be a non-empty array`);
    }
    const videos = [];
    const seen = new Set();
    for (const entry of list.videos) {
      const key = String(entry || "").trim();
      if (!known.has(key)) throw new Error(`list ${id}: unknown video "${key}"`);
      if (seen.has(key)) throw new Error(`list ${id}: duplicate video "${key}"`);
      seen.add(key);
      videos.push(key);
    }
    return { id, label, description, videos };
  });
}

function renderWatchLists(lists) {
  if (!lists.length) return "";
  const buttons = [
    `                        <button type="button" data-list="" aria-pressed="true">All videos</button>`,
    ...lists.map(
      (list) =>
        `                        <button type="button" data-list="${escapeAttr(list.id)}" data-label="${escapeAttr(list.label)}" data-description="${escapeAttr(list.description)}" data-videos="${escapeAttr(list.videos.join("|"))}" aria-pressed="false">${escapeText(list.label)}</button>`
    ),
  ].join("\n");
  return `                <div class="watch-lists" id="watchLists">
                    <h2 class="overview-section-title" id="watchListsLabel">Start here</h2>
                    <p class="watch-lists-hint" id="watchListsHint">Short, ordered selections for one audience. The address of this page keeps the selection, so you can send it.</p>
                    <div class="watch-list-scroller">
                        <div class="watch-list-options" role="group" aria-labelledby="watchListsLabel">
${buttons}
                        </div>
                        <span class="watch-list-more" aria-hidden="true"></span>
                    </div>
                </div>
`;
}

function optionList(entries) {
  return entries
    .map(
      ([value, label]) =>
        `                        <option value="${escapeAttr(value)}">${escapeText(label)}</option>`
    )
    .join("\n");
}

function renderTalkRow(item) {
  const speakerLabel = item.speakers.join(" & ");
  const showSpeaker = speakerLabel && normName(speakerLabel) !== normName(item.title);
  const search = [item.title, speakerLabel, item.event, item.dateLabel, item.session, item.whenLabel, item.kind, item.duration]
    .join(" ")
    .toLowerCase();
  const speakerHtml = showSpeaker
    ? `<span class="talk-row-speaker">${escapeText(speakerLabel)}</span><span class="sep" aria-hidden="true">·</span>`
    : "";
  const sessionHtml = item.session
    ? `<span class="sep" aria-hidden="true">·</span><span>${escapeText(item.session)}</span>`
    : "";
  const kindHtml = isInterviewKind(item.kind) ? `<span class="talk-row-kind">Interview</span>` : "";
  const durationHtml = item.duration
    ? `<span class="talk-row-duration">${escapeText(item.duration)}</span>`
    : "";
  const eventHtml = `<a class="talk-row-event" href="${escapeAttr(item.href)}">${escapeText(item.event)}</a>`;
  const thumb = renderTalkThumb(item);
  return `                        <li class="talk-row" data-key="${escapeAttr(talkKey(item))}" data-speakers="${escapeAttr(item.speakers.join("|"))}" data-event="${escapeAttr(item.eventId)}" data-when="${escapeAttr(item.whenValue)}" data-kind="${escapeAttr(item.kind)}" data-search="${escapeAttr(search)}">
                            ${thumb}
                            <div class="talk-row-body">
                                <a class="talk-row-title" href="${escapeAttr(item.talkHref)}">${escapeText(item.title)}</a>
                                <p class="talk-row-meta">${speakerHtml}<span>${escapeText(item.dateLabel)}</span>${sessionHtml}${eventHtml}${kindHtml}${durationHtml}</p>
                            </div>
                        </li>`;
}

function renderTalkThumb(item) {
  const href = escapeAttr(item.talkHref);
  const count = Array.isArray(item.speakers) ? item.speakers.length : 0;
  if (count > 3) {
    return `<a class="talk-row-thumb talk-row-thumb-stack talk-row-thumb-stack--group" href="${href}" tabindex="-1" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><circle cx="22" cy="22" r="10" fill="currentColor" opacity="0.92"/><circle cx="42" cy="24" r="9" fill="currentColor" opacity="0.78"/><path d="M10 50c0-7.732 6.268-14 14-14h4c7.732 0 14 6.268 14 14v2H10z" fill="currentColor" opacity="0.92"/><path d="M34 52c0-6.075 4.925-11 11-11h1c4.971 0 9 4.029 9 9v2H34z" fill="currentColor" opacity="0.72"/></svg></a>`;
  }
  if (count >= 2 && Array.isArray(item.thumbs) && item.thumbs.length === count) {
    const imgs = item.thumbs
      .map(
        (src) =>
          `<img src="${escapeAttr(src)}" alt="" loading="lazy" decoding="async">`
      )
      .join("");
    return `<a class="talk-row-thumb talk-row-thumb-stack talk-row-thumb-stack--count-${count}" href="${href}" tabindex="-1" aria-hidden="true">${imgs}</a>`;
  }
  if (item.poster) {
    return `<a class="talk-row-thumb" href="${href}" tabindex="-1" aria-hidden="true"><img src="${escapeAttr(item.poster)}" alt="" loading="lazy" decoding="async"></a>`;
  }
  return `<a class="talk-row-thumb talk-row-thumb-fallback" href="${href}" tabindex="-1" aria-hidden="true"><span></span></a>`;
}

function renderTalkGroups(items) {
  const groups = [];
  for (const item of items) {
    let group = groups.find((entry) => entry.eventId === item.eventId);
    if (!group) {
      group = { eventId: item.eventId, event: item.event, href: item.href, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups
    .map((group, index) => {
      const count = group.items.length === 1 ? "1 video" : `${group.items.length} videos`;
      const titleId = `talkEventTitle${index}`;
      return `                <section class="talk-event" data-event="${escapeAttr(group.eventId)}" aria-labelledby="${titleId}">
                    <header class="talk-event-head">
                        <h3 class="talk-event-title" id="${titleId}"><a href="${escapeAttr(group.href)}">${escapeText(group.event)}</a></h3>
                        <p class="talk-event-count">${count}</p>
                    </header>
                    <ol class="talk-list">
${group.items.map(renderTalkRow).join("\n")}
                    </ol>
                </section>`;
    })
    .join("\n");
}

function renderTalkCatalog(items, lists = [], options = {}) {
  if (!items.length) return "";
  const speakers = [...new Set(items.flatMap((item) => item.speakers))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  const events = [];
  const seenEvents = new Set();
  for (const item of items) {
    if (seenEvents.has(item.eventId)) continue;
    seenEvents.add(item.eventId);
    events.push([item.eventId, item.event]);
  }
  const dates = [];
  const seenDates = new Set();
  const dated = [...items].sort((a, b) => b.whenKey - a.whenKey);
  for (const item of dated) {
    if (!item.whenValue || seenDates.has(item.whenValue)) continue;
    seenDates.add(item.whenValue);
    dates.push([item.whenValue, item.whenLabel]);
  }
  const kinds = [...new Set(items.map((item) => item.kind))];
  const kindOptions = [
    kinds.includes("talk-slides") ? ["talk-slides", "Talks with slides"] : null,
    kinds.includes("talk-no-slides") ? ["talk-no-slides", "Talks, no slides"] : null,
    kinds.includes("interview") ? ["interview", "Interviews"] : null,
    kinds.includes("video-slides") ? ["video-slides", "Other videos with slides"] : null,
    kinds.includes("video") ? ["video", "Other videos, no slides"] : null,
  ].filter(Boolean);
  const kindField =
    kindOptions.length > 1
      ? `
                    <div class="talk-filter">
                        <label for="talkKind">Kind</label>
                        <select id="talkKind" name="kind">
                        <option value="">All</option>
${optionList(kindOptions)}
                        </select>
                    </div>`
      : "";
  const count = items.length === 1 ? "1 video" : `${items.length} videos`;
  const watchListsHtml = renderWatchLists(lists);
  const sectionLabel = watchListsHtml
    ? `aria-labelledby="watchListsLabel"`
    : `aria-label="Talks"`;
  const transcriptSearch = options.transcriptSearch
    ? `                    <search class="transcript-search" aria-label="Search transcripts">
                        <label for="transcriptQuery">Search transcripts</label>
                        <input type="search" id="transcriptQuery" name="tq" placeholder="Search what was said…" autocomplete="off" spellcheck="false" enterkeyhint="search">
                        <div class="transcript-search-options">
                            <p class="transcript-search-hint">English transcript of every talk. Simple string matching — a result opens that moment.</p>
                            <label class="transcript-match-case" for="transcriptMatchCase">
                                <input type="checkbox" id="transcriptMatchCase" name="tc" value="1">
                                Match case
                            </label>
                        </div>
                    </search>
`
    : "";
  const transcriptResults = options.transcriptSearch
    ? `                    <p class="transcript-search-status" id="transcriptSearchStatus" role="status" aria-live="polite"></p>
                    <div class="transcript-search-results" id="transcriptSearchResults"></div>
`
    : "";
  return `            <section class="talk-catalog" id="talkCatalog" ${sectionLabel}>
                <div class="talk-browse">
${watchListsHtml}                    <search class="talk-filters${kindField ? " has-kind" : ""}" aria-label="Filter talks">
                        <div class="talk-filter talk-filter-query">
                            <label for="talkQuery">Title</label>
                            <input type="search" id="talkQuery" name="q" placeholder="Search titles…" autocomplete="off" spellcheck="false" enterkeyhint="search">
                        </div>
                        <div class="talk-filter">
                            <label for="talkSpeaker">Speaker</label>
                            <select id="talkSpeaker" name="speaker">
                            <option value="">All speakers</option>
${optionList(speakers.map((name) => [name, name]))}
                            </select>
                        </div>
                        <div class="talk-filter">
                            <label for="talkEvent">Event</label>
                            <select id="talkEvent" name="event">
                            <option value="">All events</option>
${optionList(events)}
                            </select>
                        </div>
                        <div class="talk-filter">
                            <label for="talkDate">Date</label>
                            <select id="talkDate" name="date">
                            <option value="">All dates</option>
${optionList(dates)}
                            </select>
                        </div>${kindField}
                    </search>
${transcriptSearch}                    <div class="talk-catalog-tools">
                        <p class="talk-catalog-status" id="talkCatalogStatus" role="status" aria-live="polite">${count}</p>
                        <button type="button" class="talk-filters-clear" id="talkFiltersClear">Clear filters</button>
                    </div>
${transcriptResults}                </div>
                <div class="talk-groups" id="talkGroups">
${renderTalkGroups(items)}
                </div>
                <ol class="talk-list" id="talkFlatList" hidden></ol>
                <p class="talk-empty" id="talkEmpty" hidden>No talks match these filters.</p>
            </section>
`;
}

function renderOverviewCard(card) {
  const poster = card.poster
    ? `<div class="overview-poster"><img src="${escapeAttr(card.poster)}" alt=""></div>`
    : `<div class="overview-poster overview-poster-fallback" aria-hidden="true"><span>${escapeText(card.fallback)}</span></div>`;
  const when = card.org
    ? `<span class="overview-org">${escapeText(card.org)}</span><span class="sep" aria-hidden="true">·</span>${escapeText(card.when)}`
    : escapeText(card.when);
  const blurb = card.subtitle
    ? `\n                            <p class="overview-blurb">${escapeText(card.subtitle)}</p>`
    : "";
  return `                <article class="overview-card">
                    <a class="overview-card-link" href="${escapeAttr(card.href)}">
                        ${poster}
                        <div class="video-info">
                            <h2 class="video-title">${escapeText(card.title)}</h2>${blurb}
                            <p class="video-meta"><span>${when}</span><span class="video-duration">${escapeText(card.countLabel)}</span></p>
                        </div>
                    </a>
                </article>`;
}

function renderOverviewCards(cards) {
  if (!cards.length) {
    return `                <p class="overview-empty">No videos published yet.</p>`;
  }
  return `${cards.map(renderOverviewCard).join("\n")}\n`;
}

/** Gallery cards for /v/confs/ and /v/sessions/. Omitted on /v/, which is the talk filter only. */
function renderOverviewEvents(cards, { withHeading = false } = {}) {
  const heading = withHeading
    ? `                <h2 class="overview-section-title" id="eventsHeading">Events</h2>\n`
    : "";
  return `            <div class="video-container">
${heading}                <div class="video-grid" id="overviewGrid">
${renderOverviewCards(cards)}                </div>
            </div>
`;
}

/** Optional lead copy between the masthead and the video grid. */
function renderOverviewIntro(text) {
  const intro = String(text || "").trim();
  if (!intro) return "";
  return `<p class="overview-intro">${escapeText(intro)}</p>\n`;
}

const SRT_TIME_PAT =
  /(\d{2}:\d{2}:\d{2})[.,](\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2})[.,](\d{3})/;

function srtClockToSeconds(hms, ms) {
  const [h, m, s] = hms.split(":").map(Number);
  return h * 3600 + m * 60 + s + Number(ms) / 1000;
}

function plainCueText(raw) {
  return String(raw || "")
    .replace(/<[^>]+>/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** English cues from one .srt. Times are seconds. */
function parseSrtCues(raw) {
  const cues = [];
  const normalized = String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (const block of normalized.split(/\n{2,}/)) {
    const lines = block.trim().split("\n");
    if (lines.length < 2) continue;
    const timeLine = lines.findIndex((line) => SRT_TIME_PAT.test(line));
    if (timeLine === -1) continue;
    const match = lines[timeLine].match(SRT_TIME_PAT);
    if (!match) continue;
    const text = plainCueText(lines.slice(timeLine + 1).join(" "));
    if (!text) continue;
    const start = Math.round(srtClockToSeconds(match[1], match[2]) * 1000) / 1000;
    cues.push({ start, text });
  }
  return cues;
}

/**
 * One file the /v/ page searches instead of fetching every subtitle.
 * talks[i] describes a video; cues are [talkIndex, startSeconds, text], in file order.
 */
async function buildTranscriptSearchIndex(ids) {
  const talks = [];
  const cues = [];
  for (const id of ids) {
    const config = await loadConfig(id);
    const confDir = galleryDir(id);
    const event = String(config.page?.heading || config.page?.title || id).trim();
    const href = `/${galleryPrefix(id)}/`;
    for (const video of config.videos || []) {
      const title = String(video?.title || "").trim();
      if (!title) continue;
      const talkIndex = talks.length;
      talks.push({
        title,
        event,
        href: `${href}#${generateVideoId(video)}`,
      });
      const rel = englishSubtitleRel(video, confDir);
      if (!rel || isExternal(rel) || rel.startsWith("/")) continue;
      let raw = "";
      try {
        raw = await readFile(join(confDir, ...toPosix(rel).split("/")), "utf8");
      } catch {
        continue;
      }
      for (const cue of parseSrtCues(raw)) cues.push([talkIndex, cue.start, cue.text]);
    }
  }
  return { talks, cues };
}

async function writeTranscriptSearchIndex(ids, opts) {
  const index = await buildTranscriptSearchIndex(ids);
  const json = JSON.stringify(index);
  const dest = join(V_ROOT, "search.json");
  const label = "v/search.json";
  let previous = null;
  try {
    previous = await readFile(dest, "utf8");
  } catch {
    previous = null;
  }
  if (previous === json) {
    console.log(`unchanged ${label} (${index.talks.length} talks, ${index.cues.length} cues)`);
    return;
  }
  if (opts.dryRun) {
    console.log(`[dry-run] would update ${label} (${index.talks.length} talks, ${index.cues.length} cues)`);
    return;
  }
  await writeFile(dest, json, "utf8");
  console.log(`updated  ${label} (${index.talks.length} talks, ${index.cues.length} cues)`);
}

async function cmdOverviewPages(opts) {
  const templateHtml = await loadTemplate(OVERVIEW_TEMPLATE);
  if (!templateHtml.includes(GALLERY_HEADER_MARKER)) {
    throw new Error("overview: template missing gallery header marker");
  }
  if (!templateHtml.includes(OVERVIEW_INTRO_MARKER)) {
    throw new Error("overview: template missing overview intro marker");
  }
  if (!templateHtml.includes(OVERVIEW_CATALOG_MARKER)) {
    throw new Error("overview: template missing overview catalog marker");
  }
  if (!templateHtml.includes(OVERVIEW_EVENTS_MARKER)) {
    throw new Error("overview: template missing overview events marker");
  }
  if (!templateHtml.includes(OVERVIEW_FOOTER_MARKER)) {
    throw new Error("overview: template missing overview footer marker");
  }
  if (!templateHtml.includes(V_SITE_NAV_MARKER)) {
    throw new Error("overview: template missing site nav marker");
  }
  const scopes = overviewScopesFor(opts);
  const all = await findConferences();
  const navCatalog = await buildSiteNavCatalog();
  let updated = 0;
  let unchanged = 0;
  for (const page of OVERVIEW_PAGES) {
    if (!scopes.has(page.scope)) continue;
    if (!existsSync(page.configPath)) {
      throw new Error(`Missing overview config: ${page.configPath}`);
    }
    const overview = JSON.parse(await readFile(page.configPath, "utf8"));
    if (overview.scope !== page.scope) {
      throw new Error(`${page.configPath}: scope must be "${page.scope}"`);
    }
    const pageCopy = overview.page || {};
    const brand = mergeBrand(loadBrand(), overview.brand);
    const title = pageCopy.title || pageCopy.heading || brand.titleFallback || "Videos";
    const description =
      pageCopy.subtitle || pageCopy.description || brand.descriptionFallback || "Presentations and talks.";
    const url = `${SITE_URL}/${page.urlPath}`;
    const ids = all.filter((id) => inOverviewScope(page.scope, id));
    ids.sort((a, b) => gallerySortKey(b) - gallerySortKey(a) || a.localeCompare(b));
    const showEventCards = page.scope !== "all";
    const cards = [];
    const talks = [];
    for (const id of ids) {
      const config = await loadConfig(id);
      const copy = config.page || {};
      const org = galleryOrg(id);
      if (showEventCards) {
        cards.push({
          href: `/${galleryPrefix(id)}/`,
          title: copy.heading || copy.title || id,
          subtitle: copy.subtitle || "",
          poster: galleryPosterUrl(config, id),
          fallback: org || galleryWhen(id),
          org,
          when: galleryWhen(id),
          countLabel: videoCountLabel(config.videos),
        });
      }
      talks.push(...talksForGallery(config, id));
    }
    talks.sort(
      (a, b) =>
        b.whenKey - a.whenKey ||
        (b.dayNum || -1) - (a.dayNum || -1) ||
        a.event.localeCompare(b.event) ||
        Number(isInterviewKind(a.kind)) - Number(isInterviewKind(b.kind)) ||
        a.order - b.order ||
        a.seq - b.seq
    );
    if (page.scope === "all") {
      for (const item of talks) item.talkHref += "&land=card";
    }
    const catalogHtml = renderTalkCatalog(talks, normalizeWatchLists(overview.lists, talks), {
      transcriptSearch: page.scope === "all",
    });
    const eventsHtml = showEventCards
      ? renderOverviewEvents(cards, { withHeading: Boolean(catalogHtml) })
      : "";
    if (page.scope === "all") {
      await writeTranscriptSearchIndex(ids, opts);
    }
    const html = stampSiteNav(
      stampGalleryHeader(
        stampLandingMeta(templateHtml, { title, description, url, brand }),
        pageCopy,
        url
      ),
      { page: pageCopy, pageUrl: url, scope: page.scope, brand, catalog: navCatalog }
    )
      .replace(OVERVIEW_INTRO_MARKER, () => renderOverviewIntro(pageCopy.introduction))
      .replace(OVERVIEW_CATALOG_MARKER, () => catalogHtml)
      .replace(OVERVIEW_EVENTS_MARKER, () => eventsHtml)
      .replace(OVERVIEW_FOOTER_MARKER, () => escapeText(pageCopy.footer || ""));
    const label = `${page.urlPath}index.html`;
    let previous = null;
    try {
      previous = await readFile(page.dest, "utf8");
    } catch {
      previous = null;
    }
    if (previous === html) {
      console.log(`unchanged ${label}`);
      unchanged++;
      continue;
    }
    if (opts.dryRun) {
      console.log(`[dry-run] would update ${label}`);
    } else {
      await mkdir(dirname(page.dest), { recursive: true });
      await writeFile(page.dest, html, "utf8");
      console.log(`updated  ${label}`);
    }
    updated++;
  }
  console.log(
    `\noverview-pages: ${updated} updated, ${unchanged} unchanged` +
      (opts.dryRun ? " (dry-run)" : "")
  );
}

function speakerIconAssetExists(href) {
  if (!href || !href.startsWith("/v/assets/") || href.includes("..")) return false;
  return existsSync(join(SITE_ROOT, href.slice(1)));
}

/** Prefer stamped speakerPhotos icon URLs; else a conventional /v/assets/{Slug}-icon.jpg. */
function resolveSpeakerIcon(name, photos) {
  const fromPhotos = photos.get(name);
  if (fromPhotos && speakerIconAssetExists(fromPhotos)) return fromPhotos;
  const slug = String(name)
    .replace(/['’]/g, "")
    .replace(/\./g, "")
    .replace(/\s+/g, "-");
  const candidate = `/v/assets/${slug}-icon.jpg`;
  if (speakerIconAssetExists(candidate)) return candidate;
  return "";
}

async function buildSpeakersDirectory() {
  const counts = new Map();
  const photos = new Map(Object.entries(loadSpeakerPhotos()));
  for (const id of await findConferences()) {
    const config = await loadConfig(id);
    const galleryPhotos = asPhotoMap(config.speakerPhotos);
    for (const [name, url] of Object.entries(galleryPhotos)) {
      if (!photos.has(name) && String(url || "").startsWith("/v/assets/") && String(url).endsWith("-icon.jpg")) {
        photos.set(name, String(url));
      }
    }
    for (const video of config.videos || []) {
      for (const name of videoSpeakers(video)) {
        if (SPEAKER_PLACEHOLDERS.has(name)) continue;
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
  }
  const speakers = [...counts.keys()].sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" })
  );
  return speakers.map((name) => ({
    name,
    count: counts.get(name) || 0,
    icon: resolveSpeakerIcon(name, photos),
  }));
}

function renderSpeakerDirectory(speakers) {
  if (!speakers.length) return "";
  const cards = speakers
    .map((speaker) => {
      const href = `/v/?speaker=${encodeURIComponent(speaker.name)}`;
      const countLabel = speaker.count === 1 ? "1 talk" : `${speaker.count} talks`;
      const media = speaker.icon
        ? `<img class="speaker-card-icon" src="${escapeAttr(speaker.icon)}" alt="" loading="lazy" decoding="async">`
        : `<span class="speaker-card-fallback" aria-hidden="true">${escapeText(
            speaker.name.trim().charAt(0).toUpperCase() || "?"
          )}</span>`;
      return `                <a class="speaker-card" href="${escapeAttr(href)}">
                    ${media}
                    <span class="speaker-card-name">${escapeText(speaker.name)}</span>
                    <span class="speaker-card-count">${escapeText(countLabel)}</span>
                </a>`;
    })
    .join("\n");
  return `            <div class="speaker-directory" id="speakerDirectory">
${cards}
            </div>
`;
}

async function cmdSpeakersPage(opts) {
  const templateHtml = await loadTemplate(OVERVIEW_TEMPLATE);
  for (const marker of [
    GALLERY_HEADER_MARKER,
    OVERVIEW_INTRO_MARKER,
    OVERVIEW_CATALOG_MARKER,
    OVERVIEW_EVENTS_MARKER,
    OVERVIEW_FOOTER_MARKER,
    V_SITE_NAV_MARKER,
  ]) {
    if (!templateHtml.includes(marker)) {
      throw new Error(`speakers: template missing marker ${marker}`);
    }
  }
  const brand = loadBrand();
  const pageCopy = {
    title: "Speakers",
    heading: "Speakers",
    headingHref: "/v/speakers/",
    subtitle: "People who appear in KERI Foundation videos. Open a name to see their talks.",
    footer: brand.footerFallback || "KERI Foundation • Videos",
  };
  const url = `${SITE_URL}/v/speakers/`;
  const speakers = await buildSpeakersDirectory();
  const directoryHtml = renderSpeakerDirectory(speakers);
  const navCatalog = await buildSiteNavCatalog();
  const html = stampSiteNav(
    stampGalleryHeader(
      stampLandingMeta(templateHtml, {
        title: pageCopy.title,
        description: pageCopy.subtitle,
        url,
        brand,
      }),
      pageCopy,
      url
    ),
    { page: pageCopy, pageUrl: url, scope: "speakers", brand, catalog: navCatalog }
  )
    .replace(OVERVIEW_INTRO_MARKER, "")
    .replace(OVERVIEW_CATALOG_MARKER, () => directoryHtml)
    .replace(OVERVIEW_EVENTS_MARKER, "")
    .replace(OVERVIEW_FOOTER_MARKER, () => escapeText(pageCopy.footer || ""));
  const dest = join(V_ROOT, "speakers", "index.html");
  const label = "v/speakers/index.html";
  let previous = null;
  try {
    previous = await readFile(dest, "utf8");
  } catch {
    previous = null;
  }
  if (previous === html) {
    console.log(`unchanged ${label}`);
    return;
  }
  if (opts.dryRun) {
    console.log(`[dry-run] would update ${label} (${speakers.length} speakers)`);
    return;
  }
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, html, "utf8");
  console.log(`updated  ${label} (${speakers.length} speakers)`);
}

const toPosix = (p) => p.split(sep).join("/");

async function isDir(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

function isSessionsGallery(id) {
  return id.startsWith("sessions/");
}

/** Absolute directory of a gallery (v/confs/ORG/YEAR/month or v/sessions/YEAR/month). */
function galleryDir(id) {
  return isSessionsGallery(id) ? join(V_ROOT, id) : join(CONFS_ROOT, id);
}

/** Site-root prefix used in URLs and verify paths. */
function galleryPrefix(id) {
  return isSessionsGallery(id) ? `v/${id}` : `v/confs/${id}`;
}

async function findConferences() {
  const ids = [];
  if (await isDir(CONFS_ROOT)) {
    for (const org of (await readdir(CONFS_ROOT)).sort()) {
      if (!ORG_RE.test(org) || !(await isDir(join(CONFS_ROOT, org)))) continue;
      for (const year of (await readdir(join(CONFS_ROOT, org))).sort()) {
        if (!YEAR_RE.test(year) || !(await isDir(join(CONFS_ROOT, org, year)))) continue;
        for (const month of (await readdir(join(CONFS_ROOT, org, year))).sort()) {
          if (existsSync(join(CONFS_ROOT, org, year, month, "index.json"))) {
            ids.push(`${org}/${year}/${month}`);
          }
        }
      }
    }
  }
  if (await isDir(SESSIONS_ROOT)) {
    for (const year of (await readdir(SESSIONS_ROOT)).sort()) {
      if (!YEAR_RE.test(year) || !(await isDir(join(SESSIONS_ROOT, year)))) continue;
      for (const month of (await readdir(join(SESSIONS_ROOT, year))).sort()) {
        if (existsSync(join(SESSIONS_ROOT, year, month, "index.json"))) {
          ids.push(`sessions/${year}/${month}`);
        }
      }
    }
  }
  return ids;
}

async function selectedConferences(opts) {
  const all = await findConferences();
  if (!opts.confs.length) return all;
  for (const id of opts.confs) {
    if (!all.includes(id)) throw new Error(`Unknown conference: ${id} (known: ${all.join(", ")})`);
  }
  return opts.confs;
}

async function loadConfig(id) {
  return JSON.parse(await readFile(join(galleryDir(id), "index.json"), "utf8"));
}

/** URL fragment for a talk. videos[].slug is the only source. */
function generateVideoId(video) {
  const slug = String(video?.slug ?? "").trim();
  if (!slug) {
    const title = String(video?.title || "").trim();
    throw new Error(`video is missing slug${title ? `: ${title}` : ""}`);
  }
  return slug;
}

function transcriptsDirOf(config) {
  return typeof config.transcriptsDir === "string" ? config.transcriptsDir.replace(/\/+$/, "") : "";
}

/** True for language-tagged names like `foo.nl.srt` (not the English `foo.srt`). */
function isLanguageSubtitleBasename(name) {
  return /\.[a-z]{2,3}\.srt$/i.test(String(name || ""));
}

/** Escape a string for use inside a RegExp character class / pattern. */
function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Sibling language tracks next to an English subtitle: `foo.srt` → `foo.nl.srt`.
 * Only paths that exist under `confDir` are returned.
 */
function discoverLanguageSubtitlePaths(englishRel, confDir) {
  const en = toPosix(String(englishRel || ""));
  if (!confDir || !en || !/\.srt$/i.test(en)) return [];
  const fileName = basename(en);
  if (isLanguageSubtitleBasename(fileName)) return [];
  const folder = dirname(en);
  const stem = fileName.replace(/\.srt$/i, "");
  const langRe = new RegExp(`^${escapeRegExp(stem)}\\.([a-z]{2,3})\\.srt$`, "i");
  const absDir = join(confDir, folder === "." ? "" : folder);
  if (!existsSync(absDir)) return [];
  try {
    return readdirSync(absDir)
      .filter((name) => langRe.test(name))
      .map((name) => toPosix(folder === "." ? name : `${folder}/${name}`))
      .sort();
  } catch {
    return [];
  }
}

/** From an English basename, find `foo.nl.srt` / `foo.es.srt` keys in a basename index. */
function languageSiblingBasenames(englishBasename, byBase) {
  const name = String(englishBasename || "");
  if (!name || isLanguageSubtitleBasename(name)) return [];
  const stem = name.replace(/\.srt$/i, "");
  const langRe = new RegExp(`^${escapeRegExp(stem)}\\.([a-z]{2,3})\\.srt$`, "i");
  return [...byBase.keys()].filter((base) => langRe.test(base)).sort();
}

/** Collect every subtitle path on a video (`subtitle` + optional `subtitles` map + siblings). */
function collectSubtitlePaths(video, confDir = null) {
  const paths = [];
  const add = (value) => {
    if (!value) return;
    if (typeof value === "string") paths.push(value);
    else if (typeof value === "object" && value.src) paths.push(String(value.src));
  };
  add(video?.subtitle);
  if (video?.subtitles && typeof video.subtitles === "object") {
    for (const value of Object.values(video.subtitles)) add(value);
  }
  const english = englishSubtitleRel(video, confDir);
  if (english) {
    add(english);
    for (const sibling of discoverLanguageSubtitlePaths(english, confDir)) add(sibling);
  }
  return [...new Set(paths.map((p) => toPosix(String(p))))];
}

/** English (or first) subtitle path used for SEO transcript pages. */
function primarySubtitlePath(video, confDir = null) {
  if (video?.subtitles && typeof video.subtitles === "object") {
    const en = video.subtitles.en;
    if (typeof en === "string" && en.trim()) return toPosix(en.trim());
    if (en && typeof en === "object" && en.src) return toPosix(String(en.src));
  }
  const english = englishSubtitleRel(video, confDir);
  if (english) return english;
  if (video?.subtitles && typeof video.subtitles === "object") {
    for (const value of Object.values(video.subtitles)) {
      if (typeof value === "string" && value.trim()) return toPosix(value.trim());
      if (value && typeof value === "object" && value.src) return toPosix(String(value.src));
    }
  }
  return null;
}

function transcriptPageRel(config, video, confDir = null) {
  const dir = transcriptsDirOf(config);
  const subtitle = primarySubtitlePath(video, confDir);
  if (!dir || !subtitle) return null;
  const id = generateVideoId(video);
  if (!id) return null;
  const section = String(subtitle).split("/").slice(-2, -1)[0];
  return section ? `${dir}/${section}/${id}.html` : `${dir}/${id}.html`;
}

function isExternal(href) {
  return /^(https?:)?\/\//i.test(href) || /^(mailto|tel):/i.test(href);
}

/**
 * Every local asset a gallery page reaches: index.json fields plus the same
 * talk / interview / PDF links landing-pages stamps into the nav.
 * Returns [{ kind, label, href }].
 */
function collectRefs(config, confDir = null, galleryId = null) {
  const refs = [];
  const add = (kind, label, href) => {
    if (href && !isExternal(href)) refs.push({ kind, label, href: String(href) });
  };
  const addLocalNav = (item) => {
    const href = String(item?.href || "");
    if (href.startsWith("/v/") || (href && !href.startsWith("/"))) {
      add("nav", item.label, href);
    }
  };

  for (const item of config.page?.nav || []) addLocalNav(item);
  for (const item of transcriptLinkItems(config.page?.transcriptLinks)) addLocalNav(item);
  // Same discovery as landing-pages (talk/interview indexes + concatenated PDF).
  for (const item of discoverTranscriptLinks(confDir, galleryId)) addLocalNav(item);

  if (config.promo) {
    add("promo", "promo video", config.promo.src);
    add("promo", "promo poster", config.promo.poster);
  }
  add("poster", "defaultPoster", config.defaultPoster);
  const photos = speakerPhotosFor(config);
  const photoNames = new Set(Object.keys(asPhotoMap(config.speakerPhotos)));
  for (const video of config.videos || []) {
    for (const name of videoSpeakers(video)) photoNames.add(name);
  }
  for (const name of photoNames) {
    if (photos[name]) add("photo", name, photos[name]);
  }

  const sections = new Set();
  for (const v of config.videos || []) {
    add("video", v.title, v.path);
    add("audio", v.title, v.audio || (v.path ? String(v.path).replace(/\.mp4$/i, ".mp3") : ""));
    for (const sub of collectSubtitlePaths(v, confDir)) add("subtitle", v.title, sub);
    add("slides", v.title, v.presentation);
    add("poster", v.title, v.poster);
    const summaryRel = summaryMarkdownRel(v);
    if (summaryRel && confDir && existsSync(join(confDir, ...summaryRel.split("/")))) {
      add("summary", v.title, summaryRel);
    }
    const page = transcriptPageRel(config, v, confDir);
    if (page) {
      add("transcript", v.title, page);
      sections.add(dirname(page));
    }
  }
  for (const dir of sections) add("transcript", "listing", `${dir}/`);
  return refs;
}

/** Map a reference to a path relative to the site root (e.g. v/confs/KERI/2026/apr/talks/x.mp4). */
function siteRelative(id, href) {
  const clean = href.split(/[?#]/)[0];
  let rel = clean.startsWith("/") ? clean.slice(1) : `${galleryPrefix(id)}/${clean}`;
  rel = toPosix(relative(SITE_ROOT, resolve(SITE_ROOT, rel)));
  if (clean.endsWith("/") || clean === "") rel += "/index.html";
  return rel.replace(/\/\/+/g, "/");
}

async function walkFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkFiles(abs)));
    else out.push(abs);
  }
  return out;
}

function encodePath(rel) {
  return rel.split("/").map(encodeURIComponent).join("/");
}

async function headAll(urls, concurrency = 6) {
  const results = new Map();
  let next = 0;
  async function worker() {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        const res = await fetch(url, { method: "HEAD", redirect: "manual" });
        results.set(url, res.status);
      } catch (err) {
        results.set(url, `error: ${err.cause?.code || err.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

/** Technical limits from VIDEO_SUBMISSION_GUIDE.md (conference talk encodes). */
const VIDEO_SPEC = {
  width: 1280,
  height: 720,
  videoBitrateMin: 1_500_000,
  videoBitrateMax: 2_500_000,
  audioBitrateSoftMin: 128_000,
  audioBitrateHardMin: 96_000,
  audioBitrateMax: 192_000,
  maxBytesPerHour: 1.1 * 1024 ** 3,
  warnBytesPerHour: 1 * 1024 ** 3,
  // 3.1 is the usual ceiling for 720p30; 4.1/4.2 match the guide's 1080p-safe recommendation.
  allowedLevels: new Set([31, 32, 40, 41, 42]),
};

async function assertFfprobe() {
  try {
    await runProcess("ffprobe", ["-version"]);
  } catch (err) {
    if (err.code === "ENOENT") {
      throw new Error(
        "ffprobe is required to check gallery videos. Install ffmpeg (brew install ffmpeg) and retry."
      );
    }
    const tail = (err.stderr || "").trim().split("\n").slice(-4).join("\n");
    throw new Error(`Could not run ffprobe.${tail ? `\n${tail}` : ""}`);
  }
}

async function ffprobeJson(absPath) {
  const out = await runProcess("ffprobe", [
    "-v",
    "quiet",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    absPath,
  ]);
  return JSON.parse(out);
}

/** True when the moov atom appears before mdat (fast start / web-optimized). */
async function mp4MoovBeforeMdat(absPath) {
  const fh = await open(absPath, "r");
  try {
    const size = (await fh.stat()).size;
    let offset = 0;
    let sawMoov = false;
    const hdr = Buffer.alloc(16);
    while (offset + 8 <= size) {
      const { bytesRead } = await fh.read(hdr, 0, 8, offset);
      if (bytesRead < 8) break;
      let boxSize = hdr.readUInt32BE(0);
      const type = hdr.toString("ascii", 4, 8);
      let headerLen = 8;
      if (boxSize === 1) {
        const large = await fh.read(hdr, 0, 8, offset + 8);
        if (large.bytesRead < 8) break;
        boxSize = Number(hdr.readBigUInt64BE(0));
        headerLen = 16;
      } else if (boxSize === 0) {
        boxSize = size - offset;
      }
      if (boxSize < headerLen) break;
      if (type === "moov") sawMoov = true;
      if (type === "mdat") return sawMoov;
      offset += boxSize;
    }
    return sawMoov;
  } finally {
    await fh.close();
  }
}

function stemHasForbiddenChars(filename) {
  const stem = basename(filename, extname(filename));
  const bad = /[ |/\\.]/;
  return bad.test(stem);
}

function evaluateGalleryMp4(probe, { fastStart, filename }) {
  const fails = [];
  const warns = [];
  const formatName = String(probe.format?.format_name || "");
  if (!formatName.split(",").includes("mp4")) {
    fails.push(`container is ${formatName || "unknown"} (want mp4)`);
  }

  const video = (probe.streams || []).find((s) => s.codec_type === "video");
  const audio = (probe.streams || []).find((s) => s.codec_type === "audio");
  if (!video) fails.push("no video stream");
  if (!audio) fails.push("no audio stream");

  if (video) {
    if (video.codec_name !== "h264") fails.push(`video codec ${video.codec_name} (want h264)`);
    if (video.profile !== "High") fails.push(`video profile ${video.profile || "unknown"} (want High)`);
    const level = Number(video.level);
    if (!VIDEO_SPEC.allowedLevels.has(level)) {
      fails.push(
        `video level ${Number.isFinite(level) ? (level / 10).toFixed(1) : "unknown"} (want 3.1–4.2 for web 720p)`
      );
    }
    if (video.width !== VIDEO_SPEC.width || video.height !== VIDEO_SPEC.height) {
      fails.push(`resolution ${video.width || "?"}×${video.height || "?"} (want ${VIDEO_SPEC.width}×${VIDEO_SPEC.height})`);
    }
    const vbr = Number(video.bit_rate);
    if (Number.isFinite(vbr) && vbr > 0) {
      if (vbr < VIDEO_SPEC.videoBitrateMin || vbr > VIDEO_SPEC.videoBitrateMax) {
        fails.push(
          `video bitrate ${(vbr / 1000).toFixed(0)} kbps (want ${VIDEO_SPEC.videoBitrateMin / 1000}–${VIDEO_SPEC.videoBitrateMax / 1000})`
        );
      }
    } else {
      warns.push("video bitrate missing from probe");
    }
  }

  if (audio) {
    if (audio.codec_name !== "aac") fails.push(`audio codec ${audio.codec_name} (want aac)`);
    if (Number(audio.channels) !== 2 && audio.channel_layout !== "stereo") {
      fails.push(`audio channels ${audio.channel_layout || audio.channels || "unknown"} (want stereo)`);
    }
    const abr = Number(audio.bit_rate);
    if (Number.isFinite(abr) && abr > 0) {
      if (abr < VIDEO_SPEC.audioBitrateHardMin || abr > VIDEO_SPEC.audioBitrateMax) {
        fails.push(
          `audio bitrate ${(abr / 1000).toFixed(0)} kbps (want ${VIDEO_SPEC.audioBitrateSoftMin / 1000}–${VIDEO_SPEC.audioBitrateMax / 1000})`
        );
      } else if (abr < VIDEO_SPEC.audioBitrateSoftMin) {
        warns.push(
          `audio bitrate ${(abr / 1000).toFixed(0)} kbps (guide ${VIDEO_SPEC.audioBitrateSoftMin / 1000}–${VIDEO_SPEC.audioBitrateMax / 1000}; ok for speech)`
        );
      }
    }
  }

  const duration = Number(probe.format?.duration);
  const size = Number(probe.format?.size);
  if (Number.isFinite(duration) && duration > 0 && Number.isFinite(size) && size > 0) {
    const perHour = size / (duration / 3600);
    const mbPerHour = perHour / 1024 ** 2;
    if (perHour > VIDEO_SPEC.maxBytesPerHour) {
      fails.push(`size ${mbPerHour.toFixed(0)} MB/hour (max ~${(VIDEO_SPEC.maxBytesPerHour / 1024 ** 2).toFixed(0)} MB/hour)`);
    } else if (perHour > VIDEO_SPEC.warnBytesPerHour) {
      warns.push(`size ${mbPerHour.toFixed(0)} MB/hour (ideal under 1024 MB/hour)`);
    }
  }

  if (!fastStart) fails.push("not fast-start (moov after mdat; enable web-optimized / -movflags +faststart)");
  if (stemHasForbiddenChars(filename)) {
    fails.push(`filename stem has forbidden characters (no spaces, |, /, \\, or . before the extension)`);
  }

  return { fails, warns };
}

async function checkGalleryVideos(opts) {
  await assertFfprobe();
  let problems = 0;
  let checked = 0;
  let skipped = 0;
  for (const id of await selectedConferences(opts)) {
    const config = await loadConfig(id);
    const videos = (config.videos || []).filter((v) => v.path && /\.mp4$/i.test(String(v.path).split(/[?#]/)[0]));
    console.log(`\n== ${id}  video encode (${videos.length} gallery mp4 path(s))`);
    if (!videos.length) {
      console.log("  no gallery mp4 paths");
      continue;
    }
    for (const v of videos) {
      const rel = siteRelative(id, v.path);
      const abs = join(SITE_ROOT, rel);
      if (!existsSync(abs)) {
        skipped++;
        console.log(`  skip   ${rel}  (missing locally)`);
        continue;
      }
      checked++;
      try {
        const probe = await ffprobeJson(abs);
        const fastStart = await mp4MoovBeforeMdat(abs);
        const { fails, warns } = evaluateGalleryMp4(probe, { fastStart, filename: basename(rel) });
        for (const w of warns) console.log(`  WARN   ${rel}  ${w}`);
        if (fails.length) {
          problems += fails.length;
          for (const f of fails) console.log(`  FAIL   ${rel}  ${f}`);
        } else {
          console.log(`  OK     ${rel}`);
        }
      } catch (err) {
        problems++;
        console.log(`  FAIL   ${rel}  could not probe (${err.message || err})`);
      }
    }
  }
  return { problems, checked, skipped };
}

async function cmdVerifyVideos(opts) {
  const { problems, checked, skipped } = await checkGalleryVideos(opts);
  console.log(`\nverify-videos: checked ${checked}, skipped ${skipped} missing`);
  if (problems) {
    console.log(`${problems} problem(s) found.`);
    process.exit(1);
  }
  console.log("verify-videos: OK");
}

/** Site-root-relative paths under a gallery that nothing in index.json points at. */
async function unreferencedFiles(id, config, confDir, referenced) {
  const transcriptsDir = transcriptsDirOf(config);
  return (await walkFiles(confDir))
    .map((abs) => toPosix(relative(SITE_ROOT, abs)))
    .filter((rel) => !IGNORED_FILES.has(rel.split("/").pop()))
    .filter((rel) => !referenced.has(rel))
    .filter((rel) => !(transcriptsDir && rel.startsWith(`${galleryPrefix(id)}/${transcriptsDir}/`) && rel.endsWith(".html")));
}

async function cmdUnused(opts) {
  let total = 0;
  for (const id of await selectedConferences(opts)) {
    const config = await loadConfig(id);
    const confDir = galleryDir(id);
    const referenced = new Set();
    for (const ref of collectRefs(config, confDir, id)) {
      referenced.add(siteRelative(id, ref.href));
    }
    const unreferenced = await unreferencedFiles(id, config, confDir, referenced);
    if (!unreferenced.length) continue;
    console.log(`\n== ${id}`);
    for (const rel of unreferenced) console.log(`  unused  ${rel}`);
    total += unreferenced.length;
  }
  if (!total) {
    console.log("unused: none");
    return;
  }
  console.log(`\nunused: ${total} file(s)`);
}

async function cmdVerify(opts) {
  let problems = 0;
  for (const id of await selectedConferences(opts)) {
    const config = await loadConfig(id);
    const confDir = galleryDir(id);
    const refs = collectRefs(config, confDir, id);
    console.log(`\n== ${id}  (${(config.videos || []).length} videos, ${refs.length} local references)`);

    const referenced = new Set();
    const missing = [];
    for (const ref of refs) {
      const rel = siteRelative(id, ref.href);
      referenced.add(rel);
      if (!existsSync(join(SITE_ROOT, rel))) missing.push({ ...ref, rel });
    }
    for (const m of missing) console.log(`  MISSING ${m.kind.padEnd(10)} ${m.rel}   (${m.label})`);
    problems += missing.length;

    const unreferenced = await unreferencedFiles(id, config, confDir, referenced);
    for (const rel of unreferenced) console.log(`  unused  ${rel}`);

    if (!missing.length) console.log("  all referenced files present locally");

    if (opts.remote) {
      const urls = [`${opts.remote}/${galleryPrefix(id)}/`, ...[...referenced].map((rel) => `${opts.remote}/${encodePath(rel)}`)];
      const results = await headAll([...new Set(urls)]);
      let bad = 0;
      for (const [url, status] of results) {
        if (status !== 200) {
          bad++;
          console.log(`  REMOTE ${status}  ${decodeURIComponent(url)}`);
        }
      }
      console.log(bad ? `  remote: ${bad} of ${results.size} URLs not OK` : `  remote: all ${results.size} URLs return 200`);
      problems += bad;
    }
  }
  if (problems) {
    console.log(`\n${problems} problem(s) found.`);
    process.exit(1);
  }
  console.log("\nverify: OK");
}

/** Pre-/v/ site path of a gallery: confs/ORG/YEAR/month or vids/YEAR/month. */
function legacyGalleryPrefix(id) {
  return isSessionsGallery(id) ? `vids/${id.slice("sessions/".length)}` : `confs/${id}`;
}

/** Session transcript PDFs were named after the old id (vids-2026-jul-Transcripts.pdf). */
function legacySiteRel(id, rel) {
  const inside = rel.slice(galleryPrefix(id).length);
  const renamed = isSessionsGallery(id)
    ? inside.replace(/\/sessions-(\d{4}-[a-z]{3}-Transcripts\.pdf)$/i, "/vids-$1")
    : inside;
  return `${legacyGalleryPrefix(id)}${renamed}`;
}

/** old path → new path pairs from scripts/legacy-redirects.tsv (paths without leading slash). */
async function readLegacyRedirects() {
  if (!existsSync(LEGACY_REDIRECTS_FILE)) return [];
  const pairs = [];
  for (const raw of (await readFile(LEGACY_REDIRECTS_FILE, "utf8")).split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const cols = line.split("\t").map((col) => col.trim()).filter(Boolean);
    if (cols.length !== 2) throw new Error(`Bad line in ${LEGACY_REDIRECTS_FILE}: ${raw}`);
    pairs.push({ from: cols[0].replace(/^\/+/, ""), to: cols[1].replace(/^\/+/, ""), label: "legacy" });
  }
  return pairs;
}

/**
 * Old /confs/ and /vids/ URLs must answer with one 301 straight to the /v/ URL,
 * and that URL must return 200. Cases: every file each gallery page references
 * (under its old prefix) plus scripts/legacy-redirects.tsv.
 */
async function cmdCheckRedirects(opts) {
  const base = (opts.remote || SITE_URL).replace(/\/+$/, "");
  const cases = await readLegacyRedirects();
  const seen = new Set(cases.map((c) => c.from));
  for (const id of await selectedConferences(opts)) {
    const config = await loadConfig(id);
    const confDir = galleryDir(id);
    const rels = new Set([`${galleryPrefix(id)}/index.html`, `${galleryPrefix(id)}/index.json`]);
    for (const ref of collectRefs(config, confDir, id)) {
      const rel = siteRelative(id, ref.href);
      if (rel.startsWith(`${galleryPrefix(id)}/`)) rels.add(rel);
    }
    for (const rel of rels) {
      const to = rel.replace(/(^|\/)index\.html$/, "$1");
      const from = legacySiteRel(id, to);
      if (seen.has(from)) continue;
      seen.add(from);
      cases.push({ from, to, label: id });
    }
  }

  const toUrl = (path) => {
    const [pathPart, hash] = path.split("#");
    return `${base}/${encodePath(pathPart)}${hash === undefined ? "" : `#${hash}`}`;
  };
  const decodedTarget = (url) => {
    const u = new URL(url);
    return decodeURIComponent(u.pathname) + (u.hash ? decodeURIComponent(u.hash) : "");
  };

  console.log(`check-redirects: ${cases.length} old URLs against ${base}`);
  let bad = 0;
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const c = cases[next++];
      const fromUrl = toUrl(c.from);
      const expected = decodedTarget(toUrl(c.to));
      try {
        const res = await fetch(fromUrl, { method: "HEAD", redirect: "manual" });
        const location = res.headers.get("location");
        if (res.status !== 301 || !location) {
          bad++;
          console.log(`  ${res.status} (want 301)  /${c.from}`);
          continue;
        }
        const target = new URL(location, fromUrl).href;
        if (decodedTarget(target) !== expected) {
          bad++;
          console.log(`  WRONG  /${c.from}\n         → ${decodedTarget(target)}\n    want → ${expected}`);
          continue;
        }
        const final = await fetch(target.split("#")[0], { method: "HEAD", redirect: "manual" });
        if (final.status !== 200) {
          bad++;
          console.log(`  TARGET ${final.status}  /${c.from} → ${expected}`);
        }
      } catch (err) {
        bad++;
        console.log(`  error: ${err.cause?.code || err.message}  /${c.from}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  if (bad) {
    console.log(`\ncheck-redirects: ${bad} of ${cases.length} old URLs not OK`);
    process.exit(1);
  }
  console.log(`check-redirects: all ${cases.length} old URLs redirect once to a working /v/ URL`);
}

async function readSources() {
  if (!existsSync(SOURCES_FILE)) return [];
  const lines = (await readFile(SOURCES_FILE, "utf8")).split("\n");
  const sources = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(\S+)\s+(.+)$/);
    if (!m) throw new Error(`Bad line in ${SOURCES_FILE}: ${raw}`);
    const target = normalizeGalleryId(m[1]);
    const source = m[2].trim().replace(/^~(?=\/)/, homedir());
    const parts = target.split("/");
    let conf;
    let folder;
    if (parts[0] === "sessions") {
      if (parts.length < 4 || !YEAR_RE.test(parts[1])) {
        throw new Error(
          `Target must be sessions/<YEAR>/<month>/<folder> (e.g. sessions/2026/jul/talks): ${target}`
        );
      }
      conf = parts.slice(0, 3).join("/");
      folder = parts.slice(3).join("/");
    } else if (parts.length < 4) {
      throw new Error(
        `Target must be <gallery id>/<folder> (e.g. KERI/2026/apr/talks or sessions/2026/jul/talks): ${target}`
      );
    } else {
      conf = parts.slice(0, 3).join("/");
      folder = parts.slice(3).join("/");
    }
    sources.push({ conf, folder, source });
  }
  return sources;
}

async function sameContent(a, b) {
  if (!existsSync(b)) return false;
  const [x, y] = await Promise.all([readFile(a), readFile(b)]);
  return x.equals(y);
}

/** Index .srt files under a source tree by basename (first match wins). */
async function indexSrtByBasename(root) {
  const byBase = new Map();
  for (const abs of await walkFiles(root)) {
    if (!abs.toLowerCase().endsWith(".srt")) continue;
    const base = abs.split(sep).pop();
    if (base && !byBase.has(base)) byBase.set(base, abs);
  }
  return byBase;
}

/**
 * Spoken-word podcast MP3. Mono 44.1 kHz at 64 kbps CBR (about 28 MB per hour)
 * matches the yearly gallery files. The 80 Hz highpass drops rumble so those
 * bits stay on the voice. LAME compression_level 0 is the slowest,
 * highest-effort encode; this runs only when the MP3 is missing.
 */
const PODCAST_MP3_BITRATE = "64k";
const PODCAST_MP3_RATE = "44100";

function metaText(value) {
  return String(value || "")
    .replace(/[\r\n\0]/g, " ")
    .trim();
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Local `talks/foo.mp4` → `talks/foo.mp3`, or null when this video is not an MP4. */
function siblingPodcastPair(video) {
  const media = toPosix(String(video?.path || "").trim()).split(/[?#]/)[0];
  if (!media || isExternal(media) || !/\.mp4$/i.test(media)) return null;
  const mp3 = media.replace(/\.mp4$/i, ".mp3");
  if (typeof video?.audio === "string" && video.audio.trim()) {
    const override = toPosix(video.audio.trim()).split(/[?#]/)[0];
    if (override !== mp3) return null;
  }
  return { mp4: media, mp3 };
}

function absInGallery(confDir, rel) {
  const clean = toPosix(rel);
  const abs = clean.startsWith("/")
    ? resolve(SITE_ROOT, ...clean.slice(1).split("/").filter(Boolean))
    : resolve(confDir, ...clean.split("/").filter(Boolean));
  const root = resolve(confDir);
  if (abs !== root && !abs.startsWith(root + sep)) return null;
  return abs;
}

function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function clockSeconds(stamp) {
  const match = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(stamp);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function runProcess(cmd, args, onStdoutLine) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    let stdoutBuf = "";
    let stderr = "";
    child.stdout.on("data", (buf) => {
      if (!onStdoutLine) {
        out.push(buf);
        return;
      }
      stdoutBuf += buf.toString();
      let nl;
      while ((nl = stdoutBuf.indexOf("\n")) !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (line) onStdoutLine(line);
      }
    });
    child.stderr.on("data", (buf) => {
      stderr += buf.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolvePromise(Buffer.concat(out).toString());
      else {
        const err = new Error(`${cmd} exited ${code}`);
        err.stderr = stderr;
        err.exitCode = code;
        reject(err);
      }
    });
  });
}

async function assertFfmpegHasLame() {
  let help = "";
  try {
    help = await runProcess("ffmpeg", ["-hide_banner", "-encoders"]);
  } catch (err) {
    if (err.code === "ENOENT") {
      throw new Error("ffmpeg is required to build podcast MP3s. Install it (brew install ffmpeg) and retry.");
    }
    const tail = (err.stderr || "").trim().split("\n").slice(-4).join("\n");
    throw new Error(`Could not run ffmpeg.${tail ? `\n${tail}` : ""}`);
  }
  if (!/\blibmp3lame\b/.test(help)) {
    throw new Error("ffmpeg has no libmp3lame encoder. Install an ffmpeg build with LAME.");
  }
}

async function encodePodcastMp3(src, dest, { title, album }) {
  const part = `${dest}.part`;
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostats",
    "-progress",
    "pipe:1",
    "-y",
    "-i",
    src,
    "-vn",
    "-map",
    "0:a:0",
    "-map_metadata",
    "-1",
    "-af",
    "aformat=channel_layouts=mono,highpass=f=80",
    "-ac",
    "1",
    "-ar",
    PODCAST_MP3_RATE,
    "-c:a",
    "libmp3lame",
    "-b:a",
    PODCAST_MP3_BITRATE,
    "-compression_level",
    "0",
    "-write_xing",
    "1",
    "-id3v2_version",
    "3",
  ];
  if (title) args.push("-metadata", `title=${title}`);
  if (album) args.push("-metadata", `album=${album}`);
  args.push("-f", "mp3", part);
  let mark = 0;
  try {
    await mkdir(dirname(dest), { recursive: true });
    await runProcess("ffmpeg", args, (line) => {
      if (!line.startsWith("out_time=")) return;
      const sec = clockSeconds(line.slice("out_time=".length));
      if (sec == null) return;
      const bucket = Math.floor(sec / 600);
      if (bucket > mark) {
        mark = bucket;
        console.log(`    ${formatClock(sec)}`);
      }
    });
    await rename(part, dest);
  } catch (err) {
    await unlink(part).catch(() => {});
    throw err;
  }
}

async function cmdAudio(opts) {
  const jobs = [];
  for (const id of await selectedConferences(opts)) {
    const config = await loadConfig(id);
    const confDir = galleryDir(id);
    const album = metaText(config.page?.heading || config.page?.title || id);
    const seen = new Set();
    let present = 0;
    let missingMp4 = 0;
    const pending = [];
    const notes = [];
    for (const video of config.videos || []) {
      const pair = siblingPodcastPair(video);
      if (!pair || seen.has(pair.mp3)) continue;
      seen.add(pair.mp3);
      const src = absInGallery(confDir, pair.mp4);
      const dest = absInGallery(confDir, pair.mp3);
      if (!src || !dest) {
        notes.push(`  skip (path escapes gallery): ${pair.mp4}`);
        continue;
      }
      if (existsSync(dest)) {
        present++;
        continue;
      }
      if (!existsSync(src)) {
        missingMp4++;
        notes.push(`  skip (mp4 not on disk): ${pair.mp4}`);
        continue;
      }
      pending.push({
        id,
        src,
        dest,
        label: pair.mp3,
        title: metaText(video.title),
        album,
      });
    }
    console.log(
      `\n== ${id}  (${pending.length} to encode, ${present} present, ${missingMp4} missing mp4)`
    );
    for (const note of notes) console.log(note);
    if (opts.dryRun) {
      for (const job of pending) console.log(`  [dry-run] ${job.label}`);
    }
    jobs.push(...pending);
  }

  if (!jobs.length) {
    console.log("\naudio: nothing to encode");
    return;
  }
  if (opts.dryRun) {
    console.log(`\naudio: ${jobs.length} file(s) would be encoded`);
    return;
  }

  await assertFfmpegHasLame();
  for (const job of jobs) {
    console.log(`  encoding ${job.id}/${job.label}`);
    try {
      await encodePodcastMp3(job.src, job.dest, job);
    } catch (err) {
      const tail = (err.stderr || err.message || "").trim().split("\n").slice(-8).join("\n");
      throw new Error(`Failed to encode ${job.id}/${job.label}${tail ? `\n${tail}` : ""}`);
    }
    const size = (await stat(job.dest)).size;
    console.log(`  wrote ${job.label} (${formatBytes(size)})`);
  }
  console.log(`\naudio: ${jobs.length} file(s) encoded`);
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Public URL for a site-root path. index.html is the directory URL. */
function locForSiteRel(rel) {
  const withSlash = rel.replace(/\/index\.html$/, "/");
  const path = withSlash.split("/").map((part) => encodeURIComponent(part)).join("/");
  return `${SITE_URL}/${path}`;
}

async function lastmodOf(abs) {
  return (await stat(abs)).mtime.toISOString().slice(0, 10);
}

/**
 * Overview, gallery, transcript index, and transcript HTML URLs under /v/.
 * Media, slides, and PDFs stay out: those are not the pages we want crawled for text.
 */
async function sitemapEntries() {
  const entries = new Map();
  const addFile = async (siteRel) => {
    const abs = join(SITE_ROOT, siteRel);
    if (!existsSync(abs)) return;
    const loc = locForSiteRel(siteRel);
    const lastmod = await lastmodOf(abs);
    const prev = entries.get(loc);
    if (!prev || lastmod > prev.lastmod) entries.set(loc, { loc, lastmod });
  };

  for (const page of OVERVIEW_PAGES) await addFile(`${page.urlPath}index.html`);
  await addFile("v/speakers/index.html");
  for (const id of await findConferences()) {
    await addFile(`${galleryPrefix(id)}/index.html`);
    const config = await loadConfig(id);
    const confDir = galleryDir(id);
    for (const ref of collectRefs(config, confDir, id)) {
      if (ref.kind !== "transcript") continue;
      await addFile(siteRelative(id, ref.href));
    }
  }
  return [...entries.values()].sort((a, b) => a.loc.localeCompare(b.loc));
}

function renderSitemap(entries) {
  const urls = entries
    .map(
      (entry) =>
        `  <url>\n    <loc>${xmlEscape(entry.loc)}</loc>\n    <lastmod>${entry.lastmod}</lastmod>\n  </url>`
    )
    .join("\n");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urls}\n` +
    `</urlset>\n`
  );
}

async function cmdSitemap(opts) {
  if (opts.confs.length) {
    console.log("sitemap: writing the full /v/ tree (--conf does not limit this)");
  }
  const dest = join(V_ROOT, "sitemap.xml");
  const rel = toPosix(relative(SITE_ROOT, dest));
  const entries = await sitemapEntries();
  if (!entries.length) {
    console.log(`sitemap: no pages, skipped ${rel}`);
    return;
  }
  const xml = renderSitemap(entries);
  let previous = null;
  if (existsSync(dest)) previous = await readFile(dest, "utf8");
  if (previous === xml) {
    console.log(`unchanged ${rel} (${entries.length} urls)`);
    return;
  }
  if (opts.dryRun) {
    console.log(`[dry-run] would update ${rel} (${entries.length} urls)`);
    return;
  }
  await writeFile(dest, xml, "utf8");
  console.log(`updated  ${rel} (${entries.length} urls)`);
}

async function cmdSyncSubtitles(opts) {
  const confs = await selectedConferences(opts);
  const sources = (await readSources()).filter((s) => confs.includes(s.conf));
  if (!sources.length) {
    console.log("Subtitles are edited in place under the gallery folders (no external sources).");
    return;
  }
  let copied = 0;
  for (const { conf, folder, source } of sources) {
    console.log(`\n== ${conf}/${folder}  ←  ${source}`);
    if (!(await isDir(source))) {
      console.log("  source folder not found, skipped");
      continue;
    }
    const config = await loadConfig(conf);
    const byBase = await indexSrtByBasename(source);
    const wanted = new Set(
      (config.videos || [])
        .flatMap((v) => collectSubtitlePaths(v))
        .filter((s) => s && dirname(s) === folder)
        .map((s) => s.slice(folder.length + 1))
    );
    // Also pull sibling language tracks (`foo.nl.srt`) present in the source tree.
    for (const name of [...wanted]) {
      if (isLanguageSubtitleBasename(name)) continue;
      for (const sibling of languageSiblingBasenames(name, byBase)) wanted.add(sibling);
    }
    let unchanged = 0;
    for (const name of [...wanted].sort()) {
      const src = byBase.get(name) || null;
      const dest = join(galleryDir(conf), folder, name);
      if (!src) {
        console.log(`  not in source: ${name}`);
        continue;
      }
      if (await sameContent(src, dest)) {
        unchanged++;
        continue;
      }
      console.log(`  ${opts.dryRun ? "[dry-run] " : ""}${existsSync(dest) ? "update" : "new"}: ${name}`);
      if (!opts.dryRun) {
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(src, dest);
      }
      copied++;
    }
    console.log(`  ${unchanged} unchanged`);
  }
  console.log(`\nsync-subtitles: ${copied} file(s) ${opts.dryRun ? "would be " : ""}copied`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  switch (opts.command) {
    case "list":
      for (const id of await selectedConferences(opts)) console.log(id);
      break;
    case "landing-pages":
      await cmdLandingPages(opts);
      await cmdOverviewPages(opts);
      await cmdSpeakersPage(opts);
      break;
    case "sync-subtitles":
      await cmdSyncSubtitles(opts);
      break;
    case "audio":
      await cmdAudio(opts);
      break;
    case "verify":
      await cmdVerify(opts);
      break;
    case "unused":
      await cmdUnused(opts);
      break;
    case "verify-videos":
      await cmdVerifyVideos(opts);
      break;
    case "sitemap":
      await cmdSitemap(opts);
      break;
    case "check-redirects":
      await cmdCheckRedirects(opts);
      break;
    default:
      console.log(
        "Usage: node scripts/confs.mjs <list|landing-pages|sync-subtitles|audio|verify|unused|verify-videos|sitemap|check-redirects> [--conf ORG/YEAR/month|sessions/YEAR/month] [--dry-run] [--remote URL]"
      );
      process.exit(opts.command ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
