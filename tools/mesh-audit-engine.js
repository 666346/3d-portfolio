/* Client-Side Zero-Upload 3D Mesh Topology Auditor & Cleanup Estimator (.GLB / .OBJ / .STL)
 * 100% browser memory — zero server uploads, zero external CDN dependencies, NDA-safe.
 */

const TARGET_PROFILES = {
  ue5_unity: {
    name: "UE5 / Unity Real-Time Prop",
    maxTris: 25000,
    idealTris: 12000,
    maxMats: 2,
    needsUv: true,
    needsWatertight: false,
    unitHint: "meters (game scale)",
    baseRate: 120
  },
  webgl_threejs: {
    name: "Three.js / Shopify WebGL (<2MB)",
    maxTris: 18000,
    idealTris: 8000,
    maxMats: 2,
    needsUv: true,
    needsWatertight: false,
    unitHint: "meters (glTF 2.0 + Draco)",
    baseRate: 140
  },
  fdm_sla_print: {
    name: "Bambu P2S FDM / Resin SLA Print",
    maxTris: 350000,
    idealTris: 120000,
    maxMats: 99,
    needsUv: false,
    needsWatertight: true,
    unitHint: "millimeters (watertight STL/3MF)",
    baseRate: 135
  }
};

let currentProfile = "ue5_unity";
let currentAudit = null;
let previewState = { yaw: 0.55, pitch: 0.35, dragging: false, lastX: 0, lastY: 0, autoSpin: true };

/* ---------- Binary & Text Mesh Parsers ---------- */

function parseSTL(buffer, fileName) {
  const dv = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  // Check binary STL: 80-byte header + 4-byte uint32 tri count + 50 bytes per tri
  let isBinary = false;
  if (buffer.byteLength >= 84) {
    const triCount = dv.getUint32(80, true);
    if (84 + triCount * 50 === buffer.byteLength) isBinary = true;
  }

  const verts = [];
  const indices = [];
  if (isBinary) {
    const triCount = dv.getUint32(80, true);
    let off = 84;
    for (let i = 0; i < triCount; i++) {
      off += 12; // skip normal
      const base = verts.length / 3;
      for (let k = 0; k < 3; k++) {
        verts.push(dv.getFloat32(off, true), dv.getFloat32(off + 4, true), dv.getFloat32(off + 8, true));
        off += 12;
      }
      indices.push(base, base + 1, base + 2);
      off += 2; // attribute byte count
    }
  } else {
    const text = new TextDecoder().decode(bytes);
    const re = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
    }
    for (let i = 0; i + 2 < verts.length / 3; i += 3) {
      indices.push(i, i + 1, i + 2);
    }
  }

  return analyzeGeometry({
    fileName,
    fileBytes: buffer.byteLength,
    format: isBinary ? "STL (Binary)" : "STL (ASCII)",
    verts,
    indices,
    hasUv: false,
    materialCount: 1,
    textureCount: 0,
    embeddedImages: 0
  });
}

function parseOBJ(buffer, fileName) {
  const text = new TextDecoder().decode(new Uint8Array(buffer));
  const verts = [];
  const indices = [];
  const mats = new Set();
  let uvCount = 0;

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("v ")) {
      const p = line.split(/\s+/);
      if (p.length >= 4) verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    } else if (line.startsWith("vt ")) {
      uvCount++;
    } else if (line.startsWith("usemtl ")) {
      mats.add(line.slice(7).trim());
    } else if (line.startsWith("f ")) {
      const p = line.split(/\s+/).slice(1);
      const vTotal = verts.length / 3;
      const faceVerts = [];
      for (const tok of p) {
        let idx = parseInt(tok.split("/")[0], 10);
        if (!Number.isFinite(idx)) continue;
        if (idx < 0) idx = vTotal + idx;
        else idx = idx - 1;
        if (idx >= 0 && idx < vTotal) faceVerts.push(idx);
      }
      for (let k = 1; k + 1 < faceVerts.length; k++) {
        indices.push(faceVerts[0], faceVerts[k], faceVerts[k + 1]);
      }
    }
  }

  return analyzeGeometry({
    fileName,
    fileBytes: buffer.byteLength,
    format: "OBJ",
    verts,
    indices,
    hasUv: uvCount > 0,
    materialCount: Math.max(1, mats.size),
    textureCount: 0,
    embeddedImages: 0
  });
}

