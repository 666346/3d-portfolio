/* DFM Tolerance & Patent Drawing Rule Engine (Zero-Backend Pure JS) */
const PROCESSES = {
  fdm_p2s: {
    id: "fdm_p2s",
    name: "FDM — Bambu P2S / High-Speed",
    short: "FDM Multi-Part Print",
    maxEnvelope: [256, 256, 256],
    baseWall: { standard: 1.2, fine: 0.8, structural: 2.0 },
    clearances: { press: 0.08, snug: 0.15, sliding: 0.22, snap: 0.25 },
    angleLabel: "Max Unsupported Overhang",
    angleValue: "45° (50° w/ aux cooling)",
    angleDeg: 45,
    filletLabel: "Base Chamfer / Seam Relief",
    filletValue: "0.4 mm × 45° elephant-foot chamfer",
    tolStandard: "±0.15 mm XY · 0.08–0.16 mm Z layer",
    summary: "Optimized for Bambu P2S / CoreXY multi-part kits, keyed snap-fits, and zero-floating-region slicing.",
    checks: [
      ["Watertight Manifold Audit", "0 non-manifold edges, 0 inverted normals, and 0 open boundary loops verified via Trimesh/Blender before STL/3MF export."],
      ["Zero-Floating-Region Z-Slice Check", "No mid-air unsupported islands (e.g., detached emblems, chin/collar tips, floating pins) detected at 0.08–0.12 mm layer slice height."],
      ["Minimum 2–3 Perimeter Wall Rule", "Critical walls >= 1.2 mm (3× 0.4 mm nozzle lines) or >= 0.8 mm for 0.2 mm fine-detail features to avoid under-extrusion gaps."],
      ["Unilateral Peg / Socket Keying Clearance", "Apply calculated XY clearance (0.15–0.25 mm) per side plus 0.4 mm lead-in chamfer on mating pegs for drop-in assembly."],
      ["Elephant-Foot First-Layer Compensation", "Add 0.3–0.4 mm 45° bottom chamfer on bed-contact edges so mating bottoms assemble cleanly without sanding."],
      ["Overhang & Bridge Discipline", "Keep unsupported overhangs <= 45° and horizontal bridges <= 10 mm; convert unsupported circular horizontal holes to teardrop profiles."],
      ["Anisotropic Layer-Line Load Alignment", "Orient snap-fit hooks and structural bosses along the XY plane rather than Z-axis interlayer tension."],
      ["Export Unit & Scale Lock (mm)", "Verify exact bounding box in millimeters (1.0 scene scale, transforms applied) before slicing."]
    ]
  },
  sla_resin: {
    id: "sla_resin",
    name: "Resin SLA / MSLA (8K–12K)",
    short: "Resin SLA Miniature / Kit",
    maxEnvelope: [218, 123, 250],
    baseWall: { standard: 1.0, fine: 0.7, structural: 1.8 },
    clearances: { press: 0.05, snug: 0.10, sliding: 0.16, snap: 0.18 },
    angleLabel: "Recommended Tilt Angle",
    angleValue: "30°–45° to reduce peel force",
    angleDeg: 35,
    filletLabel: "Drain / Vent Hole Diameter",
    filletValue: ">= 2.5 mm (2 holes for hollow parts)",
    tolStandard: "±0.08 mm XY · 0.025–0.05 mm Z layer",
    summary: "Tailored for 1/24 scale resin conversion kits, tabletop miniatures, and high-detail consumer prototypes.",
    checks: [
      ["Watertight Boolean Union & Cavity Check", "Merge overlapping shells cleanly; eliminate trapped internal resin pockets that cause post-cure cracking."],
      ["Hollow Wall & Dual Drain Hole Rule", "Keep hollowed walls >= 1.5–2.0 mm with at least two >= 2.5 mm drain/vent holes hidden inside mating joints to prevent suction cups."],
      ["Keyed Pin & Socket Clearance", "Apply 0.10–0.18 mm unilateral clearance around square/hex keys so UV post-cure shrinkage never locks joints."],
      ["Thin Feature & Tip Guard", "Unsupported pins, blades, or antennas >= 0.7 mm diameter; sharp edges softened with >= 0.15 mm micro-fillet to survive support removal."],
      ["Flat-Span Cure Warp Mitigation", "Add stiffening ribs or split long thin chassis plates (> 120 mm) into keyed segments to prevent UV bowing."],
      ["Support-Scar Orientation Plan", "Keep hero cosmetic faces away from the build plate so support contact marks land exclusively on hidden mating faces."],
      ["Detail Relief Depth", "Embossed logos/panel lines >= 0.35 mm deep × 0.35 mm wide to stay crisp after primer coat."],
      ["Scale & Assembly Dry-Fit Check", "Run pairwise mesh interference audit in build123d/Trimesh confirming 0.00 mm unintended intersection."]
    ]
  },
  cnc_6061: {
    id: "cnc_6061",
    name: "CNC 6061-T6 Aluminum",
    short: "CNC 3/5-Axis Machining",
    maxEnvelope: [400, 300, 150],
    baseWall: { standard: 1.0, fine: 0.8, structural: 2.0 },
    clearances: { press: -0.015, snug: 0.03, sliding: 0.08, snap: 0.12 },
    angleLabel: "Max Pocket Depth / Tool Dia",
    angleValue: "Depth <= 4× End-Mill Dia",
    angleDeg: 90,
    filletLabel: "Min Internal Vertical Fillet",
    filletValue: ">= R1.5 mm (or 1/3 pocket depth)",
    tolStandard: "ISO 2768-mK (±0.10 mm general)",
    summary: "Production DFM rules for 3-axis and 5-axis CNC aluminum enclosures, brackets, and electromechanical assemblies.",
    checks: [
      ["Internal Vertical Corner Radius", "Every internal vertical pocket corner has a radius >= 1/3 pocket depth (min R1.5 mm) to allow standard end-mills without EDM."],
      ["Minimum Metal Wall & Floor Thickness", "Keep 6061-T6 walls >= 0.8–1.0 mm (2.0 mm for large spans) to prevent chatter and deflection during milling."],
      ["Deep Pocket & Aspect Ratio Cap", "Keep cavity depth <= 4× tool diameter; step down or open side walls where deeper reach is needed."],
      ["Standard Drill & Tap Thread Callouts", "Use standard ISO metric/UNC sizes with thread depth <= 3× nominal diameter (minimum 1.5D engagement in aluminum)."],
      ["Datums & GD&T Callout Discipline", "Define A/B/C primary datums cleanly; apply tight tolerances (±0.025 mm) ONLY to functional bearing/dowel bores to avoid 3× cost spikes."],
      ["Zero Hidden Undercuts on 3-Axis Setups", "Minimize machine setups (<= 3 orientations) and avoid internal undercuts unless T-slot cutter access is explicitly modeled."],
      ["Anodizing Build-Up Allowance", "Account for +0.010–0.025 mm per side on Type II/III hard anodizing for tight dowel/press-fit bores."],
      ["STEP AP214/AP242 + 2D Drawing Sync", "Deliver clean B-Rep .STEP solid alongside dimensioned ISO 2D PDF showing threads, surface roughness (Ra 1.6/3.2), and tolerances."]
    ]
  },
  inj_abs: {
    id: "inj_abs",
    name: "ABS / PC-ABS Injection Molding",
    short: "Injection Mold Tooling",
    maxEnvelope: [350, 280, 140],
    baseWall: { standard: 2.0, fine: 1.5, structural: 3.0 },
    clearances: { press: 0.05, snug: 0.12, sliding: 0.25, snap: 0.20 },
    angleLabel: "Minimum Draft Angle",
    angleValue: ">= 1.0° smooth · >= 2.5° textured",
    angleDeg: 2,
    filletLabel: "Nominal Internal Corner Radius",
    filletValue: "0.5× wall (inside) · 1.5× wall (outside)",
    tolStandard: "DIN 16742 TG5 (±0.12–0.20 mm)",
    summary: "Tooling-ready DFM audit preventing sink marks, short shots, mold-stick drag, and expensive side-action lifters.",
    checks: [
      ["Uniform Nominal Wall Thickness", "Keep wall variation within ±15% of nominal (1.5–3.0 mm for ABS) with smooth 3:1 ramp transitions to eliminate warpage."],
      ["Rib-to-Wall 50–60% Sink-Mark Rule", "Size internal ribs at 50–60% of nominal wall thickness and height <= 3× wall thickness; add 0.5° draft per side on ribs."],
      ["Continuous Draft on All Pull-Direction Faces", "Apply >= 1.0° draft on polished faces and >= 2.0–3.0° on VDI/MT textured surfaces (+1° per 0.025 mm texture depth)."],
      ["Boss Design & Coring", "Keep screw boss OD <= 2.5× hole ID, wall <= 60% nominal, and core out thick intersections to avoid cosmetic sink marks."],
      ["Parting Line & Zero Unintended Undercuts", "Verify clean Core/Cavity pull direction; replace unnecessary external undercuts with pass-through shutoffs where possible."],
      ["Stress-Relief Fillets at All Sharp Corners", "Add R >= 0.5× wall on internal corners to reduce notch stress and improve molten plastic flow."],
      ["Gate & Ejector Pin Keep-Out Zones", "Mark cosmetic A-surfaces clearly so gate vestiges and ejector marks remain strictly on hidden B-surfaces."],
      ["Shrinkage Compensation Check", "Flag ABS linear shrinkage (0.4–0.7%) on critical mating enclosures and PCB standoff pitches."]
    ]
  },
  uspto_patent: {
    id: "uspto_patent",
    name: "USPTO / WIPO Patent Drawing",
    short: "37 CFR 1.84 Patent Sheet",
    maxEnvelope: [215.9, 279.4, 1],
    baseWall: { standard: 0.35, fine: 0.18, structural: 0.50 },
    clearances: { press: 3.2, snug: 4.0, sliding: 6.0, snap: 5.0 },
    angleLabel: "Isometric / Perspective Projection",
    angleValue: "35.26° isometric + 6 ortho views",
    angleDeg: 35,
    filletLabel: "Reference Numeral Height",
    filletValue: ">= 3.2 mm (1/8 in) sans-serif",
    tolStandard: "37 CFR 1.84 · 600 DPI pure B&W vector",
    summary: "Strict USPTO utility/design patent sheet compliance directly projected from parametric 3D CAD geometry.",
    checks: [
      ["Pure Black & White Line Art (Zero Grayscale)", "100% solid black India-ink vector lines on pure white background; zero color fills, zero shaded renders, zero blurred bitmap scans."],
      ["37 CFR 1.84 Sight Margin Compliance", "US Letter (215.9×279.4 mm) or A4 with margins: Top >= 25.4 mm, Left >= 25.4 mm, Right >= 15.9 mm, Bottom >= 10.2 mm."],
      ["Complete Design Patent 7-View Set", "Include Front, Rear, Left, Right, Top, Bottom orthographic views plus Front/Rear Perspective (and Exploded/Cross-Section for utility)."],
      ["Line Weight Hierarchy (0.35 mm / 0.18 mm)", "Primary visible outlines at 0.35 mm; surface shading lines, cross-hatching, and curved lead lines at 0.18 mm."],
      ["Reference Numerals & Lead Lines", "Sequential numerals >= 3.2 mm tall, never crossing part lines or placed inside hatched areas; dashed lines strictly reserved for unclaimed context."],
      ["Sheet Numbering Header", "Top-center sheet numbering ('1/6', '2/6') placed cleanly inside top margin area without touching figure borders."],
      ["Cross-Section Hatching Consistency", "45° parallel section hatching spaced >= 1.5 mm apart, alternating angle on adjacent mating components."],
      ["Vector PDF + DXF/SVG Master Delivery", "Export crisp vector PDF at 600 DPI equivalent directly from STEP/CAD projections so examiner zoom shows zero pixelation."]
    ]
  }
};

