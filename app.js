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
  function saveModelFromEdit(model, id = cal) { writeModel(model, id); if (id === "leah") queueSync(); }
  const previewText = (t) => String(t || "").replace(/\s+/g, " ").trim();

  /* ---------- render ---------- */
  function render() {
    if (cal === "all") { renderAll(); return; }
    grid.classList.remove("all-view");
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

  /* ---------- the All view: every note from all three calendars, colour-coded, shared lines shown once ---------- */
  const allNotes = () => { const o = {}; OWNER_IDS.forEach((id) => { o[id] = loadNotes(id); }); return o; };
  const dayLines = (notes, key) => { const by = {}; OWNER_IDS.forEach((id) => { by[id] = notes[id][key] || ""; }); return L.mergeDayLines(by, OWNER_IDS); };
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
        text.textContent = line.text;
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
      btn.setAttribute("aria-label", lines.length ? `${label}, ${lines.map((l) => `${l.text} (${ownerNames(l.owners)})`).join("; ")}` : label);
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
  function goToToday() { const t = now(); viewYear = t.getFullYear(); viewMonth = t.getMonth(); render(); }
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
  function listen(h) {
    const Ctor = speechCtor();
    const sid = ++sessionSeq;
    let rec = null, gen = 0, latest = "", code = "", ended = false, started = false, userStopped = false, retrying = false, retried = false;
    let startTimer = null, silenceTimer = null, graceTimer = null, retryTimer = null;
    const clearTimers = () => { clearTimeout(startTimer); clearTimeout(silenceTimer); clearTimeout(graceTimer); clearTimeout(retryTimer); };
    const finish = () => {
      if (ended) return;
      ended = true; clearTimers();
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
      const r = new Ctor();
      rec = r;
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
      abort() { userStopped = true; ended = true; clearTimers(); try { rec.abort(); } catch { /* ignore */ } }
    };
    try {
      begin();
      startTimer = setTimeout(() => {                // watchdog: never leave the button looking dead
        if (started || ended || userStopped) return;
        logSpeech("watchdog");
        code = code || "no-start";
        try { rec.abort(); } catch { /* ignore */ }
        finish();
      }, START_WATCHDOG_MS);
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
    const base = noteInput.value;
    const sep = base && !/\s$/.test(base) ? " " : "";
    setMicUi("starting");
    micStopping = false;
    const mic = listen({
      onStart: () => { if (!micStopping) setMicUi("listening"); },
      onText: (text) => { noteInput.value = base + sep + text; },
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

  /* --- one-tap "Speak a note" --- */
  let speaking = false, speakCtl = null, speakStopping = false, speakHeard = "";
  function setSpeakUi(state, heard) { // false | "starting" | "listening"
    speaking = !!state;
    speakBtn.classList.toggle("listening", !!state);
    speakLabel.textContent = state === "starting" ? "Starting…" : state === "stopping" ? "Saving what I heard…" : state ? "Listening… tap to stop" : "Speak a note";
    if (state === "starting") speakCaption.textContent = "Starting the microphone…";
    else if (state === "stopping") speakCaption.textContent = heard ? `“${heard}”` : "Finishing up…";
    else if (state) speakCaption.textContent = heard ? `“${heard}”` : "Say something like “Friday, dentist at ten”";
    else updateSpeakCaption();
  }
  const ucFirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

  // Parses "[add a note to] [date] note text", saves it, shows the toast. Returns { ok, error }.
  function addSpokenNote(text, id = cal) {
    if (!calById(id)) return { ok: false, error: "Choose whose calendar this note is for." };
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
    activeSheet = name;
    Object.entries(sheets).forEach(([k, el]) => { el.hidden = k !== name; });
    overlay.hidden = false;
    document.body.classList.add("sheet-open");
  }
  function closeOverlay() {
    stopMic(true);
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
    setMicUi(false);
    if (speechSupported()) { micBtn.hidden = false; setMicStatus(""); }
    else { micBtn.hidden = true; setMicStatus(UNSUPPORTED); }
    updateSpeakCaption();
    showSheet("note");
    noteInput.focus();
    noteInput.setSelectionRange(noteInput.value.length, noteInput.value.length);
    startSelTracking();
  }
  function saveSelected() {
    if (!selectedKey) return;
    const model = loadModel(sheetCal);
    setNoteText(model, selectedKey, noteInput.value);
    saveModelFromEdit(model, sheetCal);
    const key = selectedKey;
    render(); closeOverlay();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again && overlay.hidden) again.focus();
  }
  function clearSelected() {
    if (!selectedKey) return;
    const model = loadModel(sheetCal);
    setNoteText(model, selectedKey, "");
    saveModelFromEdit(model, sheetCal);
    const key = selectedKey;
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
  noteInput.addEventListener("input", () => { selTrack = readSelection(); refreshCopyUi(); });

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
    if (noteInput.value.trim() !== stored.trim()) {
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
    setModel: (m) => { writeModel(m, "leah"); if (cal === "leah" || cal === "all") render(); },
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
    const c = viewById(cal);
    document.documentElement.dataset.cal = c.id;
    if (themeMeta) themeMeta.setAttribute("content", c.accent);
    calName.textContent = c.title;
    tabs.forEach((t) => { t.setAttribute("aria-selected", String(t.dataset.cal === c.id)); t.tabIndex = t.dataset.cal === c.id ? 0 : -1; });
  }
  function setCal(id) {
    if (!viewById(id) || id === cal) return;
    const wasListening = !!speakCtl;
    if (speakCtl) { speakCtl.abort(); speakCtl = null; speakStopping = false; speakHeard = ""; setSpeakUi(false); }   // never let a half-heard note land in the wrong calendar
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
  { let saved = null; try { saved = localStorage.getItem(CAL_KEY); } catch { /* ignore */ } cal = viewById(saved) ? saved : "leah"; }
  applyTheme();
  loadModel("leah"); // runs the one-time v1 -> v2 migration for Leah's notes before the first render
  goToToday();
  refreshSyncUi();
  if (syncOn()) { runSync(); startPolling(); }
})();