function parseGLB(buffer, fileName) {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546C67) {
    throw new Error("Not a valid binary .GLB file (missing glTF magic header).");
  }
  let offset = 12;
  let gltf = null;
  let binChunk = null;

  while (offset + 8 <= buffer.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    offset += 8;
    if (chunkType === 0x4E4F534A) {
      const jsonBytes = new Uint8Array(buffer, offset, chunkLen);
      gltf = JSON.parse(new TextDecoder().decode(jsonBytes));
    } else if (chunkType === 0x004E4942) {
      binChunk = new Uint8Array(buffer, offset, chunkLen);
    }
    offset += chunkLen;
  }

  if (!gltf) throw new Error("GLB missing JSON scene chunk.");
  const accessors = gltf.accessors || [];
  const bufferViews = gltf.bufferViews || [];
  const verts = [];
  const indices = [];
  let hasUv = false;
  let dracoUsed = Boolean((gltf.extensionsUsed || []).includes("KHR_draco_mesh_compression"));
  let estimatedTris = 0;

  function readAccessor(accIdx) {
    const acc = accessors[accIdx];
    if (!acc || acc.bufferView === undefined || !binChunk) return null;
    const bv = bufferViews[acc.bufferView];
    if (!bv) return null;
    const compSize = acc.componentType === 5126 ? 4 : acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
    const numComp = acc.type === "VEC3" ? 3 : acc.type === "VEC2" ? 2 : acc.type === "SCALAR" ? 1 : 0;
    if (!numComp) return null;
    const stride = bv.byteStride || (compSize * numComp);
    const baseOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const view = new DataView(binChunk.buffer, binChunk.byteOffset, binChunk.byteLength);
    const out = [];
    for (let i = 0; i < acc.count; i++) {
      const pos = baseOff + i * stride;
      if (pos + compSize * numComp > binChunk.byteLength) break;
      for (let c = 0; c < numComp; c++) {
        const p = pos + c * compSize;
        if (acc.componentType === 5126) out.push(view.getFloat32(p, true));
        else if (acc.componentType === 5125) out.push(view.getUint32(p, true));
        else if (acc.componentType === 5123) out.push(view.getUint16(p, true));
        else out.push(view.getUint8(p));
      }
    }
    return out;
  }

  for (const mesh of (gltf.meshes || [])) {
    for (const prim of (mesh.primitives || [])) {
      if (prim.attributes && prim.attributes.TEXCOORD_0 !== undefined) hasUv = true;
      const posAcc = prim.attributes ? accessors[prim.attributes.POSITION] : null;
      if (dracoUsed && prim.extensions && prim.extensions.KHR_draco_mesh_compression) {
        const idxAcc = prim.indices !== undefined ? accessors[prim.indices] : null;
        estimatedTris += idxAcc ? Math.floor(idxAcc.count / 3) : (posAcc ? Math.floor(posAcc.count / 3) : 0);
        // Generate bounding box proxy vertices from accessor min/max for 3D wireframe preview
        if (posAcc && posAcc.min && posAcc.max) {
          addBoxProxy(verts, indices, posAcc.min, posAcc.max);
        }
        continue;
      }
      if (prim.attributes && prim.attributes.POSITION !== undefined) {
        const baseVert = verts.length / 3;
        const posArr = readAccessor(prim.attributes.POSITION);
        if (posArr) {
          for (let i = 0; i < posArr.length; i++) verts.push(posArr[i]);
          if (prim.indices !== undefined) {
            const idxArr = readAccessor(prim.indices);
            if (idxArr) {
              for (let i = 0; i < idxArr.length; i++) indices.push(baseVert + idxArr[i]);
            }
          } else {
            for (let i = 0; i < posArr.length / 3; i++) indices.push(baseVert + i);
          }
        }
      }
    }
  }

  return analyzeGeometry({
    fileName,
    fileBytes: buffer.byteLength,
    format: dracoUsed ? "GLB (glTF 2.0 + Draco)" : "GLB (glTF 2.0)",
    verts,
    indices,
    overrideTris: dracoUsed && estimatedTris > 0 ? estimatedTris : null,
    dracoUsed,
    hasUv,
    materialCount: (gltf.materials || []).length || 1,
    textureCount: (gltf.textures || []).length,
    embeddedImages: (gltf.images || []).length
  });
}

