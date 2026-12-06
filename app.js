(() => {
  const L = window.LeahLib;
  const V1_KEY = "leahcal:v1:notes";        // plain { date: text } mirror, kept so an older cached version never loses notes
  const V2_KEY = "leahcal:v2:notes";        // canonical { date: { text, updated, deleted? } }
  const CFG_KEY = "leahcal:v2:sync";        // { enabled, token, repo, path }  (token lives ONLY here, never in code)
  const STATE_KEY = "leahcal:v2:syncstate"; // { sha, lastSynced, status, message, dirty }
  const CAL_KEY = "leahcal:v2:current";     // id of the calendar shown last, so the app reopens on it
  const CALS = [   // order matters: the tabs show them in this order
    { id: "leah", name: "Leah", title: "Leah's Calendar", possessive: "Leah's calendar", accent: "#1B7F57" },
    { id: "dave", name: "Dave", title: "Dave's Calendar", possessive: "Dave's calendar", accent: "#C42B45" },
    { id: "naomi", name: "Naomi", title: "Naomi's Calendar", possessive: "Naomi's calendar", accent: "#2B6BD6" }
  ];
  const calById = (id) => CALS.find((c) => c.id === id);
  const DEFAULT_REPO = "Biddibox1966/leah-calendar-notes";
  const DEFAULT_PATH = "notes.json";
  const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const WD_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MON_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const BACKUP_ERROR = "This file isn't a valid Leah's Calendar backup. Nothing was changed.";
  const TOAST_MS = 6000;
  const SYNC_POLL_MS = 60000;
  // Sync is built but switched OFF for now (Leah chose to wait a week). While false: no Sync button, no network calls.
  // To turn it on: set this to true.
  const SYNC_ENABLED = window.__TEST_SYNC_ENABLED === true || false;

  const $ = (id) => document.getElementById(id);
  const calName = $("calName"), sheetOwner = $("sheetOwner"), quickTitle = $("quickTitle");
  const monthTitle = $("monthTitle"), grid = $("grid"), prevBtn = $("prevBtn"), nextBtn = $("nextBtn");
  const todayBtn = $("todayBtn"), speakBtn = $("speakBtn"), speakLabel = $("speakLabel"), speakCaption = $("speakCaption");
  const backupBtn = $("backupBtn"), syncBtn = $("syncBtn");
  const overlay = $("overlay"), sheet = $("sheet"), sheetTitle = $("sheetTitle"), noteInput = $("noteInput");
  const cancelBtn = $("cancelBtn"), clearBtn = $("clearBtn"), saveBtn = $("saveBtn");
  const typeBtn = $("typeBtn"), quickSheet = $("quickSheet"), quickInput = $("quickInput"), quickTarget = $("quickTarget"), quickMsg = $("quickMsg"), quickAddBtn = $("quickAddBtn"), quickCancelBtn = $("quickCancelBtn");
  const micBtn = $("micBtn"), micLabel = $("micLabel"), micStatus = $("micStatus");
  const backupSheet = $("backupSheet"), backupLead = $("backupLead"), backupStatus = $("backupStatus");
  const backupMainActions = $("backupMainActions"), restoreChoices = $("restoreChoices"), replaceConfirm = $("replaceConfirm");
  const exportBtn = $("exportBtn"), importBtn = $("importBtn"), backupCloseBtn = $("backupCloseBtn");
  const mergeBtn = $("mergeBtn"), replaceBtn = $("replaceBtn"), restoreCancelBtn = $("restoreCancelBtn");
  const replaceYesBtn = $("replaceYesBtn"), replaceNoBtn = $("replaceNoBtn"), importFile = $("importFile");
  const syncSheet = $("syncSheet"), syncToken = $("syncToken"), syncRepo = $("syncRepo"), syncPath = $("syncPath");
  const syncStatus = $("syncStatus"), syncLast = $("syncLast");
  const syncSaveBtn = $("syncSaveBtn"), syncTestBtn = $("syncTestBtn"), syncCloseBtn = $("syncCloseBtn"), syncOffBtn = $("syncOffBtn");
  const toast = $("toast"), toastMsg = $("toastMsg"), toastUndo = $("toastUndo");

  let cal = "leah";         // id of the calendar showing right now
  let viewYear, viewMonth;
  let selectedKey = null;   // day whose note sheet is open
  let chosenKey = null;     // last tapped day (or today): where "Speak a note" goes when no date is said
  let lastFocus = null;
  let activeSheet = null;   // 'note' | 'backup' | 'sync'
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
    const v2 = readJson(notesKey(id));
    if (v2 && typeof v2 === "object" && !Array.isArray(v2)) return v2;
    if (id !== "leah") return {};
    const v1 = readJson(V1_KEY);                     // first run after upgrade: migrate, no note lost
    const model = L.migrateV1(v1 && typeof v1 === "object" ? v1 : {}, nowIso());
    writeModel(model, "leah");
    return model;
  }
  function writeModel(model, id = cal) {
    localStorage.setItem(notesKey(id), JSON.stringify(model));
    if (id === "leah") localStorage.setItem(V1_KEY, JSON.stringify(L.liveNotes(model)));
  }
  const loadNotes = (id = cal) => L.liveNotes(loadModel(id));
  function setNoteText(model, key, text) { // text '' => tombstone
    const t = String(text || "").trim();
    model[key] = t ? { text: t, updated: stamp() } : { text: "", updated: stamp(), deleted: true };
  }
  function saveModelFromEdit(model, id = cal) { writeModel(model, id); if (id === "leah") queueSync(); }
  const previewText = (t) => String(t || "").replace(/\s+/g, " ").trim();

  /* ---------- render ---------- */
  function render() {
    const notes = loadNotes();
    const today = now();
    monthTitle.textContent = formatMonth(viewYear, viewMonth);
    grid.setAttribute("aria-label", monthTitle.textContent);
    grid.innerHTML = "";
    const start = startOfGrid(viewYear, viewMonth);
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = dateKey(d);
      const note = previewText(notes[key] || "");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day";
      btn.dataset.date = key;
      btn.setAttribute("role", "gridcell");
      if (d.getMonth() !== viewMonth) btn.classList.add("other");
      if (isSameDay(d, today)) btn.classList.add("today");
      if (key === chosenKey) btn.classList.add("chosen");
      if (note) btn.classList.add("has-note");
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = String(d.getDate());
      btn.appendChild(num);
      if (note) {
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.setAttribute("aria-hidden", "true");
        btn.appendChild(dot);
        const preview = document.createElement("span");
        preview.className = "preview";
        preview.textContent = note;
        btn.appendChild(preview);
      }
      const label = formatLongDate(d);
      btn.setAttribute("aria-label", note ? `${label}, note: ${note}` : label);
      btn.addEventListener("click", () => openNoteSheet(key, btn));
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
  }
  function goToToday() { const t = now(); viewYear = t.getFullYear(); viewMonth = t.getMonth(); render(); }
  function showMonthOf(key) {
    const d = fromKey(key);
    if (d.getFullYear() !== viewYear || d.getMonth() !== viewMonth) { viewYear = d.getFullYear(); viewMonth = d.getMonth(); }
  }

  /* ---------- toast ---------- */
  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    toast.classList.remove("error");
    undoAction = null;
  }
  function showToast(msg, opts = {}) {
    clearTimeout(toastTimer);
    toast.classList.toggle("error", !!opts.error);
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
  const TIPS = "Try opening Leah's Calendar in Safari, check Siri & Dictation are on in Settings, or tap the microphone key on your keyboard.";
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
  const UNSUPPORTED = "Voice isn't available in this browser. The microphone key on your keyboard still works.";
  // These mean "voice can't work right now": open the type-or-dictate box instead of just showing a message.
  const FALLBACK_CODES = ["no-start", "start-failed", "service-not-allowed", "not-allowed", "audio-capture", "language-not-supported", "network", "unsupported"];
  const START_WATCHDOG_MS = 3500;   // no sign the recogniser started -> give up and say so
  const SILENCE_MS = 15000;         // started but nothing heard for this long -> stop
  const STOP_GRACE_MS = 2500;       // asked to stop but no end event -> force the UI back to normal
  const speechCtor = () => window.SpeechRecognition || window.webkitSpeechRecognition;
  const speechSupported = () => !!speechCtor();
  const speechMessage = (code) => (SPEECH_ERRORS[code] || SPEECH_ERRORS.default) + (code && code !== "no-speech" && code !== "default" ? ` [${code}]` : "");
  const speechLog = (window.__speechLog = []);
  const logSpeech = (ev) => { speechLog.push(ev); if (speechLog.length > 40) speechLog.shift(); };

  // Starts recognition. MUST be called straight from a tap (iOS needs a user gesture): nothing is awaited before start().
  // h: onStart(), onText(text), onEnd({ text, errored, code })  (onEnd always fires exactly once, whatever the browser does)
  function listen(h) {
    const Ctor = speechCtor();
    let rec = null, latest = "", code = "", ended = false, started = false, userStopped = false;
    let startTimer = null, silenceTimer = null, graceTimer = null;
    const clearTimers = () => { clearTimeout(startTimer); clearTimeout(silenceTimer); clearTimeout(graceTimer); };
    const finish = () => {
      if (ended) return;
      ended = true; clearTimers();
      if (!started && !code && !userStopped) code = "no-start";   // ended without ever starting: treat as failure, not "no speech"
      logSpeech("end:" + (code || "ok"));
      h.onEnd({ text: latest, errored: !!code, code, quiet: userStopped && !started });
    };
    const markStarted = (why) => {
      logSpeech(why);
      if (ended) return;
      if (!started) { started = true; clearTimeout(startTimer); h.onStart(); }
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } armGrace(); }, SILENCE_MS);
    };
    const armGrace = () => { clearTimeout(graceTimer); graceTimer = setTimeout(() => { try { rec.abort(); } catch { /* ignore */ } finish(); }, STOP_GRACE_MS); };
    try {
      rec = new Ctor();
      rec.lang = "en-AU";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => markStarted("start");
      rec.onaudiostart = () => markStarted("audiostart");
      rec.onsoundstart = () => markStarted("soundstart");
      rec.onspeechstart = () => markStarted("speechstart");
      rec.onresult = (e) => {
        if (ended) return;
        let t = "";
        for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
        latest = t.replace(/\s+/g, " ").trim();
        markStarted("result");
        h.onText(latest);
      };
      rec.onerror = (e) => { const c = (e && e.error) || "unknown"; logSpeech("error:" + c); if (c !== "aborted" && c !== "no-speech") code = code || c; else if (c === "no-speech") code = code || ""; };
      rec.onend = finish;
      logSpeech("start()");
      rec.start();                                   // synchronous with the tap
      startTimer = setTimeout(() => {                // watchdog: never leave the button looking dead
        if (started || ended) return;
        logSpeech("watchdog");
        code = code || "no-start";
        try { rec.abort(); } catch { /* ignore */ }
        finish();
      }, START_WATCHDOG_MS);
    } catch (err) {
      logSpeech("throw:" + (err && err.name));
      code = "start-failed";
      finish();
      return { stop() {}, abort() {} };
    }
    return {
      stop() { userStopped = true; try { rec.stop(); } catch { /* ignore */ } armGrace(); },
      abort() { userStopped = true; ended = true; clearTimers(); try { rec.abort(); } catch { /* ignore */ } }
    };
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
    if (abort) { micCtl = null; setMicUi(false); }
  }
  micBtn.addEventListener("click", () => {
    if (micCtl) { stopMic(false); return; }
    if (!speechSupported()) { setMicStatus(UNSUPPORTED); noteInput.focus(); return; }
    setMicStatus("");
    const base = noteInput.value;
    const sep = base && !/\s$/.test(base) ? " " : "";
    setMicUi("starting");
    micCtl = listen({
      onStart: () => setMicUi("listening"),
      onText: (text) => { noteInput.value = base + sep + text; },
      onEnd: ({ text, errored, code, quiet }) => {
        micCtl = null;
        setMicUi(false);
        if (errored) setMicStatus(speechMessage(code) + " You can also just type your note here.");
        else if (!text && !quiet) setMicStatus(speechMessage("no-speech"));
        noteInput.focus({ preventScroll: true });
      }
    });
  });

  /* --- one-tap "Speak a note" --- */
  let speaking = false, speakCtl = null;
  function setSpeakUi(state, heard) { // false | "starting" | "listening"
    speaking = !!state;
    speakBtn.classList.toggle("listening", !!state);
    speakLabel.textContent = state === "starting" ? "Starting…" : state ? "Listening… tap to stop" : "Speak a note";
    if (state === "starting") speakCaption.textContent = "Starting the microphone…";
    else if (state) speakCaption.textContent = heard ? `“${heard}”` : "Say something like “Friday, dentist at ten”";
    else updateSpeakCaption();
  }
  const ucFirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

  // Parses "[add a note to] [date] note text", saves it, shows the toast. Returns { ok, error }.
  function addSpokenNote(text, id = cal) {
    const today = dateKey(now());
    const parsed = L.parseDatePhrase(text, today);
    const key = parsed.date || chosenKey;
    const note = ucFirst(parsed.note);
    if (!note) {
      return { ok: false, error: parsed.date ? `I caught the date (${shortDate(key)}) but no note. Try “Friday, dentist at ten”.` : SPEECH_ERRORS["no-speech"] };
    }
    const model = loadModel(id);
    const prev = model[key] && !model[key].deleted ? model[key].text : "";
    setNoteText(model, key, prev ? `${prev}\n${note}` : note);
    saveModelFromEdit(model, id);
    showMonthOf(key);
    render();
    showToast(`Added to ${calById(id).possessive}, ${shortDate(key)}: ${truncate(note, 60)}`, {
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
    const p = L.parseDatePhrase(quickInput.value, dateKey(now()));
    quickTarget.innerHTML = "";
    quickTarget.append("Goes to ");
    const b = document.createElement("strong");
    b.textContent = shortDate(p.date || chosenKey);
    quickTarget.appendChild(b);
    quickTarget.append(p.date ? " (from what you said)" : "");
  }
  function openQuickEntry(opts = {}) {
    lastFocus = speakBtn;
    quickTitle.textContent = `Add a note to ${calById(cal).possessive}`;
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    quickMsg.hidden = !opts.msg;
    quickMsg.textContent = opts.msg || "";
    quickInput.value = opts.text || "";
    updateQuickTarget();
    showSheet("quick");
    quickInput.focus();
    quickInput.setSelectionRange(quickInput.value.length, quickInput.value.length);
  }
  function submitQuick() {
    const r = addSpokenNote(quickInput.value);
    if (!r.ok) { quickMsg.hidden = false; quickMsg.textContent = r.error.startsWith("I didn't hear") ? "Type or dictate your note first." : r.error; quickInput.focus(); return; }
    closeOverlay();
  }

  speakBtn.addEventListener("click", () => {
    if (speakCtl) { speakCtl.stop(); return; }
    hideToast();
    if (!speechSupported()) { openQuickEntry({ msg: UNSUPPORTED + " Type your note below, or tap the microphone key on the keyboard." }); return; }
    setSpeakUi("starting");
    speakCtl = listen({
      onStart: () => setSpeakUi("listening", ""),
      onText: (text) => setSpeakUi("listening", text),
      onEnd: ({ text, errored, code, quiet }) => {
        speakCtl = null;
        setSpeakUi(false);
        if (errored) {
          if (FALLBACK_CODES.includes(code)) openQuickEntry({ msg: speechMessage(code), text });
          else showToast(speechMessage(code), { error: true, ms: 7000 });
          return;
        }
        if (!text) { if (!quiet) showToast(SPEECH_ERRORS["no-speech"], { error: true }); return; }
        const r = addSpokenNote(text);
        if (!r.ok) showToast(r.error, { error: true, ms: 7000 });
      }
    });
  });
  typeBtn.addEventListener("click", () => {
    if (speakCtl) { speakCtl.abort(); speakCtl = null; setSpeakUi(false); }
    openQuickEntry({ msg: "" });
  });
  quickInput.addEventListener("input", updateQuickTarget);
  quickAddBtn.addEventListener("click", submitQuick);
  quickCancelBtn.addEventListener("click", closeOverlay);

  /* ---------- sheets ---------- */
  const sheets = { note: sheet, backup: backupSheet, sync: syncSheet, quick: quickSheet };
  function showSheet(name) {
    activeSheet = name;
    Object.entries(sheets).forEach(([k, el]) => { el.hidden = k !== name; });
    overlay.hidden = false;
    document.body.classList.add("sheet-open");
  }
  function closeOverlay() {
    stopMic(true);
    overlay.hidden = true;
    document.body.classList.remove("sheet-open");
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    Object.values(sheets).forEach((el) => { el.hidden = el !== sheet; });
    resetBackupPanel();
    syncToken.value = "";
    const focusEl = lastFocus;
    selectedKey = null; activeSheet = null; lastFocus = null;
    if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
  }

  function openNoteSheet(key, fromBtn) {
    selectedKey = key;
    chosenKey = key;
    lastFocus = fromBtn || document.querySelector(`.day[data-date="${key}"]`);
    document.querySelectorAll(".day").forEach((el) => { el.classList.remove("selected"); el.classList.toggle("chosen", el.dataset.date === key); });
    if (lastFocus) lastFocus.classList.add("selected");
    sheetTitle.textContent = formatLongDate(fromKey(key));
    sheetOwner.textContent = calById(cal).possessive;
    noteInput.value = loadNotes()[key] || "";
    setMicUi(false);
    if (speechSupported()) { micBtn.hidden = false; setMicStatus(""); }
    else { micBtn.hidden = true; setMicStatus(UNSUPPORTED); }
    updateSpeakCaption();
    showSheet("note");
    noteInput.focus();
    noteInput.setSelectionRange(noteInput.value.length, noteInput.value.length);
  }
  function saveSelected() {
    if (!selectedKey) return;
    const model = loadModel();
    setNoteText(model, selectedKey, noteInput.value);
    saveModelFromEdit(model);
    const key = selectedKey;
    closeOverlay(); render();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again) again.focus();
  }
  function clearSelected() {
    if (!selectedKey) return;
    const model = loadModel();
    setNoteText(model, selectedKey, "");
    saveModelFromEdit(model);
    const key = selectedKey;
    closeOverlay(); render();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again) again.focus();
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
  function buildBackup() { // format 3: all three calendars, each with its own notes
    const calendars = {};
    CALS.forEach((c) => {
      const model = loadModel(c.id), notes = {};
      Object.keys(L.liveNotes(model)).forEach((k) => { notes[k] = { text: model[k].text, updated: model[k].updated }; });
      calendars[c.id] = { name: c.name, notes };
    });
    return { app: L.APP_NAME, format: 3, exported: dateKey(now()), updated: nowIso(), calendars };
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
    const file = new File([JSON.stringify(buildBackup(), null, 2)], backupFilename(), { type: "application/json" });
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
  // Accepts format 3 (all calendars), format 2 and the old format 1 (those two belong to Leah's calendar).
  function parseBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch { return { error: BACKUP_ERROR }; }
    if (data && typeof data === "object" && !Array.isArray(data) && data.calendars !== undefined) {
      const cs = data.calendars;
      if (!cs || typeof cs !== "object" || Array.isArray(cs)) return { error: BACKUP_ERROR };
      const byCal = {};
      for (const id of Object.keys(cs)) {
        if (!calById(id)) continue;                              // ignore calendars this app doesn't know
        const parsed = L.parseDoc(cs[id], nowIso());
        if (parsed.error) return { error: BACKUP_ERROR };
        byCal[id] = liveTextMap(parsed.notes);
      }
      if (!Object.keys(byCal).length) return { error: BACKUP_ERROR };
      return { byCal, legacy: false };
    }
    const parsed = L.parseDoc(data, nowIso());
    if (parsed.error) return { error: BACKUP_ERROR };
    return { byCal: { leah: liveTextMap(parsed.notes) }, legacy: true };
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

  /* ---------- sync ---------- */
  const getCfg = () => readJson(CFG_KEY);
  const getSyncState = () => readJson(STATE_KEY) || {};
  function setSyncState(patch) {
    localStorage.setItem(STATE_KEY, JSON.stringify(Object.assign(getSyncState(), patch)));
    refreshSyncUi();
  }
  const syncOn = () => { if (!SYNC_ENABLED) return false; const c = getCfg(); return !!(c && c.enabled && c.token); };
  const client = L.createSyncClient({
    fetch: (...a) => window.fetch(...a),
    getConfig: getCfg,
    getModel: () => loadModel("leah"),                       // sync covers Leah's calendar only
    setModel: (m) => { writeModel(m, "leah"); if (cal === "leah") render(); },
    getState: getSyncState,
    setState: setSyncState,
    nowIso,
    isOnline: () => navigator.onLine !== false
  });

  function formatWhen(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const h = d.getHours(), m = String(d.getMinutes()).padStart(2, "0");
    return `${WD_SHORT[(d.getDay() + 6) % 7]} ${d.getDate()} ${MON_SHORT[d.getMonth()]}, ${((h + 11) % 12) + 1}:${m} ${h < 12 ? "am" : "pm"}`;
  }
  function refreshSyncUi() {
    const on = syncOn(), st = getSyncState();
    syncBtn.classList.toggle("on", on);
    if (!on) { syncStatus.textContent = "Sync is off. Your notes stay on this phone."; syncStatus.className = "sync-status"; syncLast.hidden = true; return; }
    let msg = st.message || "Sync is on.";
    if (st.status === "ok" && st.dirty) msg = "Waiting to sync…";
    syncStatus.textContent = msg;
    syncStatus.className = "sync-status" + (st.status === "error" ? " error" : "");
    syncLast.hidden = !st.lastSynced;
    syncLast.textContent = st.lastSynced ? `Last synced: ${formatWhen(st.lastSynced)}` : "";
  }
  const runSync = () => (syncOn() ? client.sync() : Promise.resolve());
  let pushTimer = null;
  function queueSync() {
    if (!syncOn()) return;
    setSyncState({ dirty: true });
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
    syncToken.placeholder = c.token ? "Key saved on this phone (paste to replace)" : "Paste key once";
    refreshSyncUi();
    showSheet("sync");
    (c.token ? syncSaveBtn : syncToken).focus();
  }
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

  syncSaveBtn.addEventListener("click", async () => {
    const r = formConfig(false);
    if (r.error) { syncMessage(r.error, true); return; }
    const prev = getCfg() || {};
    if (prev.repo !== r.cfg.repo || prev.path !== r.cfg.path) setSyncState({ sha: null });
    localStorage.setItem(CFG_KEY, JSON.stringify(r.cfg));
    syncToken.value = "";
    syncToken.placeholder = "Key saved on this phone (paste to replace)";
    syncMessage("Syncing…");
    startPolling();
    await client.sync();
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
    localStorage.removeItem(STATE_KEY);
    syncToken.value = "";
    syncToken.placeholder = "Paste key once";
    refreshSyncUi();
  });

  /* ---------- calendar switcher + theme ---------- */
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const tabs = [...document.querySelectorAll(".cal-tab")];
  function applyTheme() {
    const c = calById(cal);
    document.documentElement.dataset.cal = c.id;
    if (themeMeta) themeMeta.setAttribute("content", c.accent);
    calName.textContent = c.title;
    tabs.forEach((t) => { t.setAttribute("aria-selected", String(t.dataset.cal === c.id)); t.tabIndex = t.dataset.cal === c.id ? 0 : -1; });
  }
  function setCal(id) {
    if (!calById(id) || id === cal) return;
    if (speakCtl) { speakCtl.abort(); speakCtl = null; setSpeakUi(false); }   // never let a half-heard note land in the wrong calendar
    hideToast();
    cal = id;
    try { localStorage.setItem(CAL_KEY, id); } catch { /* private mode: it just won't be remembered */ }
    applyTheme();
    render();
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
  prevBtn.addEventListener("click", () => { viewMonth -= 1; if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; } render(); });
  nextBtn.addEventListener("click", () => { viewMonth += 1; if (viewMonth > 11) { viewMonth = 0; viewYear += 1; } render(); });
  todayBtn.addEventListener("click", goToToday);
  backupBtn.addEventListener("click", openBackupSheet);
  syncBtn.hidden = !SYNC_ENABLED;
  if (SYNC_ENABLED) syncBtn.addEventListener("click", openSyncSheet);
  cancelBtn.addEventListener("click", closeOverlay);
  saveBtn.addEventListener("click", saveSelected);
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
  { let saved = null; try { saved = localStorage.getItem(CAL_KEY); } catch { /* ignore */ } cal = calById(saved) ? saved : "leah"; }
  applyTheme();
  loadModel("leah"); // runs the one-time v1 -> v2 migration for Leah's notes before the first render
  goToToday();
  refreshSyncUi();
  if (syncOn()) { runSync(); startPolling(); }
})();