let state = {
  procId: "fdm_p2s",
  x: 120,
  y: 85,
  z: 60,
  fit: "snug",
  grade: "standard",
  checkedMap: {}
};

function computeMetrics() {
  const p = PROCESSES[state.procId];
  const maxDim = Math.max(state.x, state.y, state.z, 1);
  const scaleFactor = state.procId === "uspto_patent" ? 1 : (maxDim > 150 ? 1.2 : maxDim < 40 ? 0.9 : 1.0);
  const minWall = +(p.baseWall[state.grade] * (state.procId === "uspto_patent" ? 1 : (maxDim > 180 ? 1.15 : 1))).toFixed(2);
  const rawClr = p.clearances[state.fit];
  const clearance = state.procId === "uspto_patent"
    ? rawClr
    : +(rawClr * scaleFactor).toFixed(3);

  // Dynamic risk calculation
  const risks = [];
  let riskLevel = "ok";
  if (state.procId !== "uspto_patent") {
    const [mx, my, mz] = p.maxEnvelope;
    if (state.x > mx || state.y > my || state.z > mz) {
      riskLevel = "danger";
      risks.push(`Envelope (${state.x}×${state.y}×${state.z} mm) exceeds standard ${p.short} build volume (${mx}×${my}×${mz} mm) — split with keyed joints or move to larger fixture.`);
    }
    const minAxis = Math.max(Math.min(state.x, state.y, state.z), 0.1);
    const aspect = +(maxDim / minAxis).toFixed(1);
    if (aspect >= 12 && state.procId !== "cnc_6061") {
      if (riskLevel !== "danger") riskLevel = "warn";
      risks.push(`High slenderness ratio (${aspect}:1) detected — add stiffening ribs or brace thin spans to prevent print/cure warp.`);
    }
    if (state.procId === "cnc_6061" && state.z > 60) {
      if (riskLevel !== "danger") riskLevel = "warn";
      risks.push(`Deep Z-envelope (${state.z} mm) — ensure internal pocket depths stay <= 4× end-mill diameter and add >= R${Math.max(2, +(state.z / 12).toFixed(1))} mm vertical corner fillets.`);
    }
    if (state.procId === "inj_abs" && maxDim > 200) {
      if (riskLevel !== "danger") riskLevel = "warn";
      risks.push(`Large molded span (${maxDim} mm) — budget multi-gate flow analysis and 2.5°+ draft on deep ribs.`);
    }
  } else {
    risks.push(`37 CFR 1.84 Compliant Sheet Spec ready: 0.35 mm primary outlines, 0.18 mm shading/leaders, >= ${clearance} mm reference numerals, 600 DPI pure B&W vector.`);
  }

  if (risks.length === 0) {
    risks.push(`Envelope (${state.x}×${state.y}×${state.z} mm) fits cleanly inside standard ${p.short} working volume with low geometric distortion risk.`);
  }

  return { p, minWall, clearance, riskLevel, riskText: risks.join(" ") };
}