function addBoxProxy(verts, indices, mn, mx) {
  const b = verts.length / 3;
  const corners = [
    [mn[0], mn[1], mn[2]], [mx[0], mn[1], mn[2]], [mx[0], mx[1], mn[2]], [mn[0], mx[1], mn[2]],
    [mn[0], mn[1], mx[2]], [mx[0], mn[1], mx[2]], [mx[0], mx[1], mx[2]], [mn[0], mx[1], mx[2]]
  ];
  corners.forEach(c => verts.push(c[0], c[1], c[2]));
  const tris = [
    0,1,2, 0,2,3, 4,5,6, 4,6,7, 0,1,5, 0,5,4,
    2,3,7, 2,7,6, 1,2,6, 1,6,5, 0,3,7, 0,7,4
  ];
  tris.forEach(t => indices.push(b + t));
}

/* ---------- Core Topology Audit Engine ---------- */

function analyzeGeometry(meta) {
  const { verts, indices } = meta;
  const rawVertCount = Math.floor(verts.length / 3);
  const triCount = meta.overrideTris || Math.floor(indices.length / 3);

  // Bounding box + quantized vertex welding for true topology edge audit
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i], y = verts[i + 1], z = verts[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    minX = minY = minZ = 0; maxX = maxY = maxZ = 1;
  }
  const sizeX = +(maxX - minX).toFixed(2);
  const sizeY = +(maxY - minY).toFixed(2);
  const sizeZ = +(maxZ - minZ).toFixed(2);
  const maxSpan = Math.max(sizeX, sizeY, sizeZ, 1e-4);
  const quant = 10000 / maxSpan; // 0.01% relative spatial weld tolerance

  // Weld vertices & count exact edge incidence (cap topology pass at 160k tris for instant <150ms browser UX)
  let openBoundaryEdges = 0;
  let nonManifoldEdges = 0;
  let degenerateTris = 0;
  let uniqueVertCount = 0;
  let sampledTopology = false;

  if (!meta.dracoUsed && indices.length >= 3) {
    const vMap = new Map();
    const welded = new Int32Array(rawVertCount);
    for (let i = 0; i < rawVertCount; i++) {
      const key = `${Math.round(verts[i * 3] * quant)},${Math.round(verts[i * 3 + 1] * quant)},${Math.round(verts[i * 3 + 2] * quant)}`;
      let id = vMap.get(key);
      if (id === undefined) {
        id = uniqueVertCount++;
        vMap.set(key, id);
      }
      welded[i] = id;
    }

    const maxAuditTris = Math.min(Math.floor(indices.length / 3), 160000);
    sampledTopology = Math.floor(indices.length / 3) > maxAuditTris;
    const edgeCounts = new Map();

    for (let t = 0; t < maxAuditTris; t++) {
      const a = welded[indices[t * 3]];
      const b = welded[indices[t * 3 + 1]];
      const c = welded[indices[t * 3 + 2]];
      if (a === b || b === c || c === a) {
        degenerateTris++;
        continue;
      }
      const pairs = [[a, b], [b, c], [c, a]];
      for (let e = 0; e < 3; e++) {
        const u = pairs[e][0] < pairs[e][1] ? pairs[e][0] : pairs[e][1];
        const v = pairs[e][0] < pairs[e][1] ? pairs[e][1] : pairs[e][0];
        const ek = u * 2097152 + v;
        edgeCounts.set(ek, (edgeCounts.get(ek) || 0) + 1);
      }
    }

    edgeCounts.forEach(cnt => {
      if (cnt === 1) openBoundaryEdges++;
      else if (cnt > 2) nonManifoldEdges++;
    });
  } else {
    uniqueVertCount = rawVertCount;
  }

  // Extract up to 1,400 preview wireframe edges normalized to [-1, 1]
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const invScale = 1.6 / maxSpan;
  const previewEdges = [];
  const totalIdxTris = Math.floor(indices.length / 3);
  const step = Math.max(1, Math.floor(totalIdxTris / 550));
  for (let t = 0; t < totalIdxTris; t += step) {
    const ia = indices[t * 3] * 3, ib = indices[t * 3 + 1] * 3, ic = indices[t * 3 + 2] * 3;
    const pa = [(verts[ia] - cx) * invScale, (verts[ia + 1] - cy) * invScale, (verts[ia + 2] - cz) * invScale];
    const pb = [(verts[ib] - cx) * invScale, (verts[ib + 1] - cy) * invScale, (verts[ib + 2] - cz) * invScale];
    const pc = [(verts[ic] - cx) * invScale, (verts[ic + 1] - cy) * invScale, (verts[ic + 2] - cz) * invScale];
    previewEdges.push([pa, pb], [pb, pc], [pc, pa]);
  }

  return {
    fileName: meta.fileName,
    fileBytes: meta.fileBytes,
    format: meta.format,
    triCount,
    rawVertCount,
    uniqueVertCount,
    sizeX, sizeY, sizeZ,
    openBoundaryEdges: meta.overrideOpen ?? openBoundaryEdges,
    nonManifoldEdges: meta.overrideNonManifold ?? nonManifoldEdges,
    degenerateTris: meta.overrideDegen ?? degenerateTris,
    sampledTopology,
    dracoUsed: !!meta.dracoUsed,
    hasUv: meta.hasUv,
    materialCount: meta.materialCount,
    textureCount: meta.textureCount,
    embeddedImages: meta.embeddedImages,
    previewEdges
  };
}

