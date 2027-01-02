/* SaaS 24-Month Runway & Investor Sensitivity Matrix Engine (Zero-Backend Pure JS) */
const PRESETS = {
  seed_b2b: {
    name: "Seed B2B SaaS",
    cash: 650000,
    mrr: 28000,
    growth: 9,
    churn: 3.0,
    grossMargin: 82,
    burn: 62000,
    cac: 1800,
    arpa: 450,
    note: "Typical post-seed B2B SaaS targeting Series A milestones with disciplined OpEx and 18+ months target runway."
  },
  bootstrap_plg: {
    name: "Bootstrapped PLG",
    cash: 140000,
    mrr: 19000,
    growth: 7,
    churn: 4.5,
    grossMargin: 86,
    burn: 22000,
    cac: 320,
    arpa: 79,
    note: "Lean self-serve SaaS optimizing for default-alive break-even without raising dilutive institutional equity."
  },
  ai_wrapper: {
    name: "AI-Native Workflow SaaS",
    cash: 1200000,
    mrr: 55000,
    growth: 13,
    churn: 5.5,
    grossMargin: 68,
    burn: 118000,
    cac: 2400,
    arpa: 650,
    note: "Higher inference/API COGS (65-72% gross margin) where churn control dominates valuation multiples."
  },
  hardware_sub: {
    name: "Connected Hardware + Sub",
    cash: 900000,
    mrr: 35000,
    growth: 8,
    churn: 2.2,
    grossMargin: 58,
    burn: 85000,
    cac: 680,
    arpa: 120,
    note: "Blended hardware-plus-subscription model sensitive to gross margin and inventory working capital."
  }
};

const state = {
  presetId: "seed_b2b",
  cash: 650000,
  mrr: 28000,
  growth: 9,
  churn: 3.0,
  grossMargin: 82,
  burn: 62000,
  cac: 1800,
  arpa: 450
};

function fmtUsd(n) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `${sign}$${Math.round(abs / 1e3).toLocaleString("en-US")}k`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

function fmtUsdFull(n) {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
}

function simulate(cash0, mrr0, growthPct, churnPct, gmPct, opexMonthly) {
  const months = [];
  let cash = cash0;
  let mrr = mrr0;
  const g = growthPct / 100;
  const c = churnPct / 100;
  const gm = gmPct / 100;

  let zeroMonth = null;
  let breakEvenMonth = null;
  let minCash = cash0;
  let minCashMonth = 0;

  for (let m = 0; m <= 24; m++) {
    const grossProfit = mrr * gm;
    const netFlow = grossProfit - opexMonthly;
    if (m > 0) {
      // Net MRR growth = new expansion/growth minus logo churn
      mrr = Math.max(0, mrr * (1 + g - c));
      const gp = mrr * gm;
      const nf = gp - opexMonthly;
      cash += nf;
      if (cash < minCash) {
        minCash = cash;
        minCashMonth = m;
      }
      if (breakEvenMonth === null && nf >= 0) breakEvenMonth = m;
      if (zeroMonth === null && cash <= 0) zeroMonth = m;
      months.push({ m, mrr, grossProfit: gp, netFlow: nf, cash });
    } else {
      if (netFlow >= 0) breakEvenMonth = 0;
      months.push({ m: 0, mrr, grossProfit, netFlow, cash });
    }
  }

  const runwayMonths = zeroMonth !== null ? zeroMonth : (months[24].netFlow >= 0 ? 99 : Math.min(48, Math.round(24 + months[24].cash / Math.max(1, -months[24].netFlow))));
  const defaultAlive = zeroMonth === null && breakEvenMonth !== null;

  return { months, zeroMonth, breakEvenMonth, runwayMonths, defaultAlive, minCash, minCashMonth, endMrr: months[24].mrr, endCash: months[24].cash };
}

