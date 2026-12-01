/* ==========================================================================
   技能树页面交互
   - 画连线：从分支头连到它下面每一个节点（百分比坐标，跟着窗口走）
   - 筛选：全部 / 已点亮 / 在练 / 还没点
   - 点节点：底部详情卡翻开这个技能的档案
   - 进度条：滚到可视区时再长出来
   - 主题开了 pjax，切页后由 pjax:complete 重新初始化
   ========================================================================== */
(function () {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var root = null;
  var resizeTimer = null;
  var state = { filter: "all", selected: null };

  /* ------------------------------------------------------------ 连线 */

  function svgEl(name, attrs) {
    var el = document.createElementNS(SVG_NS, name);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) el.setAttribute(k, attrs[k]);
      }
    }
    return el;
  }

  function center(node) {
    var r = node.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  }

  function drawWires() {
    if (!root) return;
    try {
      drawWiresInner(root);
    } catch (err) {
      root.setAttribute("data-stk-err", String(err && err.message ? err.message : err));
    }
  }

  // 每个分支自带一层 SVG，画在卡片里、节点下面。
  // 走线是「梳子」形：主干从分支标题下面垂下来，
  // 每一行节点上方拉一条横轨，再从横轨垂直落到节点顶边。
  // 直角线路跟封面上的网格图纸是一套语言。
  function drawWiresInner(scope) {
    var branches = scope.querySelectorAll(".stk-branch");

    // 手机上不画（分支变成竖排，连线会糊成一团）
    var narrow = window.matchMedia && window.matchMedia("(max-width: 900px)").matches;

    for (var i = 0; i < branches.length; i++) {
      var br = branches[i];
      var old = br.querySelector(".stk-branch-wires");
      if (old) old.parentNode.removeChild(old);

      if (narrow) continue;

      var rootEl = br.querySelector(".stk-root");
      var rootIcon = br.querySelector(".stk-root-icon");
      var nodesWrap = br.querySelector(".stk-nodes");
      if (!rootEl || !rootIcon || !nodesWrap) continue;

      var box = br.getBoundingClientRect();
      if (!box.width || !box.height) continue;

      var nodes = nodesWrap.querySelectorAll(".stk-node:not(.is-hidden)");
      if (!nodes.length) continue;

      var svg = svgEl("svg", {
        class: "stk-branch-wires",
        "aria-hidden": "true",
        preserveAspectRatio: "none",
      });
      svg.setAttribute("width", "100%");
      svg.setAttribute("height", "100%");
      br.insertBefore(svg, br.firstChild);

      var color = getComputedStyle(br).getPropertyValue("--sb-a").trim() || "#425AEF";
      var ic = center(rootIcon);
      var rootBox = rootEl.getBoundingClientRect();
      var trunkX = ic.x - box.left;
      var trunkTop = rootBox.bottom - box.top;

      // 按行分组（网格换行时会有多行）
      var rows = [];
      for (var j = 0; j < nodes.length; j++) {
        var nb = nodes[j].getBoundingClientRect();
        if (!nb.width) continue;
        var top = Math.round(nb.top - box.top);
        var row = null;
        for (var r = 0; r < rows.length; r++) {
          if (Math.abs(rows[r].top - top) < 8) {
            row = rows[r];
            break;
          }
        }
        if (!row) {
          row = { top: top, items: [] };
          rows.push(row);
        }
        row.items.push({
          x: nb.left + nb.width / 2 - box.left,
          done: nodes[j].getAttribute("data-done") === "1",
        });
      }
      if (!rows.length) continue;

      var lastRail = trunkTop;
      for (var k = 0; k < rows.length; k++) {
        var rowDef = rows[k];
        var railY = Math.max(trunkTop + 6, rowDef.top - 14);
        lastRail = Math.max(lastRail, railY);

        var maxX = trunkX;
        for (var m = 0; m < rowDef.items.length; m++) {
          var it = rowDef.items[m];
          maxX = Math.max(maxX, it.x);

          // 横轨 -> 节点顶边
          var drop = svgEl("path", {
            d: "M " + it.x + " " + railY + " V " + rowDef.top,
            class: "stk-wire" + (it.done ? " is-lit" : ""),
          });
          drop.style.setProperty("--wire-color", color);
          drop.style.animationDelay = 60 + i * 40 + k * 60 + m * 24 + "ms";
          svg.appendChild(drop);
          try {
            drop.style.setProperty("--len", drop.getTotalLength());
          } catch (e) {
            /* 忽略：拿不到长度就按默认值走 */
          }
        }

        // 横轨
        var rail = svgEl("path", {
          d: "M " + trunkX + " " + railY + " H " + maxX,
          class: "stk-wire stk-wire-spine",
        });
        rail.style.setProperty("--wire-color", color);
        rail.style.animationDelay = 40 + i * 40 + k * 60 + "ms";
        svg.insertBefore(rail, svg.firstChild);
        try {
          rail.style.setProperty("--len", rail.getTotalLength());
        } catch (e) {
          /* 同上 */
        }
      }

      // 主干：从标题下沿垂到底
      var trunk = svgEl("path", {
        d: "M " + trunkX + " " + trunkTop + " V " + lastRail,
        class: "stk-wire stk-wire-spine",
      });
      trunk.style.setProperty("--wire-color", color);
      trunk.style.animationDelay = 20 + i * 40 + "ms";
      svg.insertBefore(trunk, svg.firstChild);
      try {
        trunk.style.setProperty("--len", trunk.getTotalLength());
      } catch (e) {
        /* 同上 */
      }
    }
  }

  /* ------------------------------------------------------------ 详情卡 */

  function openDetail(node) {
    var box = root.querySelector(".stk-detail");
    if (!box || !node) return;

    var branch = node.getAttribute("data-branch");
    var br = root.querySelector('.stk-branch[data-branch="' + branch + '"]');
    var color = br ? getComputedStyle(br).getPropertyValue("--sb-a").trim() : "";
    if (color) box.style.setProperty("--stk-active", color);

    var branchName = "";
    if (br) {
      var nameEl = br.querySelector(".stk-root-name");
      var enEl = br.querySelector(".stk-root-en");
      branchName = (enEl ? enEl.textContent.trim() + " · " : "") + (nameEl ? nameEl.textContent.trim() : "");
    }

    var st = node.getAttribute("data-state");
    var stMap = { done: ["已点亮", "m-done"], doing: ["在练", "m-doing"], todo: ["还没点", "m-todo"] };
    var stInfo = stMap[st] || stMap.todo;
    var lv = Number(node.getAttribute("data-level")) || 0;
    var lvText = ["入门", "会一点", "能上手", "熟练", "精通"][lv - 1] || "未入门";
    var stars = "";
    for (var i = 0; i < 5; i++) stars += i < lv ? "★" : "☆";

    var img = node.querySelector(".stk-node-icon img");
    var dImg = box.querySelector(".stk-detail-icon img");
    if (dImg) {
      // 懒加载中的图标是占位 gif，优先用 data-lazy-src 的真实路径
      var realSrc = img ? img.getAttribute("data-lazy-src") || img.src : "";
      dImg.src = realSrc || "";
      dImg.alt = node.getAttribute("data-name") || "";
    }

    box.querySelector(".stk-detail-branch").textContent = branchName;
    box.querySelector(".stk-detail-name").textContent = node.getAttribute("data-name") || "";

    var meta = box.querySelector(".stk-detail-meta");
    if (meta) {
      var since = node.getAttribute("data-since");
      meta.innerHTML =
        '<em class="' + stInfo[1] + '">' + stInfo[0] + "</em>" +
        '<em class="m-star">' + stars + "</em>" +
        "<span>" + lvText + "</span>" +
        (since ? "<span>· " + since + "</span>" : "");
    }

    var desc = box.querySelector(".stk-detail-desc");
    if (desc) desc.textContent = node.getAttribute("data-desc") || "";

    var tags = box.querySelector(".stk-detail-tags");
    if (tags) {
      tags.innerHTML = "";
      var raw = node.getAttribute("data-tags") || "";
      raw.split("/").forEach(function (t) {
        t = t.trim();
        if (!t) return;
        var s = document.createElement("span");
        s.textContent = t;
        tags.appendChild(s);
      });
    }

    box.setAttribute("data-empty", "0");

    // 只有被选中的那个亮边框
    var all = root.querySelectorAll(".stk-node.is-selected");
    for (var k = 0; k < all.length; k++) all[k].classList.remove("is-selected");
    node.classList.add("is-selected");
    state.selected = node;
  }

  function closeDetail() {
    var box = root.querySelector(".stk-detail");
    if (box) box.setAttribute("data-empty", "1");
    var all = root.querySelectorAll(".stk-node.is-selected");
    for (var k = 0; k < all.length; k++) all[k].classList.remove("is-selected");
    state.selected = null;
  }

  /* ------------------------------------------------------------ 筛选 */

  function applyFilter(mode) {
    state.filter = mode;
    var nodes = root.querySelectorAll(".stk-node");
    var shown = 0;

    for (var i = 0; i < nodes.length; i++) {
      var st = nodes[i].getAttribute("data-state");
      var keep = mode === "all" || st === mode;
      nodes[i].classList.toggle("is-hidden", !keep);
      if (keep) shown++;
    }

    // 整条分支都空了，连分支头一起收起来
    var branches = root.querySelectorAll(".stk-branch");
    for (var b = 0; b < branches.length; b++) {
      var has = branches[b].querySelector(".stk-node:not(.is-hidden)");
      branches[b].style.display = has ? "" : "none";
    }

    var chips = root.querySelectorAll(".stk-chip");
    for (var c = 0; c < chips.length; c++) {
      chips[c].classList.toggle("is-active", chips[c].getAttribute("data-filter") === mode);
    }

    // 选中的节点被筛掉了就收起详情
    if (state.selected && state.selected.classList.contains("is-hidden")) closeDetail();

    // 隐藏/显示会触发网格重排，必须等这一帧布局算完再量尺寸，否则线会画在旧位置上
    void root.offsetWidth;
    drawWires();
    requestAnimationFrame(function () {
      drawWires();
    });
    return shown;
  }

  /* ------------------------------------------------------------ 进度条 */

  function growBar() {
    var fill = root.querySelector(".stk-bar-fill");
    if (!fill) return;
    var target = fill.getAttribute("style") || "";
    var m = target.match(/width:\s*([\d.]+)%/);
    if (!m) return;
    var pct = m[1];
    fill.style.width = "0%";
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        fill.style.width = pct + "%";
      });
    });
  }

  /* ------------------------------------------------------------ 初始化 */

  function init() {
    root = document.getElementById("skills-tree-page");
    if (!root) return;
    if (root.getAttribute("data-stk-init") === "1") {
      // pjax 回来时节点可能变了，重画一遍线就行
      drawWires();
      return;
    }
    root.setAttribute("data-stk-init", "1");

    // 点节点 -> 开详情
    root.addEventListener("click", function (e) {
      var node = e.target.closest ? e.target.closest(".stk-node") : null;
      if (node && root.contains(node)) {
        e.preventDefault();
        openDetail(node);
        return;
      }
      if (e.target.closest && e.target.closest(".stk-detail-close")) {
        closeDetail();
        return;
      }
      var chip = e.target.closest ? e.target.closest(".stk-chip") : null;
      if (chip) {
        e.preventDefault();
        applyFilter(chip.getAttribute("data-filter") || "all");
      }
    });

    // Esc 收起详情
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && state.selected) closeDetail();
    });

    // 进场动画：节点依次冒出来
    var nodes = root.querySelectorAll(".stk-node");
    for (var i = 0; i < nodes.length; i++) {
      (function (n, idx) {
        n.style.opacity = "0";
        n.style.transform = "translateY(10px)";
        setTimeout(function () {
          n.style.transition = "opacity .42s ease, transform .42s cubic-bezier(.22,1,.36,1)";
          n.style.opacity = "";
          n.style.transform = "";
        }, 90 + idx * 22);
      })(nodes[i], i);
    }

    // 进度条滚进视野再长
    var bar = root.querySelector(".stk-bar");
    if (bar && "IntersectionObserver" in window) {
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (en) {
            if (en.isIntersecting) {
              growBar();
              io.disconnect();
            }
          });
        },
        { threshold: 0.2 }
      );
      io.observe(bar);
    } else {
      growBar();
    }

    drawWires();
    // 字体 / 图标加载完尺寸会变，补画一次
    window.setTimeout(drawWires, 320);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        drawWires();
      });
    }
  }

  function boot() {
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }

  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      root = document.getElementById("skills-tree-page");
      drawWires();
    }, 160);
  });

  document.addEventListener("pjax:complete", function () {
    state.filter = "all";
    state.selected = null;
    root = null;
    init();
  });
})();