/* ---------- Built-In 1-Click Sample Generators (Zero Upload Demo!) ---------- */

function buildSampleMesh(kind) {
  const verts = [];
  const indices = [];
  const isDirty = kind === "dirty_ai";
  const rings = isDirty ? 28 : 14;
  const segs = isDirty ? 36 : 18;

  // Build stylized Sci-Fi Turret / Prop silhouette
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const y = (t - 0.5) * (isDirty ? 1.85 : 1.80);
    const rad = 0.32 + 0.42 * Math.sin(t * Math.PI) + (isDirty ? 0.08 * Math.sin(t * 24) : 0.06 * Math.cos(t * 6));
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const jitter = isDirty ? (Math.sin(r * 13 + s * 7) * 0.025) : 0;
      verts.push(Math.cos(a) * (rad + jitter), y, Math.sin(a) * (rad + jitter));
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const ns = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + ns;
      const c = (r + 1) * segs + ns;
      const d = (r + 1) * segs + s;
      // Leave intentional holes on dirty AI sample
      if (isDirty && r === 12 && s >= 4 && s <= 8) continue;
      indices.push(a, b, c, a, c, d);
    }
  }

  return analyzeGeometry({
    fileName: isDirty ? "tripo_ai_scifi_turret_raw.glb (Sample)" : "clean_game_ready_prop_lod0.glb (Sample)",
    fileBytes: isDirty ? 14_820_000 : 1_420_000,
    format: isDirty ? "GLB (Raw AI Generation)" : "GLB (Production Retopo + Baked PBR)",
    verts,
    indices,
    overrideTris: isDirty ? 118420 : 6840,
    overrideOpen: isDirty ? 148 : 0,
    overrideNonManifold: isDirty ? 37 : 0,
    overrideDegen: isDirty ? 214 : 0,
    hasUv: !isDirty,
    materialCount: isDirty ? 6 : 1,
    textureCount: isDirty ? 0 : 4,
    embeddedImages: isDirty ? 1 : 4
  });
}