function calcInvestorMetrics(sim) {
  const gm = state.grossMargin / 100;
  const c = Math.max(0.005, state.churn / 100);
  const ltv = (state.arpa * gm) / c;
  const ltvCac = state.cac > 0 ? ltv / state.cac : 0;
  const cacPayback = state.arpa * gm > 0 ? state.cac / (state.arpa * gm) : 99;

  // Burn Multiple (Year-1 Net Burn / Year-1 Net New ARR)
  const yr1NetBurn = Math.max(0, state.cash - sim.months[12].cash);
  const yr1NetNewArr = Math.max(1, (sim.months[12].mrr - state.mrr) * 12);
  const burnMultiple = yr1NetBurn === 0 ? 0 : yr1NetBurn / yr1NetNewArr;

  // Rule of 40 (Annualized YoY Growth % + M12 Operating Margin %)
  const yoyGrowthPct = state.mrr > 0 ? ((sim.months[12].mrr - state.mrr) / state.mrr) * 100 : 0;
  const m12MarginPct = sim.months[12].mrr > 0 ? (sim.months[12].netFlow / sim.months[12].mrr) * 100 : -100;
  const ruleOf40 = yoyGrowthPct + m12MarginPct;

  // Fundraise Dead-Zone Date (6 months prior to cash zero)
  const raiseByMonth = sim.zeroMonth !== null ? Math.max(1, sim.zeroMonth - 6) : null;

  return { ltv, ltvCac, cacPayback, burnMultiple, ruleOf40, raiseByMonth, yoyGrowthPct };
}

