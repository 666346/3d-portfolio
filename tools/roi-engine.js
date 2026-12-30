/* Automation ROI & Idempotent Architecture Estimator (Zero-Backend Pure JS) */
const STACKS = {
  n8n_queue: {
    name: "Self-Hosted n8n + Postgres/Redis Queue",
    baseBuild: 950,
    vpsMonthly: 28,
    reductionPct: 0.85,
    nodes: [
      { label: "Webhook / Cron", sub: "HMAC + Rate Guard" },
      { label: "Postgres Dedup", sub: "Idempotency Key" },
      { label: "n8n Worker Pool", sub: "Redis Queue Mode" },
      { label: "DLQ + Alerting", sub: "Retry 3x -> Slack/Email" }
    ],
    notes: "Best for agencies and SaaS ops replacing brittle Zapier chains with predictable flat-rate Docker hosting and zero dropped webhooks."
  },
  py_playwright: {
    name: "Python + Playwright Audit / Data Pipeline",
    baseBuild: 1250,
    vpsMonthly: 35,
    reductionPct: 0.88,
    nodes: [
      { label: "Scheduler / API", sub: "Cron / FastAPI Trigger" },
      { label: "Playwright Headless", sub: "Structured Extraction" },
      { label: "Pydantic Validator", sub: "Schema + Diff Gate" },
      { label: "DB / Sheet / JSON", sub: "Audit Log + Alert" }
    ],
    notes: "Ideal for automated QA audits, competitive pricing/catalog ingestion, and multi-step portal workflows with strict schema validation."
  },
  shopify_sync: {
    name: "Shopify Plus + ERP / CRM + Web3D Sync",
    baseBuild: 1650,
    vpsMonthly: 40,
    reductionPct: 0.82,
    nodes: [
      { label: "Shopify Webhooks", sub: "Order / SKU Events" },
      { label: "State Queue", sub: "Dedup + Delta Hash" },
      { label: "ERP / HubSpot API", sub: "Batch Upsert + Retry" },
      { label: "BI & Error Monitor", sub: "Daily Reconcile" }
    ],
    notes: "Built for DTC brands and Shopify agencies eliminating manual order/inventory reconciliation, SKU media prep, and CRM sync drift."
  },
  ai_triage: {
    name: "AI Agent Triage + Human Approval Loop",
    baseBuild: 1950,
    vpsMonthly: 65,
    reductionPct: 0.78,
    nodes: [
      { label: "Inbound Lead / Ticket", sub: "Email / Form / CRM" },
      { label: "LLM Classifier", sub: "JSON Schema + Guard" },
      { label: "Confidence Gate", sub: "Auto-Act vs Human Queue" },
      { label: "CRM + Metrics Log", sub: "Cost & Accuracy Track" }
    ],
    notes: "Combines deterministic routing rules with structured LLM extraction and mandatory human-in-the-loop gates for high-value actions."
  }
};

const state = {
  stackId: "n8n_queue",
  hoursPerWeek: 25,
  hourlyRate: 45,
  dailyRecords: 1500,
  errorPct: 6
};

function fmtUsd(n) {
  return "$" + Math.round(n).toLocaleString("en-US");
}

function calc() {
  const s = STACKS[state.stackId];
  const annualHours = state.hoursPerWeek * 52;
  const reworkMult = 1 + (state.errorPct / 100) * 1.4;
  const annualManualCost = annualHours * state.hourlyRate * reworkMult;

  // Scale build cost slightly with high volume
  const volMult = state.dailyRecords > 15000 ? 1.35 : state.dailyRecords > 5000 ? 1.15 : 1.0;
  const buildCost = Math.round((s.baseBuild * volMult) / 50) * 50;
  const annualRunCost = s.vpsMonthly * 12 + (state.dailyRecords > 10000 ? 240 : 0);

  const grossSavings = annualManualCost * s.reductionPct;
  const netYear1 = grossSavings - buildCost - annualRunCost;
  const monthlySavings = grossSavings / 12 - annualRunCost / 12;
  const paybackWeeks = monthlySavings > 0 ? Math.max(0.5, (buildCost / (monthlySavings / 4.33))) : 99;
  const hoursReclaimed = Math.round(annualHours * s.reductionPct);

  let tier = "$450–$950 Micro-Pipeline Sprint (48–72h)";
  if (buildCost >= 1800) tier = "$1,800–$3,200 Multi-Stage White-Label System";
  else if (buildCost >= 1200) tier = "$1,200–$1,800 Production Queue & Monitoring";

  return { s, annualManualCost, buildCost, annualRunCost, grossSavings, netYear1, monthlySavings, paybackWeeks, hoursReclaimed, tier };
}