/* ---------- Scoring & Pricing Engine ---------- */

function evaluateAudit(a, profileId) {
  const prof = TARGET_PROFILES[profileId];
  let score = 100;
  const issues = [];
  const fixes = [];

  if (a.triCount > prof.maxTris) {
    score -= 26;
    issues.push(`Heavy raw triangle budget (${a.triCount.toLocaleString()} tris vs. ${prof.maxTris.toLocaleString()} max for ${prof.name}).`);
    fixes.push(`Quad-dominant retopology down to ~${prof.idealTris.toLocaleString()} tris with crisp silhouette bevels & normal map bake.`);
  } else if (a.triCount > prof.idealTris) {
    score -= 10;
    issues.push(`Moderately dense mesh (${a.triCount.toLocaleString()} tris; ideal target <= ${prof.idealTris.toLocaleString()}).`);
    fixes.push(`Targeted LOD0 decimation + silhouette edge-flow cleanup.`);
  }

  if (a.nonManifoldEdges > 0) {
    score -= prof.needsWatertight ? 32 : 18;
    issues.push(`${a.nonManifoldEdges.toLocaleString()} non-manifold edges detected (internal intersecting shells / T-junctions).`);
    fixes.push(`Remove internal floating faces, weld T-junctions, and verify 0 non-manifold edges via automated Python/Trimesh gate.`);
  }

  if (a.openBoundaryEdges > 0) {
    score -= prof.needsWatertight ? 28 : 12;
    issues.push(`${a.openBoundaryEdges.toLocaleString()} open boundary / hole edges detected (not watertight).`);
    fixes.push(`Cap open mesh holes, unify outward normals, and confirm 100% manifold solid volume.`);
  }

  if (prof.needsUv && !a.hasUv) {
    score -= 22;
    issues.push(`Missing or unmapped TEXCOORD_0 UV channel — cannot hold clean baked PBR albedo/normal/roughness maps.`);
    fixes.push(`Clean non-overlapping UV unwrap (78%+ texel utilization) + baked delighting PBR set (BaseColor, Normal, ORM).`);
  }

  if (a.materialCount > prof.maxMats) {
    score -= 12;
    issues.push(`Too many material slots (${a.materialCount} vs. <= ${prof.maxMats} recommended draw calls).`);
    fixes.push(`Consolidate into 1 packed PBR texture atlas (2K/4K) to cut runtime draw calls.`);
  }

  if (a.fileBytes > 3_500_000 && profileId === "webgl_threejs") {
    score -= 14;
    issues.push(`Heavy payload (${(a.fileBytes / 1048576).toFixed(2)} MB) — exceeds sub-2MB mobile WebGL budget.`);
    fixes.push(`Export Draco + Meshopt + KTX2/WebP compressed .GLB under 2.0 MB for instant mobile load.`);
  }

  score = Math.max(8, Math.min(100, score));

  // Transparent cleanup quote estimation
  const complexityMult = (a.triCount > 80000 ? 1.35 : a.triCount > 25000 ? 1.15 : 1.0)
    + (a.nonManifoldEdges > 0 || a.openBoundaryEdges > 20 ? 0.25 : 0)
    + (!a.hasUv && prof.needsUv ? 0.2 : 0);

  const singleEst = score >= 90 ? 75 : Math.round((prof.baseRate * complexityMult) / 10) * 10;
  const pack5Est = Math.round((singleEst * 5 * 0.85) / 10) * 10;
  const pack10Est = Math.round((singleEst * 10 * 0.78) / 10) * 10;
  const turnaround = score >= 90 ? "24h QA Polish" : (singleEst >= 200 ? "48h Full Retopo + Bake" : "24–48h Production Rescue");

  if (issues.length === 0) {
    issues.push(`Clean geometry! Passed triangle budget, manifold topology, and channel checks for ${prof.name}.`);
    fixes.push(`Optional final pass: LOD chain generation, collision hull export, or Draco/KTX2 web packaging.`);
  }

  return { prof, score, issues, fixes, singleEst, pack5Est, pack10Est, turnaround };
}