function renderDiagram(m) {
  const svg = document.getElementById("toleranceSvg");
  const isPatent = state.procId === "uspto_patent";
  const wallTxt = isPatent ? `OUTLINE ${m.minWall} mm` : `WALL t >= ${m.minWall} mm`;
  const clrTxt = isPatent ? `NUMERAL >= ${m.clearance} mm` : `GAP c = ${m.clearance >= 0 ? "+" : ""}${m.clearance} mm/side`;
  const angTxt = isPatent ? "35.26° ISO / 6 ORTHO" : `${m.p.angleDeg}° LIMIT`;

  svg.innerHTML = `
    <defs>
      <pattern id="hatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
        <line x1="0" y1="0" x2="0" y2="8" stroke="#334155" stroke-width="1.5" />
      </pattern>
      <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
      </marker>
    </defs>
    <!-- Outer Housing Cutaway -->
    <rect x="44" y="34" width="210" height="118" rx="6" fill="url(#hatch)" stroke="#64748b" stroke-width="2" />
    <!-- Inner Cavity -->
    <rect x="78" y="56" width="142" height="96" rx="4" fill="#090d12" stroke="#94a3b8" stroke-width="1.5" />
    <!-- Mating Male Insert / Boss -->
    <rect x="96" y="72" width="106" height="80" rx="3" fill="rgba(56, 189, 248, 0.14)" stroke="#38bdf8" stroke-width="2" />
    <!-- Chamfer corner hint -->
    <path d="M 96 78 L 102 72 M 202 78 L 196 72" stroke="#10b981" stroke-width="2.2" />

    <!-- Wall thickness callout -->
    <line x1="44" y1="22" x2="78" y2="22" stroke="#f59e0b" stroke-width="1.6" marker-start="url(#arr)" marker-end="url(#arr)" />
    <text x="61" y="15" text-anchor="middle" fill="#fde68a" font-family="monospace" font-size="11" font-weight="700">${wallTxt}</text>

    <!-- Clearance gap callout -->
    <line x1="78" y1="106" x2="96" y2="106" stroke="#10b981" stroke-width="2" />
    <line x1="87" y1="106" x2="290" y2="62" stroke="#10b981" stroke-width="1.3" stroke-dasharray="3,3" />
    <rect x="288" y="45" width="225" height="32" rx="6" fill="#121821" stroke="#10b981" stroke-width="1.2" />
    <text x="400" y="65" text-anchor="middle" fill="#a7f3d0" font-family="monospace" font-size="11.5" font-weight="700">${clrTxt}</text>

    <!-- Draft / Overhang callout -->
    <line x1="202" y1="126" x2="290" y2="116" stroke="#f59e0b" stroke-width="1.3" stroke-dasharray="3,3" />
    <rect x="288" y="98" width="225" height="34" rx="6" fill="#121821" stroke="#f59e0b" stroke-width="1.2" />
    <text x="400" y="119" text-anchor="middle" fill="#fde68a" font-family="monospace" font-size="11.5" font-weight="700">${angTxt}</text>

    <!-- Part Label -->
    <text x="149" y="116" text-anchor="middle" fill="#bae6fd" font-family="monospace" font-size="11">MATING CORE</text>
    <text x="149" y="132" text-anchor="middle" fill="#64748b" font-family="monospace" font-size="10">${state.x}×${state.y}×${state.z} mm</text>
  `;
}

