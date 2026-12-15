#!/usr/bin/env node
// Bouwstap voor Funding Watch DFZ: opschonen, controleren, agenda- en CSV-bestand maken.
//
//   node scripts/build.mjs           verlopen calls naar archief, controleren, bestanden schrijven
//   node scripts/build.mjs --check   alleen controleren (gebruikt door GitHub Actions)
//
// Stopt met code 1 als de controle faalt. Er wordt dan niets geschreven.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK_ONLY = process.argv.includes("--check");
const p = (f) => join(ROOT, f);
const readJson = (f) => JSON.parse(readFileSync(p(f), "utf8"));

const profile = readJson("config/profile.json");
const active = readJson("data/opportunities.json");
const archive = readJson("data/archive.json");
let meta = {};
try { meta = readJson("data/meta.json"); } catch { /* eerste keer */ }

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());

// ---------- verlopen deadlines naar het archief ----------
const moved = [];
if (!CHECK_ONLY) {
  active.items = active.items.filter((i) => {
    const passed = i.status !== "Doorlopend" && i.deadline && i.deadline < today;
    if (!passed && i.status !== "Gesloten") return true;
    archive.items.push({ ...i, status: "Gesloten" });
    moved.push(i.id);
    return false;
  });
}

// ---------- controle ----------
const V = profile.vocabularies;
const errors = [], warnings = [];
const FIELDS = ["id", "name", "funder", "scope", "type", "lines", "topics", "fit", "uu", "hu", "eligibilityNote",
  "summary", "why", "budget", "status", "opens", "deadline", "deadlineConfirmed", "deadlineStage", "phases",
  "partnersRequired", "partnersNote", "recurrence", "url", "pecpId", "added", "lastVerified"];
const validDate = (s) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

function check(i, where) {
  const err = (m) => errors.push(`${where} id ${i.id ?? "?"}: ${m}`);
  for (const f of FIELDS) if (!(f in i)) err(`veld "${f}" ontbreekt`);
  for (const f of Object.keys(i)) if (!FIELDS.includes(f)) err(`onbekend veld "${f}"`);
  if (!Number.isInteger(i.id)) err("id moet een geheel getal zijn");
  if (i.pecpId !== null && !Number.isInteger(i.pecpId)) err("pecpId moet een getal of null zijn");
  for (const f of ["name", "funder", "summary", "why", "url"]) if (typeof i[f] !== "string" || !i[f].trim()) err(`"${f}" mag niet leeg zijn`);
  const one = (f, list) => { if (!list.includes(i[f])) err(`${f} "${i[f]}" staat niet in de lijst`); };
  const many = (f, list) => {
    if (!Array.isArray(i[f]) || !i[f].length) return err(`${f} moet minstens één waarde hebben`);
    for (const v of i[f]) if (!list.includes(v)) err(`${f} "${v}" staat niet in de lijst`);
  };
  one("scope", V.scope); one("type", V.type); one("fit", V.fit); one("uu", V.eligibility); one("hu", V.eligibility);
  one("status", V.status); one("deadlineStage", V.deadlineStage); one("phases", V.phases); one("recurrence", V.recurrence);
  many("lines", V.lines); many("topics", V.topics);
  if (i.uu === "Nee" && i.hu === "Nee") err("noch UU noch HU kan meedoen; hoort niet op deze lijst");
  for (const f of ["deadlineConfirmed", "partnersRequired"]) if (typeof i[f] !== "boolean") err(`${f} moet true of false zijn`);
  for (const f of ["partnersNote", "eligibilityNote"]) if (typeof i[f] !== "string") err(`${f} moet tekst zijn`);
  for (const f of ["deadline", "opens", "lastVerified"]) if (i[f] !== null && !validDate(i[f])) err(`${f} moet JJJJ-MM-DD of null zijn`);
  if (!validDate(i.added)) err("added moet JJJJ-MM-DD zijn");
  if (i.deadline === null && !["Doorlopend", "Gesloten"].includes(i.status)) err('deadline mag alleen null zijn bij "Doorlopend"');
  if (i.deadline === null && i.deadlineConfirmed) err("deadlineConfirmed is true zonder deadline");
  if (!/^https:\/\/\S+$/.test(i.url ?? "")) err("url moet met https:// beginnen, zonder spaties");
  if (i.budget !== null) {
    const b = i.budget;
    for (const k of ["min", "max"]) if (b[k] !== null && !(typeof b[k] === "number" && b[k] >= 0)) err(`budget.${k} moet een getal of null zijn`);
    if (!V.currency.includes(b.currency)) err(`valuta "${b.currency}" staat niet in de lijst`);
    if (b.min && b.max && b.min > b.max) err("budget.min is groter dan budget.max");
  }
  if (where === "actief" && i.deadline && i.deadline < today && i.status !== "Doorlopend") err(`deadline ${i.deadline} is voorbij; hoort in het archief`);
}
active.items.forEach((i) => check(i, "actief"));
archive.items.forEach((i) => check(i, "archief"));