function renderCashChart(sim) {
  const svg = document.getElementById("runwaySvg");
  const W = 540, H = 205;
  const padL = 60, padR = 22, padT = 20, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const cashVals = sim.months.map(x => x.cash);
  const arrVals = sim.months.map(x => x.mrr * 12);
  const maxC = Math.max(...cashVals, ...arrVals, state.cash, 50000);
  const minC = Math.min(...cashVals, 0);
  const span = Math.max(1, maxC - minC);

  const yOf = (val) => padT + plotH - ((val - minC) / span) * plotH;
  const xOf = (m) => padL + (m / 24) * plotW;

  const zeroY = yOf(0);
  const pts = sim.months.map(x => `${xOf(x.m).toFixed(1)},${yOf(x.cash).toFixed(1)}`).join(" ");
  const arrPts = sim.months.map(x => `${xOf(x.m).toFixed(1)},${yOf(x.mrr * 12).toFixed(1)}`).join(" ");

  let markerHtml = "";
  if (sim.zeroMonth !== null) {
    const zx = xOf(sim.zeroMonth);
    markerHtml = `
      <line x1="${zx.toFixed(1)}" y1="${padT}" x2="${zx.toFixed(1)}" y2="${padT + plotH}" stroke="#ef4444" stroke-width="1.3" stroke-dasharray="3,3" />
      <circle cx="${zx.toFixed(1)}" cy="${zeroY.toFixed(1)}" r="4.5" fill="#ef4444" stroke="#0b0f14" stroke-width="1.5" />
      <rect x="${Math.min(zx + 8, W - 138).toFixed(1)}" y="${Math.max(padT + 4, zeroY - 28).toFixed(1)}" width="122" height="22" rx="4" fill="#121821" stroke="#ef4444" stroke-width="1" />
      <text x="${Math.min(zx + 69, W - 77).toFixed(1)}" y="${Math.max(padT + 19, zeroY - 13).toFixed(1)}" text-anchor="middle" fill="#fecaca" font-family="monospace" font-size="10.5" font-weight="700">CASH OUT: M${sim.zeroMonth}</text>
    `;
  } else if (sim.breakEvenMonth !== null) {
    const bx = xOf(sim.breakEvenMonth);
    const by = yOf(sim.months[sim.breakEvenMonth].cash);
    markerHtml = `
      <line x1="${bx.toFixed(1)}" y1="${padT}" x2="${bx.toFixed(1)}" y2="${padT + plotH}" stroke="#10b981" stroke-width="1.3" stroke-dasharray="3,3" />
      <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="4.5" fill="#10b981" stroke="#0b0f14" stroke-width="1.5" />
      <rect x="${Math.min(bx + 8, W - 146).toFixed(1)}" y="${Math.max(padT + 4, by - 28).toFixed(1)}" width="132" height="22" rx="4" fill="#121821" stroke="#10b981" stroke-width="1" />
      <text x="${Math.min(bx + 74, W - 80).toFixed(1)}" y="${Math.max(padT + 19, by - 13).toFixed(1)}" text-anchor="middle" fill="#a7f3d0" font-family="monospace" font-size="10.5" font-weight="700">BREAK-EVEN: M${sim.breakEvenMonth}</text>
    `;
  }

  svg.innerHTML = `
    <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#1e293b" stroke-width="1" />
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#475569" stroke-width="1.5" stroke-dasharray="4,3" />
    <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#334155" stroke-width="1" />

    <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" fill="#8ea0b5" font-family="monospace" font-size="10">${fmtUsd(maxC)}</text>
    <text x="${padL - 8}" y="${(zeroY + 4).toFixed(1)}" text-anchor="end" fill="#e2e8f0" font-family="monospace" font-size="10">$0</text>
    ${minC < -1000 ? `<text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end" fill="#fca5a5" font-family="monospace" font-size="10">${fmtUsd(minC)}</text>` : ""}

    <text x="${xOf(0)}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M0</text>
    <text x="${xOf(6)}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M6</text>
    <text x="${xOf(12)}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M12</text>
    <text x="${xOf(18)}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M18</text>
    <text x="${xOf(24)}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M24</text>

    <polyline fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4,3" opacity="0.85" points="${arrPts}" />
    <polyline fill="none" stroke="${sim.zeroMonth !== null ? "#f59e0b" : "#10b981"}" stroke-width="2.6" points="${pts}" />
    ${markerHtml}
  `;
}

function renderHeatmap() {
  const tbl = document.getElementById("heatmapTable");
  const growthSteps = [Math.max(0, state.growth - 4), Math.max(0, state.growth - 2), state.growth, state.growth + 2, state.growth + 4];
  const churnSteps = [Math.max(0.5, +(state.churn - 2).toFixed(1)), Math.max(0.5, +(state.churn - 1).toFixed(1)), state.churn, +(state.churn + 1).toFixed(1), +(state.churn + 2).toFixed(1)];

  let html = `<thead><tr><th>Churn \\ Growth</th>${growthSteps.map((g, i) => `<th class="${i === 2 ? "hm-base-hdr" : ""}">${g.toFixed(0)}%/mo</th>`).join("")}</tr></thead><tbody>`;

  churnSteps.forEach((ch, rIdx) => {
    html += `<tr><th class="${rIdx === 2 ? "hm-base-hdr" : ""}">${ch.toFixed(1)}% churn</th>`;
    growthSteps.forEach((gr, cIdx) => {
      const s = simulate(state.cash, state.mrr, gr, ch, state.grossMargin, state.burn);
      let cls = "hm-red";
      let label = `${s.runwayMonths}m`;
      if (s.defaultAlive) {
        cls = "hm-green";
        label = `Alive (BE M${s.breakEvenMonth})`;
      } else if (s.runwayMonths >= 18) {
        cls = "hm-amber";
        label = `${s.runwayMonths}m`;
      } else if (s.runwayMonths >= 12) {
        cls = "hm-warn";
        label = `${s.runwayMonths}m`;
      }
      const isBase = rIdx === 2 && cIdx === 2;
      html += `<td class="${cls}${isBase ? " hm-center" : ""}">${label}</td>`;
    });
    html += `</tr>`;
  });
  html += `</tbody>`;
  tbl.innerHTML = html;
}

function renderStressCards(inv, sim) {
  const wrap = document.getElementById("stressGrid");
  const cards = [
    {
      k: "LTV : CAC RATIO",
      v: `${inv.ltvCac.toFixed(1)}x`,
      s: `LTV ${fmtUsd(inv.ltv)} vs CAC ${fmtUsd(state.cac)}`,
      ok: inv.ltvCac >= 3
    },
    {
      k: "CAC PAYBACK",
      v: `${inv.cacPayback.toFixed(1)} mo`,
      s: inv.cacPayback <= 12 ? "Venture benchmark <= 12 mo" : "Above 12-mo Series A cap",
      ok: inv.cacPayback <= 12
    },
    {
      k: "YEAR-1 BURN MULTIPLE",
      v: inv.burnMultiple === 0 ? "0.0x" : `${inv.burnMultiple.toFixed(2)}x`,
      s: inv.burnMultiple <= 1.5 ? "Top-decile capital efficiency" : "High burn per $1 Net New ARR",
      ok: inv.burnMultiple <= 1.5
    },
    {
      k: "RULE OF 40 (M12)",
      v: `${Math.round(inv.ruleOf40)}%`,
      s: `YoY Growth ${Math.round(inv.yoyGrowthPct)}% + Op Margin`,
      ok: inv.ruleOf40 >= 40
    },
    {
      k: "FUNDRAISE DEADLINE",
      v: inv.raiseByMonth ? `Month ${inv.raiseByMonth}` : "Optional",
      s: sim.defaultAlive ? "Default Alive (no forced raise)" : "Start raise >= 6 mo before zero",
      ok: sim.defaultAlive || (inv.raiseByMonth !== null && inv.raiseByMonth >= 12)
    }
  ];

  wrap.innerHTML = cards.map(c => `
    <div class="kpi-card" style="border-color:${c.ok ? "rgba(16,185,129,0.38)" : "rgba(245,158,11,0.42)"};">
      <div class="kpi-label">${c.k}</div>
      <div class="kpi-val" style="font-size:17px;color:${c.ok ? "var(--green)" : "#fde68a"};">${c.v}</div>
      <div class="kpi-sub">${c.s}</div>
    </div>
  `).join("");
}

function buildBoardMarkdown() {
  const sim = simulate(state.cash, state.mrr, state.growth, state.churn, state.grossMargin, state.burn);
  const inv = calcInvestorMetrics(sim);
  return [
    `# 24-Month SaaS Runway & Investor Stress-Test Summary`,
    ``,
    `- **Starting Cash**: ${fmtUsdFull(state.cash)} | **Starting MRR**: ${fmtUsdFull(state.mrr)} (${fmtUsdFull(state.mrr * 12)} ARR)`,
    `- **Monthly New Growth**: ${state.growth}% | **Monthly Logo Churn**: ${state.churn}% | **Gross Margin**: ${state.grossMargin}%`,
    `- **Monthly Operating Burn (OpEx)**: ${fmtUsdFull(state.burn)} | **ARPA**: ${fmtUsdFull(state.arpa)} | **CAC**: ${fmtUsdFull(state.cac)}`,
    ``,
    `## Key Forecast Outputs`,
    `- **Status**: ${sim.defaultAlive ? `DEFAULT ALIVE (Break-even at Month ${sim.breakEvenMonth}, Cash trough ${fmtUsdFull(sim.minCash)} in M${sim.minCashMonth})` : `DEFAULT DEAD (Cash runs out in Month ${sim.zeroMonth || sim.runwayMonths})`}`,
    `- **Month-24 Projected ARR**: ${fmtUsdFull(sim.endMrr * 12)} | **Month-24 Ending Cash**: ${fmtUsdFull(sim.endCash)}`,
    `- **LTV : CAC**: ${inv.ltvCac.toFixed(1)}x | **CAC Payback**: ${inv.cacPayback.toFixed(1)} months`,
    `- **Year-1 Burn Multiple**: ${inv.burnMultiple.toFixed(2)}x | **Rule of 40 (M12)**: ${Math.round(inv.ruleOf40)}%`,
    `- **Recommended Fundraise Launch**: ${inv.raiseByMonth ? `No later than Month ${inv.raiseByMonth}` : "Optional (self-sustaining)"}`,
    ``,
    `---`,
    `Generated via Yu Chen SaaS Runway Sensitivity Tool: https://666346.github.io/3d-portfolio/tools/saas-runway-sensitivity.html`
  ].join("\n");
}