function getCheckedState(procId) {
  if (!state.checkedMap[procId]) state.checkedMap[procId] = {};
  return state.checkedMap[procId];
}

function renderChecklist(p) {
  const ul = document.getElementById("checklistUl");
  const cmap = getCheckedState(p.id);
  ul.innerHTML = "";
  let done = 0;

  p.checks.forEach(([title, desc], idx) => {
    const isChk = !!cmap[idx];
    if (isChk) done++;
    const li = document.createElement("li");
    li.className = "chk-item" + (isChk ? " checked" : "");
    li.innerHTML = `
      <input type="checkbox" id="chk_${idx}" ${isChk ? "checked" : ""} />
      <div>
        <div class="chk-title">${title}</div>
        <div class="chk-desc">${desc}</div>
      </div>
    `;
    li.addEventListener("click", (e) => {
      if (e.target.tagName !== "INPUT") {
        const box = li.querySelector("input");
        box.checked = !box.checked;
      }
      cmap[idx] = li.querySelector("input").checked;
      renderChecklist(p);
    });
    ul.appendChild(li);
  });

  const pct = Math.round((done / p.checks.length) * 100);
  document.getElementById("scoreText").textContent = `${done}/${p.checks.length} PASSED (${pct}%)`;
  document.getElementById("progressFill").style.width = `${pct}%`;
}