const ids = new Set(), names = new Set();
for (const i of [...active.items, ...archive.items]) { if (ids.has(i.id)) errors.push(`id ${i.id} komt dubbel voor`); ids.add(i.id); }
for (const i of active.items) {
  const k = `${i.funder}|${i.name}`.toLowerCase();
  if (names.has(k)) errors.push(`id ${i.id}: zelfde financier en naam als een andere actieve call`);
  names.add(k);
}
const stale = active.items.filter((i) => i.status === "Doorlopend" && i.deadline && i.deadline < today).map((i) => i.id);
if (stale.length) warnings.push(`doorlopende calls met een verlopen datum (bijwerken of null maken): ${stale.join(", ")}`);
const never = active.items.filter((i) => i.lastVerified === null).map((i) => i.id);
if (never.length) warnings.push(`nooit bij de bron gecontroleerd: ${never.join(", ")}`);
const unclear = active.items.filter((i) => i.uu === "Nagaan" || i.hu === "Nagaan").map((i) => i.id);
if (unclear.length) warnings.push(`positie van UU of HU nog uit te zoeken: ${unclear.join(", ")}`);

if (errors.length) {
  console.error(`Controle mislukt, ${errors.length} fout(en):\n  - ${errors.join("\n  - ")}`);
  process.exit(1);
}
warnings.forEach((w) => console.warn("let op: " + w));
console.log(`In orde: ${active.items.length} actief, ${archive.items.length} in het archief.`);
if (CHECK_ONLY) process.exit(0);

// ---------- wegschrijven ----------
active.items.sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.id - b.id);
archive.items.sort((a, b) => (b.deadline ?? "").localeCompare(a.deadline ?? "") || b.id - a.id);
const dump = (o) => JSON.stringify(o, null, 1) + "\n";
writeFileSync(p("data/opportunities.json"), dump(active));
writeFileSync(p("data/archive.json"), dump(archive));
if (moved.length) console.log(`Naar het archief: ${moved.join(", ")}`);

const can = (v) => v === "Aanvrager" || v === "Partner";
meta = {
  ...meta,
  lastBuild: new Date().toISOString(),
  activeCount: active.items.length,
  archiveCount: archive.items.length,
  uuCount: active.items.filter((i) => can(i.uu)).length,
  huCount: active.items.filter((i) => can(i.hu)).length,
  bothCount: active.items.filter((i) => can(i.uu) && can(i.hu)).length,
  maxId: Math.max(...ids),
};
writeFileSync(p("data/meta.json"), dump(meta));

// ---------- agenda (alleen bevestigde deadlines) ----------
const escIcs = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line) => {
  const out = []; let cur = "", n = 0;
  for (const ch of line) {
    const w = Buffer.byteLength(ch, "utf8");
    if (n + w > 74) { out.push(cur); cur = " "; n = 1; }
    cur += ch; n += w;
  }
  return out.concat(cur).join("\r\n");
};
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Funding Watch DFZ//NL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
  "X-WR-CALNAME:Funding Watch DFZ", "X-WR-TIMEZONE:Europe/Amsterdam"];
for (const i of active.items) {
  if (!i.deadline || !i.deadlineConfirmed || i.deadline < today) continue;
  const d = i.deadline.replace(/-/g, "");
  const e = new Date(i.deadline + "T00:00:00Z"); e.setUTCDate(e.getUTCDate() + 1);
  ics.push("BEGIN:VEVENT", `UID:funding-dfz-${i.id}-${d}@robheerdink-collab.github.io`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${e.toISOString().slice(0, 10).replace(/-/g, "")}`,
    fold(`SUMMARY:${escIcs(`Deadline ${i.deadlineStage.toLowerCase()}: ${i.name}`)}`),
    fold(`DESCRIPTION:${escIcs(`${i.funder}. UU: ${i.uu.toLowerCase()}, HU: ${i.hu.toLowerCase()}.\n\n${i.summary}\n\n${i.url}`)}`),
    fold(`URL:${i.url}`), "TRANSP:TRANSPARENT", "END:VEVENT");
}
ics.push("END:VCALENDAR");
writeFileSync(p("deadlines.ics"), ics.join("\r\n") + "\r\n");

// ---------- CSV (puntkomma, zodat Nederlandse Excel het direct goed opent) ----------
const cell = (v) => {
  const s = Array.isArray(v) ? v.join(", ") : v === null || v === undefined ? "" : v === true ? "ja" : v === false ? "nee" : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const cols = [["id", "id"], ["naam", "name"], ["financier", "funder"], ["niveau", "scope"], ["soort", "type"], ["onderzoekslijnen", "lines"],
  ["onderwerpen", "topics"], ["aansluiting", "fit"], ["UU", "uu"], ["HU", "hu"], ["wie kan aanvragen", "eligibilityNote"], ["status", "status"],
  ["opent", "opens"], ["deadline", "deadline"], ["deadline bevestigd", "deadlineConfirmed"], ["deadline voor", "deadlineStage"],
  ["bedrag min", "bMin"], ["bedrag max", "bMax"], ["valuta", "cur"], ["partners", "partnersNote"], ["herhaling", "recurrence"],
  ["samenvatting", "summary"], ["waarom voor DFZ", "why"], ["link", "url"], ["laatst gecontroleerd", "lastVerified"]];
const rows = [cols.map(([h]) => h).join(";")];
for (const i of active.items) {
  const r = { ...i, bMin: i.budget?.min, bMax: i.budget?.max, cur: i.budget?.currency };
  rows.push(cols.map(([, k]) => cell(r[k])).join(";"));
}
writeFileSync(p("subsidies.csv"), "\uFEFF" + rows.join("\r\n") + "\r\n");
console.log("Geschreven: data/, deadlines.ics, subsidies.csv");