function syncInputs() {
  document.getElementById("inpCash").value = state.cash;
  document.getElementById("inpMrr").value = state.mrr;
  document.getElementById("inpBurn").value = state.burn;
  document.getElementById("inpArpa").value = state.arpa;
  document.getElementById("inpCac").value = state.cac;
  document.getElementById("rngGrowth").value = state.growth;
  document.getElementById("rngChurn").value = state.churn;
  document.getElementById("rngGm").value = state.grossMargin;
}

function renderAll() {
  const sim = simulate(state.cash, state.mrr, state.growth, state.churn, state.grossMargin, state.burn);
  const inv = calcInvestorMetrics(sim);

  document.querySelectorAll(".proc-btn").forEach(b => b.classList.toggle("active", b.dataset.preset === state.presetId));
  document.getElementById("valGrowth").textContent = `${state.growth}% / mo`;
  document.getElementById("valChurn").textContent = `${state.churn.toFixed(1)}% / mo`;
  document.getElementById("valGm").textContent = `${state.grossMargin}%`;

  document.getElementById("kpiRunway").textContent = sim.defaultAlive ? "Default Alive" : `${sim.runwayMonths} mo`;
  document.getElementById("kpiRunway").style.color = sim.defaultAlive ? "var(--green)" : (sim.runwayMonths < 12 ? "var(--red)" : "#fde68a");
  document.getElementById("kpiRunwaySub").textContent = sim.defaultAlive
    ? `Cash low: ${fmtUsd(sim.minCash)} (M${sim.minCashMonth})`
    : `Cash hits $0 at Month ${sim.zeroMonth || sim.runwayMonths}`;

  document.getElementById("kpiBe").textContent = sim.breakEvenMonth !== null ? `Month ${sim.breakEvenMonth}` : "> 24 mo";
  document.getElementById("kpiBeSub").textContent = sim.breakEvenMonth !== null
    ? `Gross Profit >= ${fmtUsd(state.burn)}/mo`
    : `M24 Net Flow: ${fmtUsd(sim.months[24].netFlow)}/mo`;

  document.getElementById("kpiArr24").textContent = fmtUsd(sim.endMrr * 12);
  document.getElementById("kpiArr24Sub").textContent = `M24 Cash: ${fmtUsd(sim.endCash)}`;

  const rb = document.getElementById("runwayBanner");
  if (sim.defaultAlive) {
    rb.className = "risk-banner";
    rb.textContent = `DEFAULT ALIVE: Reaches cash-flow break-even in Month ${sim.breakEvenMonth} with ${fmtUsdFull(sim.minCash)} minimum cash buffer intact. Strong negotiating leverage for Series A/B.`;
  } else if (sim.runwayMonths >= 14) {
    rb.className = "risk-banner warn";
    rb.textContent = `FUNDRAISE WINDOW OPEN: ${sim.runwayMonths} months of runway. Start investor outreach by Month ${Math.max(1, sim.runwayMonths - 6)} or cut net churn by 1% to cross break-even.`;
  } else {
    rb.className = "risk-banner danger";
    rb.textContent = `CRITICAL RUNWAY ALERT: Only ${sim.runwayMonths} months before zero cash. Trim OpEx or raise a bridge immediately; see the green cells in the sensitivity matrix below for survival targets.`;
  }

  document.getElementById("presetNote").textContent = PRESETS[state.presetId]?.note || "";
  renderCashChart(sim);
  renderHeatmap();
  renderStressCards(inv, sim);
}

