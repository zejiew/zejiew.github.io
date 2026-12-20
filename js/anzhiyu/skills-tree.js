/* ==========================================================================
   技能树页面交互引擎 —— 全息星轨神经拓扑版
   - 实时多维能力雷达图（SVG 动态计算，支持点击聚焦分支）
   - 交互式星轨拓扑画布（自适应任意分支与节点数、确定性防重叠布局、
     动态能量脉冲连线、5 段熟练度光环、拖拽平移、缩放与象限聚焦）
   - 全息档案终端（总览 / 详情 / 上下切换 / 标签联动搜索 / 矩阵抽屉模式）
   - 视图切换（星轨拓扑 <-> 战术矩阵）、状态筛选、关键词检索、随机跃迁
   - 完整兼容 Hexo Anzhiyu PJAX 切页
   ========================================================================== */
(function () {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var WORLD_W = 1000;
  var WORLD_H = 720;
  var CX = WORLD_W / 2;
  var CY = WORLD_H / 2;

  var STATE_TEXT = { done: "已点亮", doing: "在练", todo: "待解锁" };
  var STATE_CODE = { done: "ONLINE", doing: "SYNCING", todo: "LOCKED" };
  var LV_TEXT = ["入门", "会一点", "能上手", "熟练", "精通"];

  var activeCleanup = null;

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) {
          el.setAttribute(k, String(attrs[k]));
        }
      }
    }
    return el;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /* ------------------------------------------------------------ 能力雷达图 */

  function renderRadar(svg, branches, onSelectBranch) {
    if (!svg || !branches.length) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    var rcx = 130;
    var rcy = 110;
    var maxR = 68;
    var n = branches.length;
    var levels = 4;

    var defs = svgEl("defs");
    var fillGrad = svgEl("radialGradient", { id: "stkRadarFill", cx: "50%", cy: "50%", r: "65%" });
    fillGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#38bdf8", "stop-opacity": "0.52" }));
    fillGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#425aef", "stop-opacity": "0.18" }));
    defs.appendChild(fillGrad);

    var sweepGrad = svgEl("linearGradient", { id: "stkRadarSweep", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
    sweepGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": "#38bdf8", "stop-opacity": "0.32" }));
    sweepGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": "#38bdf8", "stop-opacity": "0" }));
    defs.appendChild(sweepGrad);
    svg.appendChild(defs);

    function pointAt(idx, radius) {
      var a = -Math.PI / 2 + (idx * Math.PI * 2) / n;
      return {
        x: rcx + Math.cos(a) * radius,
        y: rcy + Math.sin(a) * radius,
        angle: a,
      };
    }

    // 同心网格多边形
    for (var lv = 1; lv <= levels; lv++) {
      var r = (maxR * lv) / levels;
      var pts = [];
      for (var i = 0; i < n; i++) {
        var p = pointAt(i, r);
        pts.push(p.x.toFixed(1) + "," + p.y.toFixed(1));
      }
      svg.appendChild(
        svgEl("polygon", {
          points: pts.join(" "),
          fill: lv === levels ? "rgba(56,189,248,0.04)" : "none",
          stroke: lv === levels ? "rgba(95,178,232,0.34)" : "rgba(148,176,224,0.16)",
          "stroke-width": lv === levels ? "1.2" : "1",
          "stroke-dasharray": lv < levels ? "2 3" : "",
        })
      );
    }

    // 扫描扇形
    var sweepArc = svgEl("path", {
      d: "M " + rcx + " " + rcy + " L " + rcx + " " + (rcy - maxR) + " A " + maxR + " " + maxR + " 0 0 1 " + (rcx + maxR * 0.72) + " " + (rcy - maxR * 0.69) + " Z",
      fill: "url(#stkRadarSweep)",
      class: "stk-radar-sweep",
    });
    svg.appendChild(sweepArc);

    // 轴线
    for (var ax = 0; ax < n; ax++) {
      var ep = pointAt(ax, maxR);
      svg.appendChild(
        svgEl("line", {
          x1: rcx,
          y1: rcy,
          x2: ep.x.toFixed(1),
          y2: ep.y.toFixed(1),
          stroke: "rgba(148,176,224,0.22)",
          "stroke-width": "1",
        })
      );
    }

    // 数据面积多边形
    var dataPts = [];
    var dotCoords = [];
    for (var d = 0; d < n; d++) {
      var br = branches[d];
      var ratio = br.maxStars ? br.stars / br.maxStars : 0.2;
      var norm = clamp(ratio, 0.16, 1);
      var dp = pointAt(d, maxR * norm);
      dataPts.push(dp.x.toFixed(1) + "," + dp.y.toFixed(1));
      dotCoords.push({ x: dp.x, y: dp.y, branch: br, pct: Math.round(ratio * 100) });
    }

    svg.appendChild(
      svgEl("polygon", {
        points: dataPts.join(" "),
        fill: "url(#stkRadarFill)",
        stroke: "#5fb2e8",
        "stroke-width": "1.8",
        "stroke-linejoin": "round",
      })
    );

    // 顶点与可点击分支标签
    for (var v = 0; v < dotCoords.length; v++) {
      (function (item, idx) {
        svg.appendChild(
          svgEl("circle", {
            cx: item.x.toFixed(1),
            cy: item.y.toFixed(1),
            r: "4",
            fill: item.branch.color || "#5fb2e8",
            stroke: "#ffffff",
            "stroke-width": "1.4",
          })
        );

        var lp = pointAt(idx, maxR + 22);
        var anchor = "middle";
        if (Math.cos(lp.angle) > 0.25) anchor = "start";
        else if (Math.cos(lp.angle) < -0.25) anchor = "end";

        var tx = lp.x;
        var ty = lp.y + (Math.sin(lp.angle) > 0.5 ? 6 : Math.sin(lp.angle) < -0.5 ? -2 : 3);

        var label = svgEl("text", {
          x: tx.toFixed(1),
          y: ty.toFixed(1),
          "text-anchor": anchor,
          class: "stk-radar-axis-label",
        });
        label.textContent = item.branch.name + " " + item.pct + "%";
        label.addEventListener("click", function () {
          if (onSelectBranch) onSelectBranch(item.branch.key);
        });
        svg.appendChild(label);
      })(dotCoords[v], v);
    }
  }

  /* ------------------------------------------------------------ 拓扑布局引擎 */

  function computeTopologyLayout(branches) {
    var n = branches.length;
    var hubs = [];
    var nodes = [];

    // 4 分支使用黄金四角布局，充分铺满 1000x720 宽画布；其余数量自动等角分布
    var preset4 = [(-148 * Math.PI) / 180, (-32 * Math.PI) / 180, (32 * Math.PI) / 180, (148 * Math.PI) / 180];

    for (var bi = 0; bi < n; bi++) {
      var br = branches[bi];
      var baseAngle = n === 4 ? preset4[bi] : -Math.PI * 0.78 + (bi * Math.PI * 2) / n;
      var hubRx = n === 4 ? 172 : 168;
      var hubRy = n === 4 ? 114 : 124;

      var hx = CX + Math.cos(baseAngle) * hubRx;
      var hy = CY + Math.sin(baseAngle) * hubRy;

      var hub = {
        branch: br,
        key: br.key,
        x: hx,
        y: hy,
        angle: baseAngle,
      };
      hubs.push(hub);

      var skills = br.skills || [];
      var m = skills.length;
      var spread = clamp((m - 1) * 0.52, 0.85, 2.15);

      for (var si = 0; si < m; si++) {
        var t = m === 1 ? 0 : si / (m - 1) - 0.5;
        var a = baseAngle + t * spread;
        var tierR = 148 + (si % 2) * 34 + (m > 5 ? 14 : 0);
        var sx = hx + Math.cos(a) * tierR * 1.15;
        var sy = hy + Math.sin(a) * tierR * 0.94;

        nodes.push({
          skill: skills[si],
          branch: br,
          hub: hub,
          x: clamp(sx, 78, WORLD_W - 78),
          y: clamp(sy, 90, WORLD_H - 92),
          idealX: clamp(sx, 78, WORLD_W - 78),
          idealY: clamp(sy, 90, WORLD_H - 92),
          baseAngle: baseAngle,
        });
      }
    }

    // 确定性防重叠松弛迭代：保证节点与文字标签绝不互相遮挡
    for (var iter = 0; iter < 48; iter++) {
      // 1. 节点间椭圆排斥（横向留更宽间距给中文名胶囊）
      for (var i = 0; i < nodes.length; i++) {
        for (var j = i + 1; j < nodes.length; j++) {
          var a = nodes[i];
          var b = nodes[j];
          var dx = b.x - a.x;
          var dy = b.y - a.y;
          var rx = 108;
          var ry = 88;
          var nx = dx / rx;
          var ny = dy / ry;
          var d2 = nx * nx + ny * ny;
          if (d2 < 1) {
            var d = Math.sqrt(d2) || 0.01;
            var push = (1 - d) * 0.45;
            var ux = (nx / d) * push * rx;
            var uy = (ny / d) * push * ry;
            a.x -= ux;
            a.y -= uy;
            b.x += ux;
            b.y += uy;
          }
        }
      }

      // 2. 与所有分支 Hub 保持安全距离
      for (var k = 0; k < nodes.length; k++) {
        var nd = nodes[k];
        for (var h = 0; h < hubs.length; h++) {
          var hb = hubs[h];
          var hdx = nd.x - hb.x;
          var hdy = nd.y - hb.y;
          var hrx = 126;
          var hry = 86;
          var hnx = hdx / hrx;
          var hny = hdy / hry;
          var hd2 = hnx * hnx + hny * hny;
          if (hd2 < 1) {
            var hd = Math.sqrt(hd2) || 0.01;
            var hpush = (1 - hd) * 0.55;
            nd.x += (hnx / hd) * hpush * hrx;
            nd.y += (hny / hd) * hpush * hry;
          }
        }

        // 3. 与中心反应堆核心保持距离
        var cdx = nd.x - CX;
        var cdy = nd.y - CY;
        var cd = Math.sqrt(cdx * cdx + cdy * cdy) || 0.01;
        if (cd < 136) {
          nd.x += (cdx / cd) * (136 - cd) * 0.5;
          nd.y += (cdy / cd) * (136 - cd) * 0.5;
        }

        // 4. 轻柔拉向初始扇区锚点，维持星轨秩序
        nd.x += (nd.idealX - nd.x) * 0.045;
        nd.y += (nd.idealY - nd.y) * 0.045;

        // 5. 四象限模式保持在各自象限边界内
        if (n === 4) {
          var signX = Math.cos(nd.baseAngle) >= 0 ? 1 : -1;
          var signY = Math.sin(nd.baseAngle) >= 0 ? 1 : -1;
          if (signX < 0 && nd.x > CX - 56) nd.x = CX - 56;
          if (signX > 0 && nd.x < CX + 56) nd.x = CX + 56;
          if (signY < 0 && nd.y > CY - 24) nd.y = CY - 24;
          if (signY > 0 && nd.y < CY + 24) nd.y = CY + 24;
        }

        // 6. 画布安全边距（避开四角浮层 HUD）
        nd.x = clamp(nd.x, 76, WORLD_W - 76);
        nd.y = clamp(nd.y, 92, WORLD_H - 96);
      }
    }

    return { hubs: hubs, nodes: nodes };
  }

  /* ------------------------------------------------------------ 节点 5 段光环 */

  function createMasteryRingSVG(level, colorA, colorB, state) {
    var svg = svgEl("svg", { class: "stk-star-ring", viewBox: "0 0 56 56", "aria-hidden": "true" });
    var r = 24.5;
    var segs = 5;
    var gapDeg = 10;
    var spanDeg = 360 / segs - gapDeg;

    for (var i = 0; i < segs; i++) {
      var startDeg = -90 + i * (360 / segs) + gapDeg / 2;
      var endDeg = startDeg + spanDeg;
      var sRad = (startDeg * Math.PI) / 180;
      var eRad = (endDeg * Math.PI) / 180;
      var x1 = 28 + r * Math.cos(sRad);
      var y1 = 28 + r * Math.sin(sRad);
      var x2 = 28 + r * Math.cos(eRad);
      var y2 = 28 + r * Math.sin(eRad);
      var isLit = i < level;
      var stroke = isLit
        ? state === "todo"
          ? "rgba(148,163,184,0.55)"
          : colorB || colorA
        : "rgba(148,176,224,0.16)";

      svg.appendChild(
        svgEl("path", {
          d: "M " + x1.toFixed(2) + " " + y1.toFixed(2) + " A " + r + " " + r + " 0 0 1 " + x2.toFixed(2) + " " + y2.toFixed(2),
          fill: "none",
          stroke: stroke,
          "stroke-width": isLit ? "2.8" : "2",
          "stroke-linecap": "round",
        })
      );
    }
    return svg;
  }

  /* ------------------------------------------------------------ 优雅曲线路径 */

  function curvedLinkPath(x1, y1, x2, y2, bend) {
    var mx = (x1 + x2) / 2;
    var my = (y1 + y2) / 2;
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = -dy / len;
    var ny = dx / len;
    var cx = mx + nx * bend;
    var cy = my + ny * bend;
    return "M " + x1.toFixed(1) + " " + y1.toFixed(1) + " Q " + cx.toFixed(1) + " " + cy.toFixed(1) + " " + x2.toFixed(1) + " " + y2.toFixed(1);
  }

  /* ------------------------------------------------------------ 主初始化 */

  function mount() {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }

    var root = document.getElementById("skills-tree-page");
    if (!root) return;

    var dataEl = document.getElementById("stk-data");
    if (!dataEl) return;

    var payload = null;
    try {
      payload = JSON.parse(dataEl.textContent || "{}");
    } catch (err) {
      return;
    }

    var branches = Array.isArray(payload.branches) ? payload.branches : [];
    var allSkills = [];
    var skillById = {};
    var branchByKey = {};

    branches.forEach(function (b) {
      branchByKey[b.key] = b;
      (b.skills || []).forEach(function (s) {
        allSkills.push(s);
        skillById[s.id] = s;
      });
    });

    // 状态中心
    var state = {
      view: "nexus",
      filter: "all",
      sector: "all",
      query: "",
      selectedId: null,
      hoveredId: null,
      cam: { x: 0, y: 0, scale: 1 },
      fitScale: 1,
    };

    // DOM 引用
    var viewport = root.querySelector(".stk-viewport");
    var canvasHit = root.querySelector(".stk-canvas-hit");
    var world = root.querySelector(".stk-world");
    var svgLayer = root.querySelector(".stk-svg-layer");
    var nodesLayer = root.querySelector(".stk-nodes-layer");
    var hoverTip = root.querySelector(".stk-hover-tip");
    var telCoords = root.querySelector(".stk-tel-coords");
    var telZoom = root.querySelector(".stk-tel-zoom");
    var radarSvg = root.querySelector(".stk-radar-svg");
    var dossier = root.querySelector(".stk-dossier");
    var dossierBackdrop = root.querySelector(".stk-dossier-backdrop");
    var searchInput = root.querySelector(".stk-search-input");
    var searchClear = root.querySelector(".stk-search-clear");

    var layout = computeTopologyLayout(branches);
    var nodeDomMap = {};
    var hubDomMap = {};
    var linkDomMap = {};
    var busDomMap = {};
    var resonanceGroup = null;

    var listeners = [];
    function on(target, type, fn, opts) {
      if (!target) return;
      target.addEventListener(type, fn, opts);
      listeners.push(function () {
        target.removeEventListener(type, fn, opts);
      });
    }

    /* ---------------- 1. 渲染拓扑 SVG 与 HTML 节点 ---------------- */

    function buildTopology() {
      if (!svgLayer || !nodesLayer) return;
      while (svgLayer.firstChild) svgLayer.removeChild(svgLayer.firstChild);
      while (nodesLayer.firstChild) nodesLayer.removeChild(nodesLayer.firstChild);

      // 背景星轨同心环与方位刻度
      var bgGroup = svgEl("g", { class: "stk-svg-backdrop" });
      bgGroup.appendChild(svgEl("circle", { cx: CX, cy: CY, r: 122, class: "stk-orbit-ring is-dash" }));
      bgGroup.appendChild(svgEl("circle", { cx: CX, cy: CY, r: 235, class: "stk-orbit-ring" }));
      bgGroup.appendChild(svgEl("circle", { cx: CX, cy: CY, r: 342, class: "stk-orbit-ring is-rev" }));

      // 十字微弱基准线
      bgGroup.appendChild(svgEl("line", { x1: 60, y1: CY, x2: WORLD_W - 60, y2: CY, stroke: "rgba(95,178,232,0.06)", "stroke-width": 1 }));
      bgGroup.appendChild(svgEl("line", { x1: CX, y1: 42, x2: CX, y2: WORLD_H - 42, stroke: "rgba(95,178,232,0.06)", "stroke-width": 1 }));

      var degs = [
        { x: CX, y: 28, t: "000° N" },
        { x: WORLD_W - 24, y: CY + 3, t: "090° E" },
        { x: CX, y: WORLD_H - 18, t: "180° S" },
        { x: 24, y: CY + 3, t: "270° W" },
      ];
      degs.forEach(function (dg) {
        var txt = svgEl("text", { x: dg.x, y: dg.y, "text-anchor": "middle", class: "stk-deg-label" });
        txt.textContent = dg.t;
        bgGroup.appendChild(txt);
      });
      svgLayer.appendChild(bgGroup);

      // 连线层
      var linkGroup = svgEl("g", { class: "stk-svg-links" });
      svgLayer.appendChild(linkGroup);

      // 共振连线层
      resonanceGroup = svgEl("g", { class: "stk-svg-resonance" });
      svgLayer.appendChild(resonanceGroup);

      // Core -> Hubs 主能量总线
      layout.hubs.forEach(function (hb, idx) {
        var bend = idx % 2 === 0 ? 18 : -18;
        var d = curvedLinkPath(CX, CY, hb.x, hb.y, bend);
        var bus = svgEl("path", { d: d, class: "stk-link stk-link-bus", "data-branch": hb.key });
        bus.style.setProperty("--lk-color", hb.branch.color);
        linkGroup.appendChild(bus);

        var pulse = svgEl("path", { d: d, class: "stk-link-pulse is-bus", "data-branch": hb.key });
        pulse.style.setProperty("--lk-color2", hb.branch.color2);
        pulse.style.animationDelay = (-idx * 0.7) + "s";
        linkGroup.appendChild(pulse);

        busDomMap[hb.key] = [bus, pulse];
      });

      // Hubs -> Skill Nodes 支线电路
      layout.nodes.forEach(function (nd, idx) {
        var bend = idx % 2 === 0 ? 16 : -16;
        var d = curvedLinkPath(nd.hub.x, nd.hub.y, nd.x, nd.y, bend);
        var path = svgEl("path", {
          d: d,
          class: "stk-link stk-link-skill st-" + nd.skill.state,
          "data-id": nd.skill.id,
          "data-branch": nd.branch.key,
        });
        path.style.setProperty("--lk-color", nd.branch.color);
        linkGroup.appendChild(path);

        var items = [path];
        if (nd.skill.state === "done") {
          var p = svgEl("path", {
            d: d,
            class: "stk-link-pulse",
            "data-id": nd.skill.id,
            "data-branch": nd.branch.key,
          });
          p.style.setProperty("--lk-color2", nd.branch.color2);
          p.style.animationDelay = (-((idx * 0.45) % 3.2)).toFixed(2) + "s";
          linkGroup.appendChild(p);
          items.push(p);
        }
        linkDomMap[nd.skill.id] = items;
      });

      // 中心反应堆节点
      var coreBtn = document.createElement("button");
      coreBtn.type = "button";
      coreBtn.className = "stk-core-btn";
      coreBtn.style.left = CX + "px";
      coreBtn.style.top = CY + "px";
      coreBtn.title = "返回全局星轨视角";
      coreBtn.setAttribute("aria-label", "神经核心总览，点击重置视角");
      coreBtn.innerHTML =
        '<span class="stk-core-ring-a" aria-hidden="true"></span>' +
        '<span class="stk-core-ring-b" aria-hidden="true"></span>' +
        '<span class="stk-core-inner"><b>' +
        (payload.percent || 0) +
        "%</b><span>CORE</span></span>";
      on(coreBtn, "click", function (e) {
        e.stopPropagation();
        clearSelection(true);
        focusSector("all");
      });
      nodesLayer.appendChild(coreBtn);

      // 分支中枢节点
      layout.hubs.forEach(function (hb) {
        var b = hb.branch;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "stk-hub-btn";
        btn.setAttribute("data-branch", b.key);
        btn.style.left = hb.x.toFixed(1) + "px";
        btn.style.top = hb.y.toFixed(1) + "px";
        btn.style.setProperty("--hb-a", b.color);
        btn.style.setProperty("--hb-b", b.color2);
        btn.innerHTML =
          '<span class="stk-hub-ico"><img src="' +
          b.icon +
          '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'"></span>' +
          '<span class="stk-hub-meta"><span class="stk-hub-en">' +
          b.en +
          '</span><span class="stk-hub-name">' +
          b.name +
          "</span></span>" +
          '<span class="stk-hub-cnt">' +
          b.doneCount +
          "/" +
          b.totalCount +
          "</span>";
        on(btn, "click", function (e) {
          e.stopPropagation();
          focusSector(state.sector === b.key ? "all" : b.key);
        });
        nodesLayer.appendChild(btn);
        hubDomMap[b.key] = btn;
      });

      // 技能星轨节点
      layout.nodes.forEach(function (nd) {
        var s = nd.skill;
        var b = nd.branch;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "stk-star-node";
        btn.setAttribute("data-id", s.id);
        btn.setAttribute("data-branch", b.key);
        btn.setAttribute("data-state", s.state);
        btn.setAttribute("aria-label", s.name + " · " + (STATE_TEXT[s.state] || ""));
        btn.style.left = nd.x.toFixed(1) + "px";
        btn.style.top = nd.y.toFixed(1) + "px";
        btn.style.setProperty("--nd-a", b.color);
        btn.style.setProperty("--nd-b", b.color2);

        var orb = document.createElement("span");
        orb.className = "stk-star-orb";
        orb.appendChild(createMasteryRingSVG(s.level, b.color, b.color2, s.state));

        if (s.state === "doing") {
          var orbit = document.createElement("span");
          orbit.className = "stk-star-doing-orbit";
          orb.appendChild(orbit);
        }

        var reticle = document.createElement("span");
        reticle.className = "stk-star-reticle";
        orb.appendChild(reticle);

        var core = document.createElement("span");
        core.className = "stk-star-core";
        var img = document.createElement("img");
        img.src = s.displayIcon || s.icon || "";
        img.alt = "";
        img.loading = "lazy";
        img.onerror = function () {
          this.style.visibility = "hidden";
        };
        core.appendChild(img);
        orb.appendChild(core);

        var dot = document.createElement("span");
        dot.className = "stk-star-dot";
        orb.appendChild(dot);

        var label = document.createElement("span");
        label.className = "stk-star-label";
        label.textContent = s.name;

        btn.appendChild(orb);
        btn.appendChild(label);

        on(btn, "mouseenter", function () {
          state.hoveredId = s.id;
          showHoverTip(nd);
          refreshHighlights();
        });
        on(btn, "mouseleave", function () {
          state.hoveredId = null;
          hideHoverTip();
          refreshHighlights();
        });
        on(btn, "click", function (e) {
          e.stopPropagation();
          selectSkill(s.id, { panToNode: false, openDrawer: false });
        });

        nodesLayer.appendChild(btn);
        nodeDomMap[s.id] = { el: btn, node: nd };
      });
    }

    /* ---------------- 2. 悬浮探针提示 ---------------- */

    function showHoverTip(nd) {
      if (!hoverTip || !viewport) return;
      // 已锁定的节点在右侧终端已完整展示，无需重复浮窗遮挡画布
      if (state.selectedId && state.selectedId === nd.skill.id) {
        hideHoverTip();
        return;
      }
      var s = nd.skill;
      var lvLabel = LV_TEXT[s.level - 1] || "未入门";
      hoverTip.innerHTML =
        '<div class="stk-ht-top"><span class="stk-ht-name"></span><span class="stk-ht-lv"></span></div>' +
        '<div class="stk-ht-desc"></div>';
      hoverTip.querySelector(".stk-ht-name").textContent = s.name;
      hoverTip.querySelector(".stk-ht-lv").textContent = "LV." + s.level + " " + lvLabel;
      hoverTip.querySelector(".stk-ht-desc").textContent = s.desc || "";

      var vr = viewport.getBoundingClientRect();
      var sx = state.cam.x + nd.x * state.cam.scale;
      var sy = state.cam.y + nd.y * state.cam.scale;
      var tipW = 228;
      // 尽量朝向画布外侧弹出，避免遮挡中枢与核心
      var preferLeft = nd.x < CX;
      var left = preferLeft ? sx - tipW - 38 : sx + 38;
      if (left < 14) left = sx + 38;
      if (left + tipW > vr.width - 14) left = sx - tipW - 38;
      left = clamp(left, 14, Math.max(14, vr.width - tipW - 14));
      var top = clamp(sy - 32, 54, Math.max(54, vr.height - 108));

      hoverTip.style.left = left.toFixed(0) + "px";
      hoverTip.style.top = top.toFixed(0) + "px";
      hoverTip.classList.add("is-show");
    }

    function hideHoverTip() {
      if (hoverTip) hoverTip.classList.remove("is-show");
    }

    /* ---------------- 3. 相机平移 / 缩放 / 动画聚焦 ---------------- */

    var animRaf = null;

    function applyCamera() {
      if (!world) return;
      world.style.transform =
        "translate3d(" +
        state.cam.x.toFixed(2) +
        "px, " +
        state.cam.y.toFixed(2) +
        "px, 0) scale(" +
        state.cam.scale.toFixed(4) +
        ")";
      if (telZoom) {
        var rel = Math.round((state.cam.scale / (state.fitScale || 1)) * 100);
        telZoom.textContent = rel + "%";
      }
    }

    function animateCameraTo(tx, ty, ts, duration) {
      if (animRaf) cancelAnimationFrame(animRaf);
      var sx = state.cam.x;
      var sy = state.cam.y;
      var ss = state.cam.scale;
      var start = performance.now();
      var dur = duration || 420;

      function step(now) {
        var p = clamp((now - start) / dur, 0, 1);
        var ease = 1 - Math.pow(1 - p, 3);
        state.cam.x = sx + (tx - sx) * ease;
        state.cam.y = sy + (ty - sy) * ease;
        state.cam.scale = ss + (ts - ss) * ease;
        applyCamera();
        if (p < 1) {
          animRaf = requestAnimationFrame(step);
        } else {
          animRaf = null;
        }
      }
      animRaf = requestAnimationFrame(step);
    }

    function fitView(animate) {
      if (!viewport) return;
      var r = viewport.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var padX = 16;
      var padY = 20;
      var s = Math.min((r.width - padX) / WORLD_W, (r.height - padY) / WORLD_H);
      s = clamp(s, 0.36, 1.35);
      state.fitScale = s;
      var tx = (r.width - WORLD_W * s) / 2;
      var ty = (r.height - WORLD_H * s) / 2;
      if (animate) {
        animateCameraTo(tx, ty, s, 380);
      } else {
        state.cam.x = tx;
        state.cam.y = ty;
        state.cam.scale = s;
        applyCamera();
      }
    }

    function zoomAroundCenter(factor) {
      if (!viewport) return;
      var r = viewport.getBoundingClientRect();
      var cx = r.width / 2;
      var cy = r.height / 2;
      var nextScale = clamp(state.cam.scale * factor, state.fitScale * 0.65, state.fitScale * 2.4);
      var ratio = nextScale / state.cam.scale;
      var tx = cx - (cx - state.cam.x) * ratio;
      var ty = cy - (cy - state.cam.y) * ratio;
      animateCameraTo(tx, ty, nextScale, 240);
    }

    function focusWorldPoint(wx, wy, zoomMult) {
      if (!viewport) return;
      var r = viewport.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var ts = clamp(state.fitScale * (zoomMult || 1.28), state.fitScale * 0.85, state.fitScale * 2.1);
      var tx = r.width / 2 - wx * ts;
      var ty = r.height / 2 - wy * ts;
      animateCameraTo(tx, ty, ts, 420);
    }

    // 指针拖拽平移
    var drag = { active: false, sx: 0, sy: 0, cx: 0, cy: 0, moved: false };
    on(canvasHit, "pointerdown", function (e) {
      if (e.target.closest && e.target.closest("button")) return;
      if (animRaf) {
        cancelAnimationFrame(animRaf);
        animRaf = null;
      }
      drag.active = true;
      drag.moved = false;
      drag.sx = e.clientX;
      drag.sy = e.clientY;
      drag.cx = state.cam.x;
      drag.cy = state.cam.y;
      canvasHit.classList.add("is-dragging");
      if (canvasHit.setPointerCapture) {
        try {
          canvasHit.setPointerCapture(e.pointerId);
        } catch (err) {}
      }
    });

    on(canvasHit, "pointermove", function (e) {
      if (viewport && telCoords) {
        var vr = viewport.getBoundingClientRect();
        var wx = Math.round((e.clientX - vr.left - state.cam.x) / (state.cam.scale || 1));
        var wy = Math.round((e.clientY - vr.top - state.cam.y) / (state.cam.scale || 1));
        telCoords.textContent = "X:" + clamp(wx, 0, WORLD_W) + " Y:" + clamp(wy, 0, WORLD_H);
      }
      if (!drag.active) return;
      var dx = e.clientX - drag.sx;
      var dy = e.clientY - drag.sy;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
      state.cam.x = drag.cx + dx;
      state.cam.y = drag.cy + dy;
      applyCamera();
    });

    function endDrag() {
      if (!drag.active) return;
      drag.active = false;
      canvasHit.classList.remove("is-dragging");
    }

    on(canvasHit, "pointerup", endDrag);
    on(canvasHit, "pointercancel", endDrag);

    // 双击放大 / Ctrl+滚轮缩放（不劫持正常页面上下滚动）
    on(canvasHit, "dblclick", function (e) {
      if (e.target.closest && e.target.closest("button")) return;
      zoomAroundCenter(1.28);
    });

    on(
      viewport,
      "wheel",
      function (e) {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        var factor = e.deltaY < 0 ? 1.16 : 0.86;
        zoomAroundCenter(factor);
      },
      { passive: false }
    );

    // 点击空白画布返回总览
    on(canvasHit, "click", function (e) {
      if (drag.moved) return;
      if (e.target.closest && e.target.closest("button")) return;
      if (state.selectedId) clearSelection(false);
    });

    /* ---------------- 4. 筛选 / 聚焦 / 共振连线高亮 ---------------- */

    function matchesSkill(s) {
      if (state.filter !== "all" && s.state !== state.filter) return false;
      if (state.sector !== "all" && s.branchKey !== state.sector) return false;
      if (state.query) {
        var q = state.query.toLowerCase();
        var hay = (s.name + " " + s.desc + " " + s.tags.join(" ") + " " + s.branchName + " " + s.branchEn).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }

    function drawResonanceLinks(targetId) {
      if (!resonanceGroup) return;
      while (resonanceGroup.firstChild) resonanceGroup.removeChild(resonanceGroup.firstChild);
      if (!targetId || !nodeDomMap[targetId]) return;

      var src = nodeDomMap[targetId].node;
      var srcTags = src.skill.tags || [];
      if (!srcTags.length) return;

      layout.nodes.forEach(function (other) {
        if (other.skill.id === targetId) return;
        var shared = other.skill.tags.some(function (t) {
          return srcTags.indexOf(t) >= 0;
        });
        if (!shared) return;
        var d = curvedLinkPath(src.x, src.y, other.x, other.y, 28);
        resonanceGroup.appendChild(svgEl("path", { d: d, class: "stk-link-resonance" }));
      });
    }

    function refreshHighlights() {
      var focusId = state.hoveredId || state.selectedId;
      var focusSkill = focusId ? skillById[focusId] : null;
      var hasFilter = state.filter !== "all" || state.sector !== "all" || !!state.query;
      var visibleBranches = {};

      // 更新拓扑节点
      allSkills.forEach(function (s) {
        var entry = nodeDomMap[s.id];
        if (!entry) return;
        var matched = matchesSkill(s);
        if (matched) visibleBranches[s.branchKey] = true;

        var isSel = s.id === state.selectedId;
        var isHot = focusId === s.id;
        var isSameBranchAsFocus = focusSkill && s.branchKey === focusSkill.branchKey;

        var dim = false;
        if (!matched) {
          dim = true;
        } else if (focusId && !isHot && !isSameBranchAsFocus) {
          dim = true;
        }

        entry.el.classList.toggle("is-selected", isSel);
        entry.el.classList.toggle("is-dim", dim);
        entry.el.classList.toggle("is-match", !!state.query && matched);

        var links = linkDomMap[s.id] || [];
        links.forEach(function (lk) {
          lk.classList.toggle("is-hot", isHot);
          lk.classList.toggle("is-dim", dim || (!!focusId && !isHot));
        });
      });

      // 更新分支 Hub 和总线
      branches.forEach(function (b) {
        var hubEl = hubDomMap[b.key];
        var buses = busDomMap[b.key] || [];
        var isFocusBranch = (focusSkill && focusSkill.branchKey === b.key) || state.sector === b.key;
        var isDim = (hasFilter && !visibleBranches[b.key]) || (!!focusSkill && focusSkill.branchKey !== b.key);

        if (hubEl) {
          hubEl.classList.toggle("is-dim", isDim);
          hubEl.classList.toggle("is-focused", state.sector === b.key);
        }
        buses.forEach(function (bus) {
          bus.classList.toggle("is-hot", isFocusBranch);
          bus.classList.toggle("is-dim", isDim);
        });
      });

      drawResonanceLinks(focusId);

      // 同步更新战术矩阵卡片筛选
      var matrixCards = root.querySelectorAll(".stk-card");
      var matrixVisibleCount = 0;
      for (var c = 0; c < matrixCards.length; c++) {
        var card = matrixCards[c];
        var cid = card.getAttribute("data-id");
        var sk = skillById[cid];
        var keep = sk ? matchesSkill(sk) : true;
        card.classList.toggle("is-hidden", !keep);
        if (keep) matrixVisibleCount++;
      }

      var blocks = root.querySelectorAll(".stk-sector-block");
      for (var bl = 0; bl < blocks.length; bl++) {
        var hasCard = blocks[bl].querySelector(".stk-card:not(.is-hidden)");
        blocks[bl].style.display = hasCard ? "" : "none";
      }

      var emptyBox = root.querySelector(".stk-matrix-empty");
      if (emptyBox) emptyBox.hidden = matrixVisibleCount > 0;
    }

    /* ---------------- 5. 全息档案终端（详情 / 总览 / 抽屉） ---------------- */

    function renderDossier(skill) {
      if (!dossier || !skill) return;
      var br = branchByKey[skill.branchKey];
      var idx = allSkills.indexOf(skill) + 1;

      dossier.style.setProperty("--dd-a", skill.color || "#5fb2e8");
      dossier.style.setProperty("--dd-b", skill.color2 || "#9fd6f5");

      var idEl = dossier.querySelector(".stk-dossier-id");
      if (idEl) {
        idEl.textContent = "NODE #" + (idx < 10 ? "0" : "") + idx + " / " + allSkills.length + " // LOCKED";
      }

      var secEl = dossier.querySelector(".stk-dd-sector");
      if (secEl) {
        secEl.textContent =
          "SEC-0" + ((br ? br.index : 0) + 1) + " // " + (skill.branchEn || "") + " · " + (skill.branchName || "");
      }

      var iconFrame = dossier.querySelector(".stk-dd-icon-frame");
      if (iconFrame) {
        var imgEl = iconFrame.querySelector("img");
        if (!imgEl) {
          imgEl = document.createElement("img");
          iconFrame.insertBefore(imgEl, iconFrame.firstChild);
        }
        imgEl.removeAttribute("data-lazy-src");
        imgEl.removeAttribute("onerror");
        imgEl.style.visibility = "";
        imgEl.src = skill.displayIcon || skill.icon || "";
        imgEl.alt = skill.name;
      }

      var nameEl = dossier.querySelector(".stk-dd-name");
      if (nameEl) nameEl.textContent = skill.name;

      var stEl = dossier.querySelector(".stk-dd-state");
      if (stEl) {
        stEl.className = "stk-dd-state st-" + skill.state;
        stEl.textContent = (STATE_CODE[skill.state] || "LOCKED") + " · " + (STATE_TEXT[skill.state] || "");
      }

      var sinceEl = dossier.querySelector(".stk-dd-since");
      if (sinceEl) {
        if (skill.since && skill.since !== "—") {
          sinceEl.style.display = "";
          sinceEl.textContent = "SINCE " + skill.since;
        } else {
          sinceEl.style.display = "none";
        }
      }

      var lvTextEl = dossier.querySelector(".stk-dd-lv-text");
      if (lvTextEl) {
        lvTextEl.textContent = "LV." + skill.level + " · " + (LV_TEXT[skill.level - 1] || "未入门");
      }

      var segs = dossier.querySelectorAll(".stk-dd-segments span");
      for (var i = 0; i < segs.length; i++) {
        segs[i].classList.toggle("is-on", i < skill.level);
      }

      var descEl = dossier.querySelector(".stk-dd-desc");
      if (descEl) descEl.textContent = skill.desc || "暂无档案记录。";

      var tagsWrap = dossier.querySelector(".stk-dd-tags");
      if (tagsWrap) {
        tagsWrap.innerHTML = "";
        (skill.tags || []).forEach(function (t) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "stk-dd-tag";
          btn.textContent = "# " + t;
          btn.title = "按标签「" + t + "」检索技能";
          btn.addEventListener("click", function () {
            setQuery(t);
          });
          tagsWrap.appendChild(btn);
        });
      }

      dossier.setAttribute("data-mode", "detail");
    }

    function openDrawer() {
      if (dossier) dossier.setAttribute("data-drawer", "open");
      if (dossierBackdrop) dossierBackdrop.classList.add("is-open");
    }

    function closeDrawer() {
      if (dossier) dossier.setAttribute("data-drawer", "closed");
      if (dossierBackdrop) dossierBackdrop.classList.remove("is-open");
    }

    function selectSkill(id, opts) {
      var skill = skillById[id];
      if (!skill) return;
      opts = opts || {};
      state.selectedId = id;
      hideHoverTip();
      renderDossier(skill);
      if (state.view === "matrix" || opts.openDrawer) {
        openDrawer();
      }
      if (opts.panToNode && state.view === "nexus" && nodeDomMap[id]) {
        var nd = nodeDomMap[id].node;
        focusWorldPoint(nd.x, nd.y, 1.32);
      }
      refreshHighlights();
    }

    function clearSelection(alsoCloseDrawer) {
      state.selectedId = null;
      if (dossier) {
        dossier.setAttribute("data-mode", "overview");
        var idEl = dossier.querySelector(".stk-dossier-id");
        if (idEl) idEl.textContent = "TERMINAL // OVERVIEW";
      }
      if (alsoCloseDrawer) closeDrawer();
      refreshHighlights();
    }

    /* ---------------- 6. 分支聚焦 / 筛选 / 搜索 / 视图切换 ---------------- */

    function focusSector(sectorKey) {
      state.sector = sectorKey || "all";
      var pills = root.querySelectorAll(".stk-sector-pill");
      for (var i = 0; i < pills.length; i++) {
        pills[i].classList.toggle("is-active", pills[i].getAttribute("data-sector") === state.sector);
      }

      if (state.view === "nexus") {
        if (state.sector === "all") {
          fitView(true);
        } else {
          // 计算该分支所有节点和 Hub 的视觉质心，平滑聚焦
          var pts = [];
          layout.hubs.forEach(function (h) {
            if (h.key === state.sector) pts.push({ x: h.x, y: h.y });
          });
          layout.nodes.forEach(function (n) {
            if (n.branch.key === state.sector) pts.push({ x: n.x, y: n.y });
          });
          if (pts.length) {
            var sx = 0;
            var sy = 0;
            pts.forEach(function (p) {
              sx += p.x;
              sy += p.y;
            });
            focusWorldPoint(sx / pts.length, sy / pts.length, 1.36);
          }
        }
      }
      refreshHighlights();
    }

    function setFilter(mode) {
      state.filter = mode || "all";
      var chips = root.querySelectorAll(".stk-chip");
      for (var i = 0; i < chips.length; i++) {
        chips[i].classList.toggle("is-active", chips[i].getAttribute("data-filter") === state.filter);
      }
      refreshHighlights();
    }

    function setQuery(q) {
      state.query = (q || "").trim();
      if (searchInput && searchInput.value !== state.query) searchInput.value = state.query;
      if (searchClear) searchClear.hidden = !state.query;
      refreshHighlights();
    }

    function setView(view) {
      state.view = view === "matrix" ? "matrix" : "nexus";
      root.setAttribute("data-view", state.view);
      var btns = root.querySelectorAll(".stk-view-btn");
      for (var i = 0; i < btns.length; i++) {
        var active = btns[i].getAttribute("data-view-set") === state.view;
        btns[i].classList.toggle("is-active", active);
        btns[i].setAttribute("aria-selected", active ? "true" : "false");
      }
      closeDrawer();
      if (state.view === "nexus") {
        requestAnimationFrame(function () {
          fitView(false);
        });
      }
    }

    function stepSkill(dir) {
      var list = allSkills.filter(matchesSkill);
      if (!list.length) list = allSkills;
      if (!list.length) return;
      var idx = -1;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === state.selectedId) {
          idx = i;
          break;
        }
      }
      var nextIdx = idx < 0 ? 0 : (idx + dir + list.length) % list.length;
      selectSkill(list[nextIdx].id, { panToNode: state.view === "nexus", openDrawer: state.view === "matrix" });
    }

    function randomJump() {
      var list = allSkills.filter(matchesSkill);
      if (!list.length) list = allSkills;
      if (!list.length) return;
      var pool = list.length > 1 ? list.filter(function (s) { return s.id !== state.selectedId; }) : list;
      var picked = pool[Math.floor(Math.random() * pool.length)];
      if (picked) {
        selectSkill(picked.id, { panToNode: true, openDrawer: state.view === "matrix" });
      }
    }

    /* ---------------- 7. 绑定交互事件 ---------------- */

    on(root, "click", function (e) {
      var viewBtn = e.target.closest ? e.target.closest(".stk-view-btn") : null;
      if (viewBtn) {
        setView(viewBtn.getAttribute("data-view-set"));
        return;
      }

      var chip = e.target.closest ? e.target.closest(".stk-chip") : null;
      if (chip) {
        setFilter(chip.getAttribute("data-filter"));
        return;
      }

      var secPill = e.target.closest ? e.target.closest(".stk-sector-pill") : null;
      if (secPill) {
        focusSector(secPill.getAttribute("data-sector"));
        return;
      }

      var ovBr = e.target.closest ? e.target.closest(".stk-ov-branch") : null;
      if (ovBr) {
        focusSector(ovBr.getAttribute("data-focus-branch"));
        return;
      }

      var zoomBtn = e.target.closest ? e.target.closest(".stk-zoom-btn") : null;
      if (zoomBtn) {
        var act = zoomBtn.getAttribute("data-zoom");
        if (act === "in") zoomAroundCenter(1.24);
        else if (act === "out") zoomAroundCenter(0.8);
        else {
          clearSelection(false);
          focusSector("all");
        }
        return;
      }

      var rndBtn = e.target.closest ? e.target.closest(".stk-btn-random") : null;
      if (rndBtn) {
        randomJump();
        return;
      }

      var resetInline = e.target.closest ? e.target.closest(".stk-reset-inline") : null;
      if (resetInline) {
        setFilter("all");
        setQuery("");
        focusSector("all");
        return;
      }

      var card = e.target.closest ? e.target.closest(".stk-card") : null;
      if (card) {
        selectSkill(card.getAttribute("data-id"), { openDrawer: true });
        return;
      }

      var navBtn = e.target.closest ? e.target.closest(".stk-nav-btn") : null;
      if (navBtn) {
        var step = Number(navBtn.getAttribute("data-step")) || 0;
        if (step === 0) {
          clearSelection(state.view === "matrix");
        } else {
          stepSkill(step);
        }
        return;
      }

      if (e.target.closest && e.target.closest(".stk-dossier-close")) {
        clearSelection(true);
        return;
      }

      if (e.target === dossierBackdrop) {
        closeDrawer();
      }
    });

    on(searchInput, "input", function () {
      setQuery(searchInput.value);
    });

    on(searchClear, "click", function () {
      setQuery("");
      if (searchInput) searchInput.focus();
    });

    on(document, "keydown", function (e) {
      if (e.key === "Escape") {
        if (state.view === "matrix" && dossier && dossier.getAttribute("data-drawer") === "open") {
          closeDrawer();
        } else if (state.selectedId) {
          clearSelection(false);
        }
      }
    });

    var resizeTimer = null;
    on(window, "resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (state.view === "nexus") fitView(false);
      }, 140);
    });

    /* ---------------- 8. 首次启动与进场微动效 ---------------- */

    // 还原被主题 lazyload 过滤改写为占位图的 SSR 技能图标
    var ssrIconHosts = root.querySelectorAll("[data-icon-src]");
    for (var ih = 0; ih < ssrIconHosts.length; ih++) {
      var host = ssrIconHosts[ih];
      var realIcon = host.getAttribute("data-icon-src");
      if (!realIcon) continue;
      var existingImg = host.querySelector("img");
      if (!existingImg) {
        existingImg = document.createElement("img");
        host.appendChild(existingImg);
      }
      existingImg.removeAttribute("data-lazy-src");
      existingImg.removeAttribute("onerror");
      existingImg.style.visibility = "";
      existingImg.src = realIcon;
    }

    buildTopology();
    renderRadar(radarSvg, branches, function (branchKey) {
      if (state.view !== "nexus") setView("nexus");
      focusSector(state.sector === branchKey ? "all" : branchKey);
    });

    fitView(false);
    refreshHighlights();

    // 进度条柔和进场
    var heroFill = root.querySelector(".stk-hero-fill");
    if (heroFill) {
      var targetPct = heroFill.getAttribute("data-target") || "0";
      heroFill.style.width = "0%";
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          heroFill.style.width = targetPct + "%";
        });
      });
    }

    activeCleanup = function () {
      if (animRaf) cancelAnimationFrame(animRaf);
      clearTimeout(resizeTimer);
      listeners.forEach(function (off) {
        off();
      });
      listeners = [];
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }

  document.addEventListener("pjax:complete", mount);
})();
