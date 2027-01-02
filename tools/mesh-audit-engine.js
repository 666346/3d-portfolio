/* Client-Side Zero-Upload 3D Mesh Topology Auditor & Cleanup Estimator (.GLB / .OBJ / .STL)
 * 100% browser memory — zero server uploads, zero external CDN dependencies, NDA-safe.
 */

const TARGET_PROFILES = {
  ue5_unity: {
    name: "Unity / UE5",
    maxTris: 25000,
    idealTris: 12000,
    maxMats: 2,
    needsUv: true,
    needsWatertight: false,
    baseRate: 120
  },
  webgl_threejs: {
    name: "Blender / WebGL",
    maxTris: 18000,
    idealTris: 8000,
    maxMats: 2,
    needsUv: true,
    needsWatertight: false,
    baseRate: 140
  },
  fdm_sla_print: {
    name: "Bambu P2S / 3D Print",
    maxTris: 350000,
    idealTris: 120000,
    maxMats: 99,
    needsUv: false,
    needsWatertight: true,
    baseRate: 135
  }
};

let currentProfile = "ue5_unity";
let currentAudit = null;
let unitScale = "auto";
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
  let hasUv = true;

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/#.*/, "").trim();
    if (!line) continue;
    if (/^v\s/.test(line)) {
      const p = line.split(/\s+/);
      if (p.length >= 4) verts.push(parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]));
    } else if (/^vt\s/.test(line)) {
      uvCount++;
    } else if (line.startsWith("usemtl ")) {
      mats.add(line.slice(7).trim());
    } else if (/^f\s/.test(line)) {
      const p = line.split(/\s+/).slice(1);
      const vTotal = verts.length / 3;
      const faceVerts = [];
      let mapped = true;
      for (const tok of p) {
        const [pos, uv] = tok.split("/");
        let idx = Number(pos);
        if (!Number.isInteger(idx)) continue;
        if (idx < 0) idx = vTotal + idx;
        else idx = idx - 1;
        if (idx < 0 || idx >= vTotal) continue;
        faceVerts.push(idx);
        const textureIndex = Number(uv);
        if (!Number.isInteger(textureIndex) || !textureIndex || Math.abs(textureIndex) > uvCount) mapped = false;
      }
      if (faceVerts.length >= 3 && !mapped) hasUv = false;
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
    hasUv,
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
  let hasUv = true;
  let dracoUsed = false;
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
      const mode = prim.mode ?? 4;
      if (mode !== 4 && mode !== 5 && mode !== 6) continue;
      const posAcc = prim.attributes ? accessors[prim.attributes.POSITION] : null;
      if (!posAcc) continue;
      const uv = accessors[prim.attributes.TEXCOORD_0];
      if (!uv || uv.type !== "VEC2" || uv.count !== posAcc.count) hasUv = false;
      if (prim.extensions && prim.extensions.KHR_draco_mesh_compression) {
        dracoUsed = true;
        const count = prim.indices !== undefined ? accessors[prim.indices].count : posAcc.count;
        estimatedTris += mode === 4 ? Math.floor(count / 3) : Math.max(0, count - 2);
        if (posAcc.min && posAcc.max) addBoxProxy(verts, indices, posAcc.min, posAcc.max);
        continue;
      }
      const baseVert = verts.length / 3;
      const positions = readAccessor(prim.attributes.POSITION);
      const indexed = prim.indices !== undefined;
      const ids = indexed ? readAccessor(prim.indices) : null;
      if (!positions || (indexed && !ids)) throw new Error("Unreadable GLB geometry.");
      for (const value of positions) verts.push(value);
      const count = indexed ? ids.length : positions.length / 3;
      const vertex = i => baseVert + (indexed ? ids[i] : i);
      const before = indices.length;
      for (let i = 2; i < count; i += mode === 4 ? 3 : 1) {
        // Strip triangles alternate their first two vertices to preserve front faces.
        if (mode === 5 && i % 2) indices.push(vertex(i - 1), vertex(i - 2), vertex(i));
        else indices.push(vertex(mode === 6 ? 0 : i - 2), vertex(i - 1), vertex(i));
      }
      estimatedTris += (indices.length - before) / 3;
    }
  }

  return analyzeGeometry({
    fileName,
    fileBytes: buffer.byteLength,
    format: dracoUsed ? "GLB (glTF 2.0 + Draco)" : "GLB (glTF 2.0)",
    coordinateNote: "Mesh coordinates only. Scene transforms excluded.",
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

function computeMmDimensions(a, unitScale = a.unitScale || "auto") {
  const { sizeX, sizeY, sizeZ } = a;
  const unit = unitScale === "auto"
    ? (Math.max(sizeX, sizeY, sizeZ) <= 10 ? "m" : "mm")
    : unitScale;
  const factor = { m: 1000, cm: 10, mm: 1 }[unit];
  if (!Number.isFinite(factor)) throw new Error("Select Auto, m, cm or mm.");
  return { x: sizeX * factor, y: sizeY * factor, z: sizeZ * factor, unit, factor };
}

// A signed half-edge index preserves its direction relative to the sorted vertex IDs.
// Finalize incidence before linking faces: a third face invalidates a candidate pair.
function auditWinding(verts, indices, welded, vertexCount, faceCount) {
  const edges = new Map();
  const neighbor = new Int32Array(3 * faceCount);
  const polarity = new Int8Array(faceCount);
  let openBoundaryEdges = 0, nonManifoldEdges = 0, degenerateTris = 0;
  let invertedEdgeCount = 0, flippedTriCount = 0, windingConflicts = 0;
  let insideOutShell = false, zeroVolumeShells = 0;

  function addEdge(u, v, slot) {
    const forward = u < v;
    const key = forward ? u * vertexCount + v : v * vertexCount + u;
    const halfEdge = forward ? slot + 1 : -(slot + 1);
    const edge = edges.get(key);
    if (edge) {
      edge.second = halfEdge;
      edge.count++;
    } else {
      edges.set(key, { first: halfEdge, second: 0, count: 1 });
    }
  }

  for (let t = 0; t < faceCount; t++) {
    const i = 3 * t;
    const a = welded[indices[i]], b = welded[indices[i + 1]], c = welded[indices[i + 2]];
    if (a === undefined || b === undefined || c === undefined) throw new Error("Invalid face index.");
    const p = 3 * indices[i], q = 3 * indices[i + 1], r = 3 * indices[i + 2];
    const ux = verts[q] - verts[p], uy = verts[q + 1] - verts[p + 1], uz = verts[q + 2] - verts[p + 2];
    const vx = verts[r] - verts[p], vy = verts[r + 1] - verts[p + 1], vz = verts[r + 2] - verts[p + 2];
    if (a === b || b === c || c === a ||
        (uy * vz === uz * vy && uz * vx === ux * vz && ux * vy === uy * vx)) {
      degenerateTris++;
      polarity[t] = 2; // No winding or usable incident edges.
      continue;
    }
    addEdge(a, b, i);
    addEdge(b, c, i + 1);
    addEdge(c, a, i + 2);
  }

  for (const { first, second, count } of edges.values()) {
    if (count === 1) openBoundaryEdges++;
    else if (count > 2) nonManifoldEdges++;
    else {
      const i = Math.abs(first) - 1, j = Math.abs(second) - 1;
      const sign = (first > 0) === (second > 0) ? -1 : 1;
      if (sign < 0) invertedEdgeCount++;
      neighbor[i] = sign * (Math.floor(j / 3) + 1);
      neighbor[j] = sign * (Math.floor(i / 3) + 1);
    }
  }

  const queue = new Int32Array(faceCount);
  for (let start = 0; start < faceCount; start++) {
    if (polarity[start]) continue;
    let count = 1, opposite = 0, unpaired = 0, conflicts = 0;
    polarity[start] = 1;
    queue[0] = start;
    for (let head = 0; head < count; head++) {
      const t = queue[head];
      if (polarity[t] < 0) opposite++;
      for (let i = t * 3; i < t * 3 + 3; i++) {
        const link = neighbor[i];
        if (!link) {
          unpaired++;
          continue;
        }
        const next = Math.abs(link) - 1;
        const expected = link < 0 ? -polarity[t] : polarity[t];
        if (!polarity[next]) {
          polarity[next] = expected;
          queue[count++] = next;
        } else if (polarity[next] !== expected && t < next) {
          conflicts++; // Count each contradictory cycle edge once.
        }
      }
    }

    windingConflicts += conflicts;
    let flipped = Math.min(opposite, count - opposite);
    // Unpaired sides include cuts at non-manifold edges, which split components.
    const componentEdges = (3 * count + unpaired) / 2;
    if (!conflicts && unpaired <= 0.05 * componentEdges) {
      // Center the reference tetrahedra per component for far-from-origin geometry
      // and to keep the near-closed volume independent of model translation.
      let x = 0, y = 0, z = 0;
      for (let j = 0; j < count; j++) {
        for (let i = 3 * queue[j]; i < 3 * queue[j] + 3; i++) {
          const p = 3 * indices[i];
          x += verts[p]; y += verts[p + 1]; z += verts[p + 2];
        }
      }
      x /= 3 * count; y /= 3 * count; z /= 3 * count;
      let aligned = 0, original = 0, magnitude = 0, radius = 0;
      for (let j = 0; j < count; j++) {
        const t = queue[j];
        const p = 3 * indices[3 * t], q = 3 * indices[3 * t + 1], r = 3 * indices[3 * t + 2];
        const ax = verts[p] - x, ay = verts[p + 1] - y, az = verts[p + 2] - z;
        const bx = verts[q] - x, by = verts[q + 1] - y, bz = verts[q + 2] - z;
        const cx = verts[r] - x, cy = verts[r + 1] - y, cz = verts[r + 2] - z;
        radius = Math.max(radius, Math.abs(ax), Math.abs(ay), Math.abs(az),
          Math.abs(bx), Math.abs(by), Math.abs(bz), Math.abs(cx), Math.abs(cy), Math.abs(cz));
        const volume = (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
        aligned += polarity[t] * volume;
        original += volume;
        magnitude += Math.abs(volume);
      }
      // Dense, flat sheets can pass the boundary ratio yet enclose only roundoff noise.
      const epsilon = Math.max(magnitude * Number.EPSILON * 32, 1e-10 * radius ** 3);
      if (Math.abs(aligned) > epsilon) {
        flipped = aligned > 0 ? opposite : count - opposite;
        if (!unpaired && original < -epsilon) insideOutShell = true;
      } else if (!unpaired) {
        zeroVolumeShells++;
      }
    }
    flippedTriCount += flipped;
  }
  const valid = faceCount - degenerateTris;
  const flippedNormalPct = valid ? Math.round(flippedTriCount * 1000 / valid) / 10 : 0;
  return { openBoundaryEdges, nonManifoldEdges, degenerateTris, invertedEdgeCount,
    flippedTriCount, flippedNormalPct, insideOutShell, zeroVolumeShells, windingConflicts };
}

function analyzeGeometry(meta) {
  const { verts, indices } = meta;
  const rawVertCount = Math.floor(verts.length / 3);
  const totalFaces = Math.floor(indices.length / 3);
  const triCount = meta.overrideTris ?? totalFaces;
  if (!triCount || (!totalFaces && !meta.dracoUsed)) throw new Error("No triangle faces found.");

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < verts.length; i += 3) {
    const x = verts[i], y = verts[i + 1], z = verts[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error("Invalid vertex coordinates.");
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (!rawVertCount) throw new Error("No readable vertex positions or bounds.");
  const sizeX = maxX - minX, sizeY = maxY - minY, sizeZ = maxZ - minZ;
  const maxSpan = Math.max(sizeX, sizeY, sizeZ) || 1;
  const unitScale = meta.unitScale || "auto";
  const mmDimensions = computeMmDimensions({ sizeX, sizeY, sizeZ }, unitScale);
  const auditedFaces = meta.dracoUsed ? 0 : Math.min(totalFaces, 160000);
  const sampledTopology = !meta.dracoUsed && totalFaces > auditedFaces;
  let uniqueVertCount = rawVertCount;
  let topology = {};
  if (auditedFaces) {
    // Weld coincident vertices across STL facets and UV seams before comparing edges.
    const vMap = new Map();
    const welded = new Int32Array(rawVertCount);
    const quant = 100000 / maxSpan;
    for (let i = 0; i < rawVertCount; i++) {
      const x = Math.round((verts[i * 3] - minX) * quant);
      const y = Math.round((verts[i * 3 + 1] - minY) * quant);
      const z = Math.round((verts[i * 3 + 2] - minZ) * quant);
      const key = (x * 100001 + y) * 100001 + z;
      let id = vMap.get(key);
      if (id === undefined) {
        id = vMap.size;
        vMap.set(key, id);
      }
      welded[i] = id;
    }
    uniqueVertCount = vMap.size;
    topology = auditWinding(verts, indices, welded, uniqueVertCount, auditedFaces);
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
    coordinateNote: meta.coordinateNote || "",
    triCount,
    rawVertCount,
    uniqueVertCount,
    sizeX, sizeY, sizeZ,
    unitScale, mmDimensions,
    openBoundaryEdges: meta.overrideOpen ?? topology.openBoundaryEdges ?? 0,
    nonManifoldEdges: meta.overrideNonManifold ?? topology.nonManifoldEdges ?? 0,
    degenerateTris: meta.overrideDegen ?? topology.degenerateTris ?? 0,
    invertedEdgeCount: meta.overrideInvertedEdges ?? topology.invertedEdgeCount ?? 0,
    flippedNormalPct: meta.overrideFlippedPct ?? topology.flippedNormalPct ?? 0,
    flippedTriCount: meta.overrideFlippedPct !== undefined
      ? Math.round(triCount * meta.overrideFlippedPct / 100) : (topology.flippedTriCount ?? 0),
    insideOutShell: meta.overrideInsideOut ?? topology.insideOutShell ?? false,
    zeroVolumeShells: topology.zeroVolumeShells ?? 0,
    windingConflicts: topology.windingConflicts ?? 0,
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

  if (isDirty) {
    for (const axis of [0, 2]) {
      const values = verts.filter((_, i) => i % 3 === axis);
      const min = Math.min(...values), span = Math.max(...values) - min;
      for (let i = axis; i < verts.length; i += 3) {
        verts[i] = ((verts[i] - min) / span - 0.5) * 0.92;
      }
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
    overrideFlippedPct: isDirty ? 14.8 : 0.0,
    overrideInvertedEdges: isDirty ? 412 : 0,
    overrideInsideOut: false,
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

  if (prof.needsWatertight && a.zeroVolumeShells) {
    score -= 28;
    issues.push(`Closed shells with no measurable volume: ${a.zeroVolumeShells}. These cannot form printable solids.`);
    fixes.push("Remove coincident faces, add wall thickness and verify positive enclosed volume before slicing.");
  }

  if (a.dracoUsed || a.sampledTopology) {
    score = Math.min(score, 81);
    issues.push(a.dracoUsed ? "Draco geometry is compressed. Only metadata and bounds were inspected."
      : "Topology and winding cover the first 160,000 triangles. Cut edges may appear open.");
    fixes.push("Verify the full, uncompressed mesh before production.");
  } else if (a.triCount > 0 && a.degenerateTris === a.triCount) {
    score = 0;
    issues.push("All triangles have zero area after welding.");
    fixes.push("Re-export with valid, non-degenerate faces.");
  }

  if (a.flippedNormalPct >= 5 || a.insideOutShell) {
    score -= prof.needsWatertight ? 22 : 24;
    issues.push(`${a.flippedNormalPct.toFixed(1)}% flipped normals · ${a.invertedEdgeCount} same-direction shared edges.${a.insideOutShell ? " Inside-out shell detected." : ""}`);
    fixes.push("Recalculate consistent outward normals, fix inside-out shells, and verify 0% backface culling artifacts.");
  } else if (a.flippedNormalPct > 0 || a.flippedTriCount > 0) {
    score -= 10;
    issues.push(`Minor winding flips on ${a.flippedTriCount} triangles (${a.flippedNormalPct.toFixed(1)}%).`);
    fixes.push("Align reversed faces with adjacent normals and inspect backface culling.");
  }
  if (a.windingConflicts) {
    score = Math.min(score, 81);
    issues.push(`${a.windingConflicts} orientation conflicts. Flipped counts are estimates on non-orientable patches.`);
    fixes.push("Split conflicting seams, rebuild the patch and run the winding check again.");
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

  score = Math.max(0, Math.min(100, score));
  const blocker = prof.needsWatertight
    ? (a.insideOutShell ? "Inside-out shell" : a.zeroVolumeShells ? "Zero-volume shell" :
      a.nonManifoldEdges ? "Non-manifold edges" : a.openBoundaryEdges ? "Open boundaries" : "")
    : (a.flippedNormalPct >= 8 ? "Excess winding flips" : !a.hasUv ? "Missing UVs" : "");
  const light = blocker || score < 55 ? "RED" : score >= 82 ? "GREEN" : "AMBER";
  const status = { RED: "FAIL · BLOCKED", AMBER: "WARN · CLEANUP", GREEN: "PASS · READY" }[light];
  let verdict = blocker;
  if (!verdict) {
    if (a.dracoUsed) verdict = "Draco bounds only";
    else if (a.sampledTopology) verdict = "Partial audit only";
    else if (a.triCount > 0 && a.degenerateTris === a.triCount) verdict = "No usable faces";
    else if (a.windingConflicts) verdict = "Winding conflict";
    else if (a.flippedNormalPct >= 5) verdict = "Reversed faces";
    else if (a.triCount > prof.maxTris) verdict = "Over triangle limit";
    else if (a.nonManifoldEdges) verdict = "Non-manifold edges";
    else if (a.openBoundaryEdges) verdict = "Open boundaries";
    else if (a.materialCount > prof.maxMats) verdict = "Excess materials";
    else if (profileId === "webgl_threejs" && a.fileBytes > 3_500_000) verdict = "Large web payload";
    else if (a.flippedTriCount) verdict = "Minor winding flips";
    else if (a.triCount > prof.idealTris) verdict = "Above ideal budget";
    else verdict = prof.needsWatertight ? "Closed, outward shell" : "UVs and budget OK";
  }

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

  return { prof, score, light, status, verdict, issues, fixes, singleEst, pack5Est, pack10Est, turnaround };
}

function evaluateAllPipelines(audit) {
  return Object.fromEntries(Object.keys(TARGET_PROFILES).map(id => [id, evaluateAudit(audit, id)]));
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
  const light = evaluateAudit(currentAudit, currentProfile).light;
  ctx.strokeStyle = light === "GREEN" ? "rgba(16, 185, 129, 0.72)" : light === "AMBER" ? "rgba(245, 158, 11, 0.75)" : "rgba(239, 68, 68, 0.72)";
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

function displayDimensions(a) {
  const mm = computeMmDimensions(a, unitScale);
  const format = (...values) => values.map(n => Number(n.toPrecision(7))).join(" × ");
  return {
    raw: `${format(a.sizeX, a.sizeY, a.sizeZ)} ${mm.unit}`,
    calibrated: `${format(mm.x, mm.y, mm.z)} mm`,
    hint: `${unitScale === "auto" ? "Auto assumes" : "Using"} ${mm.unit} · ×${mm.factor} to mm`
  };
}

function buildAuditMarkdown() {
  const a = currentAudit;
  const pipelines = evaluateAllPipelines(a);
  const ev = pipelines[currentProfile];
  const dims = displayDimensions(a);
  const topology = a.dracoUsed ? ["- Draco bounds only. Topology and winding not inspected."] : [
    `- **Non-manifold edges**: ${a.nonManifoldEdges} | **Open boundary edges**: ${a.openBoundaryEdges} | **Degenerate triangles**: ${a.degenerateTris}`,
    `- **Flipped normals**: ${a.flippedNormalPct.toFixed(1)}% (${a.flippedTriCount} triangles) | **Inverted shared edges**: ${a.invertedEdgeCount} | **Inside-out shell**: ${a.insideOutShell ? "Yes" : "No"}`,
    ...(a.sampledTopology ? ["- Partial topology and winding audit (first 160,000 triangles)."] : [])
  ];
  return [
    "# AI 3D Mesh Topology Audit & Cleanup Estimate",
    "",
    `- **File**: ${a.fileName} (${(a.fileBytes / 1048576).toFixed(2)} MB · ${a.format})`,
    `- **Target Pipeline**: ${ev.prof.name}`,
    `- **Production Health Score**: ${ev.score} / 100 · ${ev.status}`,
    `- **Triangles**: ${a.triCount.toLocaleString()}` +
      (a.dracoUsed ? " (estimated)" : ` | **Unique Vertices**: ${a.uniqueVertCount.toLocaleString()}`),
    ...topology,
    `- **Bounding box (X × Y × Z)**: ${dims.calibrated} | **Raw**: ${dims.raw} (${dims.hint})`,
    ...(a.coordinateNote ? [`- ${a.coordinateNote}`] : []),
    `- **Materials**: ${a.materialCount} | **UV Channel**: ${a.hasUv ? "Present" : "Missing"}`,
    "",
    "## Pipeline readiness",
    ...Object.values(pipelines).map(p => `- **${p.prof.name}**: ${p.light} · ${p.status} · ${p.score} / 100 · ${p.verdict}`),
    "",
    "## Findings",
    ...ev.issues.map(i => `- ${i}`),
    "",
    "## Recommended Production Rescue Scope",
    ...ev.fixes.map(f => `- ${f}`),
    "",
    "## Transparent Estimate",
    `- **Single Asset Cleanup**: ~$${ev.singleEst} (${ev.turnaround})`,
    `- **5-Asset Batch Pack (15% off)**: ~$${ev.pack5Est}`,
    `- **10-Asset Series Pack (22% off)**: ~$${ev.pack10Est}`,
    "",
    "Book a $450 48h Rescue Sprint (Contra 0% fee): https://contra.com/payment-link/UKcVPoUq-commercial-3-dcad-and-web3-d-discovery-sprint",
    "Audited locally (zero upload) at: https://666346.github.io/3d-portfolio/tools/ai-3d-mesh-audit-estimator.html"
  ].join("\n");
}

function renderDimensions() {
  const dims = displayDimensions(currentAudit);
  document.querySelectorAll("#unitScale [data-unit]").forEach(b => {
    b.setAttribute("aria-pressed", b.dataset.unit === unitScale);
  });
  document.getElementById("kpiMm").textContent = dims.calibrated;
  document.getElementById("kpiUvSub").textContent = `Raw: ${dims.raw}` +
    (currentAudit.coordinateNote ? ` · ${currentAudit.coordinateNote}` : "");
  document.getElementById("unitHint").textContent = dims.hint;
}

function renderAudit() {
  if (!currentAudit) return;
  const a = currentAudit;
  const pipelines = evaluateAllPipelines(a);
  const ev = pipelines[currentProfile];

  document.querySelectorAll("#profileTabs .proc-btn").forEach(b => {
    const active = b.dataset.prof === currentProfile;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", active);
  });
  document.querySelectorAll("#pipelineMatrix .pipeline-card").forEach(card => {
    const result = pipelines[card.dataset.prof];
    card.dataset.light = result.light;
    card.setAttribute("aria-pressed", card.dataset.prof === currentProfile);
    card.querySelector(".pipeline-status").textContent = result.status;
    card.querySelector(".pipeline-score").textContent = `${result.score} / 100`;
    card.querySelector(".pipeline-verdict").textContent = result.verdict;
  });

  document.getElementById("fileMeta").textContent = `${a.fileName} · ${(a.fileBytes / 1048576).toFixed(2)} MB · ${a.format}`;
  const scoreEl = document.getElementById("scoreBadge");
  scoreEl.textContent = `Health score: ${ev.score} / 100`;
  scoreEl.dataset.light = ev.light;
  document.getElementById("kpiTris").textContent = a.triCount.toLocaleString();
  document.getElementById("kpiTrisSub").textContent = `Target ≤ ${ev.prof.idealTris.toLocaleString()} tris`;

  const topo = document.getElementById("kpiTopo");
  topo.textContent = a.dracoUsed ? "Not inspected" : `${a.nonManifoldEdges} NM · ${a.openBoundaryEdges} open edges`;
  topo.dataset.light = a.dracoUsed || a.sampledTopology ? "AMBER" :
    a.nonManifoldEdges || a.openBoundaryEdges || a.zeroVolumeShells || a.degenerateTris === a.triCount ? "RED" : "GREEN";
  document.getElementById("kpiTopoSub").textContent = a.dracoUsed ? "Draco bounds only"
    : `${a.degenerateTris} degenerate tris · ${a.sampledTopology ? "First 160k only" : "NM = non-manifold"}` +
      (a.zeroVolumeShells ? ` · Zero-volume shells: ${a.zeroVolumeShells}` : "");

  const normals = document.getElementById("kpiFlipped");
  normals.textContent = a.dracoUsed ? "Not inspected" : `${a.flippedNormalPct.toFixed(1)}%`;
  normals.dataset.light = a.insideOutShell || a.flippedNormalPct >= 5 ? "RED" :
    a.dracoUsed || a.sampledTopology || a.windingConflicts || a.flippedTriCount ? "AMBER" : "GREEN";
  document.getElementById("kpiFlippedSub").textContent = a.dracoUsed ? "Requires uncompressed geometry" :
    [`${a.flippedTriCount.toLocaleString()} flipped tris`, `${a.invertedEdgeCount} inverted edges`,
      a.insideOutShell && "Inside-out shell", a.windingConflicts > 0 && "Orientation conflict",
      a.sampledTopology && "First 160k only"].filter(Boolean).join(" · ");

  const uv = document.getElementById("kpiUv");
  uv.textContent = `${a.materialCount} Mat · ${a.hasUv ? "UV OK" : "No UV"}`;
  uv.dataset.light = ev.prof.needsUv && !a.hasUv ? "RED" : a.materialCount > ev.prof.maxMats ? "AMBER" : "GREEN";
  renderDimensions();

  const rb = document.getElementById("auditBanner");
  rb.className = "risk-banner" + (ev.light === "RED" ? " danger" : ev.light === "AMBER" ? " warn" : "");
  rb.textContent = `${ev.prof.name} · ${ev.status} — ${ev.verdict}. ${ev.turnaround} · ~$${ev.singleEst}.`;

  document.getElementById("estSingle").textContent = `~$${ev.singleEst}`;
  document.getElementById("estSingleSub").textContent = ev.turnaround;
  document.getElementById("estPack5").textContent = `~$${ev.pack5Est}`;
  document.getElementById("estPack10").textContent = `~$${ev.pack10Est}`;

  const ul = document.getElementById("findingsUl");
  ul.replaceChildren();
  ul.dataset.light = ev.light;
  ev.issues.forEach((msg, idx) => {
    const li = document.createElement("li");
    li.className = "chk-item";
    li.innerHTML = '<span class="chk-index"></span><div><div class="chk-title"></div><div class="chk-desc"></div></div>';
    li.querySelector(".chk-index").textContent = String(idx + 1).padStart(2, "0");
    li.querySelector(".chk-title").textContent = msg;
    li.querySelector(".chk-desc").textContent = `Fix: ${ev.fixes[idx]}`;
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
    status.textContent = `Audited locally: ${name}`;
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

  document.querySelectorAll("#pipelineMatrix .pipeline-card").forEach(card => {
    card.addEventListener("click", () => { currentProfile = card.dataset.prof; renderAudit(); });
  });
  document.querySelectorAll("#unitScale [data-unit]").forEach(button => {
    button.addEventListener("click", () => { unitScale = button.dataset.unit; renderDimensions(); });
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
    document.getElementById("dropStatus").textContent = "Showing the dirty AI sample with simulated audit results.";
    renderAudit();
  });
  document.getElementById("btnSampleClean").addEventListener("click", () => {
    currentAudit = buildSampleMesh("clean_game");
    document.getElementById("dropStatus").textContent = "Showing the clean retopo sample with simulated audit results.";
    renderAudit();
  });

  document.getElementById("btnCopyAudit").addEventListener("click", async () => {
    const md = buildAuditMarkdown();
    const t = document.getElementById("copyToast");
    try {
      await navigator.clipboard.writeText(md);
      t.textContent = "Copied Markdown audit report!";
    } catch {
      t.textContent = "Clipboard unavailable. Download the .md report instead.";
    }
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

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", init);
}
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    TARGET_PROFILES, parseSTL, parseOBJ, parseGLB, analyzeGeometry, evaluateAudit,
    evaluateAllPipelines, buildSampleMesh, computeMmDimensions
  };
}
