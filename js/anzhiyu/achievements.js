/* ==========================================================================
   成就墙页面交互（/achievements/）
   - 筛选：全部 / 已点亮 / 还没遇到（纯前端，不重排 DOM）
   - 详情：点行开抽屉，桌面右侧滑入，移动端底部上滑
   - 键盘：← → 在可见成就间前后翻，Esc 关闭
   - 进度环：进页面时补一段填充动画
   - 脚本常驻加载（pjax 只换内容容器，底部 script 不会重新加载），
     所以靠 #ach-page 是否存在 + data-ach-init 标记来保证只绑一次
   ========================================================================== */
(function () {
  "use strict";

  var root = null;
  var drawer = null;
  var state = { filter: "all", current: -1 };

  var REL_LABEL = {
    "/skills/": "技能树",
    "/devlog/": "开发日志",
    "/archives/": "文章隧道",
    "/album/": "相册集",
    "/essay/": "趣闻闲语",
    "/about/": "关于我",
    "/bangumis/": "追番"
  };

  /* ------------------------------------------------------------ 工具 */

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

  var IMG_BASE = "/img/achievements/";

  /* ------------------------------------------------------------ 进度环 */

  function animateRing() {
    var fill = q(".ach-ring-fill");
    if (!fill) return;

    var total = parseFloat(fill.getAttribute("stroke-dasharray")) || 0;
    var target = parseFloat(fill.getAttribute("stroke-dashoffset")) || 0;
    if (!total) return;

    // 先把环收满，再放开到目标值，形成"长出来"的感觉
    fill.style.transition = "none";
    fill.setAttribute("stroke-dashoffset", String(total));

    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        fill.style.transition = "";
        fill.setAttribute("stroke-dashoffset", String(target));
      });
    });
  }

  /* ------------------------------------------------------------ 筛选 */

  function applyFilter(name) {
    state.filter = name || "all";

    qa(".ach-chip").forEach(function (c) {
      c.classList.toggle("is-active", c.getAttribute("data-filter") === state.filter);
    });

    var shown = 0;

    qa(".ach-row").forEach(function (r) {
      var st = r.getAttribute("data-filter-state");
      var ok = state.filter === "all" || st === state.filter;
      r.classList.toggle("is-hidden", !ok);
      if (ok) shown++;
    });

    // 章内全部被筛掉就把整章收起，避免一堆空标题
    qa(".ach-chapter").forEach(function (ch) {
      var any = qa(".ach-row", ch).some(function (r) {
        return !r.classList.contains("is-hidden");
      });
      ch.classList.toggle("is-empty", !any);
    });

    var empty = q(".ach-empty");
    if (empty) empty.classList.toggle("is-show", shown === 0);

    state.current = -1;
  }

  /* ------------------------------------------------------------ 抽屉 */

  function openDrawer(row) {
    if (!drawer || !row) return;

    var rarity = row.getAttribute("data-rarity") || "common";
    var unlocked = row.getAttribute("data-unlocked") === "1";
    var icon = row.getAttribute("data-icon") || "";
    var image = row.getAttribute("data-image") || "";
    var name = row.getAttribute("data-name") || "";
    var story = row.getAttribute("data-story") || "";
    var date = row.getAttribute("data-date") || "";
    var link = row.getAttribute("data-link") || "";
    var linkText = row.getAttribute("data-link-text") || "看看当时那篇文章";
    var related = row.getAttribute("data-related") || "";
    var no = row.getAttribute("data-no") || "000";
    // 自定义图片走 _self 路径时，用页面里那张图的实际 src，避免根路径拼错
    var imgSrc = "";
    if (image) imgSrc = image;
    else if (icon) imgSrc = IMG_BASE + icon + ".png";

    var slot = q(".ach-drawer-slot");
    if (slot) {
      slot.className = "ach-drawer-slot r-" + rarity + (unlocked ? "" : " is-off");

      var imgBox = q(".ach-drawer-img", drawer);
      var glyph = q(".ach-drawer-glyph", drawer);

      if (imgSrc && imgBox) {
        glyph.style.display = "none";
        imgBox.style.display = "";
        imgBox.innerHTML = "";

        var img = document.createElement("img");
        img.alt = "";
        img.width = 64;
        img.height = 64;
        // 自定义图片不是像素画，关掉 pixelated 放大，否则会糊
        if (image) img.className = "is-photo";
        img.src = imgSrc;
        // 图标缺失时退回序号，不至于开天窗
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

    q(".ach-drawer-no").textContent = "#" + no;

    var rar = q(".ach-drawer-rarity");
    if (rar) {
      rar.textContent = row.getAttribute("data-rarity-text") || "";
      rar.className = "ach-drawer-rarity r-" + rarity;
    }

    q(".ach-drawer-name").textContent = name;

    var enEl = q(".ach-drawer-en");
    if (enEl) enEl.textContent = row.getAttribute("data-en") || "";

    q(".ach-drawer-desc").textContent = row.getAttribute("data-desc") || "";

    var storyEl = q(".ach-drawer-story");
    if (storyEl) {
      storyEl.textContent = unlocked ? story : "";
      storyEl.style.display = unlocked && story ? "" : "none";
    }

    q(".ach-drawer-date").textContent = date || "——";

    var chEl = q(".ach-drawer-chapter");
    if (chEl) {
      chEl.textContent = row.getAttribute("data-chapter") || "";
      chEl.style.display = row.getAttribute("data-chapter") ? "" : "none";
    }

    // 主链接：未点亮的不给出口
    var mainLink = q(".ach-drawer-link-main");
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

    // 交叉引用
    var relBox = q(".ach-drawer-related");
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

    drawer.classList.toggle("is-locked", !unlocked);
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    document.documentElement.style.overflow = "hidden";
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    document.documentElement.style.overflow = "";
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

    // 脚本常驻加载，pjax 来回切可能重复进来，同一个 DOM 只绑一次
    if (root.getAttribute("data-ach-init") === "1") return;
    root.setAttribute("data-ach-init", "1");

    drawer = q(".ach-drawer", root);
    state.filter = "all";
    state.current = -1;

    animateRing();

    qa(".ach-chip", root).forEach(function (chip) {
      chip.addEventListener("click", function () {
        applyFilter(chip.getAttribute("data-filter"));
      });
    });

    qa(".ach-row", root).forEach(function (row) {
      row.addEventListener("click", function () {
        var list = visibleRows();
        state.current = list.indexOf(row);
        openDrawer(row);
      });
    });

    var mask = q(".ach-drawer-mask", root);
    if (mask) mask.addEventListener("click", closeDrawer);

    var closeBtn = q(".ach-drawer-close", root);
    if (closeBtn) closeBtn.addEventListener("click", closeDrawer);

    applyFilter("all");
  }

  /* ------------------------------------------------------------ 全局事件 */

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

  function boot() {
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  document.addEventListener("pjax:complete", function () {
    root = null;
    drawer = null;
    document.documentElement.style.overflow = "";
    init();
  });
})();
