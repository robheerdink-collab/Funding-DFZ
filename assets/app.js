/* Funding Watch DFZ: toont data/opportunities.json. Geen bouwstap, geen framework. */
(() => {
  "use strict";

  // ---------- datums, altijd kalenderdagen in Amsterdam ----------
  const TZ = "Europe/Amsterdam", DAY = 864e5;
  const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const daysUntil = (s) => Math.round((utc(s) - utc(TODAY)) / DAY);
  const addDays = (s, n) => new Date(utc(s) + n * DAY).toISOString().slice(0, 10);
  const fmt = (s, o) => new Intl.DateTimeFormat("nl-NL", { timeZone: "UTC", ...o }).format(new Date(utc(s)));
  const longDate = (s) => fmt(s, { day: "numeric", month: "long", year: "numeric" });
  const monday = (s) => addDays(s, -((new Date(utc(s)).getUTCDay() + 6) % 7));
  const isoWeek = (s) => { const th = addDays(monday(s), 3); return 1 + Math.floor((utc(th) - utc(th.slice(0, 4) + "-01-01")) / (7 * DAY)); };

  // ---------- hulpjes ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https:\/\//.test(u) ? u : "#");
  const getJson = (f) => fetch(f, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const RATE = { EUR: 1, GBP: 1.17, USD: 0.92, DKK: 0.134, CHF: 1.05, SEK: 0.088, NOK: 0.086 }; // alleen voor sorteren

  function money(b) {
    if (!b || (!b.min && !b.max)) return null;
    const sym = { EUR: "€", GBP: "£", USD: "$" }[b.currency] || b.currency;
    const num = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("nl-NL", { maximumFractionDigits: 2 })} mln` : n.toLocaleString("nl-NL"));
    if (b.min && b.max && b.min !== b.max) return `${sym} ${num(b.min)} tot ${num(b.max)}`;
    return b.max ? `tot ${sym} ${num(b.max)}` : `vanaf ${sym} ${num(b.min)}`;
  }

  // ---------- toestand ----------
  const GROUPS = { fit: "Aansluiting bij DFZ", status: "Status", scope: "Niveau", type: "Soort", topics: "Onderwerp" };
  const KEYS = { fit: "fit", status: "status", scope: "niveau", type: "soort", topics: "onderwerp" };
  const TOGGLES = { soon: ["snel", "Sluit binnen 30 dagen"], solo: ["zonder", "Geen partners verplicht"], fresh: ["nieuw", "Nieuw in de laatste 14 dagen"] };
  const FROM = [["", "Alles"], ["UU", "UU"], ["HU", "HU"], ["samen", "UU en HU samen"]];
  const S = { from: "", line: "", q: "", sort: "deadline", archive: false, week: null, soon: false, solo: false, fresh: false };
  Object.keys(GROUPS).forEach((g) => (S[g] = new Set()));
  let profile, meta = {}, active = [], archived = null, lineKey = {};

  const can = (v) => v === "Aanvrager" || v === "Partner";
  const fromOk = (i, f) => f === "" || (f === "samen" ? can(i.uu) && can(i.hu) : can(i[f.toLowerCase()]));

  function statusOf(i) {
    if (i.status === "Gesloten") return "Gesloten";
    if (i.status === "Doorlopend") return "Doorlopend";
    if (i.deadline && i.deadline < TODAY) return "Gesloten";
    if (i.status === "Aangekondigd" && i.opens && i.opens <= TODAY) return "Open";
    if (i.status === "Aangekondigd" && !i.deadlineConfirmed) return "Verwacht";
    return i.status;
  }
  function prepare(raw) {
    const i = raw.status === "Doorlopend" && raw.deadline && raw.deadline < TODAY ? { ...raw, deadline: null, deadlineConfirmed: false } : raw;
    return {
      ...i, _status: statusOf(i), _days: i.deadline ? daysUntil(i.deadline) : null,
      _new: i.added > profile.launched && daysUntil(i.added) >= -14,
      _eur: i.budget ? (i.budget.max || i.budget.min || 0) * (RATE[i.budget.currency] || 1) : 0,
      _text: [i.name, i.funder, i.summary, i.why, i.type, i.scope, i.partnersNote, i.eligibilityNote, ...i.lines, ...i.topics].join(" ").toLowerCase(),
    };
  }

  // ---------- filteren ----------
  const valuesOf = (i, g) => (g === "status" ? [i._status] : g === "topics" ? i.topics : [i[g]]);
  const pool = () => (S.archive && archived ? active.concat(archived) : active);
  const weekRange = () => { if (S.week === null) return null; const a = addDays(monday(TODAY), S.week * 7); return [a, addDays(a, 6)]; };

  function matches(i, skip = "") {
    if (!S.archive && i._status === "Gesloten") return false;
    if (skip !== "from" && !fromOk(i, S.from)) return false;
    if (skip !== "line" && S.line && !i.lines.includes(S.line)) return false;
    if (S.q && !S.q.toLowerCase().split(/\s+/).every((w) => i._text.includes(w))) return false;
    for (const g in GROUPS) if (g !== skip && S[g].size && !valuesOf(i, g).some((v) => S[g].has(v))) return false;
    if (S.soon && !(i._days !== null && i._days >= 0 && i._days <= 30 && i._status !== "Gesloten" && i.deadlineConfirmed)) return false;
    if (S.solo && i.partnersRequired) return false;
    if (S.fresh && !i._new) return false;
    const r = skip !== "week" && weekRange();
    return !r || (i.deadline && i.deadline >= r[0] && i.deadline <= r[1] && i._status !== "Gesloten");
  }
  const byDate = (a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.name.localeCompare(b.name, "nl");
  const SORTS = {
    deadline: byDate,
    fit: (a, b) => (a.fit === b.fit ? byDate(a, b) : a.fit === "Kern" ? -1 : 1),
    budget: (a, b) => b._eur - a._eur || byDate(a, b),
    funder: (a, b) => a.funder.localeCompare(b.funder, "nl") || byDate(a, b),
    added: (a, b) => b.added.localeCompare(a.added) || byDate(a, b),
  };

  // ---------- keuze UU / HU en onderzoekslijnen ----------
  function renderFrom() {
    const base = pool().filter((i) => matches(i, "from"));
    const box = document.querySelector("#from .from__opts");
    if (!box.children.length) {
      box.innerHTML = FROM.map(([v, l]) => `<label><input class="vh" type="radio" name="from" value="${v}"><span>${l} <b></b></span></label>`).join("");
    }
    box.querySelectorAll("input").forEach((el) => {
      el.checked = el.value === S.from;
      el.nextElementSibling.querySelector("b").textContent = base.filter((i) => fromOk(i, el.value)).length;
    });
  }
  function renderLines() {
    const base = pool().filter((i) => matches(i, "line"));
    $("lines").innerHTML = profile.lines.map((l) => `<button type="button" class="line line--${l.key}" data-line="${esc(l.name)}" aria-pressed="${S.line === l.name}">
      <span class="line__name"><span class="pill pill--${l.key}" aria-hidden="true"></span>${esc(l.name)}<span class="line__n">${base.filter((i) => i.lines.includes(l.name)).length}</span></span>
      <span class="line__d">${esc(l.description)}</span></button>`).join("");
  }

  // ---------- filterpaneel ----------
  function groupDefs() {
    const V = profile.vocabularies;
    const status = ["Open", "Aangekondigd", "Verwacht", "Doorlopend"].concat(S.archive ? ["Gesloten"] : []);
    return Object.entries(GROUPS).map(([key, label]) => ({ key, label, options: key === "status" ? status : V[key], help: key === "fit" ? V.fitHelp : {} }));
  }
  function buildFilters() {
    const t = Object.entries(TOGGLES).map(([k, [, l]]) => `<label class="opt"><input type="checkbox" data-t="${k}"${S[k] ? " checked" : ""}><span>${l}</span></label>`).join("");
    $("filter-groups").innerHTML = `<fieldset class="fg"><legend>Snel kiezen</legend>${t}</fieldset>` + groupDefs().map((d) =>
      `<fieldset class="fg"><legend>${d.label}</legend>${d.options.map((o) =>
        `<label class="opt"${d.help[o] ? ` title="${esc(d.help[o])}"` : ""}><input type="checkbox" data-g="${d.key}" value="${esc(o)}"${S[d.key].has(o) ? " checked" : ""}><span>${esc(o)}</span><span class="opt__n" data-n="${d.key}|${esc(o)}"></span></label>`).join("")}</fieldset>`).join("");
  }
  function updateCounts() {
    for (const d of groupDefs()) {
      const base = pool().filter((i) => matches(i, d.key));
      for (const o of d.options) {
        const el = document.querySelector(`[data-n="${CSS.escape(`${d.key}|${o}`)}"]`);
        if (!el) continue;
        const n = base.filter((i) => valuesOf(i, d.key).includes(o)).length;
        el.textContent = n;
        el.closest(".opt").classList.toggle("opt--zero", !n && !S[d.key].has(o));
      }
    }
  }

  // ---------- medicatierol ----------
  function renderRoll() {
    const start = monday(TODAY);
    const items = pool().filter((i) => matches(i, "week") && i.deadline && i._status !== "Gesloten").sort(byDate);
    $("roll").innerHTML = Array.from({ length: 12 }, (_, w) => {
      const a = addDays(start, w * 7), b = addDays(a, 6);
      const inWeek = items.filter((i) => i.deadline >= a && i.deadline <= b);
      const urgent = inWeek.some((i) => i.deadlineConfirmed && i._days <= 14);
      const pills = inWeek.map((i) => `<span class="pill pill--${lineKey[S.line || i.lines[0]]}${i.deadlineConfirmed ? "" : " pill--exp"}" title="${esc(`${i.deadlineConfirmed ? fmt(i.deadline, { day: "numeric", month: "short" }) : "verwacht"}: ${i.name}`)}"></span>`).join("");
      const n = inWeek.length;
      return `<button type="button" class="pouch" data-week="${w}" aria-pressed="${S.week === w}" aria-label="Week ${isoWeek(a)}, vanaf ${fmt(a, { day: "numeric", month: "long" })}: ${plural(n, "deadline", "deadlines")}">
        <span class="pouch__label"><strong>Week ${isoWeek(a)}</strong>${fmt(a, { day: "numeric", month: "short" })}${urgent ? "<em>sluit snel</em>" : ""}</span>
        <span class="pouch__pills">${pills}</span></button>`;
    }).join("");
  }

  // ---------- lijst ----------
  function dateHtml(i) {
    if (i._status === "Doorlopend") return `<div class="date"><b class="word">Hele jaar</b>${i.deadline ? `<small>volgende ronde ${fmt(i.deadline, { day: "numeric", month: "short" })}</small>` : ""}</div>`;
    if (!i.deadline) return `<div class="date"><b class="word">Geen datum</b></div>`;
    if (!i.deadlineConfirmed && i._status !== "Gesloten") return `<div class="date date--exp"><b class="word">${fmt(i.deadline, { month: "long" })}</b><span>${fmt(i.deadline, { year: "numeric" })}</span><small>verwacht</small></div>`;
    const d = i._days, closed = i._status === "Gesloten";
    const left = closed ? "gesloten" : d === 0 ? "vandaag" : d === 1 ? "morgen" : `nog ${d} dagen`;
    return `<div class="date${!closed && d <= 14 ? " date--urgent" : ""}"><b>${fmt(i.deadline, { day: "numeric" })}</b><span>${fmt(i.deadline, { month: "short", year: "numeric" })}</span><small>${left}</small></div>`;
  }
  const instHtml = (n, v) => `<li class="inst inst--${n} inst--${v}"><b>${n}</b>${v === "Nee" ? "niet" : v.toLowerCase()}</li>`;

  function itemHtml(i) {
    const url = esc(safeUrl(i.url)), b = money(i.budget);
    const sub = `${i.funder}, ${i.type.charAt(0).toLowerCase()}${i.type.slice(1)}`;
    const rows = [
      ["Wie kan aanvragen", i.eligibilityNote],
      ["Partners", i.partnersNote || (i.partnersRequired ? "Verplicht" : "Niet verplicht")],
      ["Status", i._status === "Verwacht" ? "Verwacht, nog niet door de financier bevestigd" : i._status],
      ["Opent", i.opens && i.opens > TODAY ? longDate(i.opens) : ""],
      ["Deadline", i.deadline && i.deadlineConfirmed ? `${longDate(i.deadline)} (${i.deadlineStage.toLowerCase()})` : ""],
      ["Procedure", i.phases === "Onbekend" ? "" : i.phases],
      ["Herhaling", i.recurrence === "Onbekend" ? "" : i.recurrence],
      ["Onderwerpen", i.topics.join(", ")],
      ["Laatst gecontroleerd", i.lastVerified ? longDate(i.lastVerified) : "Nog niet bij de bron gecontroleerd"],
    ].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");
    return `<li class="item${i._status === "Gesloten" ? " item--closed" : ""}" id="call-${i.id}">
      ${dateHtml(i)}
      <div class="item__main">
        <h3 class="item__title"><a href="${url}" target="_blank" rel="noopener">${esc(i.name)}</a>${i._new ? `<span class="new">Nieuw</span>` : ""}</h3>
        <p class="item__sub">${esc(sub)}</p>
        <p class="item__why">${esc(i.why)}</p>
        <ul class="item__facts">
          ${b ? `<li><strong>${esc(b)}</strong></li>` : ""}
          ${i.deadline && !["Aanvraag", "Geen vaste deadline"].includes(i.deadlineStage) ? `<li>deadline voor ${esc(i.deadlineStage.toLowerCase())}</li>` : ""}
          ${i.lines.map((l) => `<li><span class="pill pill--${lineKey[l]}" aria-hidden="true"></span>${esc(l)}</li>`).join("")}
        </ul>
        <details class="more"><summary>Details</summary><div class="more__body">
          <p>${esc(i.summary)}</p><dl class="grid">${rows}</dl>
          <a class="btn" href="${url}" target="_blank" rel="noopener">Open de call</a>
        </div></details>
      </div>
      <ul class="who" aria-label="Positie van UU en HU">${instHtml("UU", i.uu)}${instHtml("HU", i.hu)}</ul>
    </li>`;
  }

  function render() {
    const list = pool().filter((i) => matches(i)).sort(SORTS[S.sort]);
    $("list").innerHTML = list.map(itemHtml).join("");
    $("empty").hidden = list.length > 0;
    $("results-title").textContent = plural(list.length, "call", "calls");
    const r = weekRange(), wn = $("week-note");
    wn.hidden = !r;
    if (r) wn.innerHTML = `<span>Alleen week ${isoWeek(r[0])}: ${fmt(r[0], { day: "numeric", month: "long" })} tot en met ${fmt(r[1], { day: "numeric", month: "long" })}</span><button type="button" class="linkbtn" id="clear-week">Toon alle weken</button>`;
    renderFrom(); renderLines(); renderRoll(); updateCounts(); writeHash();
  }

  // ---------- deelbare links ----------
  function writeHash() {
    const p = new URLSearchParams();
    if (S.from) p.set("van", S.from);
    if (S.line) p.set("lijn", lineKey[S.line]);
    if (S.q) p.set("q", S.q);
    for (const g in GROUPS) if (S[g].size) p.set(KEYS[g], [...S[g]].join("|"));
    for (const t in TOGGLES) if (S[t]) p.set(TOGGLES[t][0], "1");
    if (S.archive) p.set("archief", "1");
    if (S.sort !== "deadline") p.set("sorteer", S.sort);
    if (S.week !== null) p.set("week", S.week);
    const h = p.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    S.from = FROM.some(([v]) => v === p.get("van")) ? p.get("van") : "";
    S.line = (profile.lines.find((l) => l.key === p.get("lijn")) || {}).name || "";
    S.q = p.get("q") || "";
    for (const g in GROUPS) S[g] = new Set((p.get(KEYS[g]) || "").split("|").filter(Boolean));
    for (const t in TOGGLES) S[t] = p.get(TOGGLES[t][0]) === "1";
    S.archive = p.get("archief") === "1";
    S.sort = Object.hasOwn(SORTS, p.get("sorteer") || "") ? p.get("sorteer") : "deadline";
    const w = parseInt(p.get("week"), 10);
    S.week = w >= 0 && w < 12 ? w : null;
  }
  const ensureArchive = async () => { if (!archived) archived = (await getJson("data/archive.json")).items.map(prepare); };

  // ---------- bediening ----------
  function keepFocus(sel, fn) { fn(); const el = document.querySelector(sel); if (el) el.focus({ preventScroll: true }); }
  function wire() {
    let t;
    $("q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value.trim(); render(); }, 150); });
    $("sort").addEventListener("change", (e) => { S.sort = e.target.value; render(); });
    $("from").addEventListener("change", (e) => { S.from = e.target.value; render(); });
    $("lines").addEventListener("click", (e) => {
      const b = e.target.closest(".line"); if (!b) return;
      const l = b.dataset.line;
      keepFocus(`[data-line="${CSS.escape(l)}"]`, () => { S.line = S.line === l ? "" : l; render(); });
    });
    $("roll").addEventListener("click", (e) => {
      const b = e.target.closest(".pouch"); if (!b) return;
      const w = +b.dataset.week, strip = document.querySelector(".roll__scroll"), x = strip.scrollLeft;
      keepFocus(`[data-week="${w}"]`, () => { S.week = S.week === w ? null : w; render(); });
      strip.scrollLeft = x;
    });
    $("show-archive").addEventListener("change", async (e) => {
      S.archive = e.target.checked;
      if (S.archive) await ensureArchive(); else S.status.delete("Gesloten");
      buildFilters(); render();
    });
    $("filter-groups").addEventListener("change", ({ target: el }) => {
      if (el.dataset.g) S[el.dataset.g][el.checked ? "add" : "delete"](el.value);
      if (el.dataset.t) S[el.dataset.t] = el.checked;
      render();
    });
    $("reset").addEventListener("click", () => {
      for (const g in GROUPS) S[g].clear();
      for (const k in TOGGLES) S[k] = false;
      Object.assign(S, { from: "", line: "", q: "", week: null });
      $("q").value = ""; buildFilters(); render();
    });
    $("week-note").addEventListener("click", (e) => { if (e.target.id === "clear-week") { S.week = null; render(); } });
    $("filters-toggle").addEventListener("click", (e) => e.currentTarget.setAttribute("aria-expanded", String($("filters").classList.toggle("is-open"))));
  }
  function wirePanels() {
    const btns = [...document.querySelectorAll(".menu button")];
    const set = (b, open) => { b.setAttribute("aria-expanded", String(open)); $(b.getAttribute("aria-controls")).hidden = !open; };
    btns.forEach((b) => b.addEventListener("click", () => { const open = b.getAttribute("aria-expanded") !== "true"; btns.forEach((x) => set(x, x === b && open)); }));
    document.addEventListener("keydown", (e) => { const b = btns.find((x) => x.getAttribute("aria-expanded") === "true"); if (e.key === "Escape" && b) { set(b, false); b.focus(); } });
    $("ics-copy").addEventListener("click", async () => {
      const el = $("ics-input");
      try { await navigator.clipboard.writeText(el.value); $("ics-done").textContent = "Gekopieerd. Plak de link in je agenda-app."; }
      catch { el.select(); $("ics-done").textContent = "Kopieer de geselecteerde link met Ctrl of Cmd + C."; }
    });
  }
  function fillChrome() {
    const d = new Date(meta.lastRun || meta.lastBuild || Date.now());
    $("foot-build").textContent = `Bijgewerkt op ${new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, dateStyle: "long" }).format(d)}. Elke week gecontroleerd.`;
    $("ics-input").value = new URL("deadlines.ics", location.href).href;
    $("changelog-link").href = `${profile.repoUrl}/tree/HEAD/updates`;
    $("suggest-github").href = `${profile.repoUrl}/issues/new?template=call-doorgeven.yml`;
    const mail = (s, b = "") => `mailto:${profile.contactEmail}?subject=${encodeURIComponent(s)}${b && "&body=" + encodeURIComponent(b)}`;
    document.querySelectorAll("[data-contact]").forEach((a) => (a.href = mail("Funding Watch DFZ")));
    document.querySelectorAll("[data-contact-email]").forEach((e) => (e.textContent = profile.contactEmail));
    document.querySelectorAll("[data-contact-name]").forEach((e) => (e.textContent = profile.contactName));
    document.querySelectorAll("[data-suggest-mail]").forEach((a) => (a.href = mail("Funding Watch DFZ: call", "Link naar de call:\n\nWaarom past deze bij DFZ (mag leeg):\n")));
  }

  function syncInputs() { $("q").value = S.q; $("sort").value = S.sort; $("show-archive").checked = S.archive; }
  async function init() {
    wirePanels();
    try {
      let data;
      [profile, data, meta] = await Promise.all([getJson("config/profile.json"), getJson("data/opportunities.json"), getJson("data/meta.json").catch(() => ({}))]);
      lineKey = Object.fromEntries(profile.lines.map((l) => [l.name, l.key]));
      active = data.items.map(prepare);
      readHash();
      if (S.archive) await ensureArchive();
    } catch (err) {
      $("results-title").textContent = "De lijst kon niet worden geladen";
      $("empty").hidden = false;
      $("empty").textContent = `Laad de pagina opnieuw. Blijft dit zo, dan is het databestand waarschijnlijk stuk (${err.message}).`;
      return;
    }
    syncInputs(); fillChrome(); buildFilters(); wire(); render();
    window.addEventListener("hashchange", async () => { readHash(); if (S.archive) await ensureArchive(); syncInputs(); buildFilters(); render(); });
  }
  init();
})();