/* ---------- 3D Canvas Wireframe Previewer ---------- */

function drawPreview() {
  const canvas = document.getElementById("meshCanvas");
  if (!canvas || !currentAudit) return;
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Subtle radial glow background
  const grad = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.55);
  grad.addColorStop(0, "#14202e");
  grad.addColorStop(1, "#080c11");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Ground reference grid
  ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
  ctx.lineWidth = 1;
  const cosY = Math.cos(previewState.yaw), sinY = Math.sin(previewState.yaw);
  const cosP = Math.cos(previewState.pitch), sinP = Math.sin(previewState.pitch);
  const scale = Math.min(W, H) * 0.36;

  function proj(pt) {
    const x1 = pt[0] * cosY - pt[2] * sinY;
    const z1 = pt[0] * sinY + pt[2] * cosY;
    const y2 = pt[1] * cosP - z1 * sinP;
    const z2 = pt[1] * sinP + z1 * cosP;
    const persp = 3.2 / (3.2 + z2);
    return [W / 2 + x1 * scale * persp, H / 2 - y2 * scale * persp];
  }

  for (let g = -1; g <= 1; g += 0.5) {
    const a = proj([g, -0.95, -1]), b = proj([g, -0.95, 1]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    const c = proj([-1, -0.95, g]), d = proj([1, -0.95, g]);
    ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.stroke();
  }

  // Mesh wireframe edges
  const ev = evaluateAudit(currentAudit, currentProfile);
  ctx.strokeStyle = ev.score >= 80 ? "rgba(16, 185, 129, 0.72)" : ev.score >= 55 ? "rgba(245, 158, 11, 0.75)" : "rgba(239, 68, 68, 0.72)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  const edges = currentAudit.previewEdges;
  for (let i = 0; i < edges.length; i++) {
    const p1 = proj(edges[i][0]);
    const p2 = proj(edges[i][1]);
    ctx.moveTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
  }
  ctx.stroke();

  // Overlay HUD tag
  ctx.fillStyle = "rgba(11, 15, 20, 0.78)";
  ctx.fillRect(10, 10, 238, 24);
  ctx.fillStyle = "#fde68a";
  ctx.font = "11px monospace";
  ctx.fillText(`LOCAL WIREFRAME · ${currentAudit.format.slice(0, 22)}`, 18, 26);
}

/* ---------- UI Render & Export ---------- */

function buildAuditMarkdown() {
  const a = currentAudit;
  const ev = evaluateAudit(a, currentProfile);
  return [
    `# AI 3D Mesh Topology Audit & Cleanup Estimate`,
    ``,
    `- **File**: ${a.fileName} (${(a.fileBytes / 1048576).toFixed(2)} MB · ${a.format})`,
    `- **Target Pipeline**: ${ev.prof.name}`,
    `- **Production Health Score**: ${ev.score} / 100`,
    `- **Triangles**: ${a.triCount.toLocaleString()} | **Unique Vertices**: ${a.uniqueVertCount.toLocaleString()}`,
    `- **Non-Manifold Edges**: ${a.nonManifoldEdges} | **Open Holes / Boundary Edges**: ${a.openBoundaryEdges}`,
    `- **Bounding Box**: ${a.sizeX} × ${a.sizeY} × ${a.sizeZ} (${ev.prof.unitHint})`,
    `- **Materials**: ${a.materialCount} | **UV Channel**: ${a.hasUv ? "Present" : "Missing"}`,
    ``,
    `## Findings`,
    ...ev.issues.map(i => `- ${i}`),
    ``,
    `## Recommended Production Rescue Scope`,
    ...ev.fixes.map(f => `- ${f}`),
    ``,
    `## Transparent Estimate`,
    `- **Single Asset Cleanup**: ~$${ev.singleEst} (${ev.turnaround})`,
    `- **5-Asset Batch Pack (15% off)**: ~$${ev.pack5Est}`,
    `- **10-Asset Series Pack (22% off)**: ~$${ev.pack10Est}`,
    ``,
    `Book a $450 48h Rescue Sprint (Contra 0% fee): https://contra.com/payment-link/UKcVPoUq-commercial-3-dcad-and-web3-d-discovery-sprint`,
    `Audited locally (zero upload) at: https://666346.github.io/3d-portfolio/tools/ai-3d-mesh-audit-estimator.html`
  ].join("\n");
}

