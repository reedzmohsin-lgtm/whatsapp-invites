// Organizer page logic.
const $ = (id) => document.getElementById(id);
const FIELDS = ["title", "greeting", "body", "closing", "startDate", "startTime", "endDate", "endTime", "location", "map", "hostName", "hostPhone", "cc", "baseUrl"];
const STORE_KEY = "wa-invites-v1";
const PHOTO_KEY = "wa-invites-photo";

let guests = []; // { name, raw, phone, sent }
let opts = { style: "classic", layout: "clean", sendMode: "text", theme: "emerald", personalize: true, timeFormat: "12" };
let photo = null; // HTMLImageElement or null
let attachments = []; // { id, file, url }

// ---------- Extra files (kept in this browser's IndexedDB so they survive a reload) ----------
const MAX_FILE_MB = 16; // WhatsApp's limit for photos and videos
const idb = {
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("wa-invites", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("attachments", { keyPath: "id" });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction("attachments", mode);
      const req = fn(tx.objectStore("attachments"));
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = () => rej(tx.error);
    });
  },
  all() { return this.run("readonly", (s) => s.getAll()); },
  put(rec) { return this.run("readwrite", (s) => s.put(rec)); },
  del(id) { return this.run("readwrite", (s) => s.delete(id)); },
};

function addAttachment(file, persist = true) {
  const a = { id: file.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, file, url: URL.createObjectURL(file) };
  attachments.push(a);
  if (persist) idb.put({ id: a.id, name: file.name, type: file.type, blob: file }).catch(() => {});
  return a;
}