function buildMarkdownSpec() {
  const m = computeMetrics();
  const p = m.p;
  const cmap = getCheckedState(p.id);
  const lines = [
    `# DFM Engineering & Tolerance Spec — ${p.name}`,
    ``,
    `- **Part Envelope**: ${state.x} × ${state.y} × ${state.z} mm`,
    `- **Fit Class**: ${state.fit} | **Detail Grade**: ${state.grade}`,
    `- **Minimum Wall / Line Weight**: ${m.minWall} mm`,
    `- **Recommended Unilateral Clearance / Numeral**: ${m.clearance} mm`,
    `- **Angle / Geometry Constraint**: ${p.angleValue}`,
    `- **Fillet / Chamfer / Drain Rule**: ${p.filletValue}`,
    `- **Tolerance Class**: ${p.tolStandard}`,
    `- **Envelope Risk Note**: ${m.riskText}`,
    ``,
    `## Pre-Production Audit Checklist`,
    ...p.checks.map(([t, d], i) => `- [${cmap[i] ? "x" : " "}] **${t}**: ${d}`),
    ``,
    `---`,
    `Generated via Yu Chen DFM Workbench: https://666346.github.io/3d-portfolio/tools/dfm-tolerance-checklist.html`
  ];
  return lines.join("\n");
}

