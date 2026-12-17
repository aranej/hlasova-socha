// Builds tep-anatomy.bin from Human Reference Atlas (HuBMAP/NIH) VH male models, CC BY 4.0.
// Usage: node build.mjs <rawDir> <outFile>
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptSimplifier} from 'meshoptimizer';
import {writeFileSync} from 'node:fs';

const RAW = process.argv[2] || 'raw', OUT = process.argv[3] || 'tep-anatomy.bin';
const S = 1.86; // metres -> scene units (1.83 m body -> 3.4 units)
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function load(file){
  const doc = await io.read(`${RAW}/${file}`), out = [];
  for(const n of doc.getRoot().listNodes()){
    const m = n.getMesh(); if(!m) continue;
    const W = n.getWorldMatrix(), pos = [], idx = [];
    for(const p of m.listPrimitives()){
      const P = p.getAttribute('POSITION'), I = p.getIndices(), base = pos.length / 3, v = [0,0,0];
      for(let i=0;i<P.getCount();i++){
        P.getElement(i, v);
        const x = W[0]*v[0]+W[4]*v[1]+W[8]*v[2]+W[12], y = W[1]*v[0]+W[5]*v[1]+W[9]*v[2]+W[13], z = W[2]*v[0]+W[6]*v[1]+W[10]*v[2]+W[14];
        pos.push(x*S, y*S, z*S);
      }
      if(I) for(let i=0;i<I.getCount();i++) idx.push(base + I.getScalar(i)); else for(let i=0;i<P.getCount();i++) idx.push(base + i);
    }
    out.push({name:n.getName().replace(/^VH_M_/, ''), pos:new Float32Array(pos), idx:new Uint32Array(idx)});
  }
  return out;
}
function weld(m){
  const map = new Map(), remap = new Uint32Array(m.pos.length/3), np = [];
  for(let i=0;i<remap.length;i++){
    const k = `${Math.round(m.pos[i*3]*1e5)},${Math.round(m.pos[i*3+1]*1e5)},${Math.round(m.pos[i*3+2]*1e5)}`;
    let j = map.get(k); if(j === undefined){ j = np.length/3; map.set(k, j); np.push(m.pos[i*3], m.pos[i*3+1], m.pos[i*3+2]); }
    remap[i] = j;
  }
  const idx = new Uint32Array(m.idx.length); for(let i=0;i<idx.length;i++) idx[i] = remap[m.idx[i]];
  return {...m, pos:new Float32Array(np), idx};
}
function simplify(m, ratio, minTris = 40){
  m = weld(m);
  const tris = m.idx.length/3, target = Math.max(minTris, Math.round(tris*ratio))*3;
  if(target >= m.idx.length) return compact(m);
  const [idx] = MeshoptSimplifier.simplify(m.idx, m.pos, 3, target, .02, ['LockBorder']);
  let r = compact({...m, idx});
  if(r.idx.length > target*1.6){ const [i2] = MeshoptSimplifier.simplify(r.idx, r.pos, 3, target, .05); r = compact({...r, idx:i2}); }
  return r;
}
function compact(m){
  const map = new Int32Array(m.pos.length/3).fill(-1), np = [], idx = new Uint32Array(m.idx.length);
  for(let i=0;i<m.idx.length;i++){ const o = m.idx[i]; if(map[o] < 0){ map[o] = np.length/3; np.push(m.pos[o*3], m.pos[o*3+1], m.pos[o*3+2]); } idx[i] = map[o]; }
  return {...m, pos:new Float32Array(np), idx};
}
function normals(pos, idx){
  const n = new Float32Array(pos.length);
  for(let i=0;i<idx.length;i+=3){
    const a = idx[i]*3, b = idx[i+1]*3, c = idx[i+2]*3;
    const ux = pos[b]-pos[a], uy = pos[b+1]-pos[a+1], uz = pos[b+2]-pos[a+2], vx = pos[c]-pos[a], vy = pos[c+1]-pos[a+1], vz = pos[c+2]-pos[a+2];
    const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    for(const k of [a,b,c]){ n[k] += nx; n[k+1] += ny; n[k+2] += nz; }
  }
  const o = new Int8Array(pos.length);
  for(let i=0;i<n.length;i+=3){ const l = Math.hypot(n[i], n[i+1], n[i+2]) || 1; o[i] = Math.round(n[i]/l*127); o[i+1] = Math.round(n[i+1]/l*127); o[i+2] = Math.round(n[i+2]/l*127); }
  return o;
}
// merge parts into one group with a per-vertex tag
function group(parts){
  let nv = 0, ni = 0; for(const p of parts){ nv += p.pos.length/3; ni += p.idx.length; }
  const pos = new Float32Array(nv*3), idx = new Uint32Array(ni), tag = new Uint8Array(nv);
  let ov = 0, oi = 0;
  for(const p of parts){
    pos.set(p.pos, ov*3); for(let i=0;i<p.idx.length;i++) idx[oi+i] = p.idx[i] + ov;
    tag.fill(p.tag, ov, ov + p.pos.length/3); ov += p.pos.length/3; oi += p.idx.length;
  }
  return {pos, idx, tag, nrm:normals(pos, idx)};
}