function renderChart(m) {
  const svg = document.getElementById("roiSvg");
  const W = 540, H = 200;
  const padL = 56, padR = 24, padT = 20, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const manualPts = [];
  const autoPts = [];
  const maxVal = Math.max(m.annualManualCost, m.buildCost + m.annualRunCost, 5000);

  for (let mo = 0; mo <= 12; mo++) {
    const man = (m.annualManualCost / 12) * mo;
    const remManual = (m.annualManualCost * (1 - m.s.reductionPct) / 12) * mo;
    const aut = m.buildCost + (m.annualRunCost / 12) * mo + remManual;
    const x = padL + (mo / 12) * plotW;
    const yMan = padT + plotH - (man / maxVal) * plotH;
    const yAut = padT + plotH - (aut / maxVal) * plotH;
    manualPts.push(`${x.toFixed(1)},${yMan.toFixed(1)}`);
    autoPts.push(`${x.toFixed(1)},${yAut.toFixed(1)}`);
  }

  // Break-even month marker
  const beMo = Math.min(12, Math.max(0.2, m.paybackWeeks / 4.33));
  const beX = padL + (beMo / 12) * plotW;
  const beY = padT + plotH - (((m.annualManualCost / 12) * beMo) / maxVal) * plotH;

  svg.innerHTML = `
    <!-- Horizontal grid lines -->
    <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#1e293b" stroke-width="1" />
    <line x1="${padL}" y1="${padT + plotH / 2}" x2="${W - padR}" y2="${padT + plotH / 2}" stroke="#1e293b" stroke-width="1" stroke-dasharray="3,3" />
    <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#334155" stroke-width="1.5" />

    <!-- Y labels -->
    <text x="${padL - 8}" y="${padT + 4}" text-anchor="end" fill="#8ea0b5" font-family="monospace" font-size="10">${fmtUsd(maxVal)}</text>
    <text x="${padL - 8}" y="${padT + plotH / 2 + 4}" text-anchor="end" fill="#8ea0b5" font-family="monospace" font-size="10">${fmtUsd(maxVal / 2)}</text>
    <text x="${padL - 8}" y="${padT + plotH + 4}" text-anchor="end" fill="#8ea0b5" font-family="monospace" font-size="10">$0</text>

    <!-- X labels -->
    <text x="${padL}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M0</text>
    <text x="${padL + plotW * 0.25}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M3</text>
    <text x="${padL + plotW * 0.5}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M6</text>
    <text x="${padL + plotW * 0.75}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M9</text>
    <text x="${padL + plotW}" y="${H - 10}" text-anchor="middle" fill="#8ea0b5" font-family="monospace" font-size="10">M12</text>

    <!-- Manual cumulative burn line (red) -->
    <polyline fill="none" stroke="#ef4444" stroke-width="2.5" points="${manualPts.join(" ")}" />
    <!-- Automated cumulative cost line (emerald) -->
    <polyline fill="none" stroke="#10b981" stroke-width="2.5" points="${autoPts.join(" ")}" />

    <!-- Break-even dot -->
    <line x1="${beX.toFixed(1)}" y1="${padT}" x2="${beX.toFixed(1)}" y2="${padT + plotH}" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="3,3" />
    <circle cx="${beX.toFixed(1)}" cy="${beY.toFixed(1)}" r="4.5" fill="#f59e0b" stroke="#0b0f14" stroke-width="1.5" />
    <rect x="${Math.min(beX + 10, W - 152).toFixed(1)}" y="${Math.min(padT + plotH - 36, Math.max(padT + 4, beY - 34)).toFixed(1)}" width="132" height="22" rx="4" fill="#121821" stroke="#f59e0b" stroke-width="1" />
    <text x="${Math.min(beX + 76, W - 86).toFixed(1)}" y="${Math.min(padT + plotH - 21, Math.max(padT + 19, beY - 19)).toFixed(1)}" text-anchor="middle" fill="#fde68a" font-family="monospace" font-size="10.5" font-weight="700">ROI: ${m.paybackWeeks.toFixed(1)} wks</text>
  `;
}

function renderTopology(s) {
  const wrap = document.getElementById("topoGrid");
  wrap.innerHTML = "";
  s.nodes.forEach((n, idx) => {
    const div = document.createElement("div");
    div.className = "kpi-card";
    div.innerHTML = `
      <div class="kpi-label">STAGE 0${idx + 1}</div>
      <div style="font-weight:700;font-size:14px;color:var(--text);margin-bottom:4px;">${n.label}</div>
      <div style="font-family:var(--mono);font-size:11.5px;color:var(--blue);">${n.sub}</div>
    `;
    wrap.appendChild(div);
  });
}