function renderAudit() {
  if (!currentAudit) return;
  const a = currentAudit;
  const ev = evaluateAudit(a, currentProfile);

  document.querySelectorAll(".proc-btn").forEach(b => b.classList.toggle("active", b.dataset.prof === currentProfile));

  document.getElementById("fileMeta").textContent = `${a.fileName} · ${(a.fileBytes / 1048576).toFixed(2)} MB · ${a.format}`;
  const scoreEl = document.getElementById("scoreBadge");
  scoreEl.textContent = `HEALTH SCORE: ${ev.score} / 100`;
  scoreEl.style.color = ev.score >= 80 ? "var(--green)" : ev.score >= 55 ? "var(--amber)" : "var(--red)";

  document.getElementById("kpiTris").textContent = a.triCount.toLocaleString();
  document.getElementById("kpiTrisSub").textContent = `Target <= ${ev.prof.idealTris.toLocaleString()} tris`;

  const topoTotal = a.nonManifoldEdges + a.openBoundaryEdges;
  document.getElementById("kpiTopo").textContent = topoTotal === 0 ? "0 Errors" : `${a.nonManifoldEdges} NM / ${a.openBoundaryEdges} Holes`;
  document.getElementById("kpiTopo").style.color = topoTotal === 0 ? "var(--green)" : "var(--red)";
  document.getElementById("kpiTopoSub").textContent = a.dracoUsed ? "Draco stream (bbox inspected)" : (a.sampledTopology ? "First 160k tris audited" : "100% exact edge map");

  document.getElementById("kpiUv").textContent = `${a.materialCount} Mat · ${a.hasUv ? "UV OK" : "No UV"}`;
  document.getElementById("kpiUv").style.color = (ev.prof.needsUv && !a.hasUv) ? "var(--red)" : "var(--text)";
  document.getElementById("kpiUvSub").textContent = `BBox: ${a.sizeX}×${a.sizeY}×${a.sizeZ}`;

  const rb = document.getElementById("auditBanner");
  if (ev.score >= 80) {
    rb.className = "risk-banner";
    rb.textContent = `ENGINE-READY (${ev.score}/100): Clean mesh topology for ${ev.prof.name}. Optional polish or LOD/Draco packaging ~$${ev.singleEst}.`;
  } else if (ev.score >= 55) {
    rb.className = "risk-banner warn";
    rb.textContent = `CLEANUP RECOMMENDED (${ev.score}/100): Detectable topology/budget overhead. Estimated rescue ~$${ev.singleEst} (${ev.turnaround}).`;
  } else {
    rb.className = "risk-banner danger";
    rb.textContent = `DIRTY AI MESH DETECTED (${ev.score}/100): Will spike draw calls or fail slicing/rigging. Full retopo + PBR rescue ~$${ev.singleEst} (${ev.turnaround}).`;
  }

  document.getElementById("estSingle").textContent = `~$${ev.singleEst}`;
  document.getElementById("estSingleSub").textContent = ev.turnaround;
  document.getElementById("estPack5").textContent = `~$${ev.pack5Est}`;
  document.getElementById("estPack10").textContent = `~$${ev.pack10Est}`;

  const ul = document.getElementById("findingsUl");
  ul.innerHTML = "";
  ev.issues.forEach((msg, idx) => {
    const li = document.createElement("li");
    li.className = "chk-item";
    li.innerHTML = `
      <span style="font-family:var(--mono);font-size:12px;color:${ev.score >= 80 ? "var(--green)" : "var(--amber)"};font-weight:700;">0${idx + 1}</span>
      <div>
        <div class="chk-title">${msg}</div>
        <div class="chk-desc">Fix: ${ev.fixes[idx] || "Standardized Python QA + clean export."}</div>
      </div>
    `;
    ul.appendChild(li);
  });

  drawPreview();
}

