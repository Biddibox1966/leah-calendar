(() => {
  const L = window.LeahLib;
  const V1_KEY = "leahcal:v1:notes";        // plain { date: text } mirror, kept so an older cached version never loses notes
  const V2_KEY = "leahcal:v2:notes";        // canonical { date: { text, updated, deleted? } }
  const CFG_KEY = "leahcal:v2:sync";        // { enabled, token, repo, path }  (token lives ONLY here, never in code)
  const STATE_KEY = "leahcal:v2:syncstate"; // { sha, lastSynced, status, message, dirty }
  const CAL_KEY = "leahcal:v2:current";     // id of the calendar shown last, so the app reopens on it
  const CALS = [   // order matters: the tabs show them in this order
    { id: "leah", name: "Leah", title: "Leah's Phone Calendar", possessive: "Leah's calendar", accent: "#1B7F57" },
    { id: "dave", name: "Dave", title: "Dave's Calendar", possessive: "Dave's calendar", accent: "#C42B45" },
    { id: "naomi", name: "Naomi", title: "Naomi's Calendar", possessive: "Naomi's calendar", accent: "#2B6BD6" }
  ];
  const calById = (id) => CALS.find((c) => c.id === id);
  // The fourth tab. It is a VIEW of the three calendars, not a calendar: it has no notes of its own and is never in CALS (so backup, import and sync never see it).
  const ALL = { id: "all", name: "All", title: "All Calendars", possessive: "All calendars", accent: "#4A4E69" };
  const viewById = (id) => (id === "all" ? ALL : calById(id));
  const OWNER_IDS = CALS.map((c) => c.id);
  const DEFAULT_REPO = "Biddibox1966/leah-calendar-notes";
  const DEFAULT_PATH = "notes.json";
  const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const WD_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const BACKUP_ERROR = "This file isn't a valid Leah's Calendar backup. Nothing was changed.";
  const TOAST_MS = 6000;
  const SYNC_POLL_MS = 60000;
  // v11: the Sync button is shown, but NOTHING syncs and no network call is made until Leah saves a key on her phone (syncOn() needs a key).
  // Tests can switch the whole feature off with window.__TEST_SYNC_ENABLED = false.
  const SYNC_ENABLED = window.__TEST_SYNC_ENABLED !== false;

  const $ = (id) => document.getElementById(id);
  const calName = $("calName"), sheetOwner = $("sheetOwner"), quickTitle = $("quickTitle");
  const monthTitle = $("monthTitle"), grid = $("grid"), prevBtn = $("prevBtn"), nextBtn = $("nextBtn");
  const todayBtn = $("todayBtn"), speakBtn = $("speakBtn"), speakLabel = $("speakLabel"), speakCaption = $("speakCaption");
  const backupBtn = $("backupBtn"), syncBtn = $("syncBtn");
  const overlay = $("overlay"), sheet = $("sheet"), sheetTitle = $("sheetTitle"), noteInput = $("noteInput");
  const cancelBtn = $("cancelBtn"), clearBtn = $("clearBtn"), saveBtn = $("saveBtn");
  const saveTopBtn = $("saveTopBtn"), micHelpBtn = $("micHelpBtn"), micHelpText = $("micHelpText");
  const typeBtn = $("typeBtn"), quickSheet = $("quickSheet"), quickInput = $("quickInput"), quickTarget = $("quickTarget"), quickMsg = $("quickMsg"), quickAddBtn = $("quickAddBtn"), quickCancelBtn = $("quickCancelBtn");
  const micBtn = $("micBtn"), micLabel = $("micLabel"), micStatus = $("micStatus");
  const photoAddBtn = $("photoAddBtn"), photoInput = $("photoInput"), photoThumbs = $("photoThumbs"), photoStatus = $("photoStatus");
  const photoViewer = $("photoViewer"), photoViewImg = $("photoViewImg"), photoMeta = $("photoMeta"), photoCloseBtn = $("photoCloseBtn");
  const photoRemoveBtn = $("photoRemoveBtn"), photoConfirm = $("photoConfirm"), photoConfirmMsg = $("photoConfirmMsg"), photoConfirmYes = $("photoConfirmYes"), photoConfirmNo = $("photoConfirmNo"), photoViewActions = $("photoViewActions");
  const diaryInput = $("diaryInput"), diaryMic = $("diaryMic"), diaryMicLabel = $("diaryMicLabel"), diaryStatus = $("diaryStatus"), diaryMicStatus = $("diaryMicStatus");
  const backupSheet = $("backupSheet"), backupLead = $("backupLead"), backupStatus = $("backupStatus");
  const backupMainActions = $("backupMainActions"), restoreChoices = $("restoreChoices"), replaceConfirm = $("replaceConfirm");
  const exportBtn = $("exportBtn"), importBtn = $("importBtn"), backupCloseBtn = $("backupCloseBtn");
  const mergeBtn = $("mergeBtn"), replaceBtn = $("replaceBtn"), restoreCancelBtn = $("restoreCancelBtn");
  const replaceYesBtn = $("replaceYesBtn"), replaceNoBtn = $("replaceNoBtn"), importFile = $("importFile");
  const syncSheet = $("syncSheet"), syncToken = $("syncToken"), syncRepo = $("syncRepo"), syncPath = $("syncPath");
  const syncStatus = $("syncStatus"), syncLast = $("syncLast");
  const syncSteps = $("syncSteps"), syncPasteBtn = $("syncPasteBtn");
  const syncSaveBtn = $("syncSaveBtn"), syncTestBtn = $("syncTestBtn"), syncCloseBtn = $("syncCloseBtn"), syncOffBtn = $("syncOffBtn");
  const allSheet = $("allSheet"), allTitle = $("allTitle"), allList = $("allList"), allEmpty = $("allEmpty"), allTip = $("allTip"), allEditBtns = $("allEditBtns"), allCloseBtn = $("allCloseBtn");
  const quickWho = $("quickWho");
  const copyRow = $("copyRow"), copyHint = $("copyHint"), copyBtns = [$("copyBtnA"), $("copyBtnB")];
  const toast = $("toast"), toastMsg = $("toastMsg"), toastUndo = $("toastUndo");

  let cal = "leah";         // id of the calendar showing right now
  let viewYear, viewMonth;
  let selectedKey = null;   // day whose note sheet is open
  let chosenKey = null;     // last tapped day (or today): where "Speak a note" goes when no date is said
  let lastFocus = null;
  let sheetCal = "leah";    // whose note the note sheet is editing (the shown calendar, or a person picked from the All view)
  let reopenAll = null;     // date key: when the note sheet was opened from the All day sheet, closing it comes back there
  let activeSheet = null;   // 'note' | 'backup' | 'sync' | 'quick' | 'all'
  let pendingImport = null;
  let toastTimer = null;
  let undoAction = null;

  const now = () => (window.__TEST_NOW ? new Date(window.__TEST_NOW) : new Date());

  /* ---------- dates ---------- */
  function dateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  const fromKey = (key) => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
  const isSameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  function formatMonth(y, m) { return new Date(y, m, 1).toLocaleDateString("en-AU", { month: "long", year: "numeric" }); }
  function formatLongDate(d) {
    const weekday = WEEKDAYS[(d.getDay() + 6) % 7];
    return `${weekday} ${d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}`;
  }
  function shortDate(key) { const d = fromKey(key); return `${WD_SHORT[(d.getDay() + 6) % 7]} ${d.getDate()} ${MON_SHORT[d.getMonth()]}`; }
  function startOfGrid(y, m) { const first = new Date(y, m, 1); return new Date(y, m, 1 - ((first.getDay() + 6) % 7)); }

  /* ---------- storage: v2 model + v1 mirror ---------- */
  let lastStampMs = 0;
  function stamp() { // strictly increasing ISO timestamps so two quick edits never tie
    let ms = Date.now();
    if (ms <= lastStampMs) ms = lastStampMs + 1;
    lastStampMs = ms;
    return new Date(ms).toISOString();
  }
  const nowIso = () => new Date().toISOString();

  function readJson(key) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; } }
  // Leah's calendar keeps the ORIGINAL storage keys (so her existing notes never move and an older cached version still works).
  // Dave and Naomi each get their own separate key.
  const notesKey = (id) => (id === "leah" ? V2_KEY : `${V2_KEY}:${id}`);
  function loadModel(id = cal) {
    if (!calById(id)) return {};                       // "all" has no notes of its own: never read or write a made-up key
    const v2 = readJson(notesKey(id));
    if (v2 && typeof v2 === "object" && !Array.isArray(v2)) return v2;
    if (id !== "leah") return {};
    const v1 = readJson(V1_KEY);                     // first run after upgrade: migrate, no note lost
    const model = L.migrateV1(v1 && typeof v1 === "object" ? v1 : {}, nowIso());
    writeModel(model, "leah");
    return model;
  }
  function writeModel(model, id = cal) {
    if (!calById(id)) return;
    localStorage.setItem(notesKey(id), JSON.stringify(model));
    if (id === "leah") localStorage.setItem(V1_KEY, JSON.stringify(L.liveNotes(model)));
  }
  const loadNotes = (id = cal) => L.liveNotes(loadModel(id));
  function setNoteText(model, key, text) { // text '' => tombstone
    const t = String(text || "").trim();
    model[key] = t ? { text: t, updated: stamp() } : { text: "", updated: stamp(), deleted: true };
  }
  function saveModelFromEdit(model, id = cal) { writeModel(model, id); queueSync(id); }
  const previewText = (t) => String(t || "").replace(/\s+/g, " ").trim();

  /* ---------- multi-day notes (spans) and repeating notes (rules): each calendar has its own, in their own keys ---------- */
  // Kept OUT of the notes model on purpose, so the notes format, sync, the add-note tool and older cached versions are untouched.
  const extraKey = (kind, id) => `leahcal:v2:${kind}` + (id === "leah" ? "" : `:${id}`);
  function loadMap(kind, id) {
    if (!calById(id)) return {};
    const r = L.cleanMap(readJson(extraKey(kind, id)), kind === "spans" ? L.cleanSpan : L.cleanRule);
    return r.map || {};
  }
  /* ---------- "How the day went": a private diary line per date, per calendar. Stays on the phone: it is in Backup, but never in sync. ---------- */
  const DIARY_MAX = 4000;
  function cleanDiaryEntry(x) {
    if (!x || typeof x !== "object" || Array.isArray(x) || typeof x.text !== "string") return null;
    const text = x.text.replace(/\r\n?/g, "\n").trim().slice(0, DIARY_MAX);
    if (!text) return null;
    return { text, updated: typeof x.updated === "string" && !isNaN(Date.parse(x.updated)) ? x.updated : "1970-01-01T00:00:00.000Z" };
  }
  const cleanDiary = (raw) => L.cleanMap(raw, cleanDiaryEntry).map || {};
  const loadDiary = (id) => (calById(id) ? cleanDiary(readJson(extraKey("diary", id))) : {});
  function saveDiary(id, map) {
    if (!calById(id)) return;
    if (Object.keys(map).length) localStorage.setItem(extraKey("diary", id), JSON.stringify(map));
    else localStorage.removeItem(extraKey("diary", id));
  }
  function saveMap(kind, id, map) {
    if (!calById(id)) return;
    if (Object.keys(map).length) localStorage.setItem(extraKey(kind, id), JSON.stringify(map));
    else localStorage.removeItem(extraKey(kind, id));
  }
  const loadSpans = (id = cal) => loadMap("spans", id);
  const saveSpans = (id, m) => saveMap("spans", id, m);
  const loadRepeats = (id = cal) => loadMap("repeats", id);
  const saveRepeats = (id, m) => saveMap("repeats", id, m);
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  // the span this day belongs to (its note still holds the span's text), with its position
  function spanOn(id, key, notes = loadNotes(id), spans = loadSpans(id)) {
    for (const sid of Object.keys(spans)) {
      const sp = spans[sid], i = L.spanIndex(sp, key);
      if (i >= 0 && L.findBlock(notes[key] || "", sp.text) >= 0) return { sid, sp, i };
    }
    return null;
  }
  // drops span records that no longer link at least two days
  function tidySpans(id) {
    const spans = loadSpans(id), notes = loadNotes(id);
    let changed = false;
    Object.keys(spans).forEach((sid) => {
      const sp = spans[sid];
      let linked = 0;
      for (let i = 0; i < sp.days; i++) if (L.findBlock(notes[L.addDays(sp.start, i)] || "", sp.text) >= 0) linked++;
      if (linked < 2) { delete spans[sid]; changed = true; }
    });
    if (changed) saveSpans(id, spans);
  }
  // repeating notes showing on one day: [{ rid, rule, text, edited }]
  function repeatsOn(id, key, rules = loadRepeats(id)) {
    const out = [];
    Object.keys(rules).forEach((rid) => { const o = L.occursOn(rules[rid], key); if (o) out.push({ rid, rule: rules[rid], text: o.text, edited: o.edited }); });
    return out;
  }
  // every repeat instance in a date range, as { date: [texts] }
  function repeatTextsBetween(id, from, to) {
    const rules = loadRepeats(id), out = {};
    Object.keys(rules).forEach((rid) => L.occurrencesBetween(rules[rid], from, to).forEach((o) => { (out[o.date] = out[o.date] || []).push(o.text); }));
    return out;
  }

  /* ---------- render ---------- */
  function render() {
    if (cal === "all") { renderAll(); return; }
    grid.classList.remove("all-view");
    const notes = loadNotes();
    const spans = loadSpans();
    const today = now();
    monthTitle.textContent = formatMonth(viewYear, viewMonth);
    grid.setAttribute("aria-label", monthTitle.textContent);
    grid.innerHTML = "";
    const start = startOfGrid(viewYear, viewMonth);
    const reps = repeatTextsBetween(cal, dateKey(start), dateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 41)));
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = dateKey(d);
      const note = previewText(notes[key] || "");
      const rtexts = reps[key] || [];
      const inSpan = note ? spanOn(cal, key, notes, spans) : null;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day";
      btn.dataset.date = key;
      btn.setAttribute("role", "gridcell");
      if (d.getMonth() !== viewMonth) btn.classList.add("other");
      if (isSameDay(d, today)) btn.classList.add("today");
      if (key === chosenKey) btn.classList.add("chosen");
      if (note || rtexts.length) btn.classList.add("has-note");
      if (hasPhoto(key)) btn.classList.add("has-photo");
      if (inSpan) {   // a multi-day note: a joined bar under the days, and "2/3" in the corner
        const last = inSpan.sp.days - 1;
        btn.classList.add("span", inSpan.i === 0 ? "span-start" : inSpan.i === last ? "span-end" : "span-mid");
        const tag = document.createElement("span");
        tag.className = "span-tag";
        tag.textContent = `${inSpan.i + 1}/${inSpan.sp.days}`;
        tag.setAttribute("aria-hidden", "true");
        btn.appendChild(tag);
      }
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = String(d.getDate());
      btn.appendChild(num);
      if (note || rtexts.length) {
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.setAttribute("aria-hidden", "true");
        btn.appendChild(dot);
      }
      if (note) {
        const preview = document.createElement("span");
        preview.className = "preview" + (rtexts.length ? " one" : "");
        preview.textContent = note;
        btn.appendChild(preview);
      }
      rtexts.slice(0, note ? 1 : 2).forEach((t) => {   // repeating notes: one line each, with the repeat sign
        const rp = document.createElement("span");
        rp.className = "rp";
        rp.textContent = "↻ " + previewText(t);
        btn.appendChild(rp);
      });
      const label = formatLongDate(d);
      const bits = [];
      if (note) bits.push(`note: ${note}` + (inSpan ? ` (day ${inSpan.i + 1} of ${inSpan.sp.days})` : ""));
      rtexts.forEach((t) => bits.push(`repeating: ${previewText(t)}`));
      btn.setAttribute("aria-label", bits.length ? `${label}, ${bits.join("; ")}` : label);
      btn.addEventListener("click", () => openNoteSheet(key, btn));
      grid.appendChild(btn);
    }
    updateSpeakCaption();
  }

  /* ---------- the All view: every note from all three calendars, colour-coded, shared lines shown once ---------- */
  const allNotes = () => { const o = {}; OWNER_IDS.forEach((id) => { o[id] = loadNotes(id); }); return o; };
  // repeating notes join the day's lines like any other line (so the same text in two calendars still shows once), marked with ↻
  let allReps = {};               // { calId: { date: [texts] } } for the dates on screen
  function loadAllReps(from, to) { allReps = {}; OWNER_IDS.forEach((id) => { allReps[id] = repeatTextsBetween(id, from, to); }); }
  const dayLines = (notes, key) => {
    const by = {}, rset = {};
    OWNER_IDS.forEach((id) => {
      const r = (allReps[id] && allReps[id][key]) || [];
      by[id] = [notes[id][key] || ""].concat(r).filter(Boolean).join("\n");
      rset[id] = new Set(r.flatMap((t) => L.noteLines(t)).map(L.normLine));
    });
    return L.mergeDayLines(by, OWNER_IDS).map((line) => Object.assign(line, { repeat: line.owners.some((o) => rset[o].has(L.normLine(line.text))) }));
  };
  const lineOwner = (line) => (line.owners.length === 1 ? line.owners[0] : "shared");
  const ownerNames = (ids) => ids.map((id) => calById(id).name).join(", ");
  const dot = (who) => { const d = document.createElement("span"); d.className = "od"; d.dataset.who = who; return d; };
  const MAX_CELL_LINES = 2;
  function renderAll() {
    const notes = allNotes();
    const today = now();
    grid.classList.add("all-view");
    monthTitle.textContent = formatMonth(viewYear, viewMonth);
    grid.setAttribute("aria-label", monthTitle.textContent);
    grid.innerHTML = "";
    const start = startOfGrid(viewYear, viewMonth);
    loadAllReps(dateKey(start), dateKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 41)));
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = dateKey(d);
      const lines = dayLines(notes, key);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day";
      btn.dataset.date = key;
      btn.setAttribute("role", "gridcell");
      if (d.getMonth() !== viewMonth) btn.classList.add("other");
      if (isSameDay(d, today)) btn.classList.add("today");
      if (key === chosenKey) btn.classList.add("chosen");
      if (lines.length) btn.classList.add("has-note");
      if (hasPhoto(key)) btn.classList.add("has-photo");
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = String(d.getDate());
      btn.appendChild(num);
      lines.slice(0, MAX_CELL_LINES).forEach((line) => {
        const al = document.createElement("span");
        al.className = "al";
        al.dataset.owner = lineOwner(line);
        const dots = document.createElement("span");
        dots.className = "al-dots";
        dots.setAttribute("aria-hidden", "true");
        line.owners.forEach((who) => dots.appendChild(dot(who)));
        const text = document.createElement("span");
        text.className = "al-text";
        text.textContent = (line.repeat ? "↻ " : "") + line.text;
        al.append(dots, text);
        btn.appendChild(al);
      });
      if (lines.length > MAX_CELL_LINES) {
        const more = document.createElement("span");
        more.className = "al-more";
        more.textContent = `+${lines.length - MAX_CELL_LINES} more`;
        btn.appendChild(more);
      }
      const label = formatLongDate(d);
      btn.setAttribute("aria-label", lines.length ? `${label}, ${lines.map((l) => `${l.repeat ? "repeating: " : ""}${l.text} (${ownerNames(l.owners)})`).join("; ")}` : label);
      btn.addEventListener("click", () => (cal === "all" ? openAllSheet(key, btn) : openNoteSheet(key, btn)));
      grid.appendChild(btn);
    }
    updateSpeakCaption();
  }
  function updateSpeakCaption() {
    if (speaking) return;
    speakCaption.innerHTML = "";
    speakCaption.append("Say a date, or it goes to ");
    const b = document.createElement("strong");
    b.textContent = shortDate(chosenKey);
    speakCaption.appendChild(b);
    if (cal === "all") speakCaption.append(". You'll choose whose calendar next.");
  }
  function goToToday() { stopAllSpeech("Stopped listening because you changed month. Nothing was saved. Tap Speak a note to try again.", { mic: false }); const t = now(); viewYear = t.getFullYear(); viewMonth = t.getMonth(); render(); }
  function showMonthOf(key) {
    const d = fromKey(key);
    if (d.getFullYear() !== viewYear || d.getMonth() !== viewMonth) { viewYear = d.getFullYear(); viewMonth = d.getMonth(); }
  }

  /* ---------- toast ---------- */
  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    toast.classList.remove("error", "top");
    undoAction = null;
  }
  function showToast(msg, opts = {}) {
    clearTimeout(toastTimer);
    toast.classList.toggle("error", !!opts.error);
    toast.classList.toggle("top", !!opts.top);
    toastMsg.textContent = msg;
    undoAction = opts.undo || null;
    toastUndo.hidden = !undoAction;
    toast.hidden = false;
    toastTimer = setTimeout(hideToast, opts.ms || TOAST_MS);
  }
  toastUndo.addEventListener("click", () => {
    const fn = undoAction;
    hideToast();
    if (fn) fn();
  });

  /* ---------- speech ---------- */
  const standalone = () => { try { return navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches); } catch { return false; } };
  const TIPS = "Try opening Leah's Phone Calendar in Safari, check Siri & Dictation are on in Settings, or tap the microphone key on your keyboard.";
  const SPEECH_ERRORS = {
    "not-allowed": "The microphone is blocked. Allow the microphone for this site in Settings, or use the microphone key on your keyboard.",
    "service-not-allowed": "Voice isn't available here. " + TIPS,
    "no-start": "Voice didn't start. If your iPhone asked to use the microphone, tap Allow and try again. " + TIPS,
    "start-failed": "Voice couldn't start. " + TIPS,
    "network": "Couldn't reach the speech service. Check your internet, or use the microphone key on your keyboard.",
    "no-speech": "I didn't hear anything. Tap the mic and try again.",
    "audio-capture": "I can't find a microphone. The microphone key on your keyboard may still work.",
    "language-not-supported": "This device can't do Australian English speech. The microphone key on your keyboard still works.",
    "default": "Speech didn't work this time. You can still type, or use the microphone key on your keyboard."
  };
  const NOTHING_HEARD = "I didn't hear anything. Tap the mic, wait for “Listening…”, then speak, and tap again when you're done.";
  const UNSUPPORTED = "Voice isn't available in this browser. The microphone key on your keyboard still works.";
  // These mean "voice can't work right now": open the type-or-dictate box instead of just showing a message.
  const FALLBACK_CODES = ["no-start", "start-failed", "service-not-allowed", "not-allowed", "audio-capture", "language-not-supported", "network", "unsupported"];
  const START_WATCHDOG_MS = 3500;   // no sign the recogniser started -> give up and say so
  const SILENCE_MS = 15000;         // started but nothing heard for this long -> stop
  const STOP_GRACE_MS = 2500;       // asked to stop but no end event -> force the UI back to normal
  const STOP_GRACE_EMPTY_MS = 4500; // ...but if nothing has been heard yet, wait longer: iPhones often deliver the words only AFTER stop
  const LATE_RESULT_MS = 700;       // the recogniser ended with nothing heard after a stop: give a late result this long to arrive
  const speechCtor = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  const speechSupported = () => !!speechCtor();
  const speechMessage = (code) => (SPEECH_ERRORS[code] || SPEECH_ERRORS.default) + (code && code !== "no-speech" && code !== "default" ? ` [${code}]` : "");
  const speechLog = (window.__speechLog = []);
  const logSpeech = (ev) => { speechLog.push(ev); if (speechLog.length > 40) speechLog.shift(); };

  // Starts recognition. MUST be called straight from a tap (iOS needs a user gesture): nothing is awaited before start().
  // h: onStart(), onText(text), onEnd({ text, errored, code, stopped, started, sid })  (onEnd fires exactly once per attempt, whatever the browser does)
  // Every attempt is its own SESSION with a fresh recogniser, its own timers and its own transcript buffer. Events from any older
  // recogniser instance (a late onend / onresult / onerror from the previous attempt) are ignored, so they can never reset this attempt.
  // Returns { id, stop(), finishNow(), abort(), isEnded() }.
  let sessionSeq = 0;
  let liveRec = null;   // the one recogniser instance that may be holding the microphone right now
  // Fully lets go of a recogniser: no more events from it, and abort() so iOS really releases the microphone (harmless if it already ended).
  function releaseRec(r) {
    if (!r) return;
    r.onstart = r.onaudiostart = r.onsoundstart = r.onspeechstart = r.onresult = r.onerror = r.onend = null;
    try { r.abort(); } catch { /* ignore */ }
    if (liveRec === r) liveRec = null;
  }
  function listen(h) {
    const Ctor = speechCtor();
    const sid = ++sessionSeq;
    let rec = null, gen = 0, latest = "", code = "", ended = false, started = false, userStopped = false, retrying = false, retried = false;
    let startTimer = null, silenceTimer = null, graceTimer = null, retryTimer = null;
    const clearTimers = () => { clearTimeout(startTimer); clearTimeout(silenceTimer); clearTimeout(graceTimer); clearTimeout(retryTimer); };
    const finish = () => {
      if (ended) return;
      ended = true; clearTimers();
      releaseRec(rec);                                            // every session ends with its recogniser fully released
      if (!started && !code && !userStopped) code = "no-start";   // ended without ever starting: treat as failure, not "no speech"
      logSpeech(`end#${sid}:` + (code || "ok") + (latest ? "" : ":empty"));
      // stopped: true when Leah tapped stop herself. Whatever was heard (interim included) is always handed over.
      h.onEnd({ text: latest, errored: !!code, code, stopped: userStopped, started, sid });
    };
    // The recogniser's end event. After a tap on stop with nothing heard yet, wait a moment for a late result before giving up.
    const onRecEnd = () => {
      if (ended) return;
      if (userStopped && !latest) { clearTimeout(graceTimer); graceTimer = setTimeout(finish, LATE_RESULT_MS); return; }
      finish();
    };
    const markStarted = (why) => {
      logSpeech(why);
      if (ended) return;
      if (!started) { started = true; clearTimeout(startTimer); h.onStart(); }
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } armGrace(); }, SILENCE_MS);
    };
    const armGrace = () => { clearTimeout(graceTimer); graceTimer = setTimeout(() => { try { rec.abort(); } catch { /* ignore */ } finish(); }, latest ? STOP_GRACE_MS : STOP_GRACE_EMPTY_MS); };
    // Creates a brand-new recogniser for this session and starts it. Throws if start() throws.
    function begin() {
      const g = ++gen;
      retrying = false;
      if (liveRec && liveRec !== rec) releaseRec(liveRec);        // a forgotten instance must never keep the microphone from this one
      const old = rec;
      const r = new Ctor();
      rec = r; liveRec = r;
      if (old && old !== r) releaseRec(old);                      // retry: let go of the previous instance before the new one starts
      r.lang = "en-AU";
      r.interimResults = true;
      r.continuous = false;
      r.maxAlternatives = 1;
      const live = () => g === gen && !ended;   // false for events from an older instance, or after this session finished
      r.onstart = () => { if (live()) markStarted("start"); };
      r.onaudiostart = () => { if (live()) markStarted("audiostart"); };
      r.onsoundstart = () => { if (live()) markStarted("soundstart"); };
      r.onspeechstart = () => { if (live()) markStarted("speechstart"); };
      r.onresult = (e) => {
        if (!live()) return;
        let t = "";
        for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
        t = t.replace(/\s+/g, " ").trim();
        if (t) latest = t;                       // never let an empty replayed result wipe words already heard
        markStarted("result");
        if (latest) h.onText(latest);
      };
      r.onerror = (e) => {
        if (!live()) return;
        const c = (e && e.error) || "unknown"; logSpeech("error:" + c);
        // iOS sometimes answers a quick second start() with "aborted" before anything began (the last recogniser was still letting go
        // of the microphone): start once more, with a fresh recogniser, instead of giving up.
        if (c === "aborted" && !started && !userStopped && !retried) {
          retried = true; retrying = true; logSpeech("retry");
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            if (ended || userStopped || g !== gen) return;
            try { begin(); } catch (err) { logSpeech("throw:" + (err && err.name)); code = code || "start-failed"; try { r.abort(); } catch { /* ignore */ } finish(); }
          }, 700);
          return;
        }
        if (c !== "aborted" && c !== "no-speech") code = code || c; else if (c === "no-speech") code = code || "";
      };
      r.onend = () => { if (!live() || retrying) return; onRecEnd(); };
      logSpeech(`start()#${sid}`);
      r.start();                                   // synchronous with the tap (the retry has no tap, but the page is already allowed)
    }
    const ctl = {
      id: sid,
      isEnded: () => ended,
      stop() { if (ended || userStopped) return; userStopped = true; retrying = false; clearTimeout(startTimer); clearTimeout(retryTimer); try { rec.stop(); } catch { /* ignore */ } armGrace(); },
      // A second tap while we are still waiting for the words: stop waiting, save whatever has been heard right now.
      finishNow() { if (ended) return; userStopped = true; clearTimeout(retryTimer); try { rec.abort(); } catch { /* ignore */ } finish(); },
      abort() { userStopped = true; ended = true; clearTimers(); releaseRec(rec); }
    };
    try {
      begin();
      const watchdog = () => {                       // never leave the button looking dead
        if (started || ended || userStopped) return;
        logSpeech("watchdog");
        if (!retried) {                              // iOS sometimes swallows a start() while it is still letting go of the microphone: once more, fresh recogniser
          retried = true; logSpeech("retry-watchdog");
          try { begin(); startTimer = setTimeout(watchdog, START_WATCHDOG_MS); return; } catch (err) { logSpeech("throw:" + (err && err.name)); code = code || "start-failed"; finish(); return; }
        }
        code = code || "no-start";
        finish();
      };
      startTimer = setTimeout(watchdog, START_WATCHDOG_MS);
    } catch (err) {
      logSpeech("throw:" + (err && err.name));
      code = "start-failed";
      finish();                                      // ends synchronously: callers must check ctl.isEnded() before keeping the handle
    }
    return ctl;
  }

  /* --- mic in the note sheet --- */
  let micCtl = null;
  function setMicUi(state) { // false | "starting" | "listening"
    micBtn.classList.toggle("listening", !!state);
    micBtn.setAttribute("aria-pressed", String(!!state));
    micLabel.textContent = state === "starting" ? "Starting… tap to cancel" : state ? "Listening… tap to stop" : "Tap to speak";
  }
  function setMicStatus(msg) { micStatus.hidden = !msg; micStatus.textContent = msg || ""; }
  function stopMic(abort) {
    if (micCtl) { if (abort) micCtl.abort(); else micCtl.stop(); }
    if (abort) { micCtl = null; micStopping = false; setMicUi(false); }
  }
  let micStopping = false;
  micBtn.addEventListener("click", () => {
    if (micCtl) {
      if (micStopping) { micCtl.finishNow(); return; }          // second tap while it is still finishing: stop waiting, keep what was heard
      micStopping = true; micLabel.textContent = "Finishing up…"; stopMic(false); return;
    }
    if (!speechSupported()) { setMicStatus(UNSUPPORTED); noteInput.focus(); return; }
    setMicStatus("");
    stopDiaryMic(true);                                          // only ONE recogniser may ever be live
    const base = noteInput.value;
    const sep = base && !/\s$/.test(base) ? " " : "";
    setMicUi("starting");
    micStopping = false;
    const mic = listen({
      onStart: () => { if (!micStopping) setMicUi("listening"); },
      onText: (text) => { noteInput.value = base + sep + text; scheduleNoteDraft(); },
      onEnd: ({ text, errored, code, stopped, sid }) => {
        if (micCtl && micCtl.id !== sid) return;                // an older attempt finishing late must never reset this one
        micCtl = null; micStopping = false;
        setMicUi(false);
        if (errored && !(stopped && text)) setMicStatus(speechMessage(code) + " You can also just type your note here.");   // heard words are already in the box: keep them
        else if (!text) setMicStatus(stopped ? NOTHING_HEARD : speechMessage("no-speech"));
        noteInput.focus({ preventScroll: true });
      }
    });
    if (!mic.isEnded()) micCtl = mic;                           // a start() that failed straight away has already finished: don't keep a dead handle
  });

  /* --- "How the day went": autosaved as she types (short pause), when she leaves the box, and when the sheet closes --- */
  let diaryCal = null, diaryKey = null, diaryDirty = false, diaryTimer = null, diaryStatusTimer = null;
  const DIARY_SAVE_MS = 700;
  function setDiaryStatus(msg) { diaryStatus.textContent = msg; }
  function flushDiary() {
    clearTimeout(diaryTimer); diaryTimer = null;
    if (!diaryDirty || !diaryKey || !calById(diaryCal)) { diaryDirty = false; return; }
    diaryDirty = false;
    const map = loadDiary(diaryCal), e = cleanDiaryEntry({ text: diaryInput.value, updated: stamp() });
    if (e) map[diaryKey] = e; else delete map[diaryKey];
    saveDiary(diaryCal, map);
    setDiaryStatus(e ? "Saved" : "");
  }
  function loadDiaryIntoBox(id, key) {
    flushDiary();
    diaryCal = id; diaryKey = key; diaryDirty = false;
    const e = loadDiary(id)[key];
    diaryInput.value = e ? e.text : "";
    setDiaryStatus(e ? "Saved" : "");
    setDiaryMicUi(false); diaryMicStatus.hidden = true; diaryMicStatus.textContent = "";
    diaryMic.hidden = !speechSupported();
  }
  diaryInput.addEventListener("input", () => {
    diaryDirty = true; setDiaryStatus("Saving…");
    clearTimeout(diaryTimer); diaryTimer = setTimeout(flushDiary, DIARY_SAVE_MS);
  });
  diaryInput.addEventListener("blur", flushDiary);
  window.addEventListener("pagehide", flushDiary);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushDiary(); });

  /* --- v16: the day's note saves by itself when she leaves it without pressing Save --- */
  // Closing the day sheet any way other than Save or Clear (Cancel, tapping outside it, Escape, going back to the All day sheet),
  // and the app being hidden or closed (visibilitychange hidden, pagehide, beforeunload), saves what is in the note box onto that
  // same day of that same calendar: a new entry is added, an edited entry is updated in place, never a second copy.
  // An empty box never adds or deletes anything here (Clear and an empty Save still remove a note, as before), and an unchanged
  // box writes nothing. While she types, the words are also kept as a draft on the phone (never synced, never in Backup), so if
  // iOS kills the app mid-sentence they are put onto the day the next time the app opens.
  // Save compares with the words that were in the box when the day opened (sheetBaseText), so an automatic save in between
  // (e.g. the app was hidden) never makes Save think nothing changed on a multi-day or repeating note.
  const DRAFT_KEY = "leahcal:v2:draft";
  let sheetBaseText = "";      // the note box's words when this day (or this repeating note) was opened
  let noteDraftTimer = null;
  let skipNoteAutoSave = false; // set by Save / Clear: they have already dealt with the box
  const noteSheetOpen = () => !overlay.hidden && activeSheet === "note" && !!selectedKey && !!calById(sheetCal);
  const boxBase = () => String(sheetBaseText || "").trim();
  function readNoteDraft() {
    const d = readJson(DRAFT_KEY);
    return d && typeof d === "object" && !Array.isArray(d) && typeof d.text === "string" && typeof d.key === "string" && calById(d.cal) ? d : null;
  }
  function dropNoteDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }
  function keepNoteDraft() {   // remember the box as it is now (or forget the draft if it is back to how it was, or empty)
    clearTimeout(noteDraftTimer); noteDraftTimer = null;
    if (!noteSheetOpen()) return;
    const text = noteInput.value.trim();
    if (!text || text === boxBase()) { dropNoteDraft(); return; }
    const d = { cal: sheetCal, key: selectedKey, text, base: boxBase(), mode: sheetMode };
    const prev = readNoteDraft();
    if (prev && typeof prev.auto === "string") d.auto = prev.auto;   // words an earlier automatic save (app hidden) already put on the day
    if (sheetMode === "instance" && sheetInst) d.rid = sheetInst.rid;
    if (sheetSpan) d.span = true;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* storage full: closing still saves */ }
  }
  function scheduleNoteDraft() { keepNoteDraft(); }   // straight away, so even the last word typed is kept
  // Puts `text` onto the day it belongs to. Returns true if something was written.
  function storeAutoNote(id, key, text, mode, rid, isSpan) {
    text = String(text || "").trim().slice(0, L.MAX_TEXT);
    if (!text || !calById(id) || !key) return false;
    if (mode === "instance") {          // one day of a repeating note: change just this day, never the whole series
      const rules = loadRepeats(id), rule = rules[rid], o = rule && L.occursOn(rule, key);
      if (!o || o.text.trim() === text) return false;
      rule.exc = rule.exc || {}; rule.exc[key] = { text }; rule.updated = stamp(); rules[rid] = rule;
      saveRepeats(id, rules);
      return true;
    }
    const model = loadModel(id), stored = model[key] && !model[key].deleted ? model[key].text : "";
    if (stored.trim() === text) return false;
    if (isSpan) {                        // one day of a multi-day note: same as Save > "Just this day"
      setNoteText(model, key, text); saveModelFromEdit(model, id); tidySpans(id);
      return true;
    }
    if (stored && text.length > L.MAX_TEXT) return false;
    setNoteText(model, key, text);
    saveModelFromEdit(model, id);
    return true;
  }
  // Saves the open note box if it has new words. The sheet may stay open (app hidden) or be closing.
  function autoSaveNote(closing) {
    clearTimeout(noteDraftTimer); noteDraftTimer = null;
    if (!noteSheetOpen()) return false;
    const text = noteInput.value.trim();
    let wrote = false;
    if (text && text !== boxBase()) wrote = storeAutoNote(sheetCal, selectedKey, text, sheetMode, sheetInst && sheetInst.rid, !!sheetSpan);
    if (!closing && noteSheetOpen()) {   // still open (the app was hidden): remember what was put on the day, in case she keeps typing and iOS closes the app
      if (wrote) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ cal: sheetCal, key: selectedKey, text, base: boxBase(), auto: text, mode: sheetMode, rid: sheetInst ? sheetInst.rid : undefined, span: !!sheetSpan })); } catch { /* ignore */ } }
    } else dropNoteDraft();
    return wrote;
  }
  // On opening the app: words kept as a draft but never saved (iOS closed the app while she was typing) go onto their day now.
  function recoverNoteDraft() {
    const d = readNoteDraft();
    dropNoteDraft();
    if (!d) return;
    const text = d.text.trim(), base = String(d.base || "").trim();
    if (!text || text === base) return;
    let now_;
    if (d.mode === "instance") { const rule = loadRepeats(d.cal)[d.rid], o = rule && L.occursOn(rule, d.key); now_ = o ? o.text.trim() : null; }
    else now_ = String(loadNotes(d.cal)[d.key] || "").trim();
    if (now_ === null || (now_ !== base && now_ !== String(d.auto || "\u0000").trim())) return;   // that day was changed some other way since (e.g. synced): leave it alone
    storeAutoNote(d.cal, d.key, text, d.mode, d.rid, !!d.span);
  }
  // dictation into the diary box: the same fixed listen() as everywhere else (fresh recogniser per tap, full release at the end)
  let diaryCtl = null, diaryStopping = false;
  function setDiaryMicUi(state) {
    diaryMic.classList.toggle("listening", !!state);
    diaryMic.setAttribute("aria-pressed", String(!!state));
    diaryMicLabel.textContent = state === "starting" ? "Starting… tap to cancel" : state ? "Listening… tap to stop" : "Tap to speak";
  }
  function setDiaryMicStatus(msg) { diaryMicStatus.hidden = !msg; diaryMicStatus.textContent = msg || ""; }
  function stopDiaryMic(abort) {
    if (!diaryCtl) return;
    if (abort) { diaryCtl.abort(); diaryCtl = null; diaryStopping = false; setDiaryMicUi(false); }
    else diaryCtl.stop();
  }
  diaryMic.addEventListener("click", () => {
    if (diaryCtl) {
      if (diaryStopping) { diaryCtl.finishNow(); return; }
      diaryStopping = true; diaryMicLabel.textContent = "Finishing up…"; stopDiaryMic(false); return;
    }
    if (!speechSupported()) { setDiaryMicStatus(UNSUPPORTED); diaryInput.focus(); return; }
    if (micCtl) { micCtl.abort(); micCtl = null; micStopping = false; setMicUi(false); }   // only ONE recogniser may ever be live
    setDiaryMicStatus("");
    const base = diaryInput.value, sep = base && !/\s$/.test(base) ? " " : "";
    setDiaryMicUi("starting"); diaryStopping = false;
    const ctl = listen({
      onStart: () => { if (!diaryStopping) setDiaryMicUi("listening"); },
      onText: (text) => { diaryInput.value = (base + sep + text).slice(0, DIARY_MAX); diaryDirty = true; setDiaryStatus("Saving…"); clearTimeout(diaryTimer); diaryTimer = setTimeout(flushDiary, DIARY_SAVE_MS); },
      onEnd: ({ text, errored, code, stopped, sid }) => {
        if (diaryCtl && diaryCtl.id !== sid) return;
        diaryCtl = null; diaryStopping = false;
        setDiaryMicUi(false);
        flushDiary();
        if (errored && !(stopped && text)) setDiaryMicStatus(speechMessage(code) + " You can also just type here.");
        else if (!text) setDiaryMicStatus(stopped ? NOTHING_HEARD : speechMessage("no-speech"));
        diaryInput.focus({ preventScroll: true });
      }
    });
    if (!ctl.isEnded()) diaryCtl = ctl;
  });

  /* ---------- photos: kept on THIS phone in IndexedDB (downscaled JPEG). Leah's own photos are never sent anywhere; Biddi's arrive through sync ---------- */
  const PHOTO_MAX_EDGE = 1600, PHOTO_QUALITY = 0.8, PHOTO_MAX_BYTES = 12 * 1024 * 1024, PHOTO_MAX_PER_DAY = 40;
  let photoDbP = null;
  function photoDb() {
    if (photoDbP) return photoDbP;
    photoDbP = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("no-idb")); return; }
      const req = indexedDB.open("leahcal-photos", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("photos", { keyPath: "id" }).createIndex("cd", ["cal", "date"]);
        db.createObjectStore("hidden", { keyPath: "id" });   // Biddi's pictures Leah removed: never fetched again
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("idb"));
    });
    photoDbP.catch(() => { photoDbP = null; });
    return photoDbP;
  }
  const idbReq = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function photoTx(stores, mode, fn) {
    const db = await photoDb();
    const tx = db.transaction(stores, mode);
    const done = new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
    const out = await fn(...stores.map((s) => tx.objectStore(s)));
    await done;
    return out;
  }
  const photosOn = async (id, date) => (await photoTx(["photos"], "readonly", (p) => idbReq(p.index("cd").getAll(IDBKeyRange.only([id, date]))))).sort((a, b) => String(a.added).localeCompare(String(b.added)) || a.id.localeCompare(b.id));
  const photoPut = (rec) => photoTx(["photos"], "readwrite", (p) => idbReq(p.put(rec)));
  const photoDelete = (id) => photoTx(["photos"], "readwrite", (p) => idbReq(p.delete(id)));
  const photoHide = (id) => photoTx(["photos", "hidden"], "readwrite", async (p, h) => { await idbReq(h.put({ id })); await idbReq(p.delete(id)); });
  const photoKnownIds = () => photoTx(["photos", "hidden"], "readonly", async (p, h) => ({ have: new Set(await idbReq(p.getAllKeys())), hidden: new Set(await idbReq(h.getAllKeys())) }));
  const photoAllOf = (id) => photoTx(["photos"], "readonly", async (p) => (await idbReq(p.getAll())).filter((r) => r.cal === id));
  let photoDays = {};   // { calId: Set(date) } for the little marker on the month grid (keys only: no pictures are loaded for this)
  async function refreshPhotoDays() {
    try {
      const next = {};
      await photoTx(["photos"], "readonly", (p) => new Promise((res, rej) => {
        const req = p.index("cd").openKeyCursor();
        req.onsuccess = () => { const c = req.result; if (!c) { res(); return; } (next[c.key[0]] = next[c.key[0]] || new Set()).add(c.key[1]); c.continue(); };
        req.onerror = () => rej(req.error);
      }));
      const same = OWNER_IDS.every((id) => [...(next[id] || [])].sort().join() === [...(photoDays[id] || [])].sort().join());
      photoDays = next;
      if (!same) render();
    } catch { /* no IndexedDB here: no marker, no photos */ }
  }
  const hasPhoto = (key) => (cal === "all" ? OWNER_IDS.some((id) => photoDays[id] && photoDays[id].has(key)) : !!(photoDays[cal] && photoDays[cal].has(key)));
  const bufToB64 = (buf) => { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  const b64ToBuf = (str) => { const s = atob(str.replace(/\s/g, "")), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };
  // shrink to at most PHOTO_MAX_EDGE on the long side, JPEG ~0.8, upright (the phone's rotation flag applied)
  async function downscalePhoto(file) {
    let src, w, h, revoke = null;
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); w = src.width; h = src.height; }
    catch {
      const url = URL.createObjectURL(file); revoke = url;
      src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("decode")); im.src = url; });
      w = src.naturalWidth; h = src.naturalHeight;
    }
    if (!w || !h) throw new Error("empty");
    const k = Math.min(1, PHOTO_MAX_EDGE / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const canvas = document.createElement("canvas"); canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch); ctx.drawImage(src, 0, 0, cw, ch);
    if (src.close) src.close();
    if (revoke) URL.revokeObjectURL(revoke);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", PHOTO_QUALITY));
    if (!blob) throw new Error("encode");
    return { buf: await blob.arrayBuffer(), type: "image/jpeg", w: cw, h: ch };
  }
  let photoCal = null, photoKey = null, photoToken = 0, photoUrls = [], photoShown = [], viewing = null;
  const photoSayStatus = (msg, isErr) => { photoStatus.hidden = !msg; photoStatus.textContent = msg || ""; photoStatus.classList.toggle("error", !!isErr); };
  function revokePhotoUrls() { photoUrls.forEach((u) => URL.revokeObjectURL(u)); photoUrls = []; }
  function renderPhotoThumbs(list) {
    revokePhotoUrls(); photoShown = list; photoThumbs.innerHTML = "";
    list.forEach((rec, i) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "photo-thumb"; b.dataset.id = rec.id;
      b.setAttribute("aria-label", `Photo ${i + 1} of ${list.length}${rec.source === "biddi" ? ", from Biddi" : ""}. Tap to open.`);
      const img = document.createElement("img"); img.alt = "";
      const url = URL.createObjectURL(new Blob([rec.buf], { type: rec.type || "image/jpeg" })); photoUrls.push(url); img.src = url;
      b.appendChild(img);
      if (rec.source === "biddi") { const t = document.createElement("span"); t.className = "from-biddi"; t.textContent = "Biddi"; b.appendChild(t); }
      b.addEventListener("click", () => openPhotoViewer(rec));
      photoThumbs.appendChild(b);
    });
  }
  async function loadPhotosIntoBox(id, key) {
    const token = ++photoToken;
    photoCal = id; photoKey = key; photoSayStatus(""); renderPhotoThumbs([]);
    photoAddBtn.hidden = !window.indexedDB;
    if (!window.indexedDB) { photoSayStatus("Photos can't be kept in this browser.", true); return; }
    try { const list = await photosOn(id, key); if (token === photoToken) renderPhotoThumbs(list); } catch { if (token === photoToken) photoSayStatus("Couldn't open your photos just now.", true); }
  }
  async function reloadPhotoBox() { if (photoCal && photoKey && !overlay.hidden && activeSheet === "note") await loadPhotosIntoBox(photoCal, photoKey); }
  photoAddBtn.addEventListener("click", () => { photoInput.value = ""; photoInput.click(); });
  photoInput.addEventListener("change", async () => {
    const files = [...(photoInput.files || [])].slice(0, 12), id = photoCal, key = photoKey;
    photoInput.value = "";
    if (!files.length || !id || !key) return;
    let added = 0, failed = 0;
    for (let i = 0; i < files.length; i++) {
      photoSayStatus(files.length > 1 ? `Adding photo ${i + 1} of ${files.length}…` : "Adding photo…");
      try {
        if ((await photosOn(id, key)).length >= PHOTO_MAX_PER_DAY) { photoSayStatus("That's plenty of photos for one day.", true); failed = -1; break; }
        const s = await downscalePhoto(files[i]);
        await photoPut({ id: "p" + newId(), cal: id, date: key, source: "phone", caption: "", added: nowIso(), type: s.type, buf: s.buf });
        added++;
      } catch { failed++; }
    }
    if (photoCal === id && photoKey === key) await reloadPhotoBox();
    refreshPhotoDays();
    if (failed > 0) photoSayStatus(added ? "Added what I could. One or more photos couldn't be read." : "Couldn't add that photo. Try a different one.", true);
    else if (failed === 0) photoSayStatus(added === 1 ? "Photo added." : `${added} photos added.`);
  });
  let photoViewUrl = null;
  function openPhotoViewer(rec) {
    viewing = rec;
    if (photoViewUrl) URL.revokeObjectURL(photoViewUrl);
    photoViewUrl = URL.createObjectURL(new Blob([rec.buf], { type: rec.type || "image/jpeg" }));
    photoViewImg.src = photoViewUrl;
    const when = rec.added ? formatLongDate(new Date(rec.added)) : "";
    photoMeta.textContent = rec.source === "biddi" ? ("From Biddi" + (rec.caption ? ": " + rec.caption : "")) : (rec.caption || (when ? "Added " + when : ""));
    photoRemoveBtn.textContent = rec.source === "biddi" ? "Remove from my phone" : "Remove photo";
    photoConfirm.hidden = true; photoViewActions.hidden = false;
    photoViewer.hidden = false;
    photoCloseBtn.focus();
  }
  function closePhotoViewer() {
    if (photoViewer.hidden) return;
    photoViewer.hidden = true; viewing = null; photoViewImg.removeAttribute("src");
    if (photoViewUrl) { URL.revokeObjectURL(photoViewUrl); photoViewUrl = null; }
    const back = photoThumbs.querySelector(".photo-thumb"); if (back && !overlay.hidden) back.focus();
  }
  photoCloseBtn.addEventListener("click", closePhotoViewer);
  photoRemoveBtn.addEventListener("click", () => {
    if (!viewing) return;
    photoConfirmMsg.textContent = viewing.source === "biddi" ? "Remove this picture from your phone? It won't come back." : "Remove this photo? This can't be undone.";
    photoConfirm.hidden = false; photoViewActions.hidden = true; photoConfirmNo.focus();
  });
  photoConfirmNo.addEventListener("click", () => { photoConfirm.hidden = true; photoViewActions.hidden = false; photoRemoveBtn.focus(); });
  photoConfirmYes.addEventListener("click", async () => {
    const rec = viewing; if (!rec) return;
    try { if (rec.source === "biddi") await photoHide(rec.id); else await photoDelete(rec.id); } catch { photoSayStatus("Couldn't remove that photo.", true); }
    closePhotoViewer();
    await reloadPhotoBox();
    refreshPhotoDays();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !photoViewer.hidden) { e.preventDefault(); e.stopPropagation(); closePhotoViewer(); } }, true);

  /* --- one-tap "Speak a note" --- */
  let speaking = false, speakCtl = null, speakStopping = false, speakHeard = "";
  function setSpeakUi(state, heard) { // false | "starting" | "listening"
    speaking = !!state;
    speakBtn.classList.toggle("listening", !!state);
    speakLabel.textContent = state === "starting" ? "Starting…" : state === "stopping" ? "Saving what I heard…" : state ? "Listening… tap to stop" : "Speak a note";
    if (state === "starting") speakCaption.textContent = "Starting the microphone…";
    else if (state === "stopping") speakCaption.textContent = heard ? `“${heard}”` : "Finishing up…";
    else if (state) speakCaption.textContent = heard ? `“${heard}”` : "Say the day, then what’s on, like “New Year’s Eve, fireworks”";
    else updateSpeakCaption();
  }
  const ucFirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

  // Parses "[add a note to] [date] note text", saves it, shows the toast. Returns { ok, error }.
  function addSpokenNote(text, id = cal) {
    if (!calById(id)) return { ok: false, error: "Choose whose calendar this note is for." };
    const today = dateKey(now());
    const parsed = L.parseEntry(text, today);
    const key = parsed.date || chosenKey;
    const note = ucFirst(parsed.note);
    if (!note) {
      return { ok: false, error: parsed.date ? `I caught the date (${shortDate(key)}) but nothing else. Say the day, then what’s on, like “Friday, lunch with Naomi”.` : SPEECH_ERRORS["no-speech"] };
    }
    const model = loadModel(id);
    const prev = model[key] && !model[key].deleted ? model[key].text : "";
    setNoteText(model, key, prev ? `${prev}\n${note}` : note);
    saveModelFromEdit(model, id);
    showMonthOf(key);
    render();
    showToast(`Added to ${calById(id).possessive}, ${shortDate(key)}: ${truncate(note, 60)}` + (prev ? " (added under that day's earlier note)" : ""), {
      undo: () => {
        const m = loadModel(id);
        setNoteText(m, key, prev);
        saveModelFromEdit(m, id);
        render();
      }
    });
    return { ok: true };
  }

  /* --- quick entry sheet: type, or dictate with the keyboard's own mic key (always works on iPhone) --- */
  function updateQuickTarget() {
    const p = L.parseEntry(quickInput.value, dateKey(now()));
    quickTarget.innerHTML = "";
    quickTarget.append("Goes to ");
    const b = document.createElement("strong");
    b.textContent = shortDate(p.date || chosenKey);
    quickTarget.appendChild(b);
    quickTarget.append(p.date ? " (from what you said)" : "");
  }
  function openQuickEntry(opts = {}) {
    lastFocus = speakBtn;
    const isAll = cal === "all";
    quickTitle.textContent = isAll ? "Add a note: whose calendar?" : `Add a note to ${calById(cal).possessive}`;
    quickSheet.classList.toggle("is-all", isAll);
    quickWho.hidden = !isAll;
    quickAddBtn.hidden = isAll;
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    quickMsg.hidden = !opts.msg;
    quickMsg.textContent = opts.msg || "";
    quickInput.value = opts.text || "";
    updateQuickTarget();
    showSheet("quick");
    quickInput.focus();
    quickInput.setSelectionRange(quickInput.value.length, quickInput.value.length);
  }
  function submitQuick(who) {
    const r = addSpokenNote(quickInput.value, who || cal);
    if (!r.ok) { quickMsg.hidden = false; quickMsg.textContent = r.error.startsWith("I didn't hear") ? "Type or dictate your note first." : r.error; quickInput.focus(); return; }
    closeOverlay();
  }

  speakBtn.addEventListener("click", () => {
    if (speakCtl) {
      if (speakStopping) { speakCtl.finishNow(); return; }      // second tap while "Saving what I heard…": stop waiting, save what was heard now
      speakStopping = true; setSpeakUi("stopping", speakHeard); speakCtl.stop(); return;
    }
    speakStopping = false; speakHeard = "";
    hideToast();
    if (!speechSupported()) { openQuickEntry({ msg: UNSUPPORTED + " Type your note below, or tap the microphone key on the keyboard." }); return; }
    setSpeakUi("starting");
    const sp = listen({
      onStart: () => { if (!speakStopping) setSpeakUi("listening", ""); },
      onText: (text) => { speakHeard = text; setSpeakUi(speakStopping ? "stopping" : "listening", text); },
      onEnd: ({ text, errored, code, stopped, sid }) => {
        if (speakCtl && speakCtl.id !== sid) return;            // an older attempt finishing late must never reset this one
        speakCtl = null; speakStopping = false; speakHeard = "";
        setSpeakUi(false);
        // Leah tapped stop and something was heard (even interim only): save it, whatever the recogniser's end event said.
        if (errored && !(stopped && text)) {
          if (text || FALLBACK_CODES.includes(code)) openQuickEntry({ msg: speechMessage(code), text });   // never lose heard words: show them in the type box
          else showToast(speechMessage(code), { error: true, ms: 7000 });
          return;
        }
        if (!text) { showToast(stopped ? NOTHING_HEARD : SPEECH_ERRORS["no-speech"], { error: true, ms: 7000 }); return; }   // never fail silently
        if (cal === "all") { openQuickEntry({ text }); return; }   // the All view has no calendar of its own: show what was heard and ask whose it is
        const r = addSpokenNote(text);
        if (!r.ok) showToast(r.error, { error: true, ms: 7000 });
      }
    });
    if (!sp.isEnded()) speakCtl = sp;                           // a start() that failed straight away has already finished: don't keep a dead handle
  });
  // Full teardown of anything listening (Speak a note AND the note-sheet mic): used on navigation, opening a day, leaving the app.
  function stopAllSpeech(msg, { mic = true } = {}) {
    let was = false;
    if (speakCtl) { was = true; speakCtl.abort(); speakCtl = null; speakStopping = false; speakHeard = ""; setSpeakUi(false); }
    if (mic && micCtl) { was = true; micCtl.abort(); micCtl = null; micStopping = false; setMicUi(false); setMicStatus(msg || ""); }
    if (mic && diaryCtl) { was = true; stopDiaryMic(true); setDiaryMicStatus(msg || ""); }
    if (was && msg) showToast(msg, { ms: 6000 });             // never silent
    return was;
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") stopAllSpeech("Stopped listening because you left the app. Nothing was saved. Tap Speak a note to try again."); });
  window.addEventListener("pagehide", () => { stopAllSpeech(""); });
  typeBtn.addEventListener("click", () => {
    if (speakCtl) { const heard = speakHeard; speakCtl.abort(); speakCtl = null; speakStopping = false; speakHeard = ""; setSpeakUi(false); openQuickEntry({ msg: heard ? "Here's what I heard so far. Check it and tap Add note." : "", text: heard }); return; }   // keep any words already heard
    openQuickEntry({ msg: "" });
  });
  quickInput.addEventListener("input", updateQuickTarget);
  quickAddBtn.addEventListener("click", () => submitQuick());
  quickWho.querySelectorAll(".who-btn").forEach((b) => b.addEventListener("click", () => submitQuick(b.dataset.who)));
  quickCancelBtn.addEventListener("click", closeOverlay);

  /* ---------- sheets ---------- */
  const sheets = { note: sheet, backup: backupSheet, sync: syncSheet, quick: quickSheet, all: allSheet };
  function showSheet(name) {
    stopAllSpeech("Stopped listening because you opened a day. Nothing was saved. Tap Speak a note to try again.", { mic: false });   // Speak a note never keeps listening behind a sheet
    activeSheet = name;
    Object.entries(sheets).forEach(([k, el]) => { el.hidden = k !== name; });
    overlay.hidden = false;
    document.body.classList.add("sheet-open");
  }
  function closeOverlay() {
    const autoSaved = !skipNoteAutoSave && autoSaveNote(true);
    skipNoteAutoSave = false;
    closePhotoViewer(); photoToken++; revokePhotoUrls();
    stopDiaryMic(true);
    flushDiary();                                      // whatever is in the diary box is saved before the sheet goes
    stopMic(true);
    if (typeof hideChoice === "function" && choiceResolve) hideChoice(null);
    stopSelTracking();
    overlay.hidden = true;
    document.body.classList.remove("sheet-open");
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    Object.values(sheets).forEach((el) => { el.hidden = el !== sheet; });
    resetBackupPanel();
    syncToken.value = "";
    const focusEl = lastFocus;
    const back = reopenAll;
    reopenAll = null;
    selectedKey = null; activeSheet = null; lastFocus = null;
    if (back) { openAllSheet(back); return; }          // the note editor was opened from the All day sheet: go back to it
    if (autoSaved) render();
    if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
  }

  function openNoteSheet(key, fromBtn, who) {
    sheetCal = who && calById(who) ? who : (calById(cal) ? cal : "leah");
    sheet.dataset.theme = sheetCal;
    selectedKey = key;
    chosenKey = key;
    lastFocus = fromBtn || document.querySelector(`.day[data-date="${key}"]`);
    document.querySelectorAll(".day").forEach((el) => { el.classList.remove("selected"); el.classList.toggle("chosen", el.dataset.date === key); });
    if (lastFocus) lastFocus.classList.add("selected");
    sheetTitle.textContent = formatLongDate(fromKey(key));
    sheetOwner.textContent = calById(sheetCal).possessive;
    noteInput.value = loadNotes(sheetCal)[key] || "";
    sheetBaseText = noteInput.value;
    stopDiaryMic(true);
    loadDiaryIntoBox(sheetCal, key);
    loadPhotosIntoBox(sheetCal, key);
    setMicUi(false);
    if (speechSupported()) { micBtn.hidden = false; setMicStatus(""); }
    else { micBtn.hidden = true; setMicStatus(UNSUPPORTED); }
    setMicHelp(false);
    setNoteMode();
    updateSpeakCaption();
    showSheet("note");
    noteInput.focus();
    noteInput.setSelectionRange(noteInput.value.length, noteInput.value.length);
    startSelTracking();
  }

  /* ---------- the note sheet's two extras: "Make it more days" and "Repeat" ---------- */
  const modeBanner = $("modeBanner"), seriesBox = $("seriesBox"), seriesList = $("seriesList");
  const planBtns = $("planBtns"), extendBtn = $("extendBtn"), extendLabel = $("extendLabel"), repeatBtn = $("repeatBtn"), repeatLabel = $("repeatLabel");
  const extendPanel = $("extendPanel"), extendChips = $("extendChips"), extendOtherRow = $("extendOtherRow"), extendOther = $("extendOther"), extendSummary = $("extendSummary");
  const repeatPanel = $("repeatPanel"), repeatChips = $("repeatChips"), repeatCustomRow = $("repeatCustomRow"), repeatEvery = $("repeatEvery"), repeatUnit = $("repeatUnit");
  const repeatEndBox = $("repeatEndBox"), repeatEndChips = $("repeatEndChips"), repeatUntilRow = $("repeatUntilRow"), repeatUntil = $("repeatUntil");
  const repeatCountRow = $("repeatCountRow"), repeatCount = $("repeatCount"), repeatSummary = $("repeatSummary");
  const choicePanel = $("choicePanel"), choiceMsg = $("choiceMsg"), choiceOne = $("choiceOne"), choiceAll = $("choiceAll"), choiceCancel = $("choiceCancel"), noteActions = $("noteActions");
  let sheetMode = "note";       // 'note' = the day's own note | 'instance' = one day of a repeating note
  let sheetInst = null;         // { rid } while editing a repeating note
  let sheetSpan = null;         // { sid, sp, i } when the day's note is part of a multi-day note
  let plan = null, planOrig = null, extendOtherOn = false;
  const defaultPlan = () => ({ days: 1, freq: "none", every: 2, unit: "days", endType: "never", until: "", count: 10 });
  function planFromRule(r) {
    const p = defaultPlan();
    if (r.freq === "days" || r.freq === "weeks") { p.freq = "custom"; p.unit = r.freq; p.every = r.every || 1; } else p.freq = r.freq;
    const e = r.end || {};
    p.endType = e.type === "until" || e.type === "count" ? e.type : "never";
    if (e.type === "until") p.until = e.until;
    if (e.type === "count") p.count = e.count;
    return p;
  }
  const clampInt = (v, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
  // The rule the repeat choices describe, or { error } when a choice is not usable yet.
  function ruleFromPlan(start, text) {
    if (plan.freq === "none") return null;
    const r = { start, text, freq: plan.freq, end: { type: "never" }, exc: {} };
    if (plan.freq === "custom") {
      const n = clampInt(plan.every, 1, 365);
      if (!n || Number(plan.every) !== n) return { error: "Choose how many days or weeks apart (1 to 365)." };
      r.freq = plan.unit === "weeks" ? "weeks" : "days"; r.every = n;
    }
    if (plan.endType === "until") {
      if (!L.DATE_KEY.test(plan.until || "")) return { error: "Choose the last date for this repeating note." };
      if (plan.until < start) return { error: "The last date can't be before the first one." };
      r.end = { type: "until", until: plan.until };
    } else if (plan.endType === "count") {
      const n = clampInt(plan.count, 1, 999);
      if (!n || Number(plan.count) !== n) return { error: "Choose how many times (1 to 999)." };
      r.end = { type: "count", count: n };
    }
    return r;
  }
  const samePlan = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const repeatOn = () => plan && plan.freq !== "none";
  const hide = (el, h) => { el.hidden = !!h; };
  function setNoteMode() {
    sheetMode = "note"; sheetInst = null;
    const notes = loadNotes(sheetCal);
    sheetSpan = notes[selectedKey] ? spanOn(sheetCal, selectedKey, notes) : null;
    plan = defaultPlan();
    if (sheetSpan) plan.days = sheetSpan.sp.days;
    planOrig = Object.assign({}, plan);
    extendOtherOn = plan.days > 7;
    clearBtn.textContent = "Clear";
    if (sheetSpan) {
      const end = L.addDays(sheetSpan.sp.start, sheetSpan.sp.days - 1);
      modeBanner.textContent = `Day ${sheetSpan.i + 1} of ${sheetSpan.sp.days}: ${shortDate(sheetSpan.sp.start)} to ${shortDate(end)}`;
      modeBanner.className = "mode-banner span-banner";
    }
    hide(modeBanner, !sheetSpan);
    buildSeriesList();
    hide(extendBtn, false);
    closePlanPanels();
    hideChoice();
    refreshPlanUi();
  }
  function buildSeriesList() {
    const list = repeatsOn(sheetCal, selectedKey);
    seriesList.innerHTML = "";
    list.forEach(({ rid, rule, text, edited }) => {
      const row = document.createElement("div");
      row.className = "series-row";
      const t = document.createElement("div");
      t.className = "series-text";
      const main = document.createElement("strong"); main.textContent = "↻ " + previewText(text);
      const how = document.createElement("span"); how.textContent = L.describeRule(rule) + (edited ? " (changed on this day)" : "");
      t.append(main, how);
      const b = document.createElement("button");
      b.type = "button"; b.className = "series-edit"; b.textContent = "Change"; b.dataset.rid = rid;
      b.setAttribute("aria-label", `Change the repeating note: ${previewText(text)}`);
      b.addEventListener("click", () => enterInstanceMode(rid));
      row.append(t, b);
      seriesList.appendChild(row);
    });
    hide(seriesBox, !list.length);
  }
  function enterInstanceMode(rid) {
    const rule = loadRepeats(sheetCal)[rid];
    const o = rule && L.occursOn(rule, selectedKey);
    if (!o) return;
    autoSaveNote();                      // words typed into the day's own box before tapping Change are kept
    sheetMode = "instance"; sheetInst = { rid }; sheetSpan = null;
    noteInput.value = o.text; sheetBaseText = o.text; dropNoteDraft();
    plan = planFromRule(rule); planOrig = Object.assign({}, plan);
    modeBanner.textContent = `↻ Repeating note. ${L.describeRule(rule)}${o.edited ? ". This day was changed on its own." : "."}`;
    modeBanner.className = "mode-banner rp-banner";
    hide(modeBanner, false);
    hide(seriesBox, true);
    hide(extendBtn, true);
    clearBtn.textContent = "Delete";
    closePlanPanels(); hideChoice(); refreshPlanUi();
    noteInput.focus(); noteInput.setSelectionRange(noteInput.value.length, noteInput.value.length);
    selTrack = readSelection(); refreshCopyUi();
  }
  function closePlanPanels() {
    hide(extendPanel, true); hide(repeatPanel, true);
    extendBtn.setAttribute("aria-expanded", "false"); repeatBtn.setAttribute("aria-expanded", "false");
  }
  function togglePanel(which) {
    const panel = which === "extend" ? extendPanel : repeatPanel, btn = which === "extend" ? extendBtn : repeatBtn;
    const open = panel.hidden;
    closePlanPanels();
    if (open) { panel.hidden = false; btn.setAttribute("aria-expanded", "true"); refreshPlanUi(); panel.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  }
  extendBtn.addEventListener("click", () => togglePanel("extend"));
  repeatBtn.addEventListener("click", () => togglePanel("repeat"));
  const press = (wrap, attr, val) => wrap.querySelectorAll(".chip-btn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset[attr] === String(val))));
  function refreshPlanUi() {
    if (!plan) return;
    const start = selectedKey;
    // extend
    press(extendChips, "days", extendOtherOn ? "other" : plan.days);
    hide(extendOtherRow, !extendOtherOn);
    if (extendOtherOn && document.activeElement !== extendOther) extendOther.value = plan.days > 1 ? String(plan.days) : "";
    const extendBlocked = repeatOn() || sheetMode === "instance";
    extendBtn.disabled = extendBlocked && !(plan.days > 1);
    if (plan.days > 1) {
      extendLabel.textContent = `${plan.days} days`;
      extendSummary.textContent = `${shortDate(start)} to ${shortDate(L.addDays(start, plan.days - 1))}, ${plan.days} days. If a later day already has a note, it is kept and this goes underneath.`;
    } else {
      extendLabel.textContent = "Make it more days";
      extendSummary.textContent = extendOtherOn ? "Type how many days in total, from 2 to 31." : "Just this day.";
    }
    if (sheetSpan && sheetSpan.i > 0) extendSummary.textContent += ` Counted from the first day, ${shortDate(sheetSpan.sp.start)}.`;
    // repeat
    press(repeatChips, "freq", plan.freq);
    hide(repeatCustomRow, plan.freq !== "custom");
    if (document.activeElement !== repeatEvery) repeatEvery.value = String(plan.every);
    repeatUnit.value = plan.unit;
    hide(repeatEndBox, !repeatOn());
    press(repeatEndChips, "end", plan.endType);
    hide(repeatUntilRow, plan.endType !== "until");
    hide(repeatCountRow, plan.endType !== "count");
    if (document.activeElement !== repeatUntil) repeatUntil.value = plan.until || "";
    repeatUntil.min = sheetMode === "instance" ? (loadRepeats(sheetCal)[sheetInst.rid] || {}).start || start : start;
    if (document.activeElement !== repeatCount) repeatCount.value = String(plan.count);
    const ruleStart = sheetMode === "instance" ? ((loadRepeats(sheetCal)[sheetInst.rid] || {}).start || start) : start;
    repeatBtn.disabled = sheetMode === "note" && (plan.days > 1 || !!sheetSpan) && !repeatOn();
    if (!repeatOn()) {
      repeatLabel.textContent = "Repeat";
      repeatSummary.textContent = repeatBtn.disabled ? "A note that runs over several days can't also repeat." : "This note happens once.";
    } else {
      const r = ruleFromPlan(ruleStart, "x");
      if (r && r.error) { repeatSummary.textContent = r.error; repeatLabel.textContent = "Repeat"; }
      else {
        const shortHow = { daily: "Every day", weekly: "Every week", fortnightly: "Every fortnight", monthly: "Every month", yearly: "Every year" }[plan.freq] || `Every ${r.every} ${r.freq === "weeks" ? (r.every === 1 ? "week" : "weeks") : (r.every === 1 ? "day" : "days")}`;
        repeatLabel.textContent = shortHow;
        const next = L.occurrencesBetween(r, ruleStart, L.addDays(ruleStart, 3700)).slice(0, 3).map((o) => shortDate(o.date));
        repeatSummary.textContent = `${L.describeRule(r)}. Starts ${next.join(", ")}${next.length === 3 ? "…" : "."}`;
      }
    }
    extendBtn.classList.toggle("on", plan.days > 1);
    repeatBtn.classList.toggle("on", repeatOn());
  }
  extendChips.querySelectorAll(".chip-btn").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.days === "other") { extendOtherOn = true; refreshPlanUi(); extendOther.focus(); return; }
    extendOtherOn = false; plan.days = Number(b.dataset.days);
    if (plan.days > 1) plan.freq = "none";
    refreshPlanUi();
  }));
  extendOther.addEventListener("input", () => { const n = clampInt(extendOther.value, 1, L.MAX_SPAN_DAYS); plan.days = n && n >= 2 && Number(extendOther.value) === n ? n : 1; if (plan.days > 1) plan.freq = "none"; refreshPlanUi(); });
  repeatChips.querySelectorAll(".chip-btn").forEach((b) => b.addEventListener("click", () => { plan.freq = b.dataset.freq; if (repeatOn()) { plan.days = 1; extendOtherOn = false; } refreshPlanUi(); }));
  repeatEvery.addEventListener("input", () => { plan.every = repeatEvery.value === "" ? "" : Number(repeatEvery.value); refreshPlanUi(); });
  repeatUnit.addEventListener("change", () => { plan.unit = repeatUnit.value; refreshPlanUi(); });
  repeatEndChips.querySelectorAll(".chip-btn").forEach((b) => b.addEventListener("click", () => {
    plan.endType = b.dataset.end;
    if (plan.endType === "until" && !plan.until) plan.until = L.addDays(selectedKey, 30);
    refreshPlanUi();
  }));
  repeatUntil.addEventListener("input", () => { plan.until = repeatUntil.value; refreshPlanUi(); });
  repeatUntil.addEventListener("change", () => { plan.until = repeatUntil.value; refreshPlanUi(); });
  repeatCount.addEventListener("input", () => { plan.count = repeatCount.value === "" ? "" : Number(repeatCount.value); refreshPlanUi(); });

  // "Just this day, or all 3 days?": shown inside the sheet in place of Cancel / Clear / Save. Resolves 'one' | 'all' | null.
  let choiceResolve = null;
  function askChoice(msg, oneLabel, allLabel) {
    hideChoice();
    choiceMsg.textContent = msg; choiceOne.textContent = oneLabel; choiceAll.textContent = allLabel;
    choicePanel.hidden = false; noteActions.hidden = true; saveTopBtn.hidden = true;
    choicePanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    choiceOne.focus({ preventScroll: true });
    return new Promise((res) => { choiceResolve = res; });
  }
  function hideChoice(answer = null) {
    choicePanel.hidden = true; noteActions.hidden = false; saveTopBtn.hidden = false;
    const r = choiceResolve; choiceResolve = null;
    if (r) r(answer);
  }
  choiceOne.addEventListener("click", () => hideChoice("one"));
  choiceAll.addEventListener("click", () => hideChoice("all"));
  choiceCancel.addEventListener("click", () => hideChoice(null));
  const sheetMsg = (m) => showToast(m, { top: true, error: true, ms: 7000 });
  function finishSheet(key, msg) {
    skipNoteAutoSave = true; dropNoteDraft();
    render(); closeOverlay();
    if (msg) showToast(msg);
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again && overlay.hidden) again.focus();
  }

  // Writes text onto `days` days from start (day 1 gets exactly `firstText`); later days keep any note they have, the text goes underneath.
  function writeSpanDays(model, start, fromIndex, days, block) {
    for (let i = fromIndex; i < days; i++) {
      const k = L.addDays(start, i), prev = model[k] && !model[k].deleted ? model[k].text : "";
      const r = L.appendSnippet(prev, block);
      if (r.added) setNoteText(model, k, r.text);
    }
  }
  function removeSpanDays(model, sp, fromIndex, toIndex, block = sp.text) {
    for (let i = fromIndex; i < toIndex; i++) {
      const k = L.addDays(sp.start, i), prev = model[k] && !model[k].deleted ? model[k].text : "";
      if (prev && L.findBlock(prev, block) >= 0) setNoteText(model, k, L.removeBlock(prev, block));
    }
  }

  async function saveSelected() {
    if (!selectedKey) return;
    flushDiary();                                      // v15: Save (top or bottom) also writes whatever is in the "How the day went" box, even mid-pause
    const key = selectedKey, id = sheetCal, text = noteInput.value.trim();
    if (sheetMode === "instance") return saveInstance(key, id, text);
    const model = loadModel(id);
    const stored = model[key] && !model[key].deleted ? model[key].text : "";
    // 1. turning this note into a repeating note: the whole note becomes the series, starting on this day
    if (repeatOn()) {
      if (!text) { sheetMsg("Type the note first, then choose how it repeats."); return; }
      const r = ruleFromPlan(key, text);
      if (r.error) { sheetMsg(r.error); return; }
      if (text.length > L.MAX_TEXT) { sheetMsg(`This note is too long to repeat (${L.MAX_TEXT} characters at most).`); return; }   // the series keeps the words exactly
      r.updated = stamp();
      const rules = loadRepeats(id); rules[newId()] = r; saveRepeats(id, rules);
      if (stored) { setNoteText(model, key, ""); saveModelFromEdit(model, id); }   // the whole note is now the series: it shows on this day as the first of it
      return finishSheet(key, `Repeating note added to ${calById(id).possessive}: ${L.describeRule(r)}.`);
    }
    // 2. this day is part of a multi-day note
    if (sheetSpan) {
      const { sid, sp } = sheetSpan, spans = loadSpans(id);
      const textChanged = text !== boxBase(), daysChanged = plan.days !== sp.days;
      let block = sp.text, msg = ""
      if (textChanged) {
        if (!text) return clearSelected();
        const ans = await askChoice(`Change just this day, or all ${sp.days} days?`, "Just this day", `All ${sp.days} days`);
        if (!ans) return;
        if (ans === "one") {
          setNoteText(model, key, text)
        } else {
          // the day's other lines (notes that were already there) stay; the rest of what is in the box is the new multi-day text
          const extras = L.noteLines(L.removeBlock(sheetBaseText, sp.text));   // v16: the words as they were when the day opened (an automatic save may already have changed this day)
          const mine = L.noteLines(text);
          extras.forEach((x) => { const at = mine.findIndex((m) => L.normLine(m) === L.normLine(x)); if (at >= 0) mine.splice(at, 1); });
          const nb = mine.join("\n");
          if (!nb) { removeSpanDays(model, sp, 0, sp.days); delete spans[sid]; saveSpans(id, spans); setNoteText(model, key, text); saveModelFromEdit(model, id); return finishSheet(key, `That note was taken off all ${sp.days} days.`); }
          for (let i = 0; i < sp.days; i++) {
            const k = L.addDays(sp.start, i); if (k === key) continue;
            const prev = model[k] && !model[k].deleted ? model[k].text : "";
            if (prev && L.findBlock(prev, sp.text) >= 0) setNoteText(model, k, L.replaceBlock(prev, sp.text, nb));
          }
          setNoteText(model, key, text);
          block = nb; sp.text = nb; sp.updated = stamp(); spans[sid] = sp;
          msg = `Changed on all ${sp.days} days.`;
        }
      }
      if (daysChanged) {
        if (plan.days < sp.days) removeSpanDays(model, sp, plan.days, sp.days, block);
        else writeSpanDays(model, sp.start, sp.days, plan.days, block);
        if (plan.days < 2) delete spans[sid];
        else { sp.days = plan.days; sp.updated = stamp(); spans[sid] = sp; }
        msg = plan.days < 2 ? "It's now just one day." : `It now runs for ${plan.days} days, ${shortDate(sp.start)} to ${shortDate(L.addDays(sp.start, plan.days - 1))}.`;
      }
      saveModelFromEdit(model, id); saveSpans(id, spans); tidySpans(id);
      return finishSheet(key, msg);
    }
    // 3. "Make it more days" on an ordinary note
    if (plan.days > 1) {
      if (!text) { sheetMsg("Type the note first, then choose how many days."); return; }
      setNoteText(model, key, text);
      writeSpanDays(model, key, 1, plan.days, text);
      saveModelFromEdit(model, id);
      const spans = loadSpans(id);
      spans[newId()] = { start: key, days: plan.days, text: L.noteLines(text).join("\n"), updated: stamp() };
      saveSpans(id, spans);
      return finishSheet(key, `Added to ${plan.days} days, ${shortDate(key)} to ${shortDate(L.addDays(key, plan.days - 1))}.`);
    }
    // 4. an ordinary note, exactly as before
    setNoteText(model, key, noteInput.value);
    saveModelFromEdit(model, id);
    if (sheetSpan === null) tidySpans(id);
    skipNoteAutoSave = true; dropNoteDraft();
    render(); closeOverlay();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again && overlay.hidden) again.focus();
  }

  async function saveInstance(key, id, text) {
    const rules = loadRepeats(id), rid = sheetInst.rid, rule = rules[rid];
    if (!rule) { skipNoteAutoSave = true; closeOverlay(); return; }
    if (!repeatOn()) {          // "Don't repeat" chosen while changing a repeating note: keep just this day as an ordinary note
      const ans = await askChoice("Stop repeating? This day keeps the note, the other days lose it.", "Stop repeating", "Keep repeating");
      if (ans !== "one") { if (ans === "all") { plan = Object.assign({}, planOrig); refreshPlanUi(); } return; }
      delete rules[rid]; saveRepeats(id, rules);
      if (text) { const m = loadModel(id); const prev = m[key] && !m[key].deleted ? m[key].text : ""; const r = L.appendSnippet(prev, text); if (r.added) { setNoteText(m, key, r.text); saveModelFromEdit(m, id); } }
      return finishSheet(key, "It no longer repeats.");
    }
    if (!text) return clearSelected();
    const o = L.occursOn(rule, key);
    const textChanged = !o || text !== boxBase(), planChanged = !samePlan(plan, planOrig);
    if (planChanged) {         // how often / when it ends belongs to the whole series
      const r = ruleFromPlan(rule.start, rule.text);
      if (r.error) { sheetMsg(r.error); return; }
      let ans = "all";
      if (textChanged) { ans = await askChoice("Change the words on just this one, or the whole series?", "Just this one", "Whole series"); if (!ans) return; }
      r.exc = rule.exc || {};
      if (textChanged) { if (ans === "all") { r.text = text; delete r.exc[key]; } else r.exc[key] = { text }; }
      r.updated = stamp(); rules[rid] = r; saveRepeats(id, rules);
      return finishSheet(key, `Repeating note changed: ${L.describeRule(r)}.`);
    }
    if (!textChanged) { skipNoteAutoSave = true; dropNoteDraft(); closeOverlay(); return; }
    const ans = await askChoice("Change just this one, or the whole series?", "Just this one", "Whole series");
    if (!ans) return;
    rule.exc = rule.exc || {};
    if (ans === "one") rule.exc[key] = { text };
    else { rule.text = text; delete rule.exc[key]; }
    rule.updated = stamp(); rules[rid] = rule; saveRepeats(id, rules);
    finishSheet(key, ans === "one" ? `Changed on ${shortDate(key)} only.` : "Changed on every day it repeats.");
  }

  async function clearSelected() {
    if (!selectedKey) return;
    const key = selectedKey, id = sheetCal;
    if (sheetMode === "instance") {
      const rules = loadRepeats(id), rid = sheetInst.rid, rule = rules[rid];
      if (!rule) { skipNoteAutoSave = true; closeOverlay(); return; }
      const ans = await askChoice("Delete just this one, or the whole series?", "Just this one", "Whole series");
      if (!ans) return;
      if (ans === "one") { rule.exc = rule.exc || {}; rule.exc[key] = { skip: true }; rule.updated = stamp(); rules[rid] = rule; }
      else delete rules[rid];
      saveRepeats(id, rules);
      return finishSheet(key, ans === "one" ? `Deleted on ${shortDate(key)} only.` : "The repeating note was deleted.");
    }
    const model = loadModel(id);
    if (sheetSpan) {
      const { sid, sp } = sheetSpan;
      const ans = await askChoice(`Clear just this day, or all ${sp.days} days?`, "Just this day", `All ${sp.days} days`);
      if (!ans) return;
      if (ans === "all") {
        removeSpanDays(model, sp, 0, sp.days);
        setNoteText(model, key, "");
        const spans = loadSpans(id); delete spans[sid]; saveSpans(id, spans);
      } else setNoteText(model, key, "");
      saveModelFromEdit(model, id); tidySpans(id);
      return finishSheet(key, ans === "all" ? `Cleared from all ${sp.days} days.` : "");
    }
    setNoteText(model, key, "");
    saveModelFromEdit(model, id);
    skipNoteAutoSave = true; dropNoteDraft();
    render(); closeOverlay();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again && overlay.hidden) again.focus();
  }


  /* ---------- copy part of a note (or the whole note) to another calendar ---------- */
  // iOS clears the highlight when a button is tapped, so the selection is tracked all the time while the note is open
  // and snapshotted the instant a copy button is touched (pointerdown/touchstart come BEFORE any focus change).
  let selTrack = { start: 0, end: 0 };
  let pressSnap = null;          // { start, end, t } taken when a copy button is pressed
  let selPoll = null;
  const SNAP_FRESH_MS = 2500;
  const copyTargets = () => CALS.filter((c) => c.id !== sheetCal);
  const snapFresh = () => pressSnap && Date.now() - pressSnap.t < SNAP_FRESH_MS;
  function currentSelectionText(sel = selTrack) { return L.selectionText(noteInput.value, sel.start, sel.end); }
  function readSelection() { return { start: noteInput.selectionStart || 0, end: noteInput.selectionEnd || 0 }; }
  function trackSelection() {
    if (activeSheet !== "note" || document.activeElement !== noteInput) return;
    selTrack = readSelection();
    refreshCopyUi();
  }
  function refreshCopyUi() {
    if (activeSheet !== "note") return;
    const targets = copyTargets();
    const sel = currentSelectionText();
    const whole = noteInput.value.trim();
    const has = !!sel, any = has || !!whole;
    copyBtns.forEach((b, i) => {
      const c = targets[i];
      if (b.dataset.target !== c.id) b.dataset.target = c.id;
      const what = b.querySelector(".cb-what"), to = b.querySelector(".cb-to");
      const w = has ? "Copy selected" : "Copy note", t = `to ${c.name}`;
      if (what.textContent !== w) what.textContent = w;
      if (to.textContent !== t) to.textContent = t;
      b.setAttribute("aria-label", `${has ? "Copy selected text" : "Copy note"} to ${c.possessive}`);
      if (b.disabled !== !any) b.disabled = !any;
    });
    copyHint.classList.toggle("has-sel", has);
    let hint;
    if (has) hint = `Only the highlighted words will be copied: “${truncate(sel.replace(/\s+/g, " "), 44)}”`;
    else if (whole) hint = "Highlight the words you want to copy, or copy the whole note.";
    else hint = "Type a note first, then you can copy it to another calendar.";
    if (copyHint.textContent !== hint) copyHint.textContent = hint;
  }
  function startSelTracking() {
    stopSelTracking();
    selTrack = readSelection();
    pressSnap = null;
    refreshCopyUi();
    selPoll = setInterval(() => { trackSelection(); refreshCopyUi(); }, 250);   // safety net for older iOS versions that skip selection events
  }
  function stopSelTracking() { clearInterval(selPoll); selPoll = null; pressSnap = null; }
  ["select", "keyup", "mouseup", "pointerup", "click", "focus", "input"].forEach((ev) => noteInput.addEventListener(ev, () => setTimeout(trackSelection, 0)));
  noteInput.addEventListener("touchend", () => { setTimeout(trackSelection, 0); setTimeout(trackSelection, 250); }, { passive: true });
  noteInput.addEventListener("selectionchange", trackSelection);
  document.addEventListener("selectionchange", trackSelection);
  noteInput.addEventListener("blur", () => {
    if (snapFresh()) return;                        // a copy button was just pressed: keep what was highlighted
    setTimeout(() => {
      if (snapFresh() || document.activeElement === noteInput) return;
      selTrack = { start: noteInput.selectionStart || 0, end: noteInput.selectionStart || 0 };   // highlight is gone, so is the selection
      refreshCopyUi();
    }, 0);
  });
  noteInput.addEventListener("input", () => { selTrack = readSelection(); refreshCopyUi(); scheduleNoteDraft(); });
  // v16: the app being hidden or closed saves the open note box (and the diary box) straight away
  const leaveApp = () => { autoSaveNote(); flushDiary(); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leaveApp(); });
  window.addEventListener("pagehide", leaveApp);
  window.addEventListener("beforeunload", leaveApp);

  function takeSnap() {
    const reading = document.activeElement === noteInput ? readSelection() : selTrack;
    // iOS may already have collapsed the highlight by the time the second (mouse) event arrives: never let that overwrite a good snapshot
    if (snapFresh() && pressSnap.start !== pressSnap.end && reading.start === reading.end) { pressSnap.t = Date.now(); return; }
    pressSnap = { start: reading.start, end: reading.end, t: Date.now() };
  }
  copyBtns.forEach((b) => {
    b.addEventListener("pointerdown", takeSnap);
    b.addEventListener("touchstart", takeSnap, { passive: true });
    b.addEventListener("mousedown", (e) => { takeSnap(); e.preventDefault(); });   // keeps the textarea focused, so the highlight stays
    b.addEventListener("click", () => { copyNoteTo(b.dataset.target); });
  });

  function copyNoteTo(targetId) {
    if (activeSheet !== "note" || !selectedKey || !calById(targetId) || targetId === sheetCal) return;
    const key = selectedKey, src = sheetCal;
    const sel = snapFresh() ? pressSnap : selTrack;
    pressSnap = null;
    const picked = L.selectionText(noteInput.value, sel.start, sel.end);
    const snippet = picked || L.selectionText(noteInput.value, 0, noteInput.value.length);
    const target = calById(targetId);
    if (!snippet) { refreshCopyUi(); return; }
    // 1. save what is in the box first, so nothing typed is lost
    const sModel = loadModel(src), stored = sModel[key] && !sModel[key].deleted ? sModel[key].text : "";
    if (sheetMode === "note" && !sheetSpan && noteInput.value.trim() !== stored.trim()) {   // (a repeating or multi-day note is saved with Save, not here)
      setNoteText(sModel, key, noteInput.value);
      saveModelFromEdit(sModel, src);
    }
    // 2. append to the same date in the other calendar (new line, never overwrites, never duplicates)
    const tModel = loadModel(targetId);
    const prev = tModel[key] && !tModel[key].deleted ? tModel[key].text : "";
    const r = L.appendSnippet(prev, snippet);
    if (r.duplicate) {
      showToast(`${target.possessive.replace(/^./, (ch) => ch.toUpperCase())} already has that on ${shortDate(key)}, so nothing was added.`, { top: true, ms: 7000 });
    } else if (r.added) {
      setNoteText(tModel, key, r.text);
      saveModelFromEdit(tModel, targetId);
      showToast(`Copied to ${target.possessive}, ${shortDate(key)}`, {
        top: true, ms: 8000,
        undo: () => {
          const m = loadModel(targetId);
          setNoteText(m, key, prev);
          saveModelFromEdit(m, targetId);
          render();
        }
      });
    }
    // 3. refresh the grid behind the sheet, keep the sheet open, and put the highlight back if iOS dropped it
    render();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again) { again.classList.add("selected"); lastFocus = again; }
    if (document.activeElement !== noteInput) {
      noteInput.focus({ preventScroll: true });
      try { noteInput.setSelectionRange(Math.min(sel.start, sel.end), Math.max(sel.start, sel.end)); } catch { /* ignore */ }
    }
    selTrack = readSelection();
    refreshCopyUi();
  }


  /* ---------- All view: the day sheet (every line once, owners shown, copy + edit work on the real person's note) ---------- */
  let allLines = [];               // merged lines currently listed in the day sheet
  let allSel = null;               // { row, text }: what is highlighted inside a listed note right now
  let allSnap = null;              // { row, text, t } taken when one of that row's copy buttons is pressed
  const allSnapFresh = () => allSnap && Date.now() - allSnap.t < SNAP_FRESH_MS;
  function readAllSelection() {
    const sel = window.getSelection && window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const node = sel.getRangeAt(0).commonAncestorContainer;
    const el = node.nodeType === 1 ? node : node.parentElement;
    const p = el && el.closest ? el.closest(".all-text") : null;
    if (!p) return null;
    const text = L.selectionText(sel.toString(), 0, sel.toString().length);
    if (!text) return null;
    return { row: Number(p.closest(".all-line").dataset.i), text };
  }
  function refreshAllCopyLabels() {
    allList.querySelectorAll(".all-line").forEach((rowEl) => {
      const i = Number(rowEl.dataset.i);
      const partial = allSel && allSel.row === i;
      rowEl.querySelectorAll(".copy-btn").forEach((b) => {
        const t = `${partial ? "Copy selected" : "Copy"} to ${calById(b.dataset.target).name}`;
        if (b.textContent !== t) b.textContent = t;
        b.setAttribute("aria-label", `${partial ? "Copy the highlighted words" : "Copy this note"} to ${calById(b.dataset.target).possessive}`);
      });
    });
  }
  document.addEventListener("selectionchange", () => {
    if (activeSheet !== "all") return;
    const s = readAllSelection();
    if (s || !allSnapFresh()) { allSel = s; refreshAllCopyLabels(); }
  });

  function buildAllList(key) {
    const notes = allNotes();
    loadAllReps(key, key);
    allLines = dayLines(notes, key);
    allSel = null; allSnap = null;
    allList.innerHTML = "";
    allLines.forEach((line, i) => {
      const row = document.createElement("article");
      row.className = "all-line";
      row.dataset.i = String(i);
      row.dataset.owner = lineOwner(line);
      const owners = document.createElement("div");
      owners.className = "all-owners";
      line.owners.forEach((who) => {
        const chip = document.createElement("span");
        chip.className = "chip"; chip.dataset.who = who;
        const i2 = document.createElement("i");
        chip.append(i2, calById(who).name);
        owners.appendChild(chip);
      });
      const text = document.createElement("p");
      text.className = "all-text";
      text.textContent = line.text;
      if (line.repeat) { const rc = document.createElement("span"); rc.className = "chip rp-chip"; rc.textContent = "↻ Repeats"; owners.appendChild(rc); }
      row.append(owners, text);
      const missing = CALS.filter((c) => !line.owners.includes(c.id));   // only people who don't already have this line
      if (missing.length) {
        const box = document.createElement("div");
        box.className = "all-copy";
        missing.forEach((c) => {
          const b = document.createElement("button");
          b.type = "button"; b.className = "copy-btn"; b.dataset.target = c.id; b.dataset.row = String(i);
          b.textContent = `Copy to ${c.name}`;
          b.setAttribute("aria-label", `Copy this note to ${c.possessive}`);
          const snap = () => { const cur = readAllSelection(); allSnap = { row: i, text: cur && cur.row === i ? cur.text : (allSnapFresh() && allSnap.row === i ? allSnap.text : ""), t: Date.now() }; };
          b.addEventListener("pointerdown", snap);
          b.addEventListener("touchstart", snap, { passive: true });
          b.addEventListener("mousedown", (e) => { snap(); e.preventDefault(); });   // keeps the highlight
          b.addEventListener("click", () => copyLineTo(i, c.id));
          box.appendChild(b);
        });
        row.appendChild(box);
      } else {
        const p = document.createElement("p");
        p.className = "all-all";
        p.textContent = "Everyone has this one.";
        row.appendChild(p);
      }
      allList.appendChild(row);
    });
    allEmpty.hidden = allLines.length > 0;
    allTip.hidden = !allLines.some((l) => l.owners.length < OWNER_IDS.length);
    allEditBtns.querySelectorAll(".who-btn").forEach((b) => {
      const c = calById(b.dataset.who);
      b.textContent = notes[c.id][key] ? `Edit ${c.name}'s note` : `Add ${c.name}'s note`;
    });
  }
  function openAllSheet(key, fromBtn) {
    selectedKey = key;
    chosenKey = key;
    lastFocus = fromBtn || document.querySelector(`.day[data-date="${key}"]`);
    document.querySelectorAll(".day").forEach((el) => { el.classList.remove("selected"); el.classList.toggle("chosen", el.dataset.date === key); });
    if (lastFocus) lastFocus.classList.add("selected");
    allTitle.textContent = formatLongDate(fromKey(key));
    buildAllList(key);
    updateSpeakCaption();
    showSheet("all");
    allCloseBtn.focus({ preventScroll: true });
  }
  allEditBtns.querySelectorAll(".who-btn").forEach((b) => b.addEventListener("click", () => {
    const key = selectedKey;
    if (!key) return;
    const keep = lastFocus;
    reopenAll = key;                         // closing the editor (Save, Cancel, Clear) comes back to this sheet
    openNoteSheet(key, keep, b.dataset.who);
  }));
  allCloseBtn.addEventListener("click", closeOverlay);

  function copyLineTo(i, targetId) {
    const key = selectedKey, line = allLines[i];
    if (activeSheet !== "all" || !key || !line || !calById(targetId) || line.owners.includes(targetId)) return;
    const snap = allSnapFresh() && allSnap.row === i ? allSnap.text : (allSel && allSel.row === i ? allSel.text : "");
    allSnap = null;
    const snippet = snap || line.text;
    const target = calById(targetId);
    const tModel = loadModel(targetId);
    const prev = tModel[key] && !tModel[key].deleted ? tModel[key].text : "";
    const r = L.appendSnippet(prev, snippet);
    if (r.duplicate) {
      showToast(`${target.possessive.replace(/^./, (ch) => ch.toUpperCase())} already has that on ${shortDate(key)}, so nothing was added.`, { top: true, ms: 7000 });
    } else if (r.added) {
      setNoteText(tModel, key, r.text);
      saveModelFromEdit(tModel, targetId);
      showToast(`Copied to ${target.possessive}, ${shortDate(key)}`, {
        top: true, ms: 8000,
        undo: () => {
          const m = loadModel(targetId);
          setNoteText(m, key, prev);
          saveModelFromEdit(m, targetId);
          render();
          if (activeSheet === "all" && selectedKey === key) buildAllList(key);
        }
      });
    }
    render();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again) { again.classList.add("selected"); lastFocus = again; }
    buildAllList(key);
  }

  /* ---------- backup ---------- */
  function resetBackupPanel() {
    pendingImport = null;
    backupLead.hidden = false;
    backupLead.textContent = "Save a copy of all three calendars, or restore a backup.";
    backupStatus.hidden = true; backupStatus.textContent = ""; backupStatus.classList.remove("error");
    backupMainActions.hidden = false; restoreChoices.hidden = true; replaceConfirm.hidden = true;
    importFile.value = "";
  }
  function openBackupSheet() {
    lastFocus = backupBtn;
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    resetBackupPanel();
    showSheet("backup");
    exportBtn.focus();
  }
  async function buildBackup() { // format 4: all three calendars, each with its notes, multi-day links (spans) and repeating notes
    const calendars = {};
    for (const c of CALS) {
      const model = loadModel(c.id), notes = {};
      Object.keys(L.liveNotes(model)).forEach((k) => { notes[k] = { text: model[k].text, updated: model[k].updated }; });
      calendars[c.id] = { name: c.name, notes, spans: loadSpans(c.id), repeats: loadRepeats(c.id) };
      const diary = loadDiary(c.id);
      if (Object.keys(diary).length) calendars[c.id].diary = diary;   // optional: older backups have none, older apps ignore it
      try {   // photos (phone ones and Biddi's) as base64, only when there are some: older apps simply ignore the field
        const ph = (await photoAllOf(c.id)).map((r) => ({ id: r.id, date: r.date, source: r.source, caption: r.caption || "", added: r.added || "", type: r.type || "image/jpeg", data: bufToB64(r.buf) }));
        if (ph.length) calendars[c.id].photos = ph;
      } catch { /* no IndexedDB: no photos to include */ }
    }
    return { app: L.APP_NAME, format: 4, exported: dateKey(now()), updated: nowIso(), calendars };
  }
  const backupFilename = () => `leahs-calendar-backup-${dateKey(now())}.json`;
  function downloadBackupFile(file) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url; a.download = file.name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  async function saveBackup() {
    const file = new File([JSON.stringify(await buildBackup(), null, 2)], backupFilename(), { type: "application/json" });
    const shareData = { files: [file], title: "Leah's Calendar backup" };
    if (navigator.canShare && navigator.canShare(shareData)) {
      try { await navigator.share(shareData); return; }
      catch (err) { if (err && err.name === "AbortError") return; }
    }
    downloadBackupFile(file);
  }
  function liveTextMap(parsedNotes) {
    const notes = {};
    Object.keys(parsedNotes).forEach((k) => { if (!parsedNotes[k].deleted) notes[k] = parsedNotes[k].text.trim(); });
    return notes;
  }
  // Accepts format 4 (all calendars + multi-day + repeating notes), format 3 (all calendars), format 2 and the old format 1
  // (those two belong to Leah's calendar).
  function parseBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch { return { error: BACKUP_ERROR }; }
    if (data && typeof data === "object" && !Array.isArray(data) && data.calendars !== undefined) {
      const cs = data.calendars;
      if (!cs || typeof cs !== "object" || Array.isArray(cs)) return { error: BACKUP_ERROR };
      const byCal = {}, extras = {};
      for (const id of Object.keys(cs)) {
        if (!calById(id)) continue;                              // ignore calendars this app doesn't know
        const parsed = L.parseDoc(cs[id], nowIso());
        if (parsed.error) return { error: BACKUP_ERROR };
        byCal[id] = liveTextMap(parsed.notes);
        const sp = L.cleanMap(cs[id].spans, L.cleanSpan), rp = L.cleanMap(cs[id].repeats, L.cleanRule);
        if (sp.error || rp.error) return { error: BACKUP_ERROR };
        extras[id] = { spans: sp.map, repeats: rp.map, diary: cs[id].diary === undefined ? null : cleanDiary(cs[id].diary), photos: cs[id].photos === undefined ? null : cleanPhotos(cs[id].photos) };   // null = this backup has no diary section
      }
      if (!Object.keys(byCal).length) return { error: BACKUP_ERROR };
      return { byCal, extras, legacy: false };
    }
    const parsed = L.parseDoc(data, nowIso());
    if (parsed.error) return { error: BACKUP_ERROR };
    return { byCal: { leah: liveTextMap(parsed.notes) }, legacy: true };
  }
  const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  function cleanPhotoEntry(x) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return null;
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(x.id || "") || !L.DATE_KEY.test(x.date || "") || typeof x.data !== "string" || !x.data || x.data.length > PHOTO_MAX_BYTES * 1.4) return null;
    if (!/^[A-Za-z0-9+/=\s]+$/.test(x.data)) return null;
    return { id: x.id, date: x.date, source: x.source === "biddi" ? "biddi" : "phone", caption: typeof x.caption === "string" ? x.caption.slice(0, 300) : "", added: typeof x.added === "string" && !isNaN(Date.parse(x.added)) ? x.added : "", type: PHOTO_TYPES.includes(x.type) ? x.type : "image/jpeg", data: x.data };
  }
  const cleanPhotos = (raw) => (Array.isArray(raw) ? raw.map(cleanPhotoEntry).filter(Boolean) : []);
  async function applyPhotos(id, list, mode) {
    try {
      if (mode === "replace") for (const r of await photoAllOf(id)) await photoDelete(r.id);
      const { have } = await photoKnownIds();
      for (const p of list) {
        if (mode !== "replace" && have.has(p.id)) continue;
        await photoPut({ id: p.id, cal: id, date: p.date, source: p.source, caption: p.caption, added: p.added || nowIso(), type: p.type, buf: b64ToBuf(p.data) });
      }
    } catch { /* photos couldn't be stored: the notes are already restored */ }
    refreshPhotoDays(); reloadPhotoBox();
  }
  function showBackupError(message) {
    pendingImport = null;
    backupStatus.hidden = false; backupStatus.classList.add("error"); backupStatus.textContent = message;
    backupMainActions.hidden = false; restoreChoices.hidden = true; replaceConfirm.hidden = true;
  }
  const importCals = () => (pendingImport ? CALS.filter((c) => pendingImport.byCal[c.id]) : []);
  function showRestoreChoices(imp) {
    pendingImport = imp;
    const counts = importCals().map((c) => ({ c, n: Object.keys(imp.byCal[c.id]).length }));
    const total = counts.reduce((t, x) => t + x.n, 0);
    backupStatus.hidden = false; backupStatus.classList.remove("error");
    let msg = total === 1 ? "This backup has 1 note." : `This backup has ${total} notes.`;
    const reps = importCals().reduce((t, c) => t + Object.keys(((imp.extras || {})[c.id] || {}).repeats || {}).length, 0);
    if (reps) msg += reps === 1 ? " It also has 1 repeating note." : ` It also has ${reps} repeating notes.`;
    const dia = importCals().reduce((t, c) => t + Object.keys(((imp.extras || {})[c.id] || {}).diary || {}).length, 0);
    const pho = importCals().reduce((t, c) => t + (((imp.extras || {})[c.id] || {}).photos || []).length, 0);
    if (pho) msg += pho === 1 ? " It also has 1 photo." : ` It also has ${pho} photos.`;
    if (dia) msg += dia === 1 ? " It also has 1 diary entry." : ` It also has ${dia} diary entries.`;
    if (imp.legacy) msg += " It is an older backup, so it goes into Leah's calendar.";
    else msg += " " + counts.map((x) => `${x.c.name}: ${x.n}`).join(", ") + ".";
    backupStatus.textContent = msg;
    backupLead.hidden = true; backupMainActions.hidden = true; restoreChoices.hidden = false; replaceConfirm.hidden = true;
    mergeBtn.focus();
  }
  function showReplaceConfirm() {
    backupStatus.hidden = false; backupStatus.classList.remove("error");
    backupStatus.textContent = `Replace all notes in ${importCals().map((c) => c.possessive).join(", ")} with this backup? This cannot be undone.`;
    backupMainActions.hidden = true; restoreChoices.hidden = true; replaceConfirm.hidden = false;
    replaceNoBtn.focus();
  }
  function applyImport(mode) {
    if (!pendingImport) return;
    importCals().forEach((c) => {
      const notes = pendingImport.byCal[c.id], model = loadModel(c.id);
      if (mode === "replace") {      // only the calendars that are IN the backup are replaced; the others are left alone
        Object.keys(model).forEach((k) => { if (!(k in notes) && !model[k].deleted) setNoteText(model, k, ""); });
      }
      Object.keys(notes).forEach((k) => setNoteText(model, k, notes[k]));
      saveModelFromEdit(model, c.id);
      // multi-day links and repeating notes: Merge keeps both sides (newer wins for the same one); Replace takes the backup's
      const ex = (pendingImport.extras || {})[c.id] || { spans: {}, repeats: {} };
      if (mode === "replace") { saveSpans(c.id, ex.spans); saveRepeats(c.id, ex.repeats); }
      else { saveSpans(c.id, L.mergeById(loadSpans(c.id), ex.spans)); saveRepeats(c.id, L.mergeById(loadRepeats(c.id), ex.repeats)); }
      tidySpans(c.id);
      if (ex.diary) {   // diary: Replace takes the backup's; Merge keeps both (newer wins per day). A backup with no diary section leaves the diary alone.
        saveDiary(c.id, mode === "replace" ? ex.diary : L.mergeById(loadDiary(c.id), ex.diary));
      }
      if (ex.photos) applyPhotos(c.id, ex.photos, mode);   // photos: Replace takes the backup's, Merge adds the ones not here yet; none in the backup = leave them alone
    });
    pendingImport = null;
    closeOverlay(); render(); backupBtn.focus();
  }
  async function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    importFile.value = "";
    if (!file) return;
    let text;
    try { text = await file.text(); } catch { showBackupError(BACKUP_ERROR); return; }
    const parsed = parseBackup(text);
    if (parsed.error) { showBackupError(parsed.error); return; }
    showRestoreChoices(parsed);
  }

  /* ---------- sync: a private online copy that also lets Biddi add notes ----------
     Each calendar has its own online file (Leah: notes.json, Dave: notes-dave.json, Naomi: notes-naomi.json) in the
     same private repo. NOTHING is sent anywhere until a key has been saved on this phone. */
  const getCfg = () => readJson(CFG_KEY);
  const stateKey = (id) => (id === "leah" ? STATE_KEY : `${STATE_KEY}:${id}`);
  const getSyncState = (id = "leah") => readJson(stateKey(id)) || {};
  function setSyncState(patch, id = "leah") {
    localStorage.setItem(stateKey(id), JSON.stringify(Object.assign(getSyncState(id), patch)));
    refreshSyncUi();
  }
  const syncOn = () => { if (!SYNC_ENABLED) return false; const c = getCfg(); return !!(c && c.enabled && c.token); };
  const clients = {};
  OWNER_IDS.forEach((id) => {
    clients[id] = L.createSyncClient({
      fetch: (...a) => window.fetch(...a),
      getConfig: () => { const c = getCfg(); return c ? Object.assign({}, c, { path: L.calendarPath(c.path || DEFAULT_PATH, id) }) : c; },
      getModel: () => loadModel(id),
      setModel: (m) => { writeModel(m, id); if (cal === id || cal === "all") render(); },
      getState: () => getSyncState(id),
      setState: (p) => setSyncState(p, id),
      nowIso,
      isOnline: () => navigator.onLine !== false
    });
  });
  const client = clients.leah;   // "Test connection" checks the repo and Leah's file

  function formatWhen(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const h = d.getHours(), m = String(d.getMinutes()).padStart(2, "0");
    return `${WD_SHORT[(d.getDay() + 6) % 7]} ${d.getDate()} ${MON_SHORT[d.getMonth()]}, ${((h + 11) % 12) + 1}:${m} ${h < 12 ? "am" : "pm"}`;
  }
  function refreshSyncUi() {
    const on = syncOn();
    syncBtn.classList.toggle("on", on);
    syncSteps.hidden = on;
    syncPasteBtn.textContent = on ? "Paste a new key" : "Paste key";
    syncOffBtn.hidden = !on;
    if (!on) { syncStatus.textContent = "Sync is off. Your notes stay on this phone."; syncStatus.className = "sync-status"; syncLast.hidden = true; return; }
    const states = OWNER_IDS.map((id) => [id, getSyncState(id)]);
    const bad = states.find(([, s]) => s.status === "error") || states.find(([, s]) => s.status === "offline");
    const st = getSyncState("leah");
    let msg;
    if (bad) msg = (bad[1].message || "Couldn't sync.") + (bad[1].status === "error" && bad[0] !== "leah" ? ` (${calById(bad[0]).possessive})` : "");
    else if (states.some(([, s]) => s.status === "syncing")) msg = "Syncing…";
    else { msg = st.message || "Sync is on."; if (st.status === "ok" && states.some(([, s]) => s.dirty)) msg = "Waiting to sync…"; }
    syncStatus.textContent = msg;
    syncStatus.className = "sync-status" + (bad && bad[1].status === "error" ? " error" : "");
    syncLast.hidden = !st.lastSynced;
    syncLast.textContent = st.lastSynced ? `Last synced: ${formatWhen(st.lastSynced)}` : "";
  }
  /* Pictures Biddi attached: listed in images/<calendar>/index.json in the private repo (separate from the notes files, so no app version can
     ever overwrite them). Downloaded with the same key, kept in IndexedDB. Leah's own photos are never uploaded. */
  const IMG_FILE_RE = (id) => new RegExp("^images/" + id + "/[A-Za-z0-9._-]{1,120}\\.jpe?g$", "i");
  function cleanImageIndex(doc, id) {
    const src = doc && typeof doc === "object" && doc.images && typeof doc.images === "object" && !Array.isArray(doc.images) ? doc.images : {};
    const out = [];
    Object.keys(src).slice(0, 200).forEach((k) => {
      const e = src[k];
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || !e || typeof e !== "object") return;
      if (!L.DATE_KEY.test(e.date || "") || typeof e.file !== "string" || !IMG_FILE_RE(id).test(e.file) || e.file.includes("..")) return;
      out.push({ id: k, date: e.date, file: e.file, caption: typeof e.caption === "string" ? e.caption.slice(0, 300) : "", added: typeof e.added === "string" && !isNaN(Date.parse(e.added)) ? e.added : "" });
    });
    return out;
  }
  async function syncImages(id) {
    const c = getCfg();
    if (!c || !c.token || !L.validRepo(c.repo || "") || !window.indexedDB) return;
    const hdr = (raw) => ({ Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", Authorization: "Bearer " + c.token, "X-GitHub-Api-Version": "2022-11-28" });
    const url = (p) => "https://api.github.com/repos/" + c.repo + "/contents/" + p.split("/").map(encodeURIComponent).join("/");
    let res;
    try { res = await window.fetch(url("images/" + id + "/index.json"), { method: "GET", headers: hdr(false), cache: "no-store" }); } catch { return; }
    if (!res || !res.ok) return;                               // none yet (404) or a hiccup: leave everything as it is
    let doc;
    try { const body = await res.json(); doc = JSON.parse(L.b64decode(body.content || "")); } catch { return; }
    const entries = cleanImageIndex(doc, id);
    const { have, hidden } = await photoKnownIds();
    const prefix = "b-" + id + "-", listed = new Set(entries.map((e) => prefix + e.id));
    let changed = false;
    for (const k of have) if (k.startsWith(prefix) && !listed.has(k)) { await photoDelete(k); changed = true; }   // Biddi took it off the list
    for (const e of entries) {
      const lid = prefix + e.id;
      if (have.has(lid) || hidden.has(lid)) continue;
      try {
        const r = await window.fetch(url(e.file), { method: "GET", headers: hdr(true), cache: "no-store" });
        if (!r.ok) continue;
        const buf = await r.arrayBuffer();
        if (!buf.byteLength || buf.byteLength > PHOTO_MAX_BYTES) continue;
        await photoPut({ id: lid, cal: id, date: e.date, source: "biddi", caption: e.caption, added: e.added || nowIso(), type: "image/jpeg", buf });
        changed = true;
      } catch { /* try again next time */ }
    }
    if (changed) { refreshPhotoDays(); reloadPhotoBox(); }
  }
  async function syncAll() { for (const id of OWNER_IDS) { await clients[id].sync(); try { await syncImages(id); } catch { /* pictures are best effort */ } } }   // one after the other: gentle on the phone and on GitHub
  const runSync = () => (syncOn() ? syncAll() : Promise.resolve());
  let pushTimer = null;
  function queueSync(id = "leah") {
    if (!syncOn()) return;
    setSyncState({ dirty: true }, id);
    clearTimeout(pushTimer);
    pushTimer = setTimeout(runSync, window.__TEST_SYNC_DEBOUNCE_MS != null ? window.__TEST_SYNC_DEBOUNCE_MS : 1500);
  }
  let pollTimer = null;
  function startPolling() { stopPolling(); if (syncOn()) pollTimer = setInterval(runSync, window.__TEST_SYNC_POLL_MS || SYNC_POLL_MS); }
  function stopPolling() { clearInterval(pollTimer); pollTimer = null; }
  if (SYNC_ENABLED) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") { runSync(); startPolling(); } else stopPolling();
    });
    window.addEventListener("online", runSync);
  }

  function openSyncSheet() {
    lastFocus = syncBtn;
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    const c = getCfg() || {};
    syncRepo.value = c.repo || DEFAULT_REPO;
    syncPath.value = c.path || DEFAULT_PATH;
    syncToken.value = "";
    syncToken.placeholder = c.token ? "Key saved on this phone" : "Or press and hold here, then Paste";
    refreshSyncUi();
    showSheet("sync");
    (syncOn() ? syncCloseBtn : syncPasteBtn).focus();
  }
  const looksLikeKey = (t) => /^(github_pat_|ghp_|gho_|ghu_)[A-Za-z0-9_]{20,}$/.test(t);
  function formConfig(forTest) {
    const stored = getCfg() || {};
    const token = (syncToken.value || "").replace(/\s+/g, "") || stored.token || "";
    const repo = (syncRepo.value || "").trim(), path = (syncPath.value || "").trim();
    if (!token) return { error: "Paste your key first." };
    if (!L.validRepo(repo)) return { error: "The repo should look like owner/name, e.g. Biddibox1966/leah-calendar-notes." };
    if (!L.validPath(path)) return { error: "The file path should look like notes.json (no leading slash)." };
    return { cfg: { enabled: forTest ? !!stored.enabled : true, token, repo, path } };
  }
  function syncMessage(msg, isError) { syncStatus.textContent = msg; syncStatus.className = "sync-status" + (isError ? " error" : ""); }

  async function turnOn() {
    const r = formConfig(false);
    if (r.error) { syncMessage(r.error, true); return; }
    const prev = getCfg() || {};
    if (prev.repo !== r.cfg.repo || prev.path !== r.cfg.path) OWNER_IDS.forEach((id) => setSyncState({ sha: null }, id));
    localStorage.setItem(CFG_KEY, JSON.stringify(r.cfg));
    syncToken.value = "";
    syncToken.placeholder = "Key saved on this phone";
    syncMessage("Syncing…");
    startPolling();
    await runSync();
  }
  syncSaveBtn.addEventListener("click", turnOn);
  // One tap for Leah: read the key she copied from her chat, check it looks like a key, and turn sync on.
  syncPasteBtn.addEventListener("click", async () => {
    let t = "";
    try { t = navigator.clipboard && navigator.clipboard.readText ? await navigator.clipboard.readText() : ""; } catch { t = ""; }
    t = String(t || "").replace(/\s+/g, "");
    if (!t) { syncMessage("I couldn't read the key. Press and hold in the key box, tap Paste, then tap Turn on.", true); return; }
    if (!looksLikeKey(t)) { syncMessage("That doesn't look like the key. Copy the key from your chat again, then tap Paste key.", true); return; }
    syncToken.value = t;
    await turnOn();
  });
  syncTestBtn.addEventListener("click", async () => {
    const r = formConfig(true);
    if (r.error) { syncMessage(r.error, true); return; }
    syncMessage("Testing…");
    try {
      const res = await client.test(r.cfg);
      syncMessage(res.exists
        ? `Connected. Found ${res.count} ${res.count === 1 ? "note" : "notes"} online.`
        : `Connected. ${r.cfg.path} doesn't exist yet; it will be created on the first sync.`);
    } catch (e) {
      syncMessage(L.friendlyError(e), true);
    }
  });
  syncOffBtn.addEventListener("click", () => {
    stopPolling();
    clearTimeout(pushTimer);
    localStorage.removeItem(CFG_KEY);
    OWNER_IDS.forEach((id) => localStorage.removeItem(stateKey(id)));
    syncToken.value = "";
    syncToken.placeholder = "Or press and hold here, then Paste";
    refreshSyncUi();
  });

  /* ---------- calendar switcher + theme ---------- */
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const tabs = [...document.querySelectorAll(".cal-tab")];
  function applyTheme() {
    const c = viewById(cal);
    document.documentElement.dataset.cal = c.id;
    if (themeMeta) themeMeta.setAttribute("content", c.accent);
    calName.textContent = c.title;
    tabs.forEach((t) => { t.setAttribute("aria-selected", String(t.dataset.cal === c.id)); t.tabIndex = t.dataset.cal === c.id ? 0 : -1; });
  }
  function setCal(id) {
    if (!viewById(id) || id === cal) return;
    const wasListening = stopAllSpeech("", { mic: false });   // never let a half-heard note land in the wrong calendar
    hideToast();
    cal = id;
    try { localStorage.setItem(CAL_KEY, id); } catch { /* private mode: it just won't be remembered */ }
    applyTheme();
    render();
    if (wasListening) showToast("Stopped listening because you changed calendar. Nothing was saved. Tap Speak a note to try again.", { ms: 6000 });   // never silent
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => setCal(t.dataset.cal));
    t.addEventListener("keydown", (e) => {   // arrow keys move between calendars, as tabs normally do
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      setCal(n.dataset.cal); n.focus();
    });
  });

  /* ---------- wiring ---------- */
  prevBtn.addEventListener("click", () => { stopAllSpeech("Stopped listening because you changed month. Nothing was saved. Tap Speak a note to try again.", { mic: false }); viewMonth -= 1; if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; } render(); });
  nextBtn.addEventListener("click", () => { stopAllSpeech("Stopped listening because you changed month. Nothing was saved. Tap Speak a note to try again.", { mic: false }); viewMonth += 1; if (viewMonth > 11) { viewMonth = 0; viewYear += 1; } render(); });
  todayBtn.addEventListener("click", goToToday);
  backupBtn.addEventListener("click", openBackupSheet);
  syncBtn.hidden = !SYNC_ENABLED;
  if (SYNC_ENABLED) syncBtn.addEventListener("click", openSyncSheet);
  cancelBtn.addEventListener("click", closeOverlay);
  saveBtn.addEventListener("click", saveSelected);
  saveTopBtn.addEventListener("click", saveSelected);   // v15: same Save, reachable without scrolling
  // v15: small "?" mic tip, only shown when she taps it (never pops up by itself)
  function setMicHelp(open) { micHelpText.hidden = !open; micHelpBtn.setAttribute("aria-expanded", String(!!open)); }
  micHelpBtn.addEventListener("click", () => setMicHelp(micHelpText.hidden));
  clearBtn.addEventListener("click", clearSelected);
  backupCloseBtn.addEventListener("click", closeOverlay);
  syncCloseBtn.addEventListener("click", closeOverlay);
  exportBtn.addEventListener("click", () => { saveBackup().catch(() => {}); });
  importBtn.addEventListener("click", () => importFile.click());
  importFile.addEventListener("change", onImportFile);
  mergeBtn.addEventListener("click", () => applyImport("merge"));
  replaceBtn.addEventListener("click", showReplaceConfirm);
  restoreCancelBtn.addEventListener("click", resetBackupPanel);
  replaceYesBtn.addEventListener("click", () => applyImport("replace"));
  replaceNoBtn.addEventListener("click", () => { if (pendingImport) showRestoreChoices(pendingImport); else resetBackupPanel(); });
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeOverlay(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !overlay.hidden) { e.preventDefault(); closeOverlay(); }
  });
  overlay.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || overlay.hidden || !activeSheet) return;
    const focusable = [...sheets[activeSheet].querySelectorAll("button, input, textarea")]
      .filter((el) => !el.hidden && el.tabIndex !== -1 && el.offsetParent !== null && el.type !== "file");
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

  chosenKey = dateKey(now());
  { let saved = null; try { saved = localStorage.getItem(CAL_KEY); } catch { /* ignore */ } cal = viewById(saved) ? saved : "leah"; }
  applyTheme();
  loadModel("leah"); // runs the one-time v1 -> v2 migration for Leah's notes before the first render
  recoverNoteDraft();
  goToToday();
  refreshSyncUi();
  refreshPhotoDays();
  if (syncOn()) { runSync(); startPolling(); }
})();