function buildBriefMarkdown() {
  const m = calc();
  return [
    `# Automation ROI & Production Architecture Brief`,
    ``,
    `- **Selected Stack**: ${m.s.name}`,
    `- **Current Load**: ${state.hoursPerWeek} manual hrs/wk @ $${state.hourlyRate}/hr · ${state.dailyRecords.toLocaleString()} records/day · ${state.errorPct}% rework`,
    `- **Annual Manual Burn**: ${fmtUsd(m.annualManualCost)} / year`,
    `- **Estimated Self-Hosted Build**: ${fmtUsd(m.buildCost)} one-time + ${fmtUsd(m.s.vpsMonthly)}/mo VPS`,
    `- **Year-1 Net Savings**: ${fmtUsd(m.netYear1)} (${m.hoursReclaimed.toLocaleString()} hrs reclaimed)`,
    `- **Estimated Payback Period**: ${m.paybackWeeks.toFixed(1)} weeks`,
    `- **Recommended Scope**: ${m.tier}`,
    ``,
    `## Production Architecture Stages`,
    ...m.s.nodes.map((n, i) => `${i + 1}. **${n.label}** — ${n.sub}`),
    ``,
    `---`,
    `Generated via Yu Chen Automation ROI Estimator: https://666346.github.io/3d-portfolio/tools/automation-roi-estimator.html`
  ].join("\n");
}

function renderAll() {
  const m = calc();
  document.querySelectorAll(".proc-btn").forEach(b => b.classList.toggle("active", b.dataset.stack === state.stackId));

  document.getElementById("valHours").textContent = `${state.hoursPerWeek} hrs/wk`;
  document.getElementById("valRate").textContent = `$${state.hourlyRate}/hr`;
  document.getElementById("valRecs").textContent = `${state.dailyRecords.toLocaleString()}/day`;
  document.getElementById("valErr").textContent = `${state.errorPct}%`;

  document.getElementById("kpiBurn").textContent = fmtUsd(m.annualManualCost);
  document.getElementById("kpiSavings").textContent = (m.netYear1 >= 0 ? "+" : "") + fmtUsd(m.netYear1);
  document.getElementById("kpiSavingsSub").textContent = `${m.hoursReclaimed.toLocaleString()} team hrs reclaimed / yr`;
  document.getElementById("kpiPayback").textContent = `${m.paybackWeeks.toFixed(1)} wks`;
  document.getElementById("kpiPaybackSub").textContent = `Est. build ${fmtUsd(m.buildCost)} + $${m.s.vpsMonthly}/mo VPS`;

  document.getElementById("tierVal").textContent = m.tier;
  document.getElementById("stackNote").textContent = m.s.notes;

  const rb = document.getElementById("roiBanner");
  if (m.paybackWeeks <= 6) {
    rb.className = "risk-banner";
    rb.textContent = `HIGH-LEVERAGE AUTOMATION: Pays back in ${m.paybackWeeks.toFixed(1)} weeks and saves ~${fmtUsd(m.netYear1)} in Year 1 with flat-rate self-hosted Docker hosting.`;
  } else if (m.paybackWeeks <= 16) {
    rb.className = "risk-banner warn";
    rb.textContent = `SOLID ROI: Pays back in ${m.paybackWeeks.toFixed(1)} weeks. Start with a $450 48h Phase-1 webhook/worker pilot to lock edge cases before scaling.`;
  } else {
    rb.className = "risk-banner danger";
    rb.textContent = `LOW-VOLUME WORKFLOW: Payback exceeds 16 weeks (${m.paybackWeeks.toFixed(1)} wks). Keep lightweight scripts or bundle multiple workflows into one sprint.`;
  }

  renderChart(m);
  renderTopology(m.s);
}

function init() {
  const tabs = document.getElementById("stackTabs");
  Object.entries(STACKS).forEach(([id, s]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "proc-btn";
    b.dataset.stack = id;
    b.textContent = s.name;
    b.addEventListener("click", () => { state.stackId = id; renderAll(); });
    tabs.appendChild(b);
  });

  const bindRange = (id, key) => {
    const el = document.getElementById(id);
    el.addEventListener("input", () => { state[key] = Number(el.value); renderAll(); });
  };
  bindRange("rngHours", "hoursPerWeek");
  bindRange("rngRate", "hourlyRate");
  bindRange("rngRecs", "dailyRecords");
  bindRange("rngErr", "errorPct");

  document.getElementById("btnCopyBrief").addEventListener("click", async () => {
    const md = buildBriefMarkdown();
    try { await navigator.clipboard.writeText(md); } catch {}
    const t = document.getElementById("copyToast");
    t.textContent = "Copied ROI & architecture brief!";
    setTimeout(() => { t.textContent = ""; }, 2600);
  });
  document.getElementById("btnPrintPdf").addEventListener("click", () => window.print());

  renderAll();
}

document.addEventListener("DOMContentLoaded", init);
