/* Leah's Calendar shared library: date-phrase parser, notes merge model, GitHub sync client.
   Pure functions + a small client. Works in the browser (global LeahLib) and in Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LeahLib = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var APP_NAME = "Leah's Calendar";
  var DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

  /* ---------- date helpers (UTC arithmetic on y/m/d so time zones never matter) ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function toKey(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function parseKey(k) { var p = k.split('-').map(Number); return { y: p[0], m: p[1], d: p[2] }; }
  function dayNum(k) { var p = parseKey(k); return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86400000); }
  function fromDayNum(n) { var dt = new Date(n * 86400000); return toKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()); }
  function addDays(k, n) { return fromDayNum(dayNum(k) + n); }
  function weekdayIndex(k) { return (new Date(dayNum(k) * 86400000).getUTCDay() + 6) % 7; } // 0 = Monday
  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function validDate(y, m, d) { return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m); }

  var WEEKDAYS = {
    monday: 0, mon: 0, tuesday: 1, tues: 1, tue: 1, wednesday: 2, wed: 2,
    thursday: 3, thurs: 3, thur: 3, thu: 3, friday: 4, fri: 4, saturday: 5, sat: 5, sunday: 6, sun: 6
  };
  var MONTHS = {
    january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
    june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
    october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12
  };
  var WD_RE = Object.keys(WEEKDAYS).sort(function (a, b) { return b.length - a.length; }).join('|');
  var MO_RE = Object.keys(MONTHS).sort(function (a, b) { return b.length - a.length; }).join('|');

  // A day/month with no year: this year, unless it is more than 30 days in the past, then next year.
  function resolveNoYear(today, m, d) {
    var t = parseKey(today);
    if (!validDate(t.y, m, d)) {
      if (m === 2 && d === 29) { // 29 Feb: next leap year
        for (var y = t.y; y < t.y + 9; y++) if (validDate(y, 2, 29) && toKey(y, 2, 29) >= today) return toKey(y, 2, 29);
      }
      return null;
    }
    var cand = toKey(t.y, m, d);
    if (dayNum(cand) < dayNum(today) - 30) {
      if (!validDate(t.y + 1, m, d)) return null;
      cand = toKey(t.y + 1, m, d);
    }
    return cand;
  }

  function fullYear(y) { y = Number(y); return y < 100 ? 2000 + y : y; }

  /* Parse an optional LEADING date phrase from spoken/typed text.
     today = 'YYYY-MM-DD'. Returns { date: 'YYYY-MM-DD' | null, note: string, matched: string }. */
  var ORD_ONES = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9 };
  var ORD_ALL = {
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
    eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17,
    eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30
  };
  var ORD_RE = '(?:(?:twenty|thirty)[ -](?:' + Object.keys(ORD_ONES).join('|') + ')|' + Object.keys(ORD_ALL).sort(function (a, b) { return b.length - a.length; }).join('|') + ')';
  function ordinalValue(word) {
    var w = word.toLowerCase().replace('-', ' ');
    var p = w.split(' ');
    if (p.length === 2) return (p[0] === 'twenty' ? 20 : 30) + ORD_ONES[p[1]];
    return ORD_ALL[w];
  }
  function ordSuffix(n) { var t = n % 100; if (t >= 11 && t <= 13) return 'th'; return ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'; }
  // "December tenth" / "tenth of December" -> "December 10th" / "10th of December" (only next to a month name, so "first aid" is safe)
  function digitiseOrdinals(s) {
    var m;
    if ((m = new RegExp('^((?:the\\s+)?)(' + ORD_RE + ')(\\s+(?:of\\s+)?(?:' + MO_RE + ')\\b)', 'i').exec(s))) {
      var n1 = ordinalValue(m[2]); if (n1) return m[1] + n1 + ordSuffix(n1) + m[3] + s.slice(m[0].length);
    }
    if ((m = new RegExp('^((?:' + MO_RE + ')\\s+(?:the\\s+)?)(' + ORD_RE + ')\\b', 'i').exec(s))) {
      var n2 = ordinalValue(m[2]); if (n2) return m[1] + n2 + ordSuffix(n2) + s.slice(m[0].length);
    }
    return s;
  }

  // "add a note to ...", "make a note for ...", "new note: ...", "remind me on ... to ..." -> strip the command, keep the rest.
  var CMD_RE = new RegExp(
    '^(?:(?:hey|ok|okay|please|can you|could you|would you|will you)[ ,]+)*' +
    '(?:' +
      '(?:add|make|create|put|write|save|take|start|record|enter|log|set)(?: me| us)?(?: (?:a|an|the|another))?(?: (?:new|quick))?[ ]+(?:note|reminder|entry|event|appointment|calendar note)' +
        '(?:[ ]+(?:in|on|to|into)[ ]+(?:my|the)[ ]+(?:calendar|diary))?' +
      '|(?:new|quick) (?:note|reminder|entry)' +
      '|(?:note|reminder)(?=[ ]*:)' +
      '|(?:add|put)[ ]+(?:this |it |that )?(?:in|to|into|on)[ ]+(?:my|the)[ ]+(?:calendar|diary)' +
      '|remind me' +
    ')' +
    '(?:[ ]*[:,\\-]|[ ]+(?:for|on|to|that|about|saying|says|at)(?=[ ])|[ ]+(?:for|on|to|that|about|saying|says|at)$)?[ ]*', 'i');
  var AFTER_CMD_RE = /^(?:that|to|about|saying|says)\s+/i;

  function parseDatePhrase(input, today) {
    var original = String(input == null ? '' : input).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
    var none = { date: null, note: original, matched: '' };
    if (!original) return none;
    var cmd = CMD_RE.exec(original), hadCmd = false;
    var s = original;
    if (cmd && cmd[0].length) { hadCmd = true; s = original.slice(cmd[0].length); }
    s = s.replace(/^on\s+/i, '');
    s = digitiseOrdinals(s);
    none = { date: null, note: hadCmd ? s.replace(AFTER_CMD_RE, '') : original, matched: '' };
    if (!s) return { date: null, note: '', matched: '' };
    var m, date = null, len = 0, yearGiven;
    var T = parseKey(today);

    // "Friday 11 December", "Friday the 11th", "Saturday, 12/12": a weekday name in front of an explicit date. The explicit date wins.
    if ((m = new RegExp('^(?:' + WD_RE + ')\\b,?\\s+(?=(?:the\\s+)?\\d|(?:' + MO_RE + ')\\b)', 'i').exec(s))) {
      var inner = parseDatePhrase(s.slice(m[0].length), today);
      if (inner.date) return { date: inner.date, note: hadCmd ? inner.note.replace(AFTER_CMD_RE, '') : inner.note, matched: s.slice(0, m[0].length) + inner.matched };
    }
    // day after tomorrow / day before yesterday
    if ((m = /^(?:the\s+)?day\s+after\s+tomorrow\b/i.exec(s))) { date = addDays(today, 2); len = m[0].length; }
    else if ((m = /^(?:the\s+)?day\s+before\s+yesterday\b/i.exec(s))) { date = addDays(today, -2); len = m[0].length; }
    else if ((m = /^today\b/i.exec(s))) { date = today; len = m[0].length; }
    else if ((m = /^tomorrow\b/i.exec(s))) { date = addDays(today, 1); len = m[0].length; }
    else if ((m = /^yesterday\b/i.exec(s))) { date = addDays(today, -1); len = m[0].length; }
    // next <weekday> = that weekday of NEXT week (this week's date + 7); this/bare <weekday> = next upcoming, today if it is that day
    else if ((m = new RegExp('^(next|this)\\s+(' + WD_RE + ')\\b', 'i').exec(s))) {
      var idx = WEEKDAYS[m[2].toLowerCase()];
      if (m[1].toLowerCase() === 'next') date = addDays(today, -weekdayIndex(today) + idx + 7);
      else date = addDays(today, (idx - weekdayIndex(today) + 7) % 7);
      len = m[0].length;
    }
    else if ((m = new RegExp('^(' + WD_RE + ')\\b', 'i').exec(s))) {
      date = addDays(today, (WEEKDAYS[m[1].toLowerCase()] - weekdayIndex(today) + 7) % 7);
      len = m[0].length;
    }
    // 12th December [2027] / 12 Dec / 12th of December
    else if ((m = new RegExp('^(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + MO_RE + ')\\b(?:,?\\s+(\\d{4})\\b)?', 'i').exec(s))) {
      var dd = Number(m[1]), mo = MONTHS[m[2].toLowerCase()]; yearGiven = m[3];
      date = yearGiven ? (validDate(Number(yearGiven), mo, dd) ? toKey(Number(yearGiven), mo, dd) : null) : resolveNoYear(today, mo, dd);
      len = date ? m[0].length : 0;
    }
    // December 12 / December 12th [2027]
    else if ((m = new RegExp('^(' + MO_RE + ')\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?', 'i').exec(s))) {
      var mo2 = MONTHS[m[1].toLowerCase()], dd2 = Number(m[2]); yearGiven = m[3];
      date = yearGiven ? (validDate(Number(yearGiven), mo2, dd2) ? toKey(Number(yearGiven), mo2, dd2) : null) : resolveNoYear(today, mo2, dd2);
      len = date ? m[0].length : 0;
    }
    // 12/12, 4/12/2026, 4/12/26 (day/month, Australian)
    else if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?!\d)/.exec(s))) {
      var d3 = Number(m[1]), mo3 = Number(m[2]); yearGiven = m[3];
      date = yearGiven ? (validDate(fullYear(yearGiven), mo3, d3) ? toKey(fullYear(yearGiven), mo3, d3) : null) : resolveNoYear(today, mo3, d3);
      len = date ? m[0].length : 0;
    }
    // the 15th / 15th  (this month, or the next month if already past)
    else if ((m = /^(?:the\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th))\b(?!\s*(?:o'clock|am\b|pm\b|:))/i.exec(s))) {
      var dayOfMonth = Number(m[1] || m[2]);
      for (var i = 0; i < 14 && !date; i++) {
        var y2 = T.y + Math.floor((T.m - 1 + i) / 12), mo4 = ((T.m - 1 + i) % 12) + 1;
        if (!validDate(y2, mo4, dayOfMonth)) continue;
        var cand = toKey(y2, mo4, dayOfMonth);
        if (dayNum(cand) >= dayNum(today)) date = cand;
      }
      len = date ? m[0].length : 0;
    }

    if (!date || !len) return none;
    var note = s.slice(len).replace(/^[\s,.:;\u2013\u2014-]+/, '').trim();
    if (hadCmd) note = note.replace(AFTER_CMD_RE, '');
    return { date: date, note: note, matched: s.slice(0, len) };
  }

  /* ---------- notes model: { 'YYYY-MM-DD': { text, updated (ISO), deleted? } } ---------- */
  function normalizeEntry(e) {
    var out = { text: e.deleted ? '' : String(e.text == null ? '' : e.text), updated: e.updated };
    if (e.deleted) out.deleted = true;
    return out;
  }
  function entryWins(a, b) { // true if a should beat b (deterministic and symmetric)
    var ta = Date.parse(a.updated) || 0, tb = Date.parse(b.updated) || 0;
    if (ta !== tb) return ta > tb;
    if (!!a.deleted !== !!b.deleted) return !!a.deleted;
    return (a.text || '') >= (b.text || '');
  }
  function mergeModels(a, b) {
    var out = {}, keys = {}, k;
    for (k in a) keys[k] = 1;
    for (k in b) keys[k] = 1;
    Object.keys(keys).sort().forEach(function (key) {
      if (a[key] && b[key]) out[key] = normalizeEntry(entryWins(a[key], b[key]) ? a[key] : b[key]);
      else out[key] = normalizeEntry(a[key] || b[key]);
    });
    return out;
  }
  function canonical(model) {
    var out = {};
    Object.keys(model || {}).sort().forEach(function (k) { out[k] = normalizeEntry(model[k]); });
    return JSON.stringify(out);
  }
  function sameModel(a, b) { return canonical(a) === canonical(b); }
  function liveNotes(model) {
    var out = {};
    Object.keys(model || {}).sort().forEach(function (k) {
      var e = model[k];
      if (e && !e.deleted && typeof e.text === 'string' && e.text.trim()) out[k] = e.text;
    });
    return out;
  }
  function migrateV1(map, iso) { // { date: 'text' } -> v2 model (no note is lost)
    var out = {};
    Object.keys(map || {}).sort().forEach(function (k) {
      if (DATE_KEY.test(k) && typeof map[k] === 'string' && map[k].trim()) out[k] = { text: map[k], updated: iso };
    });
    return out;
  }
  function buildDoc(model, iso) {
    var notes = {};
    Object.keys(model).sort().forEach(function (k) { notes[k] = normalizeEntry(model[k]); });
    return { app: APP_NAME, format: 2, updated: iso, notes: notes };
  }
  /* Accepts format 2 (objects) or old format 1 / hand-written (strings). Returns { notes } or { error }. */
  function parseDoc(data, legacyIso) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'not-an-object' };
    var src = data.notes;
    if (!src || typeof src !== 'object' || Array.isArray(src)) return { error: 'no-notes' };
    var notes = {};
    var keys = Object.keys(src);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], v = src[k];
      if (!DATE_KEY.test(k)) return { error: 'bad-key' };
      if (typeof v === 'string') {
        if (v.trim()) notes[k] = { text: v.trim(), updated: legacyIso || '1970-01-01T00:00:00.000Z' };
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (typeof v.updated !== 'string' || isNaN(Date.parse(v.updated))) return { error: 'bad-entry' };
        if (v.deleted === true) notes[k] = { text: '', updated: v.updated, deleted: true };
        else if (typeof v.text === 'string') { if (v.text.trim()) notes[k] = { text: v.text, updated: v.updated }; }
        else return { error: 'bad-entry' };
      } else return { error: 'bad-entry' };
    }
    return { notes: notes };
  }

  /* ---------- base64 (UTF-8 safe) ---------- */
  function b64encode(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    var bin = atob(String(b64).replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------- GitHub contents-API sync client ---------- */
  function validRepo(r) { return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r || ''); }
  function validPath(p) { return !!p && !/^\//.test(p) && p.split('/').every(function (s) { return s && s !== '.' && s !== '..'; }); }

  function SyncError(kind, message, status) {
    var e = new Error(message); e.kind = kind; e.status = status; return e;
  }
  function friendlyError(e) {
    if (e && e.kind === 'offline') return "You're offline. Changes are saved on this phone and will sync when you're back online.";
    if (e && e.status === 401) return "GitHub didn't accept the key. It may have expired or been copied wrongly.";
    if (e && e.status === 403) return "GitHub says this key isn't allowed to do that. It needs Contents: Read and write on the notes repo (or you've hit a rate limit; try again soon).";
    if (e && e.status === 404) return "Can't find that repo or file. Check the repo name, and that the key has access to it.";
    if (e && e.kind === 'corrupt') return "The online notes file isn't in the format I expect, so I left it alone.";
    if (e && e.kind === 'conflict') return 'Notes changed in two places at once. Will try again shortly.';
    return 'Sync problem: ' + ((e && e.message) || 'unknown error');
  }

  function createSyncClient(opts) {
    var API = opts.apiBase || 'https://api.github.com';
    var fetchFn = opts.fetch;
    var running = null, again = false;

    function cfg() { return opts.getConfig() || {}; }
    function contentsUrl(c) {
      return API + '/repos/' + c.repo + '/contents/' + c.path.split('/').map(encodeURIComponent).join('/');
    }
    function headers(c, json) {
      var h = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + c.token, 'X-GitHub-Api-Version': '2022-11-28' };
      if (json) h['Content-Type'] = 'application/json';
      return h;
    }
    async function call(url, init) {
      var res;
      try { res = await fetchFn(url, Object.assign({ cache: 'no-store' }, init)); }
      catch (err) { throw SyncError('offline', 'network', 0); }
      return res;
    }
    // returns { exists, sha, notes }
    async function getRemote(c) {
      var res = await call(contentsUrl(c), { method: 'GET', headers: headers(c) });
      if (res.status === 404) return { exists: false, sha: null, notes: {} };
      if (!res.ok) throw SyncError('http', 'HTTP ' + res.status, res.status);
      var body = await res.json();
      if (body.encoding && body.encoding !== 'base64') throw SyncError('corrupt', 'unsupported encoding', 0);
      var parsed;
      try { parsed = parseDoc(JSON.parse(b64decode(body.content || '')), '1970-01-01T00:00:00.000Z'); }
      catch (e) { throw SyncError('corrupt', 'bad json', 0); }
      if (parsed.error) throw SyncError('corrupt', 'bad doc', 0);
      return { exists: true, sha: body.sha, notes: parsed.notes };
    }
    async function putRemote(c, model, sha) {
      var doc = buildDoc(model, opts.nowIso());
      var body = { message: "Leah's Calendar: update notes", content: b64encode(JSON.stringify(doc, null, 2) + '\n') };
      if (sha) body.sha = sha;
      var res = await call(contentsUrl(c), { method: 'PUT', headers: headers(c, true), body: JSON.stringify(body) });
      if (res.ok) { var j = await res.json(); return { ok: true, sha: j && j.content && j.content.sha }; }
      return { ok: false, status: res.status };
    }

    async function syncOnce() {
      var c = cfg();
      if (!c.enabled || !c.token) return { skipped: true };
      if (opts.isOnline && !opts.isOnline()) {
        opts.setState({ status: 'offline', message: friendlyError({ kind: 'offline' }) });
        return { offline: true };
      }
      opts.setState({ status: 'syncing', message: 'Syncing…' });
      try {
        for (var attempt = 0; attempt < 4; attempt++) {
          var remote = await getRemote(c);
          var local = opts.getModel();
          var merged = mergeModels(local, remote.notes);
          if (!sameModel(merged, local)) opts.setModel(merged);
          var needPush = !remote.exists || !sameModel(merged, remote.notes);
          if (!needPush) {
            opts.setState({ status: 'ok', message: 'Up to date.', sha: remote.sha, lastSynced: opts.nowIso(), dirty: false });
            return { ok: true, pushed: false };
          }
          var put = await putRemote(c, merged, remote.exists ? remote.sha : null);
          if (put.ok) {
            var changedMeanwhile = !sameModel(opts.getModel(), merged);
            opts.setState({ status: 'ok', message: 'Up to date.', sha: put.sha, lastSynced: opts.nowIso(), dirty: changedMeanwhile });
            if (changedMeanwhile) again = true;
            return { ok: true, pushed: true };
          }
          if (put.status === 409 || put.status === 422) continue; // sha out of date: re-pull, merge, retry
          throw SyncError('http', 'HTTP ' + put.status, put.status);
        }
        throw SyncError('conflict', 'too many conflicts', 409);
      } catch (e) {
        if (e && e.kind === 'offline') opts.setState({ status: 'offline', message: friendlyError(e), dirty: true });
        else opts.setState({ status: 'error', message: friendlyError(e), dirty: true });
        return { error: e };
      }
    }

    function sync() {
      if (running) { again = true; return running; }
      running = (async function () {
        var r;
        do { again = false; r = await syncOnce(); } while (again && !(r && (r.error || r.skipped || r.offline)));
        return r;
      })().finally(function () { running = null; });
      return running;
    }

    // Used by the "Test connection" button. c = { token, repo, path }
    async function test(c) {
      var res = await call(API + '/repos/' + c.repo, { method: 'GET', headers: headers(c) });
      if (!res.ok) throw SyncError('http', 'HTTP ' + res.status, res.status);
      var remote = await getRemote(c);
      return remote.exists ? { exists: true, count: Object.keys(liveNotes(remote.notes)).length } : { exists: false, count: 0 };
    }

    return { sync: sync, test: test, getRemote: getRemote, putRemote: putRemote, contentsUrl: contentsUrl };
  }

  /* ---------- copy a piece of a note to another calendar ---------- */
  // The exact text picked in the textarea (start/end may come either way round), trimmed. '' when nothing real is picked.
  function selectionText(value, start, end) {
    var v = String(value == null ? '' : value);
    var a = Math.max(0, Math.min(Number(start) || 0, Number(end) || 0));
    var b = Math.min(v.length, Math.max(Number(start) || 0, Number(end) || 0));
    if (b <= a) return '';
    return tidySnippet(v.slice(a, b));
  }
  function tidySnippet(t) {
    return String(t == null ? '' : t).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('\n');
  }
  var normLine = function (l) { return l.replace(/\s+/g, ' ').trim().toLowerCase(); };
  // Adds snippet to the end of prev on a NEW line (never overwrites). If prev already has those exact line(s) in a row, nothing is added.
  function appendSnippet(prev, snippet) {
    var p = String(prev == null ? '' : prev).replace(/\r\n?/g, '\n').trim();
    var s = tidySnippet(snippet);
    if (!s) return { text: p, added: false, duplicate: false, empty: true };
    if (!p) return { text: s, added: true, duplicate: false, empty: false };
    var pl = p.split('\n').map(normLine), sl = s.split('\n').map(normLine);
    for (var i = 0; i + sl.length <= pl.length; i++) {
      var same = true;
      for (var j = 0; j < sl.length; j++) if (pl[i + j] !== sl[j]) { same = false; break; }
      if (same) return { text: p, added: false, duplicate: true, empty: false };
    }
    return { text: p + '\n' + s, added: true, duplicate: false, empty: false };
  }

  // DISPLAY ONLY (the All view). byCal = { calendarId: noteText }; order = calendar ids in the order they should win ties.
  // Every line of every note, trimmed; the same line (case-insensitive, spaces collapsed) in more than one calendar
  // appears ONCE with all its owners. Never changes any stored note.
  function mergeDayLines(byCal, order) {
    var out = [], idx = Object.create(null);
    (order || []).forEach(function (id) {
      var t = byCal && byCal[id];
      if (!t) return;
      String(t).replace(/\r\n?/g, '\n').split('\n').forEach(function (raw) {
        var line = raw.trim();
        if (!line) return;
        var k = normLine(line);
        if (idx[k] === undefined) { idx[k] = out.length; out.push({ text: line, owners: [id] }); }
        else if (out[idx[k]].owners.indexOf(id) < 0) out[idx[k]].owners.push(id);
      });
    });
    return out;
  }

  return {
    APP_NAME: APP_NAME, DATE_KEY: DATE_KEY,
    toKey: toKey, parseKey: parseKey, addDays: addDays, weekdayIndex: weekdayIndex, dayNum: dayNum,
    parseDatePhrase: parseDatePhrase,
    selectionText: selectionText, appendSnippet: appendSnippet, mergeDayLines: mergeDayLines, normLine: normLine,
    mergeModels: mergeModels, sameModel: sameModel, liveNotes: liveNotes, migrateV1: migrateV1,
    buildDoc: buildDoc, parseDoc: parseDoc, normalizeEntry: normalizeEntry,
    b64encode: b64encode, b64decode: b64decode,
    validRepo: validRepo, validPath: validPath, friendlyError: friendlyError, createSyncClient: createSyncClient
  };
});
