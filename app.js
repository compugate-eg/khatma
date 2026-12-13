(function () {
  "use strict";

  var LS_KEY = "khatma.v1";
  var JUZ_START = [1,22,42,62,82,102,121,142,162,182,201,222,242,262,282,302,322,342,362,382,402,422,442,462,482,502,522,542,562,582];
  var MODE_DEFAULT = { perDay: 20, inDays: 30, juz: 1 };
  var state = null;
  var setupMode = "perDay";
  var editing = null;

  function el(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function localISO(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function parseISO(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function daysBetween(aISO, bISO) {
    var a = parseISO(aISO), b = parseISO(bISO);
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  }
  function isISODate(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s); }

  var nf = new Intl.NumberFormat("ar-EG");
  function fmt(n) { return nf.format(n); }
  function pct(p) { return fmt(p) + "٪"; }

  function safeDate(fn, d, fallback) { try { return fn.format(d); } catch (e) { return fallback; } }
  var dfShort = new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", year: "numeric" });
  var dfLong = new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  var dfDayMonth = new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long" });
  var dfHijri = null;
  try { dfHijri = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" }); } catch (e) { dfHijri = null; }

  function hijri(d) { if (!dfHijri) return ""; return safeDate(dfHijri, d, ""); }

  function pagesWord(n) {
    n = Math.abs(n);
    if (n === 1) return "صفحة واحدة";
    if (n === 2) return "صفحتين";
    if (n <= 10) return fmt(n) + " صفحات";
    return fmt(n) + " صفحة";
  }
  function daysWord(n) {
    n = Math.abs(n);
    if (n === 1) return "يوم واحد";
    if (n === 2) return "يومين";
    if (n <= 10) return fmt(n) + " أيام";
    return fmt(n) + " يومًا";
  }

  /* ---------- model ---------- */

  function normalize(s) {
    var out = {
      v: 1,
      mode: (s && (s.mode === "perDay" || s.mode === "inDays" || s.mode === "juz")) ? s.mode : "perDay",
      amount: 20,
      totalPages: 604,
      totalJuz: 30,
      startDate: localISO(new Date()),
      logs: {}
    };
    var a = Math.round(Number(s && s.amount));
    out.amount = (isFinite(a) && a >= 1 && a <= 2000) ? a : MODE_DEFAULT[out.mode];
    var tp = Math.round(Number(s && s.totalPages));
    out.totalPages = (isFinite(tp) && tp >= 1 && tp <= 2000) ? tp : 604;
    var tj = Math.round(Number(s && s.totalJuz));
    out.totalJuz = (isFinite(tj) && tj >= 1 && tj <= 60) ? tj : 30;
    if (s && isISODate(s.startDate)) out.startDate = s.startDate;
    var rp = s && s.reader ? Math.round(Number(s.reader.page)) : NaN;
    if (isFinite(rp) && rp >= 1) out.reader = { page: Math.min(604, rp) };
    if (s && s.logs && typeof s.logs === "object") {
      Object.keys(s.logs).forEach(function (k) {
        if (!isISODate(k)) return;
        var v = Math.round(Number(s.logs[k]));
        if (isFinite(v) && v > 0) out.logs[k] = v;
      });
    }
    return out;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      return normalize(JSON.parse(raw));
    } catch (e) { return null; }
  }
  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function planDays(s) {
    if (s.mode === "inDays") return Math.max(1, s.amount);
    if (s.mode === "perDay") return Math.max(1, Math.ceil(s.totalPages / s.amount));
    return Math.max(1, Math.ceil(s.totalJuz / s.amount));
  }
  function plannedCum(s, n) {
    if (n <= 0) return 0;
    var T = s.totalPages, v;
    if (s.mode === "perDay") v = n * s.amount;
    else if (s.mode === "inDays") v = Math.ceil(n * T / Math.max(1, s.amount));
    else v = Math.round(n * s.amount * T / Math.max(1, s.totalJuz));
    return Math.min(T, Math.max(0, v));
  }
  function dailyTargetAt(s, dayIndex) {
    var d = planDays(s);
    if (dayIndex > d) return Math.max(1, Math.ceil(s.totalPages / d));
    var t = plannedCum(s, dayIndex) - plannedCum(s, dayIndex - 1);
    return Math.max(1, t);
  }
  function totalRead(s) {
    var t = 0;
    Object.keys(s.logs).forEach(function (k) {
      var v = Number(s.logs[k]);
      if (isFinite(v) && v > 0) t += v;
    });
    return t;
  }
  function juzOfPage(s, page) {
    var p = Math.max(1, Math.min(s.totalPages, Math.round(page)));
    if (s.totalPages === 604 && s.totalJuz === 30) {
      var j = 1;
      for (var i = 0; i < JUZ_START.length; i++) if (p >= JUZ_START[i]) j = i + 1;
      return j;
    }
    return Math.max(1, Math.min(s.totalJuz, Math.ceil(p * s.totalJuz / s.totalPages)));
  }

  function compute(s, todayISO) {
    var T = s.totalPages;
    var read = totalRead(s);
    var remaining = Math.max(0, T - read);
    var pctDone = T > 0 ? Math.min(100, Math.round(read / T * 100)) : 0;
    var nextPage = Math.min(T, read + 1);
    var d = planDays(s);
    var dayIdxRaw = daysBetween(s.startDate, todayISO) + 1;
    var dayIdx = Math.max(1, dayIdxRaw);
    var target = dailyTargetAt(s, dayIdx);
    var cumToday = plannedCum(s, Math.min(dayIdx, d));
    var done = remaining === 0;
    var from = done ? T : nextPage;
    var eff = (!done && nextPage <= cumToday) ? Math.min(target, cumToday - nextPage + 1) : target;
    var to = done ? T : Math.min(T, nextPage + eff - 1);
    var portionPages = done ? 0 : (to - from + 1);
    var expected = plannedCum(s, Math.min(dayIdx, d));
    var delta = read - expected;
    var elapsed = Math.max(1, dayIdxRaw);
    var avg = read / elapsed;
    var finish = null, daysLeft = null;
    if (!done && avg > 0) {
      daysLeft = Math.ceil(remaining / avg);
      finish = addDays(parseISO(todayISO), daysLeft);
    }
    var avgPlanned = T / d;
    var deltaDays = 0;
    if (delta !== 0 && avgPlanned > 0) {
      deltaDays = Math.max(1, Math.round(Math.abs(delta) / avgPlanned)) * (delta > 0 ? 1 : -1);
    }
    return {
      total: T, read: read, remaining: remaining, pctDone: pctDone, nextPage: nextPage,
      dayIdx: dayIdx, dayIdxRaw: dayIdxRaw, started: dayIdxRaw >= 1, planDays: d,
      target: target, from: from, to: to, portionPages: portionPages, done: done,
      expected: expected, delta: delta, deltaDays: deltaDays, avg: avg,
      daysLeft: daysLeft, finish: finish, juz: juzOfPage(s, done ? T : nextPage)
    };
  }

  /* ---------- render ---------- */

  function render() {
    if (!state) {
      el("setup").hidden = false;
      el("app").hidden = true;
      fillSetup();
      return;
    }
    el("setup").hidden = true;
    el("app").hidden = false;

    var today = localISO(new Date());
    var c = compute(state, today);

    el("readNum").textContent = fmt(c.read);
    el("totalNum").textContent = fmt(c.total);
    el("barFill").style.width = c.pctDone + "%";
    el("pctText").textContent = pct(c.pctDone) + " مكتمل";
    el("remainText").textContent = c.done ? "تمّت الختمة" : "المتبقي " + pagesWord(c.remaining);
    el("juzPill").textContent = "الجزء " + fmt(c.juz) + " من " + fmt(state.totalJuz);

    el("todayPages").textContent = fmt(c.done ? 0 : c.portionPages);
    el("todayRange").textContent = c.done
      ? "لا يوجد ورد متبقٍّ"
      : "من صفحة " + fmt(c.from) + " إلى صفحة " + fmt(c.to);

    var action = el("todayAction");
    var logged = state.logs[today] ? Number(state.logs[today]) : 0;
    if (c.done) {
      action.innerHTML = '<div class="done-strip"><span class="check">✓</span><span class="grow">تمّت الختمة بحمد الله</span></div>';
    } else if (logged > 0) {
      action.innerHTML = '<div class="done-strip"><span class="check">✓</span><span class="grow">سجّلت ' + pagesWord(logged) + ' اليوم</span><button class="link" type="button" id="btnEditToday">تعديل</button></div>';
      var et = el("btnEditToday");
      if (et) et.addEventListener("click", function () { openLogForm(today); });
    } else {
      action.innerHTML = '<button class="btn primary" type="button" id="btnDone">أتممت ورد اليوم (' + fmt(c.portionPages) + ' صفحة)</button>';
      var bd = el("btnDone");
      if (bd) bd.addEventListener("click", function () {
        state.logs[today] = (state.logs[today] || 0) + c.portionPages;
        saveState();
        render();
        toast("تم تسجيل ورد اليوم");
      });
    }

    var cu = el("catchUp");
    if (!c.done && c.delta < 0 && c.expected < c.total) {
      cu.hidden = false;
      cu.textContent = "لتكون على الخطة اليوم، تحتاج أن تصل إلى صفحة " + fmt(c.expected) + ".";
    } else {
      cu.hidden = true;
    }

    el("stRemain").textContent = c.done ? "لا شيء" : pagesWord(c.remaining);

    if (c.done) {
      el("stFinish").innerHTML = 'اكتملت <small>' + safeDate(dfLong, parseISO(today), today) + "</small>";
    } else if (c.finish) {
      var h = hijri(c.finish);
      el("stFinish").innerHTML = safeDate(dfShort, c.finish, "—") +
        (h ? " <small>" + h + " · بعد " + daysWord(c.daysLeft) + "</small>" : " <small>بعد " + daysWord(c.daysLeft) + "</small>");
    } else {
      el("stFinish").innerHTML = 'لم يبدأ الحساب <small>سجّل أول يوم لمعرفة الموعد المتوقع</small>';
    }

    var dv = el("stDelta");
    if (c.done) {
      dv.innerHTML = "أتممت الختمة";
    } else if (c.delta > 0) {
      dv.innerHTML = "متقدّم بـ " + pagesWord(c.delta) + " <small>نحو " + daysWord(c.deltaDays) + " قبل الخطة</small>";
    } else if (c.delta < 0) {
      dv.innerHTML = "متأخر بـ " + pagesWord(-c.delta) + " <small>نحو " + daysWord(c.deltaDays) + " بعد الخطة</small>";
    } else {
      dv.innerHTML = "على الخطة تمامًا <small>لم تتأخر ولم تتقدم</small>";
    }

    el("planText").innerHTML = planSentence();
    renderMushafCard();

    renderLog(today);
  }

  function planSentence() {
    var s = state, d = planDays(s), parts = [];
    if (s.mode === "perDay") parts.push(pagesWord(s.amount) + " كل يوم");
    else if (s.mode === "inDays") parts.push("أن تختم في " + daysWord(s.amount));
    else parts.push(s.amount === 1 ? "جزء كل يوم" : fmt(s.amount) + " أجزاء كل يوم");
    parts.push("على مدى " + daysWord(d));
    var start = parseISO(s.startDate);
    var end = addDays(start, d - 1);
    var line1 = parts.join("، ") + ".";
    var line2 = '<span class="muted">من ' + safeDate(dfShort, start, s.startDate) + " إلى " + safeDate(dfShort, end, "") +
      " · " + fmt(s.totalPages) + " صفحة، " + fmt(s.totalJuz) + " جزءًا</span>";
    return line1 + "<br>" + line2;
  }

  function renderLog(today) {
    var list = el("logList");
    var dates = Object.keys(state.logs).sort().reverse();
    if (!dates.length) {
      list.innerHTML = '<li class="empty">لم تسجّل شيئًا بعد. سجّل وردك اليوم لتظهر هنا.</li>';
      return;
    }
    var html = "";
    dates.forEach(function (k) {
      var d = parseISO(k);
      html += '<li class="logrow' + (k === today ? " today" : "") + '" data-date="' + k + '">' +
        '<span class="d">' + safeDate(dfShort, d, k) + '<span class="wd">' + safeDate(new Intl.DateTimeFormat("ar-EG", { weekday: "long" }), d, "") + "</span></span>" +
        '<span class="p">' + pagesWord(Number(state.logs[k])) + "</span></li>";
    });
    list.innerHTML = html;
    Array.prototype.forEach.call(list.querySelectorAll(".logrow"), function (row) {
      row.addEventListener("click", function () { openLogForm(row.getAttribute("data-date")); });
    });
  }

  /* ---------- setup ---------- */

  function fillSetup() {
    var s = state;
    var today = localISO(new Date());
    if (s) {
      setupMode = s.mode;
      el("amount").value = s.amount;
      el("totalPages").value = s.totalPages;
      el("totalJuz").value = s.totalJuz;
      el("startDate").value = s.startDate;
      el("setupSubmit").textContent = "حفظ الخطة";
      el("setupCancelWrap").hidden = false;
    } else {
      setupMode = "perDay";
      el("amount").value = MODE_DEFAULT[setupMode];
      el("totalPages").value = 604;
      el("totalJuz").value = 30;
      el("startDate").value = today;
      el("setupSubmit").textContent = "ابدأ الختمة";
      el("setupCancelWrap").hidden = true;
    }
    syncModeUI();
    updatePreview();
  }

  function syncModeUI() {
    Array.prototype.forEach.call(el("modeGroup").querySelectorAll(".seg-btn"), function (b) {
      b.classList.toggle("is-on", b.getAttribute("data-mode") === setupMode);
    });
    el("amountLabel").textContent =
      setupMode === "perDay" ? "عدد الصفحات في اليوم" :
      setupMode === "inDays" ? "عدد الأيام التي تريد أن تختم فيها" :
      "عدد الأجزاء في اليوم";
  }

  function readSetup() {
    var totalPages = Math.round(Number(el("totalPages").value));
    var totalJuz = Math.round(Number(el("totalJuz").value));
    var amount = Math.round(Number(el("amount").value));
    var startDate = el("startDate").value;
    if (!isFinite(totalPages) || totalPages < 1 || totalPages > 2000) return { err: "عدد صفحات المصحف غير صحيح." };
    if (!isFinite(totalJuz) || totalJuz < 1 || totalJuz > 60) return { err: "عدد الأجزاء غير صحيح." };
    if (!isFinite(amount) || amount < 1 || amount > 2000) return { err: "أدخل عددًا صحيحًا أكبر من صفر." };
    if (setupMode === "perDay" && amount > totalPages) return { err: "عدد الصفحات في اليوم أكبر من عدد صفحات المصحف." };
    if (setupMode === "juz" && amount > totalJuz) return { err: "عدد الأجزاء في اليوم أكبر من عدد أجزاء المصحف." };
    if (!isISODate(startDate)) return { err: "اختر تاريخ البدء." };
    return { mode: setupMode, amount: amount, totalPages: totalPages, totalJuz: totalJuz, startDate: startDate };
  }

  function updatePreview() {
    var p = readSetup();
    var out = el("setupPreview");
    if (p.err) { out.textContent = ""; return; }
    var tmp = normalize({ mode: p.mode, amount: p.amount, totalPages: p.totalPages, totalJuz: p.totalJuz, startDate: p.startDate, logs: {} });
    var d = planDays(tmp);
    var perDay = tmp.totalPages / d;
    var end = addDays(parseISO(tmp.startDate), d - 1);
    var txt = "ستختم في " + daysWord(d) + "، بمعدل نحو " + pagesWord(Math.round(perDay)) + " في اليوم.";
    if (tmp.mode === "juz") txt += " أي نحو " + fmt(Math.round(perDay * 10) / 10) + " صفحة يوميًا.";
    txt += " الموعد المتوقع: " + safeDate(dfShort, end, "");
    out.textContent = txt;
  }

  /* ---------- log form ---------- */

  function openLogForm(dateISO) {
    var today = localISO(new Date());
    editing = dateISO || today;
    el("logForm").hidden = false;
    el("logDate").value = editing;
    el("logDate").max = today;
    el("logDate").min = state.startDate < today ? state.startDate : today;
    var existing = state.logs[editing] ? Number(state.logs[editing]) : "";
    el("logPages").value = existing;
    el("logDeleteWrap").hidden = !state.logs[editing];
    el("logHint").textContent = state.logs[editing]
      ? "لديك " + pagesWord(Number(state.logs[editing])) + " مسجلة في هذا اليوم. الحفظ يستبدلها."
      : "اكتب عدد الصفحات التي قرأتها فعلًا في هذا اليوم.";
    el("logForm").scrollIntoView({ block: "nearest", behavior: "smooth" });
    try { el("logPages").focus(); } catch (e) {}
  }
  function closeLogForm() {
    el("logForm").hidden = true;
    editing = null;
  }

  /* ---------- toast ---------- */

  var toastTimer = null;
  function toast(msg) {
    var t = el("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }

  /* ---------- events ---------- */

  Array.prototype.forEach.call(el("modeGroup").querySelectorAll(".seg-btn"), function (b) {
    b.addEventListener("click", function () {
      setupMode = b.getAttribute("data-mode");
      el("amount").value = MODE_DEFAULT[setupMode];
      syncModeUI();
      updatePreview();
    });
  });
  ["amount", "totalPages", "totalJuz", "startDate"].forEach(function (id) {
    el(id).addEventListener("input", updatePreview);
    el(id).addEventListener("change", updatePreview);
  });

  el("setupForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var p = readSetup();
    var err = el("setupErr");
    if (p.err) { err.textContent = p.err; err.hidden = false; return; }
    err.hidden = true;
    var logs = state ? state.logs : {};
    state = normalize({ mode: p.mode, amount: p.amount, totalPages: p.totalPages, totalJuz: p.totalJuz, startDate: p.startDate, logs: logs });
    saveState();
    closeLogForm();
    render();
    toast("تم حفظ الخطة");
    window.scrollTo(0, 0);
  });

  el("setupCancel").addEventListener("click", function () {
    render();
  });

  el("editPlan").addEventListener("click", function () {
    el("setup").hidden = false;
    el("app").hidden = true;
    fillSetup();
    window.scrollTo(0, 0);
  });

  el("toggleLogForm").addEventListener("click", function () {
    if (el("logForm").hidden) openLogForm(localISO(new Date()));
    else closeLogForm();
  });
  el("logCancel").addEventListener("click", closeLogForm);

  el("logDate").addEventListener("change", function () {
    var d = el("logDate").value;
    if (!isISODate(d)) return;
    editing = d;
    el("logPages").value = state.logs[d] ? Number(state.logs[d]) : "";
    el("logDeleteWrap").hidden = !state.logs[d];
    el("logHint").textContent = state.logs[d]
      ? "لديك " + pagesWord(Number(state.logs[d])) + " مسجلة في هذا اليوم. الحفظ يستبدلها."
      : "اكتب عدد الصفحات التي قرأتها فعلًا في هذا اليوم.";
  });

  el("logForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var d = el("logDate").value;
    var v = Math.round(Number(el("logPages").value));
    if (!isISODate(d)) { el("logHint").textContent = "اختر تاريخًا صحيحًا."; return; }
    if (!isFinite(v) || v < 0) { el("logHint").textContent = "أدخل عددًا صحيحًا من الصفحات."; return; }
    if (v === 0) delete state.logs[d];
    else state.logs[d] = v;
    saveState();
    closeLogForm();
    render();
    toast(v === 0 ? "تم حذف اليوم" : "تم الحفظ");
  });

  el("logDelete").addEventListener("click", function () {
    if (!editing) return;
    delete state.logs[editing];
    saveState();
    closeLogForm();
    render();
    toast("تم حذف اليوم");
  });

  el("btnExport").addEventListener("click", function () {
    var data = JSON.stringify(state, null, 2);
    var blob = new Blob([data], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "khatma-" + localISO(new Date()) + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast("تم تصدير النسخة");
  });

  el("btnImport").addEventListener("click", function () { el("importFile").click(); });

  el("importFile").addEventListener("change", function () {
    var f = el("importFile").files && el("importFile").files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var obj = JSON.parse(String(reader.result));
        if (!obj || typeof obj !== "object" || !obj.logs || typeof obj.logs !== "object") throw new Error("bad");
        var next = normalize(obj);
        if (!window.confirm("سيتم استبدال البيانات الحالية بالنسخة المستوردة. هل تريد المتابعة؟")) return;
        state = next;
        saveState();
        render();
        toast("تم استيراد النسخة");
      } catch (e) {
        toast("الملف غير صالح");
      }
    };
    reader.readAsText(f);
    el("importFile").value = "";
  });

  el("btnReset").addEventListener("click", function () {
    if (!window.confirm("سيتم حذف الخطة والسجل من هذا الجهاز. هل تريد البدء من جديد؟")) return;
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    state = null;
    closeLogForm();
    render();
    window.scrollTo(0, 0);
  });


  /* ---------- offline ---------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  /* ---------- mushaf reader ---------- */
  var MUSHAF_PAGES = 604;
  var API_BASE = "https://api.alquran.cloud/v1/page/";
  var EDITION = "quran-uthmani";
  var PKEY = "khatma.p.";
  var readerPage = 0;
  var rdrHistory = false;

  function esc(x) {
    return String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function cacheGet(n) {
    try { var raw = localStorage.getItem(PKEY + n); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function cacheSet(n, d) {
    try { localStorage.setItem(PKEY + n, JSON.stringify(d)); } catch (e) {}
  }
  function fetchPage(n) {
    return fetch(API_BASE + n + "/" + EDITION, { mode: "cors" }).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || !j.data || !j.data.ayahs || !j.data.ayahs.length) throw new Error("bad payload");
      var d = j.data;
      var out = {
        number: d.number, juz: d.ayahs[0] ? d.ayahs[0].juz : null,
        ayahs: d.ayahs.map(function (a) {
          return { t: a.text, n: a.numberInSurah, s: a.surah.number, sn: a.surah.name };
        })
      };
      cacheSet(n, out);
      return out;
    });
  }

  function mushafJuz(p) {
    return juzOfPage({ totalPages: MUSHAF_PAGES, totalJuz: 30 }, p);
  }
  function paintPage(n, d) {
    var first = d.ayahs[0];
    el("rdrSurah").textContent = first.sn || "";
    el("rdrJuz").textContent = "الجزء " + fmt(mushafJuz(n));
    var html = '<div class="mushaf">';
    d.ayahs.forEach(function (a) {
      var t = a.t || "";
      if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
      if (a.n === 1 && a !== first) html += '<div class="surah-band">' + esc(a.sn) + "</div>";
      html += '<span class="ayah">' + esc(t) + ' <span class="an">﴿' + fmt(a.n) + "﴾</span></span> ";
    });
    html += "</div>";
    html += '<div class="rdr-pageno">' + fmt(n) + "</div>";
    html += '<div class="rdr-src">النص: مشروع تنزيل Tanzil.net عبر api.alquran.cloud · الرسم العثماني</div>';
    el("rdrBody").innerHTML = html;
    el("rdrPrev").disabled = n <= 1;
    el("rdrNext").disabled = n >= MUSHAF_PAGES;
  }

  function drawPage(n) {
    readerPage = n;
    el("rdrMeta").textContent = "صفحة " + fmt(n);
    var c = compute(state, localISO(new Date()));
    el("rdrPortion").textContent = (c.done ? "" : "ورد اليوم: من صفحة " + fmt(c.from) + " إلى صفحة " + fmt(c.to)) +
      (state.totalPages === MUSHAF_PAGES ? "" : " · تُحتسب الصفحات بنسبة صفحات نسختك");
    window.scrollTo(0, 0);
    var cached = cacheGet(n);
    if (cached) { paintPage(n, cached); return; }
    el("rdrSurah").textContent = "";
    el("rdrJuz").textContent = "";
    el("rdrBody").innerHTML = '<p class="rdr-state">جارٍ فتح الصفحة…</p>';
    fetchPage(n).then(function (d) {
      if (readerPage === n) paintPage(n, d);
    }).catch(function () {
      if (readerPage !== n) return;
      el("rdrBody").innerHTML = '<p class="rdr-state">تعذّر فتح الصفحة. تحتاج اتصالًا بالإنترنت في أول مرة تُفتح فيها الصفحة، ثم تُحفظ وتُقرأ دون إنترنت.</p>';
      var b = document.createElement("button");
      b.className = "btn ghost";
      b.type = "button";
      b.textContent = "إعادة المحاولة";
      b.addEventListener("click", function () { drawPage(n); });
      el("rdrBody").appendChild(b);
    });
  }

  function openReader(page) {
    if (!state) return;
    var c = compute(state, localISO(new Date()));
    var n = Math.round(Number(page));
    if (!isFinite(n) || n < 1) n = state.reader && state.reader.page ? state.reader.page : c.from;
    n = Math.max(1, Math.min(MUSHAF_PAGES, n));
    el("app").hidden = true;
    el("setup").hidden = true;
    el("reader").hidden = false;
    if (!rdrHistory) { try { history.pushState({ khatmaReader: 1 }, ""); rdrHistory = true; } catch (e) {} }
    drawPage(n);
  }
  function closeReader(fromPop) {
    el("reader").hidden = true;
    el("app").hidden = false;
    render();
    window.scrollTo(0, 0);
    if (!fromPop && rdrHistory) { rdrHistory = false; try { history.back(); } catch (e) {} }
  }
  function saveStop() {
    if (!readerPage || !state) return;
    var p = Math.max(1, Math.min(MUSHAF_PAGES, readerPage));
    var today = localISO(new Date());
    var cur = state.logs[today] || 0;
    var others = totalRead(state) - cur;
    if (!state.reader) state.reader = {};
    state.reader.page = p;
    var mapped = state.totalPages === MUSHAF_PAGES ? p : Math.round(p * state.totalPages / MUSHAF_PAGES);
    var need = mapped - others;
    if (need > cur) {
      state.logs[today] = need;
      saveState();
      toast("حُفظ الموضع: صفحة " + fmt(p) + " · أُضيف " + pagesWord(need - cur) + " إلى ورد اليوم");
    } else {
      saveState();
      toast("حُفظ الموضع: صفحة " + fmt(p));
    }
  }
  function renderMushafCard() {
    var has = !!(state.reader && state.reader.page);
    var p = has ? state.reader.page : 0;
    el("posPill").textContent = has ? "صفحة " + fmt(p) : "لم تبدأ";
    el("posText").innerHTML = has
      ? "آخر موضع وقفت عليه: صفحة " + fmt(p) + " · الجزء " + fmt(juzOfPage(state, p))
      : "افتح المصحف واقرأ من حيث شئت، واضغط «وقفت هنا» ليُحفظ موضعك بدقة.";
    el("btnOpenReader").textContent = has ? "متابعة القراءة" : "افتح المصحف";
  }

  el("btnOpenReader").addEventListener("click", function () {
    var c = compute(state, localISO(new Date()));
    openReader(state.reader && state.reader.page ? state.reader.page : c.from);
  });
  el("rdrBack").addEventListener("click", function () { closeReader(false); });
  el("rdrPrev").addEventListener("click", function () { if (readerPage > 1) drawPage(readerPage - 1); });
  el("rdrNext").addEventListener("click", function () { if (readerPage < MUSHAF_PAGES) drawPage(readerPage + 1); });
  el("rdrStop").addEventListener("click", saveStop);
  el("btnJump").addEventListener("click", function () {
    var f = el("jumpForm");
    f.hidden = !f.hidden;
    if (!f.hidden) {
      el("jumpPage").value = state.reader && state.reader.page ? state.reader.page : "";
      el("jumpPage").max = String(MUSHAF_PAGES);
      try { el("jumpPage").focus(); } catch (e) {}
    }
  });
  el("jumpForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = Math.round(Number(el("jumpPage").value));
    if (!isFinite(v) || v < 1 || v > MUSHAF_PAGES) { toast("أدخل رقم صفحة بين ١ و " + fmt(MUSHAF_PAGES)); return; }
    el("jumpForm").hidden = true;
    openReader(v);
  });
  window.addEventListener("popstate", function () {
    if (!el("reader").hidden) { rdrHistory = false; closeReader(true); }
  });

  /* ---------- boot ---------- */
  state = loadState();
  render();
})();
