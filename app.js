(() => {
  const STORAGE_KEY = "leahcal:v1:notes";
  const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
  const BACKUP_ERROR = "This file isn't a valid Leah's Calendar backup. Nothing was changed.";

  const monthTitle = document.getElementById("monthTitle");
  const grid = document.getElementById("grid");
  const prevBtn = document.getElementById("prevBtn");
  const nextBtn = document.getElementById("nextBtn");
  const todayBtn = document.getElementById("todayBtn");
  const backupBtn = document.getElementById("backupBtn");
  const overlay = document.getElementById("overlay");
  const sheet = document.getElementById("sheet");
  const sheetTitle = document.getElementById("sheetTitle");
  const noteInput = document.getElementById("noteInput");
  const cancelBtn = document.getElementById("cancelBtn");
  const clearBtn = document.getElementById("clearBtn");
  const saveBtn = document.getElementById("saveBtn");
  const backupSheet = document.getElementById("backupSheet");
  const backupTitle = document.getElementById("backupTitle");
  const backupLead = document.getElementById("backupLead");
  const backupStatus = document.getElementById("backupStatus");
  const backupMainActions = document.getElementById("backupMainActions");
  const restoreChoices = document.getElementById("restoreChoices");
  const replaceConfirm = document.getElementById("replaceConfirm");
  const exportBtn = document.getElementById("exportBtn");
  const importBtn = document.getElementById("importBtn");
  const backupCloseBtn = document.getElementById("backupCloseBtn");
  const mergeBtn = document.getElementById("mergeBtn");
  const replaceBtn = document.getElementById("replaceBtn");
  const restoreCancelBtn = document.getElementById("restoreCancelBtn");
  const replaceYesBtn = document.getElementById("replaceYesBtn");
  const replaceNoBtn = document.getElementById("replaceNoBtn");
  const importFile = document.getElementById("importFile");

  let viewYear;
  let viewMonth;
  let selectedKey = null;
  let lastFocus = null;
  let sheetMode = null;
  let pendingImport = null;

  const now = () => (window.__TEST_NOW ? new Date(window.__TEST_NOW) : new Date());

  function dateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function fromKey(key) {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
  }

  function loadNotes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const data = JSON.parse(raw);
      return data && typeof data === "object" ? data : {};
    } catch {
      return {};
    }
  }

  function saveNotes(notes) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  }

  function previewText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function formatMonth(year, month) {
    return new Date(year, month, 1).toLocaleDateString("en-AU", {
      month: "long",
      year: "numeric"
    });
  }

  function formatLongDate(d) {
    const weekday = WEEKDAYS[(d.getDay() + 6) % 7];
    const rest = d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
    return `${weekday} ${rest}`;
  }

  function startOfGrid(year, month) {
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    return new Date(year, month, 1 - offset);
  }

  function goToToday() {
    const t = now();
    viewYear = t.getFullYear();
    viewMonth = t.getMonth();
    render();
  }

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
      btn.addEventListener("click", () => openSheet(key, btn));
      grid.appendChild(btn);
    }
  }

  function showOverlay() {
    overlay.hidden = false;
    document.body.classList.add("sheet-open");
  }

  function openSheet(key, fromBtn) {
    selectedKey = key;
    sheetMode = "note";
    lastFocus = fromBtn || document.querySelector(`.day[data-date="${key}"]`);
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    if (lastFocus) lastFocus.classList.add("selected");
    const d = fromKey(key);
    const notes = loadNotes();
    sheetTitle.textContent = formatLongDate(d);
    noteInput.value = notes[key] || "";
    sheet.hidden = false;
    backupSheet.hidden = true;
    showOverlay();
    noteInput.focus();
    noteInput.setSelectionRange(noteInput.value.length, noteInput.value.length);
  }

  function resetBackupPanel() {
    pendingImport = null;
    backupLead.hidden = false;
    backupLead.textContent = "Save a copy of your notes, or restore a backup.";
    backupStatus.hidden = true;
    backupStatus.textContent = "";
    backupStatus.classList.remove("error");
    backupMainActions.hidden = false;
    restoreChoices.hidden = true;
    replaceConfirm.hidden = true;
    importFile.value = "";
  }

  function openBackupSheet() {
    sheetMode = "backup";
    lastFocus = backupBtn;
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    resetBackupPanel();
    sheet.hidden = true;
    backupSheet.hidden = false;
    showOverlay();
    exportBtn.focus();
  }

  function closeOverlay() {
    overlay.hidden = true;
    document.body.classList.remove("sheet-open");
    document.querySelectorAll(".day.selected").forEach((el) => el.classList.remove("selected"));
    sheet.hidden = false;
    backupSheet.hidden = true;
    resetBackupPanel();
    const focusEl = lastFocus;
    selectedKey = null;
    sheetMode = null;
    lastFocus = null;
    if (focusEl && typeof focusEl.focus === "function") focusEl.focus();
  }

  function saveSelected() {
    if (!selectedKey) return;
    const notes = loadNotes();
    const text = noteInput.value.replace(/\s+$/g, "").trim();
    if (text) notes[selectedKey] = text;
    else delete notes[selectedKey];
    saveNotes(notes);
    const key = selectedKey;
    closeOverlay();
    render();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again) again.focus();
  }

  function clearSelected() {
    if (!selectedKey) return;
    const notes = loadNotes();
    delete notes[selectedKey];
    saveNotes(notes);
    const key = selectedKey;
    closeOverlay();
    render();
    const again = document.querySelector(`.day[data-date="${key}"]`);
    if (again) again.focus();
  }

  function buildBackup() {
    return {
      app: "Leah's Calendar",
      format: 1,
      exported: dateKey(now()),
      notes: loadNotes()
    };
  }

  function backupFilename() {
    return `leahs-calendar-backup-${dateKey(now())}.json`;
  }

  function downloadBackupFile(file) {
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function saveBackup() {
    const json = JSON.stringify(buildBackup(), null, 2);
    const file = new File([json], backupFilename(), { type: "application/json" });
    const shareData = { files: [file], title: "Leah's Calendar backup" };
    if (navigator.canShare && navigator.canShare(shareData)) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    downloadBackupFile(file);
  }

  function parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: BACKUP_ERROR };
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { error: BACKUP_ERROR };
    }
    if (!data.notes || typeof data.notes !== "object" || Array.isArray(data.notes)) {
      return { error: BACKUP_ERROR };
    }
    const notes = {};
    for (const [key, value] of Object.entries(data.notes)) {
      if (!DATE_KEY.test(key) || typeof value !== "string") {
        return { error: BACKUP_ERROR };
      }
      const trimmed = value.trim();
      if (trimmed) notes[key] = trimmed;
    }
    return { notes };
  }

  function showBackupError(message) {
    pendingImport = null;
    backupStatus.hidden = false;
    backupStatus.classList.add("error");
    backupStatus.textContent = message;
    backupMainActions.hidden = false;
    restoreChoices.hidden = true;
    replaceConfirm.hidden = true;
  }

  function showRestoreChoices(notes) {
    pendingImport = notes;
    const n = Object.keys(notes).length;
    backupStatus.hidden = false;
    backupStatus.classList.remove("error");
    backupStatus.textContent = n === 1 ? "This backup has 1 note." : `This backup has ${n} notes.`;
    backupLead.hidden = true;
    backupMainActions.hidden = true;
    restoreChoices.hidden = false;
    replaceConfirm.hidden = true;
    mergeBtn.focus();
  }

  function showReplaceConfirm() {
    backupStatus.hidden = false;
    backupStatus.classList.remove("error");
    backupStatus.textContent = "Replace all current notes with this backup? This cannot be undone.";
    backupMainActions.hidden = true;
    restoreChoices.hidden = true;
    replaceConfirm.hidden = false;
    replaceNoBtn.focus();
  }

  function applyImport(mode) {
    if (!pendingImport) return;
    if (mode === "replace") {
      saveNotes(Object.assign({}, pendingImport));
    } else {
      saveNotes(Object.assign({}, loadNotes(), pendingImport));
    }
    pendingImport = null;
    closeOverlay();
    render();
    backupBtn.focus();
  }

  async function onImportFile(e) {
    const file = e.target.files && e.target.files[0];
    importFile.value = "";
    if (!file) return;
    let text;
    try {
      text = await file.text();
    } catch {
      showBackupError(BACKUP_ERROR);
      return;
    }
    const parsed = parseBackup(text);
    if (parsed.error) {
      showBackupError(parsed.error);
      return;
    }
    showRestoreChoices(parsed.notes);
  }

  function visibleFocusable() {
    if (sheetMode === "backup") {
      if (!replaceConfirm.hidden) return [replaceYesBtn, replaceNoBtn];
      if (!restoreChoices.hidden) return [mergeBtn, replaceBtn, restoreCancelBtn];
      return [exportBtn, importBtn, backupCloseBtn];
    }
    return [noteInput, cancelBtn, clearBtn, saveBtn];
  }

  prevBtn.addEventListener("click", () => {
    viewMonth -= 1;
    if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
    render();
  });

  nextBtn.addEventListener("click", () => {
    viewMonth += 1;
    if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
    render();
  });

  todayBtn.addEventListener("click", goToToday);
  backupBtn.addEventListener("click", openBackupSheet);
  cancelBtn.addEventListener("click", closeOverlay);
  saveBtn.addEventListener("click", saveSelected);
  clearBtn.addEventListener("click", clearSelected);
  backupCloseBtn.addEventListener("click", closeOverlay);
  exportBtn.addEventListener("click", () => { saveBackup().catch(() => {}); });
  importBtn.addEventListener("click", () => importFile.click());
  importFile.addEventListener("change", onImportFile);
  mergeBtn.addEventListener("click", () => applyImport("merge"));
  replaceBtn.addEventListener("click", showReplaceConfirm);
  restoreCancelBtn.addEventListener("click", resetBackupPanel);
  replaceYesBtn.addEventListener("click", () => applyImport("replace"));
  replaceNoBtn.addEventListener("click", () => {
    if (pendingImport) showRestoreChoices(pendingImport);
    else resetBackupPanel();
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeOverlay();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !overlay.hidden) {
      e.preventDefault();
      closeOverlay();
    }
  });

  overlay.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || overlay.hidden) return;
    const focusable = visibleFocusable();
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  goToToday();
})();
