/* ==========================================================================
   开发日志页面交互
   - 线上/普通浏览：打勾只是本地预览（存 localStorage），不影响 devlog.yml
   - 本机 `hexo s` 预览且「开发日志编辑器」开着：勾选会真的写回 devlog.yml
   ========================================================================== */
(function () {
  "use strict";

  var API = "http://127.0.0.1:8790";
  var STORE_KEY = "devlog-preview-checks";
  var page = null;
  var live = false;

  function readStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function writeStore(arr) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(arr));
    } catch (e) {
      /* 忽略：隐私模式下写不进去不影响页面 */
    }
  }

  function isLocalView() {
    var h = location.hostname;
    return h === "127.0.0.1" || h === "localhost" || h === "::1" || location.protocol === "file:";
  }

  function toast(msg) {
    var box = document.getElementById("devlog-toast");
    if (!box) {
      box = document.createElement("div");
      box.id = "devlog-toast";
      box.style.cssText =
        "position:fixed;left:50%;bottom:38px;transform:translate(-50%,12px);z-index:9999;" +
        "max-width:min(88vw,460px);padding:10px 16px;border-radius:10px;font-size:13px;line-height:1.6;" +
        "background:rgba(28,30,44,.94);color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.28);" +
        "opacity:0;transition:opacity .22s ease,transform .22s ease;pointer-events:none;text-align:center;";
      document.body.appendChild(box);
    }
    box.textContent = msg;
    requestAnimationFrame(function () {
      box.style.opacity = "1";
      box.style.transform = "translate(-50%,0)";
    });
    clearTimeout(box._t);
    box._t = setTimeout(function () {
      box.style.opacity = "0";
      box.style.transform = "translate(-50%,12px)";
    }, 2600);
  }

  function tryLive() {
    if (!isLocalView()) return Promise.resolve(false);
    if (typeof fetch !== "function") return Promise.resolve(false);
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (ctrl) ctrl.abort();
    }, 700);
    return fetch(API + "/api/ping", { signal: ctrl ? ctrl.signal : undefined, mode: "cors" })
      .then(function (r) {
        clearTimeout(timer);
        return r.ok;
      })
      .catch(function () {
        clearTimeout(timer);
        return false;
      });
  }

  function syncDone(name, done) {
    return fetch(API + "/api/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name, done: done }),
    })
      .then(function (r) {
        return r.json().then(function (data) {
          return { ok: r.ok, data: data };
        });
      })
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.ok) {
          throw new Error((res.data && res.data.message) || "写入失败");
        }
        return res.data;
      });
  }

  function applyDone(card, done) {
    card.classList.toggle("dv-item-done", done);
    var state = card.querySelector(".dv-item-state");
    if (state) state.textContent = done ? "已完成" : "进行中";
    var fill = card.querySelector(".dv-prog-fill");
    var num = card.querySelector(".dv-prog-num");
    if (fill && done) fill.style.width = "100%";
    if (num && done) num.textContent = "100%";
  }

  function refreshStats() {
    var root = document.getElementById("devlog-page");
    if (!root) return;
    var all = root.querySelectorAll(".dv-check-input");
    var done = 0;
    for (var i = 0; i < all.length; i++) if (all[i].checked) done++;
    var pct = all.length ? Math.round((done / all.length) * 100) : 0;

    var fill = root.querySelector(".dv-bar-fill");
    if (fill) fill.style.width = pct + "%";
    var txt = root.querySelector(".dv-bar-text");
    if (txt) txt.textContent = done + " / " + all.length;

    var cover = root.querySelectorAll(".dcs-item b");
    if (cover.length >= 3) {
      cover[1].textContent = String(done);
      cover[2].textContent = pct + "%";
    }
    root.classList.toggle("dv-live", live);
  }

  function plainToggle(input) {
    var card = input.closest(".dv-item");
    var name = input.getAttribute("data-name") || "";
    var store = readStore();
    var idx = store.indexOf(name);
    if (input.checked) {
      if (idx === -1) store.push(name);
    } else if (idx > -1) {
      store.splice(idx, 1);
    }
    writeStore(store);
    if (card) applyDone(card, input.checked);
    refreshStats();
    toast("就这么记着（仅本机预览）。想真改状态，用本地「开发日志编辑器」。");
  }

  function liveToggle(input) {
    var card = input.closest(".dv-item");
    var name = input.getAttribute("data-name") || "";
    var want = input.checked;
    input.disabled = true;
    syncDone(name, want)
      .then(function () {
        input.disabled = false;
        if (card) applyDone(card, want);
        refreshStats();
        toast("已写回 devlog.yml，重新生成后全站一致。");
      })
      .catch(function (err) {
        input.disabled = false;
        input.checked = !want;
        toast("没写进去：" + (err && err.message ? err.message : "请确认编辑器在跑"));
      });
  }

  function restorePreview() {
    var store = readStore();
    if (!store.length) return;
    var inputs = document.querySelectorAll(".dv-check-input");
    for (var i = 0; i < inputs.length; i++) {
      var name = inputs[i].getAttribute("data-name");
      if (store.indexOf(name) > -1 && !inputs[i].checked) {
        inputs[i].checked = true;
        var card = inputs[i].closest(".dv-item");
        if (card) applyDone(card, true);
      }
    }
  }

  function init() {
    var root = document.getElementById("devlog-page");
    if (!root) return;
    page = root;
    root.setAttribute("data-dv-init", "1");

    root.addEventListener("change", function (e) {
      var input = e.target;
      if (!input || !input.classList || !input.classList.contains("dv-check-input")) return;
      if (live) liveToggle(input);
      else plainToggle(input);
    });

    restorePreview();
    refreshStats();

    tryLive().then(function (ok) {
      live = ok;
      refreshStats();
      if (ok) toast("本地编辑器已连上，打勾会直接写回 devlog.yml。");
    });
  }

  function boot() {
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  // 安知鱼主题开了 pjax，切页后要重新初始化
  document.addEventListener("pjax:complete", function () {
    live = false;
    init();
  });
})();