/* ---------- load ---------- */
const skinRaw = (await load('VH_M_Skin.glb'))[0];
const heartRaw = await load('VH_M_Heart.glb');
const vesRaw = await load('VH_M_Blood_Vasculature.glb');
const lungRaw = await load('VH_M_Lung.glb');

/* ---------- skin ---------- */
const skin = simplify(skinRaw, 52000/(skinRaw.idx.length/3));
const skinG = group([{...skin, tag:0}]);

/* ---------- heart: 0 right atrium, 1 left atrium, 2 right ventricle, 3 left ventricle + septum, 4 valves, 5 papillary ---------- */
const heartTag = n => /right_cardiac_atrium/.test(n) ? 0 : /left_cardiac_atrium/.test(n) ? 1 : /right_ventricle/.test(n) ? 2 : /left_ventricle|septum/.test(n) ? 3 : /valve/.test(n) ? 4 : 5;
const heartG = group(heartRaw.map(m => ({...simplify(m, /valve/.test(m.name) ? .1 : .2, 60), tag:heartTag(m.name)})));

/* ---------- vessels: 0 oxygenated (red), 1 deoxygenated (blue); eyes dropped ---------- */
const keep = vesRaw.filter(m => !/ophthalmic|opthalmic|retinal/.test(m.name));
const vesTag = n => /pulmonary_vein/.test(n) ? 0 : /pulmonary_(artery|trunk)/.test(n) ? 1 : /vein|vena|sinus/.test(n) ? 1 : 0;
const vesG = group(keep.map(m => ({...simplify(m, m.idx.length/3 > 4000 ? .14 : .3, 40), tag:vesTag(m.name)})));

/* ---------- airways ---------- */
const air = lungRaw.filter(m => !/cartilage/.test(m.name));
const airG = group(air.map(m => ({...simplify(m, .16, 40), tag:/trachea|carina/.test(m.name) ? 1 : 0})));

/* ---------- seeds where generated vessels continue the real ones ---------- */
const byName = n => vesRaw.find(m => m.name === n);
function extreme(name, f){ const m = byName(name); let best = null, bv = -1e9; for(let i=0;i<m.pos.length;i+=3){ const v = f(m.pos[i], m.pos[i+1], m.pos[i+2]); if(v > bv){ bv = v; best = [m.pos[i], m.pos[i+1], m.pos[i+2]]; } } return best; }
const seeds = {
  armL:extreme('left_subclavian_artery_b', (x,y) => x - y*.2),
  armR:extreme('brachiocephalic_artery_b', (x,y) => -x - y*.2),
  headL:extreme('left_common_carotid_artery_b', (x,y) => y),
  headR:extreme('brachiocephalic_artery_b', (x,y) => y + x*.3),
  legs:extreme('descending_aorta_b', (x,y) => -y),
};
// heart centre = centre of the left ventricle's bounds
{ const m = heartRaw.find(m => /left_ventricle/.test(m.name)); let mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9]; for(let i=0;i<m.pos.length;i+=3) for(let k=0;k<3;k++){ mn[k]=Math.min(mn[k],m.pos[i+k]); mx[k]=Math.max(mx[k],m.pos[i+k]); } seeds.heart = mn.map((v,k)=>(v+mx[k])/2); }

