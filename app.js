(function () {
  "use strict";
  const C = window.DASH_CONFIG;
  const $ = (id) => document.getElementById(id);
  const TF_LABEL = { 5: "5m", 15: "15m", 30: "30m", 45: "45m", 60: "1h", 240: "4h", 1440: "1D" };
  const tfLabel = (m) => TF_LABEL[m] || m + "m";
  let state = { trades: [], charts: {}, decisions: [], prices: {}, eqMode: "live", shown: 50, strat: "follow", allTrades: [] };
  let eqChart, rankChart, vsChart;

  // ---------- helpers ----------
  function csvUrl(gid) {
    return "https://docs.google.com/spreadsheets/d/e/" + C.publishedId + "/pub?single=true&output=csv&gid=" + gid + "&t=" + Date.now();
  }
  function parseCSV(text) {
    const rows = []; let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; }
      else if (c !== "\r") f += c;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  const num = (s) => { if (s == null || s === "" || s === "-") return null; const n = parseFloat(String(s).replace(/[$,%\s]/g, "")); return isNaN(n) ? null : n; };
  const money = (n, sign = true) => n == null ? "–" : (n < 0 ? "−$" : (sign && n > 0 ? "+$" : "$")) + Math.abs(n).toFixed(2);
  const money0 = (n) => n == null ? "–" : (n < 0 ? "−$" : n > 0 ? "+$" : "$") + Math.abs(n).toFixed(0);
  const pct = (n) => n == null ? "–" : (n * 100).toFixed(1) + "%";
  const cls = (n) => n > 0 ? "pos" : n < 0 ? "neg" : "";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  function parseTime(s) {
    if (!s) return null;
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return new Date(+m[3], +m[1] - 1, +m[2], +m[4], +m[5], +(m[6] || 0));
    m = s.match(/^(\d{1,2})-(\w{3})-(\d{4})\s+(\d{1,2}):(\d{2})/);
    if (m) return new Date(+m[3], MON[m[2]], +m[1], +m[4], +m[5]);
    const d = new Date(s); return isNaN(d) ? null : d;
  }
  const fmtTime = (d) => d ? d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "–";
  const coinOf = (sym) => String(sym).replace(/^.*:/, "").replace(/USDT$|USD$/, "");
  const key = (coin, tf) => coin + "|" + tf;

  async function fetchCSV(gid) {
    const r = await fetch(csvUrl(gid), { cache: "no-store" });
    if (!r.ok) throw new Error("Sheet tab " + gid + " returned " + r.status);
    return parseCSV(await r.text());
  }

  // ---------- load ----------
  async function load() {
    $("updated").textContent = "Updating…";
    try {
      const [sb, dec, ...tabs] = await Promise.all([
        fetchCSV(C.scoreboardGid), fetchCSV(C.decisionsGid), ...C.TRADE_TABS.map((t) => fetchCSV(t.gid))
      ]);
      // scoreboard: status per chart
      const charts = {};
      for (const r of sb) {
        if (!/USDT|USD|:/.test(r[0] || "") || !r[1]) continue;
        const coin = coinOf(r[0]);
        const tf = { "5m": 5, "15m": 15, "30m": 30, "45m": 45, "1h": 60 }[r[1]] || num(r[12]) || parseInt(r[1]);
        charts[key(coin, tf)] = { coin, tf, on: String(r[2]).trim().toUpperCase() === "ON" };
      }
      // trades
      const trades = [];
      tabs.forEach((rows, i) => {
        const tf = C.TRADE_TABS[i].tf;
        rows.slice(1).forEach((r) => {
          if (!r[0] || !r[2]) return;
          const coin = coinOf(r[2]);
          const t = {
            id: r[0], side: (r[1] || "").toUpperCase(), symbol: r[2], coin, tf,
            entryTime: parseTime(r[4]), entry: num(r[5]), exitTime: parseTime(r[6]), exit: num(r[7]),
            move: num(r[8]), pnl: num(r[9]), result: (r[10] || "").toUpperCase(), status: (r[11] || "").toLowerCase()
          };
          if (!charts[key(coin, tf)]) charts[key(coin, tf)] = { coin, tf, on: false };
          t.live = charts[key(coin, tf)].on;
          trades.push(t);
        });
      });
      state.allTrades = trades; state.charts = charts; applyStrategy();
      state.decisions = dec.slice(1).filter((r) => r[0]);
      await loadPrices();
      render();
      $("error").hidden = true;
      $("updated").textContent = "Updated " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      $("error").hidden = false;
      $("error").textContent = "Could not load the sheet: " + e.message;
      $("updated").textContent = "Update failed";
    }
  }

  async function loadPrices() {
    const syms = [...new Set(state.allTrades.filter((t) => t.status === "open" && /BINANCE/i.test(t.symbol)).map((t) => t.symbol.replace(/^.*:/, "")))];
    if (!syms.length || !C.livePriceUrl) return;
    try {
      const r = await fetch(C.livePriceUrl + "?symbols=" + encodeURIComponent(JSON.stringify(syms)));
      const j = await r.json();
      (Array.isArray(j) ? j : []).forEach((p) => (state.prices[p.symbol] = parseFloat(p.price)));
    } catch (e) { /* prices optional */ }
  }

  // Reverse HADC: same alerts, opposite side. Move flips sign; fees still apply.
  function flip(t) {
    const r = Object.assign({}, t);
    r.side = t.side === "LONG" ? "SHORT" : t.side === "SHORT" ? "LONG" : t.side;
    r.move = t.move == null ? null : -t.move;
    if (t.status === "closed" && t.move != null) {
      r.pnl = +((r.move / 100) * C.tradeSize - C.feePerTrade).toFixed(2);
      r.result = r.pnl > 0 ? "WIN" : "LOSS";
    } else { r.pnl = null; r.result = ""; }
    return r;
  }
  const cmpStart = () => parseTime(C.compareFrom);
  const since = (list) => { const s = cmpStart(); return s ? list.filter((t) => t.entryTime && t.entryTime >= s) : list; };
  function applyStrategy() {
    // Follow shows everything since the fresh start; Reverse only exists from compareFrom.
    state.trades = state.strat === "reverse" ? since(state.allTrades).map(flip) : state.allTrades;
    const s = cmpStart();
    $("strat-note").textContent = state.strat === "reverse"
      ? "Reversed calls, trades opened since " + fmtTime(s)
      : "HADC's own calls, all trades since the fresh start on 22 Dec";
    document.body.classList.toggle("rev", state.strat === "reverse");
  }

  function unreal(t) {
    const p = state.prices[t.symbol.replace(/^.*:/, "")];
    if (p == null || !t.entry) return null;
    const mv = t.side === "LONG" ? (p - t.entry) / t.entry : (t.entry - p) / t.entry;
    return { price: p, move: mv, pnl: mv * C.tradeSize - C.feePerTrade };
  }

  // ---------- render ----------
  function stats(list) {
    const closed = list.filter((t) => t.status === "closed" && t.pnl != null);
    const wins = closed.filter((t) => t.pnl > 0).length;
    const pnl = closed.reduce((a, t) => a + t.pnl, 0);
    const gw = closed.filter((t) => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
    const gl = -closed.filter((t) => t.pnl < 0).reduce((a, t) => a + t.pnl, 0);
    return { closed: closed.length, wins, pnl, wr: closed.length ? wins / closed.length : null, pf: gl ? gw / gl : null,
      avgW: wins ? gw / wins : null, avgL: closed.length - wins ? -gl / (closed.length - wins) : null };
  }

  function render() {
    const live = state.trades.filter((t) => t.live);
    const sL = stats(live), sA = stats(state.trades);
    const open = state.trades.filter((t) => t.status === "open");
    const ur = open.map(unreal).filter(Boolean).reduce((a, u) => a + u.pnl, 0);
    const nLive = Object.values(state.charts).filter((c) => c.on).length;
    const nAll = Object.keys(state.charts).length;
    $("kpis").innerHTML = [
      ["Live P&L after fees", money(sL.pnl), cls(sL.pnl), sL.closed + " closed trades on " + nLive + " live charts"],
      ["Win rate", pct(sL.wr), "", sL.wins + " wins · " + (sL.closed - sL.wins) + " losses"],
      ["Profit factor", sL.pf == null ? "–" : sL.pf.toFixed(2), sL.pf >= 1 ? "pos" : sL.pf ? "neg" : "", "Avg win " + money(sL.avgW) + " · avg loss " + money(sL.avgL)],
      ["Open trades", String(open.length), "", "Unrealised " + money(ur)],
      ["All charts incl. paused", money(sA.pnl), cls(sA.pnl), sA.closed + " trades incl. " + (nAll - nLive) + " paused charts"]
    ].map(([l, v, c, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`).join("");
    renderVs(); renderHeat(); renderEquity(); renderRanking(); renderOpen(open); renderFilters(); renderTrades(); renderDecisions();
  }

  function summary(list) {
    const live = list.filter((t) => t.live);
    const s = stats(live);
    const open = live.filter((t) => t.status === "open");
    const ur = open.map(unreal).filter(Boolean).reduce((a, u) => a + u.pnl, 0);
    return Object.assign(s, { open: open.length, ur, total: s.pnl + ur });
  }
  function renderVs() {
    const base = since(state.allTrades);
    const F = summary(base), R = summary(base.map(flip));
    const s = cmpStart();
    $("vs-note").textContent = "Live charts only · trades opened since " + fmtTime(s) + " · open trades marked to Binance";
    const lead = F.total === R.total ? "" : F.total > R.total ? "f" : "r";
    const col = (name, x, k, sub) => `<div class="vs-col ${lead === k ? "lead" : ""}">
      <h3>${name}${lead === k ? '<span class="badge">Ahead</span>' : ""}</h3>
      <div class="muted small">${sub}</div>
      <div class="big ${cls(x.pnl)}">${money(x.pnl)}</div>
      <dl><dt>Closed trades</dt><dd>${x.closed}</dd>
      <dt>Win rate</dt><dd>${pct(x.wr)}</dd>
      <dt>Profit factor</dt><dd>${x.pf == null ? "–" : x.pf.toFixed(2)}</dd>
      <dt>Open now</dt><dd>${x.open} · <span class="${cls(x.ur)}">${money(x.ur)}</span></dd>
      <dt>Incl. open</dt><dd class="${cls(x.total)}">${money(x.total)}</dd></dl></div>`;
    $("vs").innerHTML = col("Follow HADC", F, "f", "Take each call as given") + col("Reverse HADC", R, "r", "Take the opposite side");
    const a = series(base.filter((t) => t.live)), b = series(base.filter((t) => t.live).map(flip));
    const xs = [...new Set([...a, ...b].map((p) => +p.x))].sort((p, q) => p - q);
    const at = (pts) => { let i = 0, v = 0; return xs.map((x) => { while (i < pts.length && +pts[i].x <= x) v = pts[i++].y; return v; }); };
    const labels = ["Start"].concat(xs.map((x) => fmtTime(new Date(x))));
    if (vsChart) vsChart.destroy();
    vsChart = new Chart($("vs-equity"), {
      type: "line",
      data: { labels, datasets: [
        { label: "Follow HADC", data: [0].concat(at(a)), borderColor: "#38bdf8", stepped: true, pointRadius: 0, borderWidth: 2 },
        { label: "Reverse HADC", data: [0].concat(at(b)), borderColor: "#a78bfa", stepped: true, pointRadius: 0, borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: tickColor, boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => c.dataset.label + " " + money(c.parsed.y) } } },
        scales: { x: { ticks: { color: tickColor, maxTicksLimit: 6 }, grid: { color: gridColor } },
          y: { ticks: { color: tickColor, callback: (v) => "$" + v }, grid: { color: gridColor } } } }
    });
  }

  function renderHeat() {
    const coins = [], tfs = new Set();
    Object.values(state.charts).forEach((c) => { if (!coins.includes(c.coin)) coins.push(c.coin); tfs.add(c.tf); });
    const tfList = [...tfs].sort((a, b) => a - b);
    let h = "<tr><th></th>" + tfList.map((t) => `<th>${tfLabel(t)}</th>`).join("") + "</tr>";
    for (const coin of coins) {
      h += `<tr><th class="coin">${esc(coin)}</th>`;
      for (const tf of tfList) {
        const ch = state.charts[key(coin, tf)];
        if (!ch) { h += `<td class="c-na">·</td>`; continue; }
        const list = state.trades.filter((t) => t.coin === coin && t.tf === tf);
        const s = stats(list), op = list.filter((t) => t.status === "open").length;
        let c = !ch.on ? "c-off" : s.closed === 0 ? "c-new" : s.pnl >= 0 ? "c-pos" : "c-neg";
        const main = s.closed ? money0(s.pnl) : op ? "open" : "new";
        const sub = s.closed ? s.closed + " · " + Math.round(s.wr * 100) + "%" : op ? op + " open" : "waiting";
        h += `<td class="${c}" data-coin="${esc(coin)}" data-tf="${tf}" title="${esc(coin)} ${tfLabel(tf)}: ${s.closed} closed, ${op} open">${main}<span class="sub">${sub}</span></td>`;
      }
      h += "</tr>";
    }
    $("heat").innerHTML = h;
  }

  function series(list) {
    const closed = list.filter((t) => t.status === "closed" && t.pnl != null && t.exitTime).sort((a, b) => a.exitTime - b.exitTime);
    let run = 0; return closed.map((t) => { run += t.pnl; return { x: t.exitTime, y: +run.toFixed(2) }; });
  }

  const gridColor = "rgba(142,152,189,.12)", tickColor = "#8e98bd";
  function renderEquity() {
    const list = state.eqMode === "live" ? state.trades.filter((t) => t.live) : state.trades;
    const pts = series(list);
    const labels = pts.map((p) => fmtTime(p.x)), data = pts.map((p) => p.y);
    const last = data.length ? data[data.length - 1] : 0;
    const col = last >= 0 ? "#22c55e" : "#f43f5e";
    if (eqChart) eqChart.destroy();
    eqChart = new Chart($("equity"), {
      type: "line",
      data: { labels, datasets: [{ data, borderColor: col, backgroundColor: col + "22", fill: true, tension: .25, pointRadius: 0, borderWidth: 2 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (c) => "Cumulative " + money(c.parsed.y) } } },
        scales: { x: { ticks: { color: tickColor, maxTicksLimit: 6 }, grid: { color: gridColor } },
          y: { ticks: { color: tickColor, callback: (v) => "$" + v }, grid: { color: gridColor } } } }
    });
  }

  function renderRanking() {
    const rows = Object.values(state.charts).map((c) => {
      const s = stats(state.trades.filter((t) => t.coin === c.coin && t.tf === c.tf));
      return { label: c.coin + " " + tfLabel(c.tf) + (c.on ? "" : " (paused)"), pnl: s.pnl, n: s.closed };
    }).filter((r) => r.n > 0).sort((a, b) => b.pnl - a.pnl);
    if (rankChart) rankChart.destroy();
    rankChart = new Chart($("ranking"), {
      type: "bar",
      data: { labels: rows.map((r) => r.label), datasets: [{ data: rows.map((r) => +r.pnl.toFixed(2)),
        backgroundColor: rows.map((r) => r.pnl >= 0 ? "#22c55eaa" : "#f43f5eaa"), borderRadius: 4 }] },
      options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (c) => money(c.parsed.x) + " over " + rows[c.dataIndex].n + " trades" } } },
        scales: { x: { ticks: { color: tickColor, callback: (v) => "$" + v }, grid: { color: gridColor } },
          y: { ticks: { color: tickColor, font: { size: 11 } }, grid: { display: false } } } }
    });
  }

  function renderOpen(open) {
    if (!open.length) { $("open").innerHTML = `<tr><td class="empty">No open trades right now</td></tr>`; return; }
    open.sort((a, b) => (b.entryTime || 0) - (a.entryTime || 0));
    $("open").innerHTML = "<tr><th>Chart</th><th>Side</th><th>Opened</th><th class='num'>Entry</th><th class='num'>Now</th><th class='num'>Move</th><th class='num'>Unrealised</th></tr>" +
      open.map((t) => { const u = unreal(t);
        return `<tr><td>${esc(t.coin)} ${tfLabel(t.tf)} ${t.live ? "" : "<span class='tag paused'>paused</span>"}</td>
        <td><span class="tag ${t.side === "LONG" ? "long" : "short"}">${t.side}</span></td><td>${fmtTime(t.entryTime)}</td>
        <td class="num">${t.entry ?? "–"}</td><td class="num">${u ? u.price : "–"}</td>
        <td class="num ${u ? cls(u.move) : ""}">${u ? (u.move * 100).toFixed(2) + "%" : "–"}</td>
        <td class="num ${u ? cls(u.pnl) : ""}">${u ? money(u.pnl) : "–"}</td></tr>`; }).join("");
  }

  function renderFilters() {
    const coins = [...new Set(state.trades.map((t) => t.coin))].sort();
    const tfs = [...new Set(state.trades.map((t) => t.tf))].sort((a, b) => a - b);
    const keep = (id, html) => { const v = $(id).value; $(id).innerHTML = html; if ([...$(id).options].some((o) => o.value === v)) $(id).value = v; };
    keep("f-coin", `<option value="">All coins</option>` + coins.map((c) => `<option>${c}</option>`).join(""));
    keep("f-tf", `<option value="">All timeframes</option>` + tfs.map((t) => `<option value="${t}">${tfLabel(t)}</option>`).join(""));
  }

  function renderTrades() {
    const fc = $("f-coin").value, ft = $("f-tf").value, fr = $("f-res").value, fl = $("f-live").value;
    let list = state.trades.filter((t) => (!fc || t.coin === fc) && (!ft || t.tf === +ft) && (!fl || t.live) &&
      (!fr || (fr === "open" ? t.status === "open" : t.result === fr)));
    list.sort((a, b) => (b.exitTime || b.entryTime || 0) - (a.exitTime || a.entryTime || 0));
    const s = stats(list);
    $("trades-sum").innerHTML = `${list.length} trades · ${s.closed} closed · win rate ${pct(s.wr)} · P&L after fees <b class="${cls(s.pnl)}">${money(s.pnl)}</b>`;
    const rows = list.slice(0, state.shown);
    $("trades").innerHTML = rows.length ? "<tr><th>Chart</th><th>Side</th><th>Entry</th><th>Exit</th><th class='num'>Entry price</th><th class='num'>Exit price</th><th class='num'>Move</th><th class='num'>P&L</th></tr>" +
      rows.map((t) => `<tr><td>${esc(t.coin)} ${tfLabel(t.tf)} ${t.live ? "" : "<span class='tag paused'>paused</span>"}</td>
        <td><span class="tag ${t.side === "LONG" ? "long" : "short"}">${t.side}</span></td>
        <td>${fmtTime(t.entryTime)}</td><td>${t.status === "open" ? "<i class='muted'>open</i>" : fmtTime(t.exitTime)}</td>
        <td class="num">${t.entry ?? "–"}</td><td class="num">${t.exit ?? "–"}</td>
        <td class="num ${cls(t.move)}">${t.move == null ? "–" : t.move.toFixed(2) + "%"}</td>
        <td class="num ${cls(t.pnl)}">${money(t.pnl)}</td></tr>`).join("") : `<tr><td class="empty">No trades match</td></tr>`;
    $("more").hidden = list.length <= state.shown;
  }

  function renderDecisions() {
    const d = state.decisions.slice().reverse();
    $("decisions").innerHTML = d.map((r) => `<li><div class="d-h"><span class="muted small">${esc(r[0])}</span>
      <span class="d-a">${esc(r[1])}</span><span class="d-w">${esc(r[2])}${r[3] || r[4] ? " · " + esc(r[3]) + " → " + esc(r[4]) : ""}</span></div>
      <div class="d-e">${esc(r[5])}</div></li>`).join("");
  }

  // ---------- events ----------
  $("refresh").addEventListener("click", load);
  ["f-coin", "f-tf", "f-res", "f-live"].forEach((id) => $(id).addEventListener("change", () => { state.shown = 50; renderTrades(); }));
  $("more").addEventListener("click", () => { state.shown += 100; renderTrades(); });
  document.querySelectorAll("[data-eq]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-eq]").forEach((x) => x.classList.toggle("on", x === b));
    state.eqMode = b.dataset.eq; renderEquity();
  }));
  document.querySelectorAll("[data-strat]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-strat]").forEach((x) => x.classList.toggle("on", x === b));
    state.strat = b.dataset.strat; state.shown = 50; applyStrategy(); render();
  }));
  $("heat").addEventListener("click", (e) => {
    const td = e.target.closest("td[data-coin]"); if (!td) return;
    $("f-coin").value = td.dataset.coin; $("f-tf").value = td.dataset.tf; $("f-res").value = ""; $("f-live").value = "";
    state.shown = 50; renderTrades();
    $("trades").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  $("title").textContent = C.title; document.title = C.title; $("subtitle").textContent = C.subtitle;
  if (window.Chart) { Chart.defaults.font.family = "Inter, system-ui, sans-serif"; Chart.defaults.color = tickColor; }
  load();
  setInterval(load, (C.refreshSeconds || 60) * 1000);
})();