function init() {
  const tabs = document.getElementById("presetTabs");
  Object.entries(PRESETS).forEach(([id, p]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "proc-btn";
    b.dataset.preset = id;
    b.textContent = p.name;
    b.addEventListener("click", () => {
      state.presetId = id;
      Object.assign(state, { cash: p.cash, mrr: p.mrr, growth: p.growth, churn: p.churn, grossMargin: p.grossMargin, burn: p.burn, cac: p.cac, arpa: p.arpa });
      syncInputs();
      renderAll();
    });
    tabs.appendChild(b);
  });

  const bindNum = (id, key, minV) => {
    const el = document.getElementById(id);
    el.addEventListener("input", () => {
      const v = parseFloat(el.value);
      state[key] = Number.isFinite(v) && v >= minV ? v : minV;
      renderAll();
    });
  };
  bindNum("inpCash", "cash", 0);
  bindNum("inpMrr", "mrr", 0);
  bindNum("inpBurn", "burn", 100);
  bindNum("inpArpa", "arpa", 1);
  bindNum("inpCac", "cac", 0);

  const bindRange = (id, key) => {
    const el = document.getElementById(id);
    el.addEventListener("input", () => { state[key] = parseFloat(el.value); renderAll(); });
  };
  bindRange("rngGrowth", "growth");
  bindRange("rngChurn", "churn");
  bindRange("rngGm", "grossMargin");

  document.getElementById("btnCopyBoard").addEventListener("click", async () => {
    const md = buildBoardMarkdown();
    try { await navigator.clipboard.writeText(md); } catch {}
    const t = document.getElementById("copyToast");
    t.textContent = "Copied board summary Markdown!";
    setTimeout(() => { t.textContent = ""; }, 2600);
  });
  document.getElementById("btnPrintPdf").addEventListener("click", () => window.print());

  syncInputs();
  renderAll();
}

document.addEventListener("DOMContentLoaded", init);