function handleAttachFiles(list) {
  const tooBig = [];
  [...list].forEach((f) => {
    if (f.size > MAX_FILE_MB * 1024 * 1024 && /^(image|video)\//.test(f.type)) tooBig.push(f.name);
    addAttachment(f);
  });
  if (tooBig.length) toast(`Heads up: WhatsApp may not send photos or videos over ${MAX_FILE_MB} MB: ${escapeHtml(tooBig.join(", "))}`, 10000);
  render();
}

function removeAttachment(id) {
  const i = attachments.findIndex((a) => a.id === id);
  if (i === -1) return;
  URL.revokeObjectURL(attachments[i].url);
  attachments.splice(i, 1);
  idb.del(id).catch(() => {});
  render();
}

async function loadAttachments() {
  try {
    const recs = await idb.all();
    recs.forEach((r) => {
      const f = new File([r.blob], r.name, { type: r.type });
      f.id = r.id;
      addAttachment(f, false);
    });
    if (recs.length) render();
  } catch (_) {}
}

function sizeLabel(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileIcon(f) {
  if (/^image\//.test(f.type)) return "🖼️";
  if (/^video\//.test(f.type)) return "🎬";
  if (/^audio\//.test(f.type)) return "🎵";
  if (/pdf/.test(f.type)) return "📄";
  return "📎";
}

function renderAttachments() {
  const ul = $("attachList");
  ul.innerHTML = "";
  attachments.forEach((a) => {
    const li = document.createElement("li");
    const thumb = /^image\//.test(a.file.type)
      ? `<img src="${a.url}" alt="" />`
      : `<span class="ficon" aria-hidden="true">${fileIcon(a.file)}</span>`;
    li.innerHTML = `${thumb}<span class="fname">${escapeHtml(a.file.name)}<small>${sizeLabel(a.file.size)}</small></span>`;
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "small";
    rm.textContent = "Remove";
    rm.setAttribute("aria-label", `Remove ${a.file.name}`);
    rm.onclick = () => removeAttachment(a.id);
    li.appendChild(rm);
    ul.appendChild(li);
  });
  $("attachEmpty").hidden = attachments.length > 0;

  // Files in the WhatsApp preview bubble
  const bf = $("bubbleFiles");
  bf.innerHTML = "";
  attachments.forEach((a) => {
    const d = document.createElement("div");
    d.className = "bfile";
    d.innerHTML = /^image\//.test(a.file.type)
      ? `<img src="${a.url}" alt="${escapeHtml(a.file.name)}" />`
      : `<span>${fileIcon(a.file)}</span><span class="fname">${escapeHtml(a.file.name)}<small>${sizeLabel(a.file.size)}</small></span>`;
    bf.appendChild(d);
  });
  bf.hidden = !attachments.length;
}

// ---------- Persistence (per-browser convenience only) ----------
function save() {
  try {
    const data = { guests, opts };
    FIELDS.forEach((f) => (data[f] = $(f).value));
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
  } catch (_) {}
}

function load() {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch (_) {}
  if (!data) { applyStyle("classic", true); return; }
  // Older versions stored "start"/"end" as one date-time value (2026-12-05T12:00).
  for (const k of ["start", "end"]) {
    if (typeof data[k] === "string" && data[k].includes("T") && !data[k + "Date"]) {
      [data[k + "Date"], data[k + "Time"]] = data[k].split("T");
    }
  }
  FIELDS.forEach((f) => { if (typeof data[f] === "string") $(f).value = data[f]; });
  guests = Array.isArray(data.guests) ? data.guests : [];
  guests.forEach((g) => {
    g.phone = normalizePhone(g.raw || g.phone, $("cc").value);
    // Old "sent" meant only that a chat was opened, not confirmed delivery.
    if (!g.status) { g.status = g.sent ? "opened" : "pending"; g.sent = false; }
  });
  if (data.opts) opts = { ...opts, ...data.opts };
  // Older versions had no greeting/closing: keep a custom message as-is, otherwise use the Classic wording.
  if (data.greeting === undefined) {
    if (isStockText("body", data.body)) applyStyle("classic", true);
    else { $("greeting").value = ""; $("closing").value = ""; }
  }
}

function loadPhoto() {
  try {
    const url = localStorage.getItem(PHOTO_KEY);
    if (url) setPhotoFromUrl(url, false);
  } catch (_) {}
}

// ---------- Styles ----------
function applyStyle(key, force) {
  const s = STYLES[key];
  if (!s) return;
  const edited = ["greeting", "body", "closing"].some((f) => !isStockText(f, $(f).value));
  if (!force && edited && !confirm(`Replace your greeting, message and closing with the ${s.label} wording?`)) {
    opts.style = key; // keep their text, but use the style's emojis and theme
  } else {
    $("greeting").value = s.greeting;
    $("body").value = s.body;
    $("closing").value = s.closing;
  }
  opts.style = key;
  opts.theme = s.theme;
}

// ---------- Event ----------
function currentEvent() {
  const sd = $("startDate").value, st = $("startTime").value;
  const ed = $("endDate").value || sd, et = $("endTime").value;
  const s = sd ? new Date(`${sd}T${st || "00:00"}`) : null;
  let e = ed && et ? new Date(`${ed}T${et}`) : null;

  return {
    t: $("title").value.trim(),
    b: $("body").value.trim(),
    s: s && Number.isFinite(s.getTime()) ? s.toISOString() : "",
    e: e && Number.isFinite(e.getTime()) ? e.toISOString() : "",
    l: $("location").value.trim(),
    m: $("map").value.trim(),
    h: normalizePhone($("hostPhone").value, $("cc").value),
    n: $("hostName").value.trim(),
    f: opts.timeFormat === "24" ? "24" : "12",
  };
}

function baseUrl() {
  let b = $("baseUrl").value.trim();
  if (!b) b = location.href.replace(/[#?].*$/, "").replace(/index\.html$/, "");
  if (!b.endsWith("/") && !/\.html$/.test(b)) b += "/";
  return b.replace(/index\.html$/, "");
}

function isLocalBase() {
  return /^(file:|https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[^/]+\.local)\b)/i.test(baseUrl());
}

function firstName(name) {
  return (name || "").trim().split(/\s+/)[0] || "";
}

function personalize(text, name) {
  return (text || "").replace(/\{name\}/gi, firstName(name) || "there");
}

function inviteUrl(ev, guestName) {
  const greet = personalize($("greeting").value.trim(), guestName);
  const body = [greet, personalize(ev.b, guestName)].filter(Boolean).join("\n");
  const payload = { ...ev, b: body };
  const g = guestName ? `&g=${encodeURIComponent(guestName)}` : "";
  return `${baseUrl()}invite.html#e=${encodeEvent(payload)}${g}`;
}

function buildMessage(guest) {
  const ev = currentEvent();
  const name = guest ? guest.name : "";
  const style = STYLES[opts.style] || STYLES.classic;
  const [d1, d2] = style.deco;
  const greeting = personalize($("greeting").value.trim(), name);
  const body = personalize(ev.b, name);
  const closing = personalize($("closing").value.trim(), name);
  const parts = ev.s ? formatParts(ev.s, ev.e, ev.f) : null;
  const invite = inviteUrl(ev, name);
  const L = [];

  if (ev.t) L.push([d1, `*${ev.t}*`, d2].filter(Boolean).join(" "), "");
  if (greeting) L.push(greeting);
  if (body) L.push(body);
  if (greeting || body) L.push("");

  if (opts.layout === "clean") {
    if (parts) L.push(`> 🗓️ *${parts.date}*`, `> 🕛 ${parts.time}`);
    if (ev.l) L.push(`> 📍 ${ev.l}`);
    if (parts || ev.l) L.push("");
    L.push("👉 *RSVP, map & add to calendar:*", invite);
  } else {
    if (parts) L.push(`🗓️ *Date:* ${parts.date}`, `🕛 *Time:* ${parts.time}`);
    if (ev.l) L.push(`📍 *Venue:* ${ev.l}`);
    if (parts || ev.l) L.push("");
    L.push(`✅ *RSVP & add to calendar:*`, invite, "");
    const map = mapUrl(ev);
    if (map) L.push(`🗺️ *Map:*`, map, "");
    if (!eventErrors(ev).length) L.push(`📅 *Google Calendar:*`, googleCalendarUrl({ ...ev, b: body }));
  }
  if (ev.h) L.push("_Or simply reply YES, NO or MAYBE._");
  if (closing || ev.n) L.push("");
  if (closing) L.push(closing);
  if (ev.n) L.push(`— ${ev.n}`);
  // Tidy up doubled blank lines.
  return L.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function validate() {
  const problems = eventErrors(currentEvent());
  if (!$("startTime").value) problems.push("Enter a start time.");
  // An automatically filled end date alone means no end time was requested.
  if ($("endDate").value && $("endDate").value !== $("startDate").value && !$("endTime").value) problems.push("Enter an end time, or clear the end date.");
  const host = phoneResult($("hostPhone").value, $("cc").value);
  if (host.error) problems.push("Host number: " + host.error);
  return [...new Set(problems)];
}

function showValidation() {
  const problems = validate();
  $("validationErrors").textContent = problems.join(" ");
  $("validationErrors").hidden = !problems.length;
  $("hostPhoneHint").textContent = phoneResult($("hostPhone").value, $("cc").value).phone
    ? "RSVP destination: +" + currentEvent().h : "Use +country code or a local number with the default country code.";
  for (const id of ["sendNext", "dlIcs", "dlCard", "copyMsg"]) $(id).disabled = !!problems.length;
  return problems.length === 0;
}

// ---------- Card ----------
const cardCache = new Map(); // key -> Blob

function cardOptions(guest) {
  return {
    ev: currentEvent(),
    guestName: guest ? guest.name : "",
    themeKey: opts.theme,
    photo,
    personalize: opts.personalize,
    deco: (STYLES[opts.style] || STYLES.classic).deco,
  };
}

function cardKey(guest) {
  return opts.personalize && guest ? firstName(guest.name) : "*";
}

async function getCardBlob(guest) {
  const key = cardKey(guest);
  if (cardCache.has(key)) return cardCache.get(key);
  const c = document.createElement("canvas");
  renderCard(c, cardOptions(guest));
  const blob = await canvasToBlob(c, "image/png");
  cardCache.set(key, blob);
  return blob;
}

function cardFileName(guest) {
  const base = (currentEvent().t || "invitation").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-");
  const who = opts.personalize && guest && guest.name ? "-" + firstName(guest.name) : "";
  return `${base}${who}.png`;
}

function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Picking a photo or theme only matters if the card is sent, so switch to "Card + text".
function useCardMode() {
  if (opts.sendMode === "card") return;
  opts.sendMode = "card";
  toast("Switched to <strong>Card + text</strong> so your card is included in the invite.");
}

function setPhotoFromUrl(url, persist) {
  const img = new Image();
  img.onload = () => {
    photo = img;
    if (persist) {
      try { localStorage.setItem(PHOTO_KEY, url); } catch (_) {}
      useCardMode();
      save();
    }
    render();
  };
  img.src = url;
}

function handlePhoto(file) {
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    // Shrink large photos so they're quick to draw and fit in browser storage.
    const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    setPhotoFromUrl(c.toDataURL("image/jpeg", 0.85), true);
  };
  img.src = URL.createObjectURL(file);
}

// ---------- Contacts import ----------
function addGuests(list) {
  const cc = $("cc").value;
  const seen = new Set(guests.map((g) => g.phone).filter(Boolean));
  let added = 0, duplicates = 0, invalid = 0;
  for (const { name, phone } of list) {
    const norm = normalizePhone(phone, cc);
    if (norm && seen.has(norm)) { duplicates++; continue; }
    if (!norm && !name) continue;
    if (norm) seen.add(norm);
    if (!norm) invalid++;
    guests.push({ name: (name || "").trim(), raw: phone || "", phone: norm, sent: false, status: "pending" });
    added++;
  }
  render();
  save();
  return { added, duplicates, invalid };
}

function parseCsvRows(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

function parseCsv(text) {
  const rows = parseCsvRows(text.replace(/^﻿/, ""));
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const hasHeader = header.some((h) => /name|phone|mobile|tel|number|whatsapp/.test(h));
  if (!hasHeader) {
    // No header: guess "name, phone" or "phone, name".
    return rows.map((r) => {
      const [a = "", b = ""] = r;
      return /\d{6,}/.test(a.replace(/\D/g, "")) && !/\d{6,}/.test(b.replace(/\D/g, ""))
        ? { name: b, phone: a }
        : { name: a, phone: b };
    });
  }
  const idx = (re) => header.findIndex((h) => re.test(h));
  const phoneCols = header
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => /phone|mobile|tel|whatsapp|number|cell/.test(h) && !/type|label/.test(h))
    .sort((a, b) => (/mobile|cell|whatsapp/.test(b.h) ? 1 : 0) - (/mobile|cell|whatsapp/.test(a.h) ? 1 : 0))
    .map(({ i }) => i);
  const full = idx(/^(full ?name|name|display ?name|contact)$/);
  const first = idx(/first|given/);
  const last = idx(/last|family|surname/);
  return rows.slice(1).map((r) => {
    let name = full >= 0 ? r[full] : [first >= 0 ? r[first] : "", last >= 0 ? r[last] : ""].join(" ");
    let phone = "";
    for (const i of phoneCols) {
      const v = (r[i] || "").split(":::")[0]; // Google Contacts joins multiple numbers with " ::: "
      if (v.replace(/\D/g, "").length >= 6) { phone = v; break; }
    }
    return { name: (name || "").trim(), phone };
  });
}

function parseVcf(text) {
  const unfolded = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  return cards.map((card) => {
    const lines = card.split("\n");
    let name = "", n = "", tels = [];
    for (const line of lines) {
      const [rawKey, ...rest] = line.split(":");
      const val = rest.join(":").trim();
      const key = rawKey.toUpperCase();
      const base = key.split(";")[0].replace(/^ITEM\d+\./, "");
      if (base === "FN") name = val;
      else if (base === "N") n = val.split(";").slice(0, 2).reverse().join(" ").trim();
      else if (base === "TEL") tels.push({ val: val.replace(/^tel:/i, ""), cell: /CELL|MOBILE|IPHONE|WHATSAPP/.test(key) });
    }
    const tel = tels.find((t) => t.cell) || tels[0];
    return { name: (name || n).replace(/\\,/g, ",").trim(), phone: tel ? tel.val : "" };
  });
}

async function handleFiles(files) {
  const total = { added: 0, duplicates: 0, invalid: 0 };
  for (const f of files) {
    const text = await f.text();
    const list = /BEGIN:VCARD/i.test(text) ? parseVcf(text) : parseCsv(text);
    const result = addGuests(list);
    Object.keys(total).forEach((key) => total[key] += result[key]);
  }
  $("importSummary").textContent = `Added ${total.added} guests; skipped ${total.duplicates} duplicates; ${total.invalid} invalid numbers retained for correction.`;
}

async function pickContacts() {
  const supported = "contacts" in navigator && "ContactsManager" in window;
  if (!supported) {
    $("pickerNote").hidden = false;
    return;
  }
  try {
    const picked = await navigator.contacts.select(["name", "tel"], { multiple: true });
    addGuests(picked.map((c) => ({ name: (c.name || [])[0] || "", phone: (c.tel || [])[0] || "" })));
  } catch (err) {
    console.warn(err);
  }
}

// ---------- Sending ----------
const isPhone = () => matchMedia("(pointer: coarse)").matches;
const pasteKey = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘V" : "Ctrl+V");

let toastTimer = null;
function toast(html, ms = 6000) {
  const el = $("toast");
  el.innerHTML = html;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

function updateGuestStatus(g, status, pendingFiles = []) {
  g.status = status;
  g.sent = status === "sent";
  g.pendingFiles = pendingFiles;
  render();
  save();
}

// Everything that goes with the text: the card (in card mode) plus any extra files.
async function filesFor(g) {
  const files = [];
  if (opts.sendMode === "card") files.push(new File([await getCardBlob(g)], cardFileName(g), { type: "image/png" }));
  attachments.forEach((a) => files.push(a.file));
  return files;
}

// Split files into ones the Share menu accepts and ones that must be attached by hand.
function splitShareable(files) {
  if (!navigator.canShare) return { share: [], manual: files };
  try { if (navigator.canShare({ files })) return { share: files, manual: [] }; } catch (_) {}
  const share = [], manual = [];
  files.forEach((f) => { try { (navigator.canShare({ files: [f] }) ? share : manual).push(f); } catch (_) { manual.push(f); } });
  return { share, manual };
}

const fileList = (files) => files.map((f) => `<li>${escapeHtml(f.name)}</li>`).join("");

function openChatStep(g, text, html, pendingFiles) {
  const who = escapeHtml(firstName(g.name) || "this guest");
  toast(`${html}<div class="btns"><button type="button" class="primary small" id="openChat">Open ${who}'s chat</button></div>`, 120000);
  $("openChat").onclick = () => {
    window.open(waLink(g.phone, text), "_blank", "noopener");
    $("toast").hidden = true;
    updateGuestStatus(g, "opened", pendingFiles);
  };
}

async function sendTo(i) {
  const problems = validate();
  if (problems.length) {
    showValidation();
    $("validationErrors").focus();
    return;
  }
  const g = guests[i];
  if (!g || !g.phone) return;
  const text = buildMessage(g);
  const files = await filesFor(g);

  // Text only: open the chat with the message typed in.
  if (!files.length) {
    window.open(waLink(g.phone, text), "_blank", "noopener");
    updateGuestStatus(g, "opened");
    return;
  }

  const { share, manual } = splitShareable(files);
  const who = escapeHtml(firstName(g.name) || "this guest");

  // Phone: open the Share menu straight away with the files and the text.
  if (isPhone() && share.length) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    try {
      await navigator.share({ files: share, text });
      updateGuestStatus(g, "shared", manual.map((f) => f.name));
      if (manual.length) {
        manual.forEach((f) => downloadBlob(f, f.name));
        toast(`These files couldn't go through the Share menu, so they were downloaded. Attach them in ${who}'s chat with 📎:<ul class="steps">${fileList(manual)}</ul>`, 20000);
      }
    } catch (err) {
      if (err.name !== "AbortError") toast("Sharing did not complete. Try again, or download the files and attach them manually.");
      // AbortError: they closed the Share menu, so leave it unsent.
    }
    return;
  }

  // Computer: each option is its own button, because sharing and opening a window must start from a click.
  const onlyCard = files.length === 1 && opts.sendMode === "card";
  const what = onlyCard ? "the card" : `${files.length} file${files.length > 1 ? "s" : ""}`;
  toast(
    `<strong>Send ${what} to ${who}</strong>` +
      (share.length
        ? `<p class="tstep"><strong>Share to WhatsApp</strong> sends ${share.length === files.length ? "everything" : "the files it can"} <em>and</em> the text together. ` +
          `In the Share menu choose WhatsApp, then pick ${who}. If WhatsApp isn't listed, click <em>More…</em> and turn it on.</p>`
        : "") +
      `<p class="tstep"><strong>${onlyCard ? "Copy card" : "Download files"} &amp; open chat</strong> opens ${who}'s chat with the text typed in, ` +
      `then you ${onlyCard ? `paste the card with <strong>${pasteKey()}</strong>` : "attach the files with 📎"}.</p>` +
      `<div class="btns">` +
      (share.length ? `<button type="button" class="primary small" id="shareFiles">Share to WhatsApp</button>` : "") +
      `<button type="button" class="small ${share.length ? "" : "primary"}" id="manualSend">${onlyCard ? "Copy card" : "Download files"} &amp; open chat</button>` +
      `<button type="button" class="small" id="toastClose">Cancel</button></div>`,
    120000
  );

  if (share.length) {
    $("shareFiles").onclick = async () => {
      try {
        await navigator.share({ files: share, text });
        $("toast").hidden = true;
        updateGuestStatus(g, "shared", manual.map((f) => f.name));
        if (manual.length) {
          manual.forEach((f) => downloadBlob(f, f.name));
          toast(`These files couldn't be shared, so they were downloaded. Attach them in ${who}'s chat with 📎:<ul class="steps">${fileList(manual)}</ul>`, 20000);
        }
      } catch (err) {
        if (err.name !== "AbortError") toast("Sharing didn't work here. Press <strong>Send</strong> again and choose the other option.");
      }
    };
  }
  $("manualSend").onclick = async () => {
    if (onlyCard) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": files[0] })]);
        openChatStep(g, text, `✅ <strong>Card copied.</strong> Open the chat and press <strong>${pasteKey()}</strong> to paste it, send it, then send the text.`, files.map((f) => f.name));
        return;
      } catch (_) {}
    }
    files.forEach((f) => downloadBlob(f, f.name));
    openChatStep(g, text,
      `⬇️ <strong>Downloaded to your Downloads folder:</strong><ul class="steps">${fileList(files)}</ul>` +
      `Open the chat, attach them with 📎 (or drag them in), then send the text.`, files.map((f) => f.name));
  };
  $("toastClose").onclick = () => ($("toast").hidden = true);
}

function sendNext() {
  const i = guests.findIndex((g) => (!g.status || g.status === "pending") && g.phone);
  if (i === -1) {
    alert(guests.length ? "No unattempted guests remain. Review Opened/Shared guests and mark sent only after sending in WhatsApp." : "Add some guests first.");
    return;
  }
  sendTo(i);
}

// ---------- Rendering ----------
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Render WhatsApp formatting (*bold*, _italic_, ~strike~, > quote, links) for the preview bubble.
function waToHtml(text) {
  const inline = (s) =>
    escapeHtml(s)
      .replace(/(https?:\/\/[^\s]+)/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u.length > 60 ? u.slice(0, 57) + "…" : u}</a>`)
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,!?)])/g, "$1<strong>$2</strong>")
      .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s.,!?)])/g, "$1<em>$2</em>")
      .replace(/(^|[\s(])~([^~\n]+)~(?=$|[\s.,!?)])/g, "$1<s>$2</s>");
  const out = [];
  let quote = [];
  const flush = () => { if (quote.length) { out.push(`<span class="waq">${quote.join("<br>")}</span>`); quote = []; } };
  for (const line of text.split("\n")) {
    if (line.startsWith("> ")) quote.push(inline(line.slice(2)));
    else { flush(); out.push(inline(line) + "<br>"); }
  }
  flush();
  return out.join("");
}

let bubbleTimer = null;

function renderStyleControls() {
  $("styleChips").innerHTML = "";
  Object.entries(STYLES).forEach(([key, s]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(opts.style === key));
    b.textContent = [s.deco[0], s.label].filter(Boolean).join(" ");
    b.onclick = () => { applyStyle(key, false); cardCache.clear(); render(); save(); };
    $("styleChips").appendChild(b);
  });
  $("themeSwatches").innerHTML = "";
  Object.entries(THEMES).forEach(([key, t]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(opts.theme === key && !photo));
    b.setAttribute("aria-label", t.label);
    b.title = photo ? "Remove the photo to use a theme" : t.label;
    b.disabled = !!photo;
    b.style.background = `linear-gradient(135deg, ${t.bg[0]}, ${t.bg[1]})`;
    b.onclick = () => { opts.theme = key; useCardMode(); cardCache.clear(); render(); save(); };
    $("themeSwatches").appendChild(b);
  });
  document.querySelectorAll('input[name="layout"]').forEach((r) => (r.checked = r.value === opts.layout));
  document.querySelectorAll('input[name="sendMode"]').forEach((r) => (r.checked = r.value === opts.sendMode));
  document.querySelectorAll('input[name="timeFormat"]').forEach((r) => (r.checked = r.value === opts.timeFormat));
  $("personalize").checked = opts.personalize;
  $("photoClear").hidden = !photo;
}

function render() {
  cardCache.clear();
  renderStyleControls();
  showValidation();

  const tbody = $("guestRows");
  tbody.innerHTML = "";
  if (!guests.length) {
    tbody.innerHTML = `<tr><td colspan="3" class="empty">No guests yet.</td></tr>`;
  }
  guests.forEach((g, i) => {
    const tr = document.createElement("tr");
    if (g.sent) tr.className = "sent";
    const nameTd = document.createElement("td");
    nameTd.textContent = g.name || "—";
    const phoneTd = document.createElement("td");
    if (g.phone) phoneTd.textContent = "+" + g.phone;
    else phoneTd.innerHTML = `<span class="bad">No valid number (${escapeHtml(g.raw || "empty")})</span>`;
    const act = document.createElement("td");
    act.className = "actions";
    const label = { pending: "Not started", opened: "Opened — unconfirmed", shared: "Shared — unconfirmed", sent: "Sent — confirmed by you" }[g.status || "pending"];
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = label;
    act.appendChild(badge);
    if (g.pendingFiles && g.pendingFiles.length) {
      const pending = document.createElement("small");
      pending.textContent = " Attach manually: " + g.pendingFiles.join(", ");
      act.appendChild(pending);
    }
    if (g.status && g.status !== "pending") {
      const undo = document.createElement("button");
      undo.textContent = "Undo";
      undo.onclick = () => updateGuestStatus(g, "pending");
      act.appendChild(undo);
    }
    if (!g.sent && g.phone) {
      const confirmSent = document.createElement("button");
      confirmSent.textContent = "Mark sent";
      confirmSent.onclick = () => {
        if (g.pendingFiles?.length && !confirm("Have you attached all pending files and sent the message to this guest?")) return;
        updateGuestStatus(g, "sent");
      };
      act.appendChild(confirmSent);
    }
    const edit = document.createElement("button");
    edit.textContent = "Edit number";
    edit.onclick = () => {
      const raw = prompt("Phone number (include +country code for international numbers):", g.raw);
      if (raw === null) return;
      g.raw = raw;
      g.phone = normalizePhone(raw, $("cc").value);
      updateGuestStatus(g, "pending");
    };
    act.appendChild(edit);
    const send = document.createElement("button");
    send.className = "small" + (g.sent ? "" : " primary");
    send.textContent = g.sent ? "Resend" : "Send";
    send.disabled = !g.phone || validate().length > 0;
    send.onclick = () => sendTo(i);
    const del = document.createElement("button");
    del.className = "small";
    del.textContent = "Remove";
    del.setAttribute("aria-label", `Remove ${g.name || "guest"}`);
    del.onclick = () => { guests.splice(i, 1); render(); save(); };
    act.append(send, " ", del);
    tr.append(nameTd, phoneTd, act);
    tbody.appendChild(tr);
  });

  const first = guests.find((g) => !g.sent && g.phone) || guests[0] || { name: "Aisha" };
  $("previewName").textContent = first.name || "a guest";
  $("preview").innerHTML = waToHtml(buildMessage(first));

  // Card preview + WhatsApp bubble
  renderCard($("cardCanvas"), cardOptions(first));
  const cardMode = opts.sendMode === "card";
  $("linkCard").hidden = cardMode;
  $("bubbleCard").hidden = !cardMode;
  renderAttachments();
  $("linkCard").hidden = cardMode || attachments.length > 0; // WhatsApp shows no link preview when files are attached
  $("bubbleNote").hidden = !(cardMode || attachments.length) || isPhone();
  if (cardMode) {
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => {
      $("bubbleCard").src = $("cardCanvas").toDataURL("image/jpeg", 0.7);
      if (first.phone) getCardBlob(first); // prepare the next card so sharing opens on the first tap
    }, 200);
  }

  const valid = guests.filter((g) => g.phone).length;
  const sent = guests.filter((g) => g.sent).length;
  $("progress").textContent = guests.length ? `${sent} of ${valid} valid guests confirmed sent. ${guests.filter((g) => ["opened", "shared"].includes(g.status)).length} awaiting confirmation. ${guests.length - valid} invalid numbers.` : "";
  $("baseWarn").hidden = !isLocalBase();
}

// ---------- Wire up ----------
load();
loadPhoto();
loadAttachments();
$("attachBtn").onclick = () => $("attachFile").click();
$("attachFile").onchange = (e) => { handleAttachFiles(e.target.files); e.target.value = ""; };
FIELDS.forEach((f) => $(f).addEventListener("input", () => { render(); save(); }));
$("cc").addEventListener("change", () => {
  guests.forEach((g) => {
    const phone = normalizePhone(g.raw, $("cc").value);
    if (phone !== g.phone) { g.sent = false; g.status = "pending"; g.pendingFiles = []; }
    g.phone = phone;
  });
  render(); save();
});
document.querySelectorAll('input[name="layout"]').forEach((r) =>
  r.addEventListener("change", () => { opts.layout = r.value; render(); save(); })
);
document.querySelectorAll('input[name="sendMode"]').forEach((r) =>
  r.addEventListener("change", () => { opts.sendMode = r.value; render(); save(); })
);
document.querySelectorAll('input[name="timeFormat"]').forEach((r) =>
  r.addEventListener("change", () => { opts.timeFormat = r.value; render(); save(); })
);
$("personalize").addEventListener("change", (e) => { opts.personalize = e.target.checked; render(); save(); });
$("photoBtn").onclick = () => $("photoFile").click();
$("photoFile").onchange = (e) => { handlePhoto(e.target.files[0]); e.target.value = ""; };
$("photoClear").onclick = () => {
  photo = null;
  try { localStorage.removeItem(PHOTO_KEY); } catch (_) {}
  render();
};
$("dlCard").onclick = async () => {
  const g = guests.find((x) => !x.sent && x.phone) || guests[0];
  downloadBlob(await getCardBlob(g), cardFileName(g));
};
$("copyMsg").onclick = async () => {
  const g = guests.find((x) => !x.sent && x.phone) || guests[0];
  try {
    await navigator.clipboard.writeText(buildMessage(g));
    $("copyMsg").textContent = "Copied ✓";
    setTimeout(() => ($("copyMsg").textContent = "Copy message"), 1500);
  } catch (_) {
    alert("Couldn't copy. Select the preview text and copy it instead.");
  }
};

// Open the calendar / clock as soon as a date or time box is clicked.
document.querySelectorAll("input.picker").forEach((el) =>
  el.addEventListener("click", () => { try { el.showPicker(); } catch (_) {} })
);
// End date can't be before the start date, and defaults to the same day.
$("startDate").addEventListener("change", () => {
  $("endDate").min = $("startDate").value;
  if (!$("endDate").value || $("endDate").value < $("startDate").value) $("endDate").value = $("startDate").value;
  render(); save();
});
$("startDate").min = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(new Date().getDate()).padStart(2, "0")}`;
$("endDate").min = $("startDate").value || $("startDate").min;

$("pickContacts").onclick = pickContacts;
$("uploadBtn").onclick = () => $("file").click();
$("file").onchange = (e) => { handleFiles([...e.target.files]); e.target.value = ""; };
$("addBtn").onclick = () => {
  const name = $("addName").value, phone = $("addPhone").value;
  if (!phone.trim()) return;
  addGuests([{ name, phone }]);
  $("addName").value = $("addPhone").value = "";
  $("addName").focus();
};
$("addPhone").addEventListener("keydown", (e) => e.key === "Enter" && $("addBtn").click());
$("clearGuests").onclick = () => { if (confirm("Remove all guests from the list?")) { guests = []; render(); save(); } };
$("sendNext").onclick = sendNext;
$("resetSent").onclick = () => { guests.forEach((g) => { g.sent = false; g.status = "pending"; g.pendingFiles = []; }); render(); save(); };
$("dlIcs").onclick = () => {
  if (!showValidation()) return;
  const ev = currentEvent();
  downloadIcs({ ...ev, b: personalize(ev.b, "") });
};
render();
ensureCardFonts().then(render);