/* ---------- body occupancy grid (from the full-resolution skin), parity along z ---------- */
const V = .02, B0 = [-1.0, -1.72, -.34], ND = [100, 172, 34];
const cols = Array.from({length:ND[0]*ND[1]}, () => []);
{
  const P = skinRaw.pos, I = skinRaw.idx;
  for(let t=0;t<I.length;t+=3){
    const a = I[t]*3, b = I[t+1]*3, c = I[t+2]*3;
    const ax = P[a], ay = P[a+1], az = P[a+2], bx = P[b], by = P[b+1], bz = P[b+2], cx = P[c], cy = P[c+1], cz = P[c+2];
    const x0 = Math.max(0, Math.ceil((Math.min(ax,bx,cx)-B0[0])/V - .5)), x1 = Math.min(ND[0]-1, Math.floor((Math.max(ax,bx,cx)-B0[0])/V - .5));
    const y0 = Math.max(0, Math.ceil((Math.min(ay,by,cy)-B0[1])/V - .5)), y1 = Math.min(ND[1]-1, Math.floor((Math.max(ay,by,cy)-B0[1])/V - .5));
    const den = (by-cy)*(ax-cx) + (cx-bx)*(ay-cy); if(Math.abs(den) < 1e-12) continue;
    for(let i=x0;i<=x1;i++) for(let j=y0;j<=y1;j++){
      const px = B0[0] + (i+.5)*V, py = B0[1] + (j+.5)*V;
      const l1 = ((by-cy)*(px-cx) + (cx-bx)*(py-cy))/den, l2 = ((cy-ay)*(px-cx) + (ax-cx)*(py-cy))/den, l3 = 1-l1-l2;
      if(l1 < 0 || l2 < 0 || l3 < 0) continue;
      cols[i*ND[1]+j].push(l1*az + l2*bz + l3*cz);
    }
  }
}
const occ = new Uint8Array(Math.ceil(ND[0]*ND[1]*ND[2]/8)); let filled = 0, odd = 0;
for(let i=0;i<ND[0];i++) for(let j=0;j<ND[1];j++){
  const zs = cols[i*ND[1]+j].sort((a,b)=>a-b);
  const u = []; for(const z of zs) if(!u.length || z - u[u.length-1] > 1e-5) u.push(z);
  if(u.length % 2) odd++;
  for(let q=0;q+1<u.length;q+=2) for(let k=0;k<ND[2];k++){ const pz = B0[2] + (k+.5)*V; if(pz >= u[q] && pz <= u[q+1]){ const id = (i*ND[1]+j)*ND[2]+k; occ[id>>3] |= 1 << (id&7); filled++; } }
}

/* ---------- pack ---------- */
const chunks = [], header = {v:1, scale:S, source:'Human Reference Atlas (HuBMAP / NIH), Visible Human Male, CC BY 4.0', seeds, grid:{origin:B0, voxel:V, dims:ND}, groups:{}};
let off = 0;
const push = (name, arr) => { const pad = (4 - off % 4) % 4; if(pad){ chunks.push(new Uint8Array(pad)); off += pad; } const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(u8); const r = {o:off, n:arr.length, t:arr.constructor.name}; off += u8.length; return r; };
function packGroup(key, g){
  let mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9]; for(let i=0;i<g.pos.length;i+=3) for(let k=0;k<3;k++){ mn[k]=Math.min(mn[k],g.pos[i+k]); mx[k]=Math.max(mx[k],g.pos[i+k]); }
  const q = new Uint16Array(g.pos.length); for(let i=0;i<g.pos.length;i++){ const k = i%3; q[i] = Math.round((g.pos[i]-mn[k])/((mx[k]-mn[k])||1)*65535); }
  const nv = g.pos.length/3, idx = nv < 65536 ? Uint16Array.from(g.idx) : g.idx;
  header.groups[key] = {min:mn, max:mx, verts:nv, tris:g.idx.length/3, pos:push(key+'p', q), nrm:push(key+'n', g.nrm), tag:push(key+'t', g.tag), idx:push(key+'i', idx)};
}
packGroup('skin', skinG); packGroup('heart', heartG); packGroup('vessels', vesG); packGroup('airways', airG);
header.grid.occ = push('occ', occ);
const hj = new TextEncoder().encode(JSON.stringify(header)), hpad = (4 - (hj.length + 8) % 4) % 4;
const pre = new Uint8Array(8); new DataView(pre.buffer).setUint32(0, 0x50455452, true); new DataView(pre.buffer).setUint32(4, hj.length + hpad, true);
const body = new Uint8Array(off); let o = 0; for(const c of chunks){ body.set(c, o); o += c.length; }
const all = new Uint8Array(8 + hj.length + hpad + off); all.set(pre, 0); all.set(hj, 8); all.fill(32, 8 + hj.length, 8 + hj.length + hpad); all.set(body, 8 + hj.length + hpad);
writeFileSync(OUT, all);
console.log(JSON.stringify({bytes:all.length, skin:header.groups.skin.tris, heart:header.groups.heart.tris, vessels:header.groups.vessels.tris, airways:header.groups.airways.tris, filled, odd, seeds}, null, 0));