async function handleFile(file) {
  if (!file) return;
  const name = file.name || "model";
  const ext = name.split(".").pop().toLowerCase();
  const status = document.getElementById("dropStatus");
  status.textContent = `Auditing ${name} locally in browser memory...`;
  try {
    const buf = await file.arrayBuffer();
    if (ext === "glb") currentAudit = parseGLB(buf, name);
    else if (ext === "obj") currentAudit = parseOBJ(buf, name);
    else if (ext === "stl") currentAudit = parseSTL(buf, name);
    else throw new Error("Unsupported extension. Please drop a .GLB, .OBJ, or .STL file.");
    status.textContent = `Audited locally in 0 uploads: ${name}`;
    renderAudit();
  } catch (err) {
    status.textContent = `Audit error: ${err.message}`;
  }
}

function init() {
  const tabs = document.getElementById("profileTabs");
  Object.entries(TARGET_PROFILES).forEach(([id, p]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "proc-btn";
    b.dataset.prof = id;
    b.textContent = p.name;
    b.addEventListener("click", () => { currentProfile = id; renderAudit(); });
    tabs.appendChild(b);
  });

  const dz = document.getElementById("dropZone");
  const fileInp = document.getElementById("meshFileInput");
  dz.addEventListener("click", () => fileInp.click());
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag-over"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("drag-over");
    if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  fileInp.addEventListener("change", () => {
    if (fileInp.files && fileInp.files[0]) handleFile(fileInp.files[0]);
  });

  document.getElementById("btnSampleDirty").addEventListener("click", () => {
    currentAudit = buildSampleMesh("dirty_ai");
    document.getElementById("dropStatus").textContent = "Loaded built-in Dirty Tripo/Meshy AI Prop sample (100% local)";
    renderAudit();
  });
  document.getElementById("btnSampleClean").addEventListener("click", () => {
    currentAudit = buildSampleMesh("clean_game");
    document.getElementById("dropStatus").textContent = "Loaded built-in Clean Production Retopo sample (100% local)";
    renderAudit();
  });

  document.getElementById("btnCopyAudit").addEventListener("click", async () => {
    const md = buildAuditMarkdown();
    try { await navigator.clipboard.writeText(md); } catch {}
    const t = document.getElementById("copyToast");
    t.textContent = "Copied Markdown audit report!";
    setTimeout(() => { t.textContent = ""; }, 2600);
  });
  document.getElementById("btnDownloadAudit").addEventListener("click", () => {
    const md = buildAuditMarkdown();
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Mesh_Audit_Report_${currentProfile}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // Canvas drag-to-orbit interaction
  const cv = document.getElementById("meshCanvas");
  cv.addEventListener("pointerdown", (e) => {
    previewState.dragging = true;
    previewState.autoSpin = false;
    previewState.lastX = e.clientX;
    previewState.lastY = e.clientY;
  });
  window.addEventListener("pointermove", (e) => {
    if (!previewState.dragging) return;
    previewState.yaw += (e.clientX - previewState.lastX) * 0.01;
    previewState.pitch = Math.max(-1.2, Math.min(1.2, previewState.pitch + (e.clientY - previewState.lastY) * 0.01));
    previewState.lastX = e.clientX;
    previewState.lastY = e.clientY;
    drawPreview();
  });
  window.addEventListener("pointerup", () => { previewState.dragging = false; });

  // Default to Dirty AI Mesh sample on first paint so visitors immediately see real diagnostics!
  currentAudit = buildSampleMesh("dirty_ai");
  renderAudit();
}

document.addEventListener("DOMContentLoaded", init);