function renderAll() {
  const m = computeMetrics();
  const p = m.p;

  document.querySelectorAll(".proc-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.proc === state.procId);
  });

  document.getElementById("procSummary").textContent = p.summary;
  document.getElementById("envMeta").textContent =
    state.procId === "uspto_patent"
      ? "Standard Sheet: US Letter 215.9 × 279.4 mm (or ISO A4)"
      : `Typical Working Volume: ${p.maxEnvelope.join(" × ")} mm`;

  document.getElementById("kpiWallLabel").textContent = state.procId === "uspto_patent" ? "Primary Line Weight" : "Min Wall Thickness";
  document.getElementById("kpiWall").textContent = `${m.minWall} mm`;
  document.getElementById("kpiWallSub").textContent = state.procId === "uspto_patent" ? "0.18 mm shading / leaders" : `Grade: ${state.grade}`;

  document.getElementById("kpiClrLabel").textContent = state.procId === "uspto_patent" ? "Min Numeral Height" : "Unilateral Clearance";
  document.getElementById("kpiClr").textContent = `${m.clearance >= 0 ? (state.procId === "uspto_patent" ? "" : "+") : ""}${m.clearance} mm`;
  document.getElementById("kpiClrSub").textContent = state.procId === "uspto_patent" ? "37 CFR 1.84 (>= 1/8 in)" : `Fit: ${state.fit} (per side)`;

  document.getElementById("kpiAngLabel").textContent = p.angleLabel;
  document.getElementById("kpiAng").textContent = p.angleValue;
  document.getElementById("kpiAngSub").textContent = p.tolStandard;

  document.getElementById("kpiFilletLabel").textContent = p.filletLabel;
  document.getElementById("kpiFillet").textContent = p.filletValue;

  const rb = document.getElementById("riskBanner");
  rb.className = "risk-banner" + (m.riskLevel === "warn" ? " warn" : m.riskLevel === "danger" ? " danger" : "");
  rb.textContent = (m.riskLevel === "danger" ? "DFM ALERT: " : m.riskLevel === "warn" ? "DFM ADVISORY: " : "DFM CLEAR: ") + m.riskText;

  renderDiagram(m);
  renderChecklist(p);
}

function init() {
  const tabWrap = document.getElementById("processTabs");
  Object.values(PROCESSES).forEach(p => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "proc-btn";
    btn.dataset.proc = p.id;
    btn.textContent = p.name;
    btn.addEventListener("click", () => {
      state.procId = p.id;
      renderAll();
    });
    tabWrap.appendChild(btn);
  });

  ["dimX", "dimY", "dimZ"].forEach((id, idx) => {
    const key = ["x", "y", "z"][idx];
    const el = document.getElementById(id);
    el.addEventListener("input", () => {
      const v = parseFloat(el.value);
      state[key] = Number.isFinite(v) && v > 0 ? v : 1;
      renderAll();
    });
  });

  document.getElementById("fitSelect").addEventListener("change", (e) => {
    state.fit = e.target.value;
    renderAll();
  });

  document.getElementById("gradeSelect").addEventListener("change", (e) => {
    state.grade = e.target.value;
    renderAll();
  });

  document.getElementById("btnCopyMd").addEventListener("click", async () => {
    const md = buildMarkdownSpec();
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    const toast = document.getElementById("copyToast");
    toast.textContent = "Copied Markdown spec!";
    setTimeout(() => { toast.textContent = ""; }, 2600);
  });

  document.getElementById("btnDownloadMd").addEventListener("click", () => {
    const md = buildMarkdownSpec();
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `DFM_Checklist_${state.procId}_${state.x}x${state.y}x${state.z}mm.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById("btnPrintPdf").addEventListener("click", () => window.print());

  renderAll();
}

document.addEventListener("DOMContentLoaded", init);
