/* ==========================================================================
   成就墙页面交互（/achievements/）—— Minecraft 像素高定版
   - 视图：像素展柜（grid）/ MC 进度图谱（tree）/ 紧凑清单（list），记忆本地偏好
   - 筛选：状态（全部 / 已点亮 / 未解锁）+ 稀有度图例点击组合筛选
   - 体验：20 格 MC 经验条充能动画 / 进场最近成就 Toast / 随机抽卡 / 可选 8-bit 像素音效
   - 图谱：Minecraft 原味悬浮 Tooltip（自动防出界）
   - 详情：黑曜石检视抽屉 + 左右翻页按钮 + 键盘 ← → / Esc
   ========================================================================== */
(function () {
  "use strict";

  var root = null;
  var drawer = null;
  var wall = null;
  var tip = null;
  var toast = null;
  var toastTimer = null;
  var toastRow = null;
  var audioCtx = null;

  var STORAGE_VIEW = "ach_view_mode_v2";
  var IMG_BASE = "/img/achievements/";

  var state = {
    filter: "all",
    rarity: "",
    view: "grid",
    sound: false,
    current: -1
  };

  var REL_LABEL = {
    "/skills/": "技能树",
    "/devlog/": "开发日志",
    "/archives/": "文章隧道",
    "/album/": "相册集",
    "/essay/": "趣闻闲语",
    "/about/": "关于我",
    "/bangumis/": "追番"
  };

  var TOAST_KICKER = {
    legend: "CHALLENGE COMPLETE!",
    epic: "GOAL REACHED!",
    rare: "ADVANCEMENT MADE!",
    common: "ADVANCEMENT MADE!"
  };

  /* ------------------------------------------------------------ DOM 工具 */

  function q(sel, scope) {
    return (scope || root || document).querySelector(sel);
  }

  function qa(sel, scope) {
    return Array.prototype.slice.call((scope || root || document).querySelectorAll(sel));
  }

  function visibleRows() {
    return qa(".ach-row").filter(function (r) {
      return !r.classList.contains("is-hidden");
    });
  }

  function getRowImgSrc(row) {
    var image = row.getAttribute("data-image") || "";
    var icon = row.getAttribute("data-icon") || "";
    if (image) return { src: image, isPhoto: true };
    if (icon) return { src: IMG_BASE + icon + ".png", isPhoto: false };
    return { src: "", isPhoto: false };
  }

  /* ------------------------------------------------------------ 8-bit Web Audio 音效 */

  function ensureAudio() {
    if (!state.sound) return null;
    try {
      if (!audioCtx) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume();
      }
      return audioCtx;
    } catch (e) {
      return null;
    }
  }

  function playTone(freq, startOffset, duration, type, volume) {
    var ctx = ensureAudio();
    if (!ctx) return;
    var now = ctx.currentTime + (startOffset || 0);
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || "triangle";
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume || 0.06, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function sfxClick() {
    playTone(540, 0, 0.045, "square", 0.028);
  }

  function sfxXp() {
    playTone(784, 0, 0.11, "triangle", 0.055);
    playTone(1174.66, 0.075, 0.18, "triangle", 0.055);
  }

  function sfxChallenge() {
    playTone(587.33, 0, 0.1, "triangle", 0.05);
    playTone(880, 0.08, 0.11, "triangle", 0.055);
    playTone(1174.66, 0.16, 0.24, "sine", 0.06);
  }

  /* ------------------------------------------------------------ 图标即时还原 */

  function hydrateLazyImages() {
    qa("img[data-lazy-src]", root).forEach(function (img) {
      var realSrc = img.getAttribute("data-lazy-src");
      if (!realSrc) return;
      var cur = img.getAttribute("src") || "";
      if (!cur || cur.indexOf("data:image/gif") === 0) {
        img.setAttribute("src", realSrc);
      }
      img.removeAttribute("data-lazy-src");
      img.classList.add("entered", "loaded");
    });
  }

  /* ------------------------------------------------------------ 经验条充能动画 */

  function animateXpBar() {
    var segs = qa(".ach-xp-seg.is-lit");
    var lvEl = q(".ach-xp-lv-num");
    var targetLv = lvEl ? parseInt(lvEl.getAttribute("data-target"), 10) || 0 : 0;

    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    segs.forEach(function (seg) {
      seg.classList.add("is-pending");
    });

    segs.forEach(function (seg, idx) {
      window.setTimeout(function () {
        if (!root) return;
        seg.classList.remove("is-pending");
      }, 120 + idx * 32);
    });

    if (lvEl && targetLv > 0) {
      var start = null;
      var dur = Math.min(820, 260 + segs.length * 28);
      function tick(ts) {
        if (!root) return;
        if (!start) start = ts;
        var p = Math.min(1, (ts - start) / dur);
        var eased = 1 - Math.pow(1 - p, 3);
        lvEl.textContent = String(Math.round(targetLv * eased));
        if (p < 1) window.requestAnimationFrame(tick);
      }
      lvEl.textContent = "0";
      window.requestAnimationFrame(tick);
    }
  }

  /* ------------------------------------------------------------ 视图切换 */

  function applyView(viewName, persist) {
    var allowed = ["grid", "tree", "list"];
    state.view = allowed.indexOf(viewName) >= 0 ? viewName : "grid";

    if (wall) wall.setAttribute("data-view", state.view);

    qa(".ach-view-btn").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-view") === state.view);
    });

    hideTip();

    if (persist) {
      try {
        window.localStorage.setItem(STORAGE_VIEW, state.view);
      } catch (e) {}
    }
  }

  /* ------------------------------------------------------------ 筛选 */

  function applyFilters() {
    qa(".ach-chip").forEach(function (c) {
      c.classList.toggle("is-active", c.getAttribute("data-filter") === state.filter);
    });

    qa(".ach-lg").forEach(function (lg) {
      lg.classList.toggle("is-active", lg.getAttribute("data-rarity-filter") === state.rarity);
    });

    var shown = 0;

    qa(".ach-row").forEach(function (r) {
      var st = r.getAttribute("data-filter-state");
      var rar = r.getAttribute("data-rarity");
      var okStatus = state.filter === "all" || st === state.filter;
      var okRarity = !state.rarity || rar === state.rarity;
      var ok = okStatus && okRarity;
      r.classList.toggle("is-hidden", !ok);
      if (ok) shown++;
    });

    qa(".ach-chapter").forEach(function (ch) {
      var any = qa(".ach-row", ch).some(function (r) {
        return !r.classList.contains("is-hidden");
      });
      ch.classList.toggle("is-empty", !any);
    });

    var empty = q(".ach-empty");
    if (empty) empty.classList.toggle("is-show", shown === 0);

    hideTip();
    state.current = -1;
  }

  /* ------------------------------------------------------------ MC 进度树悬浮 Tooltip */

  function showTip(row, evt) {
    if (!tip || state.view !== "tree") return;

    var rarity = row.getAttribute("data-rarity") || "common";
    var unlocked = row.getAttribute("data-unlocked") === "1";

    tip.className = "ach-mc-tip r-" + rarity + " is-show";
    tip.setAttribute("aria-hidden", "false");

    q(".ach-mc-tip-no", tip).textContent = "#" + (row.getAttribute("data-no") || "000");
    q(".ach-mc-tip-tier", tip).textContent =
      (row.getAttribute("data-rarity-text") || "") + " · " + (row.getAttribute("data-rarity-en") || "");
    q(".ach-mc-tip-name", tip).textContent = row.getAttribute("data-name") || "";

    var enEl = q(".ach-mc-tip-en", tip);
    var enVal = row.getAttribute("data-en") || "";
    enEl.textContent = enVal;
    enEl.style.display = enVal ? "" : "none";

    q(".ach-mc-tip-desc", tip).textContent = row.getAttribute("data-desc") || "";

    var statusEl = q(".ach-mc-tip-status", tip);
    statusEl.className = "ach-mc-tip-status " + (unlocked ? "is-on" : "is-off");
    statusEl.textContent = unlocked
      ? "✓ " + (row.getAttribute("data-date") || "已点亮")
      : "✕ 尚未解锁";

    positionTip(evt);
  }

  function positionTip(evt) {
    if (!tip || !tip.classList.contains("is-show")) return;
    var pad = 16;
    var w = tip.offsetWidth || 268;
    var h = tip.offsetHeight || 150;
    var x = evt.clientX + pad;
    var y = evt.clientY + pad;

    if (x + w > window.innerWidth - 10) {
      x = Math.max(10, evt.clientX - w - pad);
    }
    if (y + h > window.innerHeight - 10) {
      y = Math.max(10, evt.clientY - h - pad);
    }

    tip.style.transform = "translate3d(" + Math.round(x) + "px," + Math.round(y) + "px,0)";
  }

  function hideTip() {
    if (!tip) return;
    tip.classList.remove("is-show");
    tip.setAttribute("aria-hidden", "true");
    tip.style.transform = "translate3d(-9999px,-9999px,0)";
  }

  /* ------------------------------------------------------------ MC 成就 Toast 弹窗 */

  function hideToast() {
    if (!toast) return;
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.classList.remove("is-show");
    toast.setAttribute("aria-hidden", "true");
  }

  function showToast(row, kickerOverride) {
    if (!toast || !row) return;
    toastRow = row;

    var rarity = row.getAttribute("data-rarity") || "common";
    var name = row.getAttribute("data-name") || "";
    var no = row.getAttribute("data-no") || "000";
    var info = getRowImgSrc(row);

    toast.className = "ach-toast r-" + rarity;
    q(".ach-toast-kicker", toast).textContent = kickerOverride || TOAST_KICKER[rarity] || "ADVANCEMENT MADE!";
    q(".ach-toast-name", toast).textContent = name;

    var imgWrap = q(".ach-toast-img", toast);
    if (imgWrap) {
      imgWrap.innerHTML = "";
      if (info.src) {
        var img = document.createElement("img");
        img.src = info.src;
        img.alt = "";
        img.width = 30;
        img.height = 30;
        if (info.isPhoto) img.className = "is-photo";
        imgWrap.appendChild(img);
      } else {
        imgWrap.textContent = "#" + no;
      }
    }

    if (toastTimer) window.clearTimeout(toastTimer);

    window.requestAnimationFrame(function () {
      if (!toast) return;
      toast.classList.add("is-show");
      toast.setAttribute("aria-hidden", "false");
    });

    toastTimer = window.setTimeout(hideToast, 4400);
  }

  /* ------------------------------------------------------------ 详情检视抽屉 */

  function openDrawer(row) {
    if (!drawer || !row) return;
    hideTip();

    var rarity = row.getAttribute("data-rarity") || "common";
    var unlocked = row.getAttribute("data-unlocked") === "1";
    var name = row.getAttribute("data-name") || "";
    var story = row.getAttribute("data-story") || "";
    var date = row.getAttribute("data-date") || "";
    var link = row.getAttribute("data-link") || "";
    var linkText = row.getAttribute("data-link-text") || "看看当时那篇文章";
    var related = row.getAttribute("data-related") || "";
    var no = row.getAttribute("data-no") || "000";
    var info = getRowImgSrc(row);

    drawer.className = "ach-drawer r-" + rarity + (unlocked ? "" : " is-locked") + " is-open";
    drawer.setAttribute("aria-hidden", "false");

    var slot = q(".ach-drawer-slot", drawer);
    if (slot) {
      slot.className = "ach-drawer-slot r-" + rarity + (unlocked ? "" : " is-off");

      var imgBox = q(".ach-drawer-img", drawer);
      var glyph = q(".ach-drawer-glyph", drawer);

      if (info.src && imgBox) {
        glyph.style.display = "none";
        imgBox.style.display = "";
        imgBox.innerHTML = "";

        var img = document.createElement("img");
        img.alt = "";
        img.width = 64;
        img.height = 64;
        if (info.isPhoto) img.className = "is-photo";
        img.src = info.src;
        img.onerror = function () {
          imgBox.style.display = "none";
          glyph.style.display = "";
          glyph.textContent = "#" + no;
        };
        imgBox.appendChild(img);
      } else if (glyph && imgBox) {
        imgBox.style.display = "none";
        imgBox.innerHTML = "";
        glyph.style.display = "";
        glyph.textContent = "#" + no;
      }
    }

    q(".ach-drawer-no", drawer).textContent = "#" + no;

    var statusEl = q(".ach-drawer-status", drawer);
    if (statusEl) {
      statusEl.className = "ach-drawer-status " + (unlocked ? "is-on" : "is-off");
      statusEl.textContent = unlocked ? "UNLOCKED" : "LOCKED";
    }

    var rar = q(".ach-drawer-rarity", drawer);
    if (rar) {
      rar.textContent = row.getAttribute("data-rarity-text") || "";
      rar.className = "ach-drawer-rarity r-" + rarity;
    }

    var rarEn = q(".ach-drawer-rarity-en", drawer);
    if (rarEn) {
      rarEn.textContent = row.getAttribute("data-rarity-en") || "";
    }

    q(".ach-drawer-name", drawer).textContent = name;

    var enEl = q(".ach-drawer-en", drawer);
    if (enEl) enEl.textContent = row.getAttribute("data-en") || "";

    q(".ach-drawer-desc", drawer).textContent = row.getAttribute("data-desc") || "";

    var loreBox = q(".ach-drawer-lore", drawer);
    var storyEl = q(".ach-drawer-story", drawer);
    if (storyEl && loreBox) {
      var hasStory = unlocked && !!story;
      storyEl.textContent = hasStory ? story : "";
      loreBox.style.display = hasStory ? "" : "none";
    }

    q(".ach-drawer-date", drawer).textContent = date || "——";

    var chEl = q(".ach-drawer-chapter", drawer);
    if (chEl) {
      chEl.textContent = row.getAttribute("data-chapter") || "";
      chEl.style.display = row.getAttribute("data-chapter") ? "" : "none";
    }

    var mainLink = q(".ach-drawer-link-main", drawer);
    if (mainLink) {
      var textEl = q(".ach-drawer-link-text", mainLink);
      if (link && unlocked) {
        mainLink.hidden = false;
        mainLink.href = link;
        mainLink.target = link.indexOf("http") === 0 ? "_blank" : "_self";
        if (textEl) textEl.textContent = linkText;
      } else {
        mainLink.hidden = true;
      }
    }

    var relBox = q(".ach-drawer-related", drawer);
    if (relBox) {
      relBox.innerHTML = "";
      related
        .split(",")
        .map(function (s) { return s.trim(); })
        .filter(Boolean)
        .forEach(function (href) {
          var a = document.createElement("a");
          a.href = href;
          a.textContent = REL_LABEL[href] || href;
          relBox.appendChild(a);
        });
      relBox.style.display = relBox.children.length ? "" : "none";
    }

    // 底部页码计数器
    var list = visibleRows();
    var idx = list.indexOf(row);
    state.current = idx;
    var counter = q(".ach-drawer-counter", drawer);
    if (counter) {
      if (idx >= 0 && list.length) {
        counter.textContent = String(idx + 1).padStart(2, "0") + " / " + String(list.length).padStart(2, "0");
      } else {
        counter.textContent = "#" + no;
      }
    }

    document.documentElement.style.overflow = "hidden";

    if (unlocked && rarity === "legend") sfxChallenge();
    else if (unlocked) sfxXp();
    else sfxClick();
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    document.documentElement.style.overflow = "";
    sfxClick();
  }

  function step(delta) {
    var list = visibleRows();
    if (!list.length) return;

    var i = state.current;
    if (i < 0) i = 0;
    i = (i + delta + list.length) % list.length;

    state.current = i;
    openDrawer(list[i]);
  }

  /* ------------------------------------------------------------ 初始化 */

  function init() {
    root = document.getElementById("ach-page");
    if (!root) return;

    if (root.getAttribute("data-ach-init") === "1") return;
    root.setAttribute("data-ach-init", "1");

    drawer = q(".ach-drawer", root);
    wall = q(".ach-wall", root);
    tip = q(".ach-mc-tip", root);
    toast = q(".ach-toast", root);

    state.filter = "all";
    state.rarity = "";
    state.current = -1;

    hydrateLazyImages();

    // 读取保存的视图模式，默认像素展柜（grid）
    var savedView = "grid";
    try {
      var v = window.localStorage.getItem(STORAGE_VIEW);
      if (v === "grid" || v === "tree" || v === "list") savedView = v;
    } catch (e) {}
    applyView(savedView, false);

    animateXpBar();

    // 状态筛选
    qa(".ach-chip", root).forEach(function (chip) {
      chip.addEventListener("click", function () {
        state.filter = chip.getAttribute("data-filter") || "all";
        applyFilters();
        sfxClick();
      });
    });

    // 稀有度筛选（点击切换，再点取消）
    qa(".ach-lg", root).forEach(function (lg) {
      lg.addEventListener("click", function () {
        var r = lg.getAttribute("data-rarity-filter") || "";
        state.rarity = state.rarity === r ? "" : r;
        applyFilters();
        sfxClick();
      });
    });

    // 重置筛选按钮
    var resetBtn = q('[data-action="reset-filter"]', root);
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        state.filter = "all";
        state.rarity = "";
        applyFilters();
        sfxClick();
      });
    }

    // 三视图切换
    qa(".ach-view-btn", root).forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyView(btn.getAttribute("data-view"), true);
        sfxClick();
      });
    });

    // 音效开关
    var soundBtn = q('[data-action="sound"]', root);
    if (soundBtn) {
      soundBtn.classList.toggle("is-on", state.sound);
      soundBtn.setAttribute("aria-pressed", state.sound ? "true" : "false");
      soundBtn.addEventListener("click", function () {
        state.sound = !state.sound;
        soundBtn.classList.toggle("is-on", state.sound);
        soundBtn.setAttribute("aria-pressed", state.sound ? "true" : "false");
        if (state.sound) sfxXp();
      });
    }

    // 随机抽一枚已点亮成就
    var randBtn = q('[data-action="random"]', root);
    if (randBtn) {
      randBtn.addEventListener("click", function () {
        var pool = qa('.ach-row[data-unlocked="1"]', root);
        if (!pool.length) pool = qa(".ach-row", root);
        if (!pool.length) return;
        var pick = pool[Math.floor(Math.random() * pool.length)];
        showToast(pick, "RANDOM PICK!");
        openDrawer(pick);
      });
    }

    // 封面「最近达成」迷你 Toast 点击直达详情
    var latestBtn = q(".ach-latest[data-open-no]", root);
    if (latestBtn) {
      var latestNo = latestBtn.getAttribute("data-open-no");
      var latestRow = q('.ach-row[data-no="' + latestNo + '"]', root);
      latestBtn.addEventListener("click", function () {
        if (latestRow) openDrawer(latestRow);
      });

      // 首次进场展示一次最近达成的 MC 成就弹窗
      if (latestRow) {
        window.setTimeout(function () {
          if (root && !drawer.classList.contains("is-open")) {
            showToast(latestRow);
          }
        }, 720);
      }
    }

    // 成就节点点击 & 图谱悬浮 Tooltip
    qa(".ach-row", root).forEach(function (row) {
      row.addEventListener("click", function () {
        openDrawer(row);
      });

      row.addEventListener("mouseenter", function (evt) {
        if (state.view === "tree") showTip(row, evt);
      });

      row.addEventListener("mousemove", function (evt) {
        if (state.view === "tree") positionTip(evt);
      });

      row.addEventListener("mouseleave", function () {
        if (state.view === "tree") hideTip();
      });
    });

    // Toast 交互
    if (toast) {
      var toastBody = q(".ach-toast-body", toast);
      var toastClose = q(".ach-toast-close", toast);
      if (toastBody) {
        toastBody.addEventListener("click", function () {
          hideToast();
          if (toastRow) openDrawer(toastRow);
        });
      }
      if (toastClose) {
        toastClose.addEventListener("click", function (e) {
          e.stopPropagation();
          hideToast();
        });
      }
      toast.addEventListener("mouseenter", function () {
        if (toastTimer) {
          window.clearTimeout(toastTimer);
          toastTimer = null;
        }
      });
      toast.addEventListener("mouseleave", function () {
        if (toast.classList.contains("is-show")) {
          toastTimer = window.setTimeout(hideToast, 2200);
        }
      });
    }

    // 抽屉关闭与翻页
    var mask = q(".ach-drawer-mask", root);
    if (mask) mask.addEventListener("click", closeDrawer);

    var closeBtn = q(".ach-drawer-close", root);
    if (closeBtn) closeBtn.addEventListener("click", closeDrawer);

    qa(".ach-drawer-nav-btn", root).forEach(function (btn) {
      btn.addEventListener("click", function () {
        step(parseInt(btn.getAttribute("data-step"), 10) || 1);
      });
    });

    applyFilters();
  }

  /* ------------------------------------------------------------ 全局事件与 PJAX */

  document.addEventListener("keydown", function (e) {
    if (!root || !drawer || !drawer.classList.contains("is-open")) return;

    if (e.key === "Escape") {
      closeDrawer();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      step(-1);
    }
  });

  window.addEventListener("scroll", hideTip, { passive: true });

  function boot() {
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  document.addEventListener("pjax:send", function () {
    hideToast();
    hideTip();
    document.documentElement.style.overflow = "";
  });

  document.addEventListener("pjax:complete", function () {
    root = null;
    drawer = null;
    wall = null;
    tip = null;
    toast = null;
    toastRow = null;
    document.documentElement.style.overflow = "";
    init();
  });
})();
