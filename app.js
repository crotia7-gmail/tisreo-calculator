// Application logic: state, scoring, optimizer, rendering, dialogs, persistence, archive, themes.
/* global UNITS, UNIT_ORDER, TAG_NAMES, TAG_ICONS, CIRCLES, SLOT_IDS, SLOT_CIRCLE, UNIT_ALIAS, SP_ONLY, campIdx, unitIdx */
/* ================= state ================= */
let tagNames = [...TAG_NAMES];
let heroes = [];   // {id,name,stars,tags:[bool×12],unit:[bool×9]}
let heroSeq=1, selSlot=null, curCircle=0;
let filterTags=new Set(), filterUnits=new Set(); // multi-select filters: OR within group, AND across groups
let undoStack=[], redoStack=[], searchQ='', boardPreview=false, classEvalState=null;
let slotUnit = {}; SLOT_IDS.forEach(s=>slotUnit[s]=CIRCLES[SLOT_CIRCLE[s]].unitDef[s]);
let assign = {}; SLOT_IDS.forEach(s=>assign[s]=null);
let lockedSlots=new Set();
let plans=[];

const $ = id=>document.getElementById(id);
let heroMap=new Map();
const heroById=id=>heroMap.get(id)||null;
const starIcon=(f,s=12)=>`<svg width="${s}" height="${s}" viewBox="0 0 24 24" style="vertical-align:-1px"><path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6-5.9-3.3-5.9 3.3 1.3-6.6L2.5 9.5l6.6-.8z" fill="${f?'var(--gold)':'none'}" stroke="${f?'none':'var(--dim)'}" stroke-width="1.5"/></svg>`;
const SVG={
  lock:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></svg>',
  trash:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/></svg>',
  sword:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>',
  plus:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  x:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  users:'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  refresh:'<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/></svg>',
};
let AVA_INDEX={};
let ICON_INDEX={};
const avaSrc=name=>Object.hasOwn(AVA_INDEX,name)?('assets/avatars/'+AVA_INDEX[name]):'';
function avaImg(name,size,cls){
  const s=avaSrc(name); if(!s) return null;
  const img=document.createElement('img'); img.src=s; img.className=cls||'ava';
  img.style.width=img.style.height=size+'px'; img.loading='lazy'; img.onerror=()=>img.remove();
  return img;
}
function starPick(cur,onSet){
  const w=document.createElement('span'); w.className='starPick';
  for(let i=0;i<6;i++){
    const b=document.createElement('button'); b.type='button';
    b.className='sp'+(i<cur?' on':''); b.innerHTML=starIcon(i<cur,14);
    b.title=(i+1)+'★';
    b.onclick=()=>{ if(cur!==i+1) onSet(i+1); };
    w.appendChild(b);
  }
  return w;
}
document.addEventListener('error',e=>{
  if(e.target instanceof HTMLImageElement&&e.target.hasAttribute('data-hide-broken')) e.target.remove();
},true);
const heroTipHTML=h=>`${avaSrc(h.name)?`<img src="${escAttr(avaSrc(h.name))}" style="width:28px;height:28px;border-radius:0;object-fit:cover;float:left;margin-right:8px" data-hide-broken>`:''}<div class="tipName">${escAttr(h.name)}</div><div class="tipStars">${Array.from({length:6},(_,i)=>starIcon(i<h.stars)).join('')}</div><div>阵营：${escAttr(tagNames.filter((n,i)=>h.tags[i]).join('、')||'无')}</div><div>兵种：${escAttr(UNITS.filter((u,i)=>h.unit[i]).map(u=>u.n).join('、')||'无')}</div>${h.dropped&&h.dropped.length?`<div class="hint">未纳入：${escAttr(h.dropped.join('、'))}（四阵均无此要求）</div>`:''}`;
const escAttr=s=>String(s??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const roundTenth=x=>Math.round(x*10)/10||0;
const wLine=()=>0.5; // weights fixed (customization removed 2026-12)
const wStar=()=>0.1;
const lex=()=>$('lexMode').checked;
const icon=(i,s)=>{ const n=escAttr(tagNames[i]); return ICON_INDEX.camp&&ICON_INDEX.camp[i]?`<img class="icn" src="assets/icons/${ICON_INDEX.camp[i]}" width="${s}" height="${s}" title="${n}" alt="${n}">`:`<svg class="icn" viewBox="0 0 24 24" width="${s}" height="${s}" title="${n}">${TAG_ICONS[i]}</svg>`; };
const unitIcon=(u,s)=>ICON_INDEX.unit&&ICON_INDEX.unit[u]?`<img class="icn" src="assets/icons/${ICON_INDEX.unit[u]}" width="${s}" height="${s}" title="${UNITS[u].n}" alt="${UNITS[u].n}">`:`<svg class="icn" viewBox="0 0 24 24" width="${s}" height="${s}" title="${UNITS[u].n}">${UNITS[u].c}</svg>`; // official tile icons (final choice; built-in square base is the official look)

/* ================= scoring ================= */
function buildLinks(){
  return CIRCLES.map(c=>c.edges.map(edge=>edge.split('|')));
}
const circleLinks=buildLinks();
function sharedCount(h1,h2){ let n=0; for(let i=0;i<12;i++) if(h1.tags[i]&&h2.tags[i]) n++; return n; }
function circleDetail(a,cid){
  let lines=0, stars=0;
  for(const [s1,s2] of circleLinks[cid]){ const h1=heroById(a[s1]), h2=heroById(a[s2]); if(h1&&h2) lines+=sharedCount(h1,h2); }
  for(const s of CIRCLES[cid].slots){ const h=heroById(a[s]); if(h) stars+=h.stars; }
  return { lines, stars, bonus: lines*wLine()+stars*wStar() };
}
function scoreAll(a){
  const per=CIRCLES.map(c=>circleDetail(a,c.id));
  const rest=per[1].bonus+per[2].bonus+per[3].bonus;
  const goal= lex() ? per[0].bonus*10000+rest : 3*per[0].bonus+rest;
  return { per, goal, total3:3*per[0].bonus+rest };
}

/* ================= optimizer (incremental delta scoring, multi-start + SA) ================= */
function eligibleFor(slot){ return heroes.filter(h=>!h.excluded&&h.unit[slotUnit[slot]]); }
function evalSearchGoal(cirT,changes,circleId,isLex){
  if(circleId!==null) return cirT[circleId]*1000-changes;
  const rest=cirT[1]+cirT[2]+cirT[3];
  if(isLex) return cirT[0]*10000000+rest*1000-changes;
  return (3*cirT[0]+rest)*1000-changes;
}
function buildSearchModel(circleId){
  const N=SLOT_IDS.length;
  const H=heroes.length;
  const slotIndex=new Map();
  for(let i=0;i<N;i++) slotIndex.set(SLOT_IDS[i],i);
  const idToIdx=new Map();
  const idxToId=new Array(H);
  const heroStars=new Int8Array(H);
  const heroUnitMask=new Uint16Array(H);
  for(let i=0;i<H;i++){
    const h=heroes[i];
    idToIdx.set(h.id,i);
    idxToId[i]=h.id;
    heroStars[i]=h.stars;
    if(!h.excluded){
      let mask=0;
      for(let u=0;u<h.unit.length;u++) if(h.unit[u]) mask|=1<<u;
      heroUnitMask[i]=mask;
    }
  }
  const pairLines=new Uint8Array(H*H);
  for(let i=0;i<H;i++){
    for(let j=0;j<=i;j++){
      const n=sharedCount(heroes[i],heroes[j]);
      pairLines[i*H+j]=n;
      pairLines[j*H+i]=n;
    }
  }
  const slotReq=new Uint8Array(N);
  const slotCir=new Uint8Array(N);
  const adjList=Array.from({length:N},()=>[]);
  const adjMat=new Uint8Array(N*N);
  const allEdges=[];
  for(const c of CIRCLES){
    for(const e of c.edges){
      const [s1,s2]=e.split('|');
      const i1=slotIndex.get(s1), i2=slotIndex.get(s2);
      adjList[i1].push(i2);
      adjList[i2].push(i1);
      adjMat[i1*N+i2]=1;
      adjMat[i2*N+i1]=1;
      allEdges.push([i1,i2,c.id]);
    }
  }
  const slotAdj=adjList.map(a=>Uint8Array.from(a));
  const slotCands=new Array(N);
  for(let i=0;i<N;i++){
    const s=SLOT_IDS[i];
    slotReq[i]=slotUnit[s];
    slotCir[i]=SLOT_CIRCLE[s];
    const bit=1<<slotReq[i];
    const list=[];
    for(let hi=0;hi<H;hi++) if(heroUnitMask[hi]&bit) list.push(hi);
    slotCands[i]=Int16Array.from(list);
  }
  const scope=circleId===null?SLOT_IDS:CIRCLES[circleId].slots;
  const unlockedArr=[];
  const unlockedMask=new Uint8Array(N);
  for(const s of scope){
    if(!lockedSlots.has(s)){
      const si=slotIndex.get(s);
      unlockedArr.push(si);
      unlockedMask[si]=1;
    }
  }
  const unlocked=Uint8Array.from(unlockedArr);
  const heroCompatSlots=new Array(H);
  for(let hi=0;hi<H;hi++){
    const mask=heroUnitMask[hi];
    const cs=[];
    for(let k=0;k<unlocked.length;k++){
      const si=unlocked[k];
      if(mask&(1<<slotReq[si])) cs.push(si);
    }
    heroCompatSlots[hi]=Uint8Array.from(cs);
  }
  const origState=new Int16Array(N).fill(-1);
  for(let i=0;i<N;i++){
    const id=assign[SLOT_IDS[i]];
    if(id!=null&&idToIdx.has(id)) origState[i]=idToIdx.get(id);
  }
  const lockedState=new Int16Array(origState);
  for(let k=0;k<unlocked.length;k++) lockedState[unlocked[k]]=-1;
  const lockedUsed=new Uint8Array(H);
  for(let i=0;i<N;i++) if(!unlockedMask[i]&&lockedState[i]>=0) lockedUsed[lockedState[i]]=1;
  const startState=new Int16Array(lockedState);
  const startUsed=new Uint8Array(lockedUsed);
  for(let k=0;k<unlocked.length;k++){
    const si=unlocked[k], hi=origState[si];
    if(hi>=0&&(heroUnitMask[hi]&(1<<slotReq[si]))&&!startUsed[hi]){
      startState[si]=hi;
      startUsed[hi]=1;
    }
  }
  return {
    N, H, idxToId, heroStars, heroUnitMask, pairLines,
    slotReq, slotCir, slotAdj, adjMat, allEdges, slotCands,
    scope, unlocked, heroCompatSlots, origState, lockedState, lockedUsed, startState,
    tmpCands:new Int16Array(H),
    tmpFilled:new Uint8Array(unlocked.length),
    tmpEmpty:new Uint8Array(unlocked.length),
  };
}
function initSearchState(m,srcSt,st,used,cirT){
  st.set(srcSt);
  used.fill(0);
  cirT.fill(0);
  const {N,H,heroStars,slotCir,pairLines,allEdges,unlocked,origState}=m;
  for(let i=0;i<N;i++){
    const hi=st[i];
    if(hi>=0){
      used[hi]=1;
      cirT[slotCir[i]]+=heroStars[hi];
    }
  }
  for(let e=0;e<allEdges.length;e++){
    const edge=allEdges[e];
    const h1=st[edge[0]], h2=st[edge[1]];
    if(h1>=0&&h2>=0) cirT[edge[2]]+=5*pairLines[h1*H+h2];
  }
  let changes=0;
  for(let k=0;k<unlocked.length;k++){
    const si=unlocked[k];
    if(st[si]!==origState[si]) changes++;
  }
  return changes;
}
function deltaReplace(m,st,si,newH){
  const oldH=st[si];
  const {H,heroStars,slotAdj,pairLines}=m;
  let dT=(newH>=0?heroStars[newH]:0)-(oldH>=0?heroStars[oldH]:0);
  const adj=slotAdj[si];
  const newRow=newH>=0?newH*H:-1;
  const oldRow=oldH>=0?oldH*H:-1;
  for(let k=0;k<adj.length;k++){
    const nb=st[adj[k]];
    if(nb>=0){
      if(newRow>=0) dT+=5*pairLines[newRow+nb];
      if(oldRow>=0) dT-=5*pairLines[oldRow+nb];
    }
  }
  return dT;
}
function deltaSwap(m,st,s1,s2,out){
  const h1=st[s1], h2=st[s2];
  const {H,heroStars,slotAdj,pairLines}=m;
  let dT1=heroStars[h2]-heroStars[h1];
  let dT2=-dT1;
  const r1=h1*H, r2=h2*H;
  const adj1=slotAdj[s1];
  for(let k=0;k<adj1.length;k++){
    const nbs=adj1[k];
    if(nbs===s2) continue;
    const nb=st[nbs];
    if(nb>=0) dT1+=5*(pairLines[r2+nb]-pairLines[r1+nb]);
  }
  const adj2=slotAdj[s2];
  for(let k=0;k<adj2.length;k++){
    const nbs=adj2[k];
    if(nbs===s1) continue;
    const nb=st[nbs];
    if(nb>=0) dT2+=5*(pairLines[r1+nb]-pairLines[r2+nb]);
  }
  out[0]=dT1; out[1]=dT2;
}
function deltaTransfer(m,st,s1,s2,h3,out){
  const h1=st[s1], h2=st[s2];
  const {N,H,heroStars,slotAdj,adjMat,pairLines}=m;
  let dT1=(h3>=0?heroStars[h3]:0)-heroStars[h1];
  let dT2=heroStars[h1]-(h2>=0?heroStars[h2]:0);
  const r1=h1*H, r2=h2>=0?h2*H:-1, r3=h3>=0?h3*H:-1;
  const adj1=slotAdj[s1];
  for(let k=0;k<adj1.length;k++){
    const nbs=adj1[k];
    if(nbs===s2) continue;
    const nb=st[nbs];
    if(nb>=0){
      if(r3>=0) dT1+=5*pairLines[r3+nb];
      dT1-=5*pairLines[r1+nb];
    }
  }
  const adj2=slotAdj[s2];
  for(let k=0;k<adj2.length;k++){
    const nbs=adj2[k];
    if(nbs===s1) continue;
    const nb=st[nbs];
    if(nb>=0){
      dT2+=5*pairLines[r1+nb];
      if(r2>=0) dT2-=5*pairLines[r2+nb];
    }
  }
  if(adjMat[s1*N+s2]){
    if(r3>=0) dT1+=5*pairLines[r3+h1];
    if(r2>=0) dT1-=5*pairLines[r1+h2];
  }
  out[0]=dT1; out[1]=dT2;
}
function randomFillFast(m,st,used,cirT){
  const {unlocked,slotCands,tmpCands}=m;
  st.set(m.lockedState);
  used.set(m.lockedUsed);
  const order=Uint8Array.from(unlocked);
  for(let i=order.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    const t=order[i]; order[i]=order[j]; order[j]=t;
  }
  for(let k=0;k<order.length;k++){
    const si=order[k], cands=slotCands[si];
    let cnt=0;
    for(let i=0;i<cands.length;i++){
      const hi=cands[i];
      if(!used[hi]) tmpCands[cnt++]=hi;
    }
    if(cnt){
      const pick=tmpCands[Math.floor(Math.random()*cnt)];
      st[si]=pick; used[pick]=1;
    }
  }
  return initSearchState(m,st,st,used,cirT);
}
function greedyFillFast(m,st,used,cirT,circleId,isLex,stats){
  const {unlocked,slotCands,slotCir,origState}=m;
  let changes=initSearchState(m,m.lockedState,st,used,cirT);
  const order=Uint8Array.from(unlocked);
  for(let i=order.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    const t=order[i]; order[i]=order[j]; order[j]=t;
  }
  for(let k=0;k<order.length;k++){
    const si=order[k], ci=slotCir[si], cands=slotCands[si];
    let bestH=-1, bestDT=0, bestDCh=0;
    let bestGoal=evalSearchGoal(cirT,changes,circleId,isLex);
    const oldCh=st[si]!==origState[si]?1:0;
    for(let i=0;i<cands.length;i++){
      const hi=cands[i];
      if(used[hi]) continue;
      stats.evals++;
      const dT=deltaReplace(m,st,si,hi);
      const dCh=(hi!==origState[si]?1:0)-oldCh;
      cirT[ci]+=dT;
      const g=evalSearchGoal(cirT,changes+dCh,circleId,isLex);
      cirT[ci]-=dT;
      if(g>bestGoal){ bestGoal=g; bestH=hi; bestDT=dT; bestDCh=dCh; }
    }
    if(bestH>=0){
      st[si]=bestH; used[bestH]=1;
      cirT[ci]+=bestDT; changes+=bestDCh;
    }
  }
  return changes;
}
function hillClimbFast(m,st,used,cirT,changes,circleId,isLex,stats){
  const {unlocked,slotCands,slotCir,slotReq,heroUnitMask,heroCompatSlots,origState,tmpFilled}=m;
  const K=unlocked.length;
  const dOut=new Int32Array(2);
  const bestBackfill=new Int16Array(K);
  let curGoal=evalSearchGoal(cirT,changes,circleId,isLex);
  let improved=true;
  while(improved){
    improved=false;
    let bestType=0, bestS1=-1, bestS2=-1, bestH=-1;
    let bestDT1=0, bestDT2=0, bestDCh=0, bestGoal=curGoal;
    let fCnt=0;
    for(let k=0;k<K;k++) if(st[unlocked[k]]>=0) tmpFilled[fCnt++]=unlocked[k];

    // 1. Bidirectional swaps between filled slots
    for(let i=0;i<fCnt;i++){
      const s1=tmpFilled[i], h1=st[s1], c1=slotCir[s1], m1=heroUnitMask[h1], r1=1<<slotReq[s1];
      const o1=origState[s1];
      for(let j=i+1;j<fCnt;j++){
        const s2=tmpFilled[j], h2=st[s2];
        if(!(m1&(1<<slotReq[s2]))||!(heroUnitMask[h2]&r1)) continue;
        stats.evals++;
        deltaSwap(m,st,s1,s2,dOut);
        const c2=slotCir[s2], o2=origState[s2];
        const dCh=((h2!==o1?1:0)-(h1!==o1?1:0))+((h1!==o2?1:0)-(h2!==o2?1:0));
        cirT[c1]+=dOut[0]; cirT[c2]+=dOut[1];
        const g=evalSearchGoal(cirT,changes+dCh,circleId,isLex);
        cirT[c1]-=dOut[0]; cirT[c2]-=dOut[1];
        if(g>bestGoal){
          bestGoal=g; bestType=1; bestS1=s1; bestS2=s2;
          bestDT1=dOut[0]; bestDT2=dOut[1]; bestDCh=dCh;
        }
      }
    }

    // 2. Single-slot replacement (also caches best bench backfill for each slot)
    for(let k=0;k<K;k++){
      const si=unlocked[k], oldH=st[si], ci=slotCir[si], os=origState[si];
      const oldCh=oldH!==os?1:0;
      const cands=slotCands[si];
      let slotBestH=-1, slotBestDT=-1e9;
      for(let i=0;i<cands.length;i++){
        const hi=cands[i];
        if(used[hi]) continue;
        stats.evals++;
        const dT=deltaReplace(m,st,si,hi);
        if(dT>slotBestDT){ slotBestDT=dT; slotBestH=hi; }
        const dCh=(hi!==os?1:0)-oldCh;
        cirT[ci]+=dT;
        const g=evalSearchGoal(cirT,changes+dCh,circleId,isLex);
        cirT[ci]-=dT;
        if(g>bestGoal){
          bestGoal=g; bestType=2; bestS1=si; bestH=hi;
          bestDT1=dT; bestDCh=dCh;
        }
      }
      bestBackfill[k]=slotBestH;
      if(oldH>=0){
        stats.evals++;
        const dT=deltaReplace(m,st,si,-1);
        const dCh=(-1!==os?1:0)-oldCh;
        cirT[ci]+=dT;
        const g=evalSearchGoal(cirT,changes+dCh,circleId,isLex);
        cirT[ci]-=dT;
        if(g>bestGoal){
          bestGoal=g; bestType=2; bestS1=si; bestH=-1;
          bestDT1=dT; bestDCh=dCh;
        }
      }
    }

    // 3. Pull + best bench backfill (and move to empty slot)
    for(let k=0;k<K;k++){
      const s1=unlocked[k], h1=st[s1];
      if(h1<0) continue;
      const c1=slotCir[s1], o1=origState[s1];
      const h3=bestBackfill[k];
      const compat=heroCompatSlots[h1];
      for(let j=0;j<compat.length;j++){
        const s2=compat[j];
        if(s2===s1) continue;
        const h2=st[s2], c2=slotCir[s2], o2=origState[s2];
        // Skip direct swaps already checked when h2 fits s1 and no bench hero improves it
        stats.evals++;
        deltaTransfer(m,st,s1,s2,h3,dOut);
        const dCh=((h3!==o1?1:0)-(h1!==o1?1:0))+((h1!==o2?1:0)-(h2!==o2?1:0));
        cirT[c1]+=dOut[0]; cirT[c2]+=dOut[1];
        const g=evalSearchGoal(cirT,changes+dCh,circleId,isLex);
        cirT[c1]-=dOut[0]; cirT[c2]-=dOut[1];
        if(g>bestGoal){
          bestGoal=g; bestType=3; bestS1=s1; bestS2=s2; bestH=h3;
          bestDT1=dOut[0]; bestDT2=dOut[1]; bestDCh=dCh;
        }
      }
    }

    if(bestType){
      if(bestType===1){
        const h1=st[bestS1], h2=st[bestS2];
        st[bestS1]=h2; st[bestS2]=h1;
        cirT[slotCir[bestS1]]+=bestDT1; cirT[slotCir[bestS2]]+=bestDT2;
      } else if(bestType===2){
        const oldH=st[bestS1];
        if(oldH>=0) used[oldH]=0;
        st[bestS1]=bestH;
        if(bestH>=0) used[bestH]=1;
        cirT[slotCir[bestS1]]+=bestDT1;
      } else {
        const h1=st[bestS1], h2=st[bestS2];
        if(h2>=0) used[h2]=0;
        st[bestS2]=h1;
        st[bestS1]=bestH;
        if(bestH>=0) used[bestH]=1;
        cirT[slotCir[bestS1]]+=bestDT1; cirT[slotCir[bestS2]]+=bestDT2;
      }
      changes+=bestDCh;
      curGoal=bestGoal;
      improved=true;
    }
  }
  return {changes,goal:curGoal};
}
function annealFast(m,seedSt,ms,circleId,isLex,stats){
  const {N,H,unlocked,slotCands,slotCir,slotReq,slotAdj,heroUnitMask,heroCompatSlots,
    pairLines,origState,tmpCands,tmpFilled,tmpEmpty}=m;
  const K=unlocked.length;
  const st=new Int16Array(N);
  const used=new Uint8Array(H);
  const cirT=new Int32Array(4);
  const bestSt=new Int16Array(N);
  const dOut=new Int32Array(2);
  let changes=initSearchState(m,seedSt,st,used,cirT);
  let bestGoal=evalSearchGoal(cirT,changes,circleId,isLex);
  bestSt.set(st);

  const pickBench=(si)=>{
    const cands=slotCands[si];
    let cnt=0;
    for(let i=0;i<cands.length;i++){
      const hi=cands[i];
      if(!used[hi]) tmpCands[cnt++]=hi;
    }
    if(!cnt) return -1;
    if(Math.random()<0.5){
      const adj=slotAdj[si];
      let bestH=tmpCands[0], bestS=-1;
      for(let i=0;i<cnt;i++){
        const hi=tmpCands[i], row=hi*H;
        let sc=0;
        for(let a=0;a<adj.length;a++){
          const nb=st[adj[a]];
          if(nb>=0) sc+=pairLines[row+nb];
        }
        if(sc>bestS){ bestS=sc; bestH=hi; }
      }
      return bestH;
    }
    return tmpCands[Math.floor(Math.random()*cnt)];
  };

  const end=Date.now()+ms;
  const tStart=(circleId===null&&!isLex)?1.2:0.6;
  const tMin=0.004;
  let T=tStart, T0=0.6;

  const shouldAccept=(dCir0,dCirRest,dCh)=>{
    const dChPct=-dCh*0.0001;
    if(circleId!==null){
      const d=(dCir0+dCirRest)*0.1+dChPct;
      return d>=0||Math.random()<Math.exp(d/T);
    }
    if(!isLex){
      const d=(3*dCir0+dCirRest)*0.1+dChPct;
      return d>=0||Math.random()<Math.exp(d/T);
    }
    // Lexicographic mode: evaluate circle 0 and the other 3 circles on matched scales.
    if(dCir0>0) return true;
    if(dCir0===0){
      const d=dCirRest*0.1+dChPct;
      return d>=0||Math.random()<Math.exp(d/T);
    }
    let p=Math.exp((dCir0*0.1)/T0);
    if(dCirRest<0) p*=Math.exp((dCirRest*0.1)/(T*2));
    return Math.random()<p;
  };

  while(Date.now()<end){
    for(let step=0;step<500;step++){
      let fCnt=0, eCnt=0;
      for(let k=0;k<K;k++){
        const si=unlocked[k];
        if(st[si]>=0) tmpFilled[fCnt++]=si;
        else tmpEmpty[eCnt++]=si;
      }
      const r=Math.random();
      if(r<0.35){
        // Branch 1: replace a slot with an unused bench hero
        const si=unlocked[Math.floor(Math.random()*K)];
        const pick=pickBench(si);
        if(pick<0) continue;
        stats.evals++;
        const oldH=st[si], ci=slotCir[si], os=origState[si];
        const dT=deltaReplace(m,st,si,pick);
        const dCh=(pick!==os?1:0)-(oldH!==os?1:0);
        const d0=ci===0?dT:0, dRest=ci===0?0:dT;
        if(shouldAccept(d0,dRest,dCh)){
          if(oldH>=0) used[oldH]=0;
          st[si]=pick; used[pick]=1;
          cirT[ci]+=dT; changes+=dCh;
          const g=evalSearchGoal(cirT,changes,circleId,isLex);
          if(g>bestGoal){ bestGoal=g; bestSt.set(st); }
        }
      } else if(r<0.65 && fCnt>1){
        // Branch 2: bidirectional swap between two filled slots
        const s1=tmpFilled[Math.floor(Math.random()*fCnt)];
        const s2=tmpFilled[Math.floor(Math.random()*fCnt)];
        if(s1===s2) continue;
        const h1=st[s1], h2=st[s2];
        if(!(heroUnitMask[h1]&(1<<slotReq[s2]))||!(heroUnitMask[h2]&(1<<slotReq[s1]))) continue;
        stats.evals++;
        deltaSwap(m,st,s1,s2,dOut);
        const c1=slotCir[s1], c2=slotCir[s2], o1=origState[s1], o2=origState[s2];
        const dCh=((h2!==o1?1:0)-(h1!==o1?1:0))+((h1!==o2?1:0)-(h2!==o2?1:0));
        const d0=(c1===0?dOut[0]:0)+(c2===0?dOut[1]:0);
        const dRest=(c1===0?0:dOut[0])+(c2===0?0:dOut[1]);
        if(shouldAccept(d0,dRest,dCh)){
          st[s1]=h2; st[s2]=h1;
          cirT[c1]+=dOut[0]; cirT[c2]+=dOut[1]; changes+=dCh;
          const g=evalSearchGoal(cirT,changes,circleId,isLex);
          if(g>bestGoal){ bestGoal=g; bestSt.set(st); }
        }
      } else if(fCnt>0 && (eCnt===0 || r<0.92)){
        // Branch 3: pull h1 from s1 into compatible s2, bench old s2, backfill s1 from bench
        const s1=tmpFilled[Math.floor(Math.random()*fCnt)];
        const h1=st[s1];
        const compat=heroCompatSlots[h1];
        if(compat.length<2) continue;
        const s2=compat[Math.floor(Math.random()*compat.length)];
        if(s2===s1) continue;
        const h3=pickBench(s1);
        stats.evals++;
        deltaTransfer(m,st,s1,s2,h3,dOut);
        const h2=st[s2], c1=slotCir[s1], c2=slotCir[s2], o1=origState[s1], o2=origState[s2];
        const dCh=((h3!==o1?1:0)-(h1!==o1?1:0))+((h1!==o2?1:0)-(h2!==o2?1:0));
        const d0=(c1===0?dOut[0]:0)+(c2===0?dOut[1]:0);
        const dRest=(c1===0?0:dOut[0])+(c2===0?0:dOut[1]);
        if(shouldAccept(d0,dRest,dCh)){
          if(h2>=0) used[h2]=0;
          st[s2]=h1; st[s1]=h3;
          if(h3>=0) used[h3]=1;
          cirT[c1]+=dOut[0]; cirT[c2]+=dOut[1]; changes+=dCh;
          const g=evalSearchGoal(cirT,changes,circleId,isLex);
          if(g>bestGoal){ bestGoal=g; bestSt.set(st); }
        }
      } else if(fCnt>0 && eCnt>0){
        // Branch 4: move filled hero to an empty compatible slot
        const s1=tmpFilled[Math.floor(Math.random()*fCnt)];
        const h1=st[s1], m1=heroUnitMask[h1];
        const s2=tmpEmpty[Math.floor(Math.random()*eCnt)];
        if(!(m1&(1<<slotReq[s2]))) continue;
        stats.evals++;
        deltaTransfer(m,st,s1,s2,-1,dOut);
        const c1=slotCir[s1], c2=slotCir[s2], o1=origState[s1], o2=origState[s2];
        const dCh=((-1!==o1?1:0)-(h1!==o1?1:0))+((h1!==o2?1:0)-(-1!==o2?1:0));
        const d0=(c1===0?dOut[0]:0)+(c2===0?dOut[1]:0);
        const dRest=(c1===0?0:dOut[0])+(c2===0?0:dOut[1]);
        if(shouldAccept(d0,dRest,dCh)){
          st[s2]=h1; st[s1]=-1;
          cirT[c1]+=dOut[0]; cirT[c2]+=dOut[1]; changes+=dCh;
          const g=evalSearchGoal(cirT,changes,circleId,isLex);
          if(g>bestGoal){ bestGoal=g; bestSt.set(st); }
        }
      }
    }
    T*=0.97; T0*=0.97;
    if(T<tMin){ T=tStart; T0=0.6; }
  }
  return {st:bestSt,goal:bestGoal};
}
function optimize(circleId,ms){
  const m=buildSearchModel(circleId);
  if(!m.unlocked.length) return {assign:{...assign},slots:m.scope,circleId,evaluations:0};
  const hasAnyCand=m.unlocked.some(si=>m.slotCands[si].length>0);
  if(!hasAnyCand){
    const out={};
    for(let i=0;i<m.N;i++) out[SLOT_IDS[i]]=m.startState[i]>=0?m.idxToId[m.startState[i]]:null;
    return {assign:out,slots:m.scope,circleId,evaluations:0};
  }
  const isLex=lex();
  const stats={evals:0};
  const st=new Int16Array(m.N);
  const used=new Uint8Array(m.H);
  const cirT=new Int32Array(4);
  const bestSt=new Int16Array(m.startState);
  let changes=initSearchState(m,m.startState,st,used,cirT);
  let bestGoal=evalSearchGoal(cirT,changes,circleId,isLex);
  const take=(candSt,candGoal)=>{
    if(candGoal>bestGoal){ bestGoal=candGoal; bestSt.set(candSt); }
  };

  const t0=Date.now();
  // Seed 1: hill climb from current valid state
  let r=hillClimbFast(m,st,used,cirT,changes,circleId,isLex,stats);
  take(st,r.goal);

  // Seed 2: hill climb from greedy fill
  changes=greedyFillFast(m,st,used,cirT,circleId,isLex,stats);
  r=hillClimbFast(m,st,used,cirT,changes,circleId,isLex,stats);
  take(st,r.goal);

  // Multi-start random hill climb baseline (25% of time budget)
  while(Date.now()-t0<ms*0.25){
    changes=randomFillFast(m,st,used,cirT);
    r=hillClimbFast(m,st,used,cirT,changes,circleId,isLex,stats);
    take(st,r.goal);
  }

  // Simulated annealing refinement with periodic reheating (remaining 75% budget)
  while(Date.now()-t0<ms){
    const remain=ms-(Date.now()-t0);
    if(remain<=0) break;
    const sa=annealFast(m,bestSt,Math.min(900,remain),circleId,isLex,stats);
    take(sa.st,sa.goal);
  }

  // Final hill-climb polish on best-so-far
  changes=initSearchState(m,bestSt,st,used,cirT);
  r=hillClimbFast(m,st,used,cirT,changes,circleId,isLex,stats);
  take(st,r.goal);

  const out={};
  for(let i=0;i<m.N;i++) out[SLOT_IDS[i]]=bestSt[i]>=0?m.idxToId[bestSt[i]]:null;
  return {assign:out,slots:m.scope,circleId,evaluations:stats.evals};
}
function evaluateClassLines(tasks,baseMs,lineMs,onProgress){
  const isLex=lex();
  const total=tasks.reduce((n,t)=>n+t.units.length,0);
  if(onProgress) onProgress({done:0,total,stage:'baseline'});
  const baseRes=optimize(null,baseMs);
  const baseModel=buildSearchModel(null);
  const idToIdx=new Map(heroes.map((h,i)=>[h.id,i]));
  const toState=a=>{
    const src=new Int16Array(baseModel.N).fill(-1);
    for(let i=0;i<baseModel.N;i++){
      const id=a[SLOT_IDS[i]];
      if(id!=null&&idToIdx.has(id)) src[i]=idToIdx.get(id);
    }
    return src;
  };
  const tmpSt=new Int16Array(baseModel.N);
  const tmpUsed=new Uint8Array(baseModel.H);
  const baseCirT=new Int32Array(4);
  initSearchState(baseModel,toState(baseRes.assign),tmpSt,tmpUsed,baseCirT);
  const baseGoal=evalSearchGoal(baseCirT,0,null,isLex);

  // Force each (hero, unit) onto every compatible unlocked slot and optimize all other
  // unlocked slots around it so both gains and minimal losses can be compared accurately.
  const savedAssign=assign;
  const results=[];
  const candCirT=new Int32Array(4);
  let done=0;
  try{
    for(const task of tasks){
      const hero=heroes.find(h=>h.id===task.heroId);
      if(!hero) continue;
      for(const u of task.units){
        const compatSlots=SLOT_IDS.filter(s=>!lockedSlots.has(s)&&slotUnit[s]===u);
        if(!compatSlots.length){
          done++;
          results.push({
            heroId:hero.id,
            unit:u,
            placedSlot:null,
            dCompTenths:null,
            dTotal3Tenths:null,
            dGoal:null,
            improved:false,
            assign:baseRes.assign,
            evaluations:0,
            elapsed:0,
          });
          if(onProgress) onProgress({done,total,heroId:hero.id,unit:u,stage:'line'});
          continue;
        }
        const prev=Boolean(hero.unit[u]);
        hero.unit[u]=true;
        const t0=Date.now();
        const slotMs=Math.max(25,Math.floor(lineMs/compatSlots.length));
        let bestSlot=null, bestAssign=null, bestGoal=-Infinity, bestChanges=Infinity;
        let bestCirT=null, totalEvals=0;
        try{
          for(const s of compatSlots){
            const seed={...baseRes.assign};
            for(const k of SLOT_IDS) if(!lockedSlots.has(k)&&seed[k]===hero.id) seed[k]=null;
            seed[s]=hero.id;
            assign=seed;
            lockedSlots.add(s);
            let res;
            try{
              res=optimize(null,slotMs);
            } finally {
              lockedSlots.delete(s);
            }
            totalEvals+=res.evaluations;
            initSearchState(baseModel,toState(res.assign),tmpSt,tmpUsed,candCirT);
            const g=evalSearchGoal(candCirT,0,null,isLex);
            let ch=0;
            for(const k of SLOT_IDS) if(res.assign[k]!==baseRes.assign[k]) ch++;
            if(g>bestGoal||(g===bestGoal&&ch<bestChanges)){
              bestGoal=g;
              bestChanges=ch;
              bestSlot=s;
              bestAssign=res.assign;
              bestCirT=[candCirT[0],candCirT[1],candCirT[2],candCirT[3]];
            }
          }
        } finally {
          hero.unit[u]=prev;
        }
        const elapsed=Date.now()-t0;
        const dCompTenths=bestCirT[0]-baseCirT[0];
        const dRestTenths=(bestCirT[1]+bestCirT[2]+bestCirT[3])-(baseCirT[1]+baseCirT[2]+baseCirT[3]);
        const dTotal3Tenths=3*dCompTenths+dRestTenths;
        const dGoal=bestGoal-baseGoal;
        done++;
        results.push({
          heroId:hero.id,
          unit:u,
          placedSlot:bestSlot,
          dCompTenths,
          dTotal3Tenths,
          dGoal,
          improved:dGoal>0,
          assign:bestAssign,
          evaluations:totalEvals,
          elapsed,
        });
        if(onProgress) onProgress({done,total,heroId:hero.id,unit:u,stage:'line'});
      }
    }
  } finally {
    assign=savedAssign;
  }
  return {
    baseline:{
      assign:baseRes.assign,
      cirT:[baseCirT[0],baseCirT[1],baseCirT[2],baseCirT[3]],
      evaluations:baseRes.evaluations,
    },
    results,
  };
}

/* ================= rendering ================= */
const previewRes=()=>boardPreview?$('resultBody')._res:null;
const displayAssign=()=>previewRes()?.assign||assign;
function renderTabs(){
  const box=$('tabs'); box.innerHTML='';
  const sc=scoreAll(displayAssign());
  CIRCLES.forEach(c=>{
    const b=document.createElement('button');
    b.className='tab'+(c.id===curCircle?' on':'');
    b.textContent=`${c.short} +${sc.per[c.id].bonus.toFixed(1)}%`;
    b.title=c.name;
    b.onclick=()=>{curCircle=c.id; selSlot=null; renderAll(false);};
    box.appendChild(b);
  });
}
function renderFilterChips(){
  const tb=$('filterTag'); tb.innerHTML='';
  tagNames.forEach((n,i)=>{
    const b=document.createElement('span'); b.className='fbtn '+(filterTags.has(i)?'on':'off');
    b.innerHTML=icon(i,14)+'<span>'+escAttr(n)+'</span>';
    b.onclick=()=>{ filterTags.has(i)?filterTags.delete(i):filterTags.add(i); renderFilterChips(); renderHeroes(); };
    tb.appendChild(b);
  });
  const ub=$('filterUnit'); ub.innerHTML='';
  UNIT_ORDER.forEach(i=>{
    const u=UNITS[i];
    const b=document.createElement('span'); b.className='fbtn '+(filterUnits.has(i)?'on':'off');
    b.innerHTML=unitIcon(i,14)+'<span>'+u.n+'</span>';
    b.onclick=()=>{ filterUnits.has(i)?filterUnits.delete(i):filterUnits.add(i); renderFilterChips(); renderHeroes(); };
    ub.appendChild(b);
  });
}
function toggleExcluded(h){
  const slot=SLOT_IDS.find(s=>assign[s]===h.id);
  if(!h.excluded&&slot){
    if(lockedSlots.has(slot)) return;
    if(!confirm(`禁用「${h.name}」会将其从${CIRCLES[SLOT_CIRCLE[slot]].short}阵 ${slot} 移除，保留星级和兵种。继续吗？`)) return;
  }
  pushUndo();
  if(h.excluded) delete h.excluded;
  else {
    h.excluded=true;
    if(slot) assign[slot]=null;
  }
  renderHeroes(); renderAll();
}
function renderHeroes(){
  heroMap=new Map(heroes.map(h=>[h.id,h]));
  const box=$('heroes'); const keepScroll=box.scrollTop; box.innerHTML='';
  const placedSet=new Set(Object.values(assign).filter(x=>x!=null));
  let list=[...heroes];
  $('excludedCount').textContent=heroes.filter(h=>h.excluded).length;
  if($('onlyDeployed')?.checked) list=list.filter(h=>placedSet.has(h.id));
  if($('onlyExcluded').checked) list=list.filter(h=>h.excluded);
  const sortMode=$('poolSort')?.value||'seq';
  const cmpSeq=(a,b)=>(a.seq!=null?a.seq:1e9)-(b.seq!=null?b.seq:1e9)||a.id-b.id;
  if(sortMode==='stars') list.sort((a,b)=>b.stars-a.stars||cmpSeq(a,b));
  else if(sortMode==='deployed') list.sort((a,b)=>(placedSet.has(b.id)?1:0)-(placedSet.has(a.id)?1:0)||b.stars-a.stars||cmpSeq(a,b));
  else list.sort(cmpSeq);
  if(filterTags.size) list=list.filter(h=>[...filterTags].some(i=>h.tags[i]));
  if(filterUnits.size) list=list.filter(h=>[...filterUnits].some(i=>h.unit[i]));
  if(searchQ) list=list.filter(h=>h.name.toLowerCase().includes(searchQ));
  $('poolCount').textContent=`显示 ${list.length}/${heroes.length}`;
  const bp=$('btnPool'); if(bp) bp.innerHTML=SVG.users+' 英雄池 '+heroes.length;
  const bce=$('btnClassEval');
  if(bce){
    const nUntrained=untrainedMultiClassHeroes().length;
    bce.textContent=nUntrained?`转职评估 (${nUntrained})`:'转职评估';
  }
  for(const h of list){
    const row=document.createElement('div'); row.className='heroRow'; row.dataset.tip=heroTipHTML(h);
    if(h.excluded) row.classList.add('excluded');
    const rav=avaImg(h.name,32,'rowAva'); if(rav) row.appendChild(rav);
    const dep=document.createElement('span'); dep.className='deployIcn';
    const placed=placedSet.has(h.id);
    const lockedSlot=placed&&[...lockedSlots].find(s=>assign[s]===h.id);
    dep.innerHTML=placed?SVG.sword:'';
    if(placed) dep.title='已上阵：'+placedIn(h.id);
    row.appendChild(dep);
    const nm=document.createElement('b'); nm.className='hname'; nm.textContent=h.name;
    const step=starPick(h.stars, v=>{ pushUndo(); h.stars=v; renderHeroes(); renderAll(); });
    const tg=document.createElement('span'); tg.className='icons'; tg.innerHTML=h.tags.map((t,i)=>t?icon(i,15):'').join('');
    const un=document.createElement('span'); un.className='icons units';
    availableJobs(h).forEach(i=>{
      const u=UNITS[i];
      const b=document.createElement('button'); b.className='unitTgl'+(h.unit[i]?' on':' off');
      const label=u.n+(isSpOnly(h,i)?' · SP 独占':'');
      b.title=label+(h.unit[i]?'（已启用，点击关闭）':'（未启用，点击启用）');
      b.setAttribute('aria-label',label);
      b.setAttribute('aria-pressed',String(!!h.unit[i]));
      if(lockedSlot&&slotUnit[lockedSlot]===i){
        b.disabled=true;
        b.title=label+'（请先解锁阵位）';
      }
      b.innerHTML=jobIcon(h,i,15);
      b.onclick=()=>{
        pushUndo();
        // Keep legacy offline toggles available even after the last class is cleared.
        if(!h.jobs?.length) h.jobs=availableJobs(h);
        h.unit[i]=!h.unit[i];
        SLOT_IDS.forEach(s=>{ if(assign[s]===h.id&&!h.unit[slotUnit[s]]) assign[s]=null; });
        renderHeroes(); renderAll();
      };
      un.appendChild(b);
    });
    row.append(nm,tg,step,un);
    if(h.dropped&&h.dropped.length){ const dr=document.createElement('span'); dr.className='drops'; dr.innerHTML=h.dropped.map(t=>`<span class="dropTag" title="${escAttr(t)}：不在计算器兵种表，四阵均无此要求">${escAttr(t)}</span>`).join(''); row.appendChild(dr); }
    const toggle=document.createElement('button');
    toggle.className='mini excludeToggle';
    toggle.disabled=!!lockedSlot;
    toggle.textContent=h.excluded?'启用':'禁用';
    toggle.title=toggle.disabled?'请先解锁该阵位':h.excluded?'重新参与摆阵':'暂不参与摆阵，保留星级和兵种';
    toggle.setAttribute('aria-label',toggle.textContent+h.name);
    toggle.onclick=()=>toggleExcluded(h);
    row.appendChild(toggle);
    const del=document.createElement('button'); del.className='mini danger'; del.innerHTML=SVG.trash; del.title='删除英雄';
    if(lockedSlot){ del.disabled=true; del.title='请先解锁该阵位'; }
    del.onclick=()=>{ if(!confirm('删除英雄「'+h.name+'」？若已上阵会同时清掉其格子。')) return;
      pushUndo(); heroes=heroes.filter(x=>x!==h); SLOT_IDS.forEach(s=>{if(assign[s]===h.id)assign[s]=null;}); renderHeroes(); renderAll(); };
    row.append(del);
    box.appendChild(row);
  }
  if(!list.length) box.innerHTML=`<div class="hint">${!heroes.length?'还没有英雄，点右上「＋ 添加英雄」选取候选。':'没有符合条件的英雄。'}</div>`;
  box.scrollTop=keepScroll;
}
function renderBoard(){
  const board=$('board');
  board.querySelectorAll('.node,.badge').forEach(n=>n.remove());
  const svg=$('svg'); svg.innerHTML='';
  const NS='http://www.w3.org/2000/svg';
  const c=CIRCLES[curCircle];
  const view=displayAssign();
  const preview=previewRes();
  const cs=getComputedStyle(document.documentElement);
  const COL=[0,1,2,3].map(i=>cs.getPropertyValue('--c'+i).trim());
  const goodCol=cs.getPropertyValue('--good').trim()||'#7fe07f';
  const WID=[1.5,3,4.5,6]; // screen-pixel line widths (non-scaling-stroke, no thickening on canvas stretch)
  for(const e of c.edges){
    const [a,b]=e.split('|'); if(!c.pos[a]||!c.pos[b]) continue;
    const h1=heroById(view[a]), h2=heroById(view[b]);
    const nRaw=(h1&&h2)?sharedCount(h1,h2):0, n=Math.min(nRaw,3);
    const oldH1=preview?heroById(assign[a]):null, oldH2=preview?heroById(assign[b]):null;
    const oldRaw=preview?((oldH1&&oldH2)?sharedCount(oldH1,oldH2):0):nRaw;
    const col=COL[n];
    const mk=(w,op,dash,stroke=col)=>{
      const ln=document.createElementNS(NS,'line');
      ln.setAttribute('x1',c.pos[a].x); ln.setAttribute('y1',c.pos[a].y);
      ln.setAttribute('x2',c.pos[b].x); ln.setAttribute('y2',c.pos[b].y);
      ln.setAttribute('stroke',stroke); ln.setAttribute('stroke-width',w);
      ln.setAttribute('stroke-linecap','round'); ln.setAttribute('opacity',op);
      ln.setAttribute('vector-effect','non-scaling-stroke');
      if(dash) ln.setAttribute('stroke-dasharray',dash);
      svg.appendChild(ln);
    };
    if(preview&&nRaw>oldRaw) mk(WID[n]+5,0.38,'',goodCol);
    if(n===0) mk(WID[0],0.5,'5 5');           // 0 lines: pale gold thin dashed
    else mk(WID[n],0.95);
    const mx=(c.pos[a].x+c.pos[b].x)/2, my=(c.pos[a].y+c.pos[b].y)/2;
    if(nRaw>0){
      const bd=document.createElement('div');
      bd.className='badge'+(preview&&nRaw>oldRaw?' up':'')+(preview&&nRaw<oldRaw?' down':'');
      bd.textContent=nRaw;
      bd.style.left=mx+'%'; bd.style.top=my+'%'; bd.style.color=col; bd.style.borderColor=col;
      const shared=[]; for(let i=0;i<12;i++) if(h1.tags[i]&&h2.tags[i]) shared.push(tagNames[i]);
      const diffNote=preview&&nRaw!==oldRaw?`（原 ${oldRaw} → 建议 ${nRaw} 条）`:`（${nRaw} 条契约）`;
      bd.title='共享阵营：'+shared.join('、')+diffNote;
      board.appendChild(bd);
    }
  }
  for(const s of c.slots){
    const h=heroById(view[s]);
    const changed=Boolean(preview&&view[s]!==assign[s]);
    const needs=Boolean(preview&&h&&!h.unit[slotUnit[s]]);
    const d=document.createElement('div');
    d.className='node'+(h?' filled':' empty')+(!preview&&selSlot===s?' sel':'')+(changed?' previewChanged':'')+(needs?' previewNeeds':'');
    d.dataset.slot=s;
    d.style.left=c.pos[s].x+'%'; d.style.top=c.pos[s].y+'%';
    const av=h?avaSrc(h.name):'';
    if(av) d.classList.add('hasAva');
    const badge=document.createElement('div'); badge.className='nodeBadge';
    badge.innerHTML=unitIcon(slotUnit[s],28);
    badge.title=`${s} · 要求${UNITS[slotUnit[s]].n}`;
    d.appendChild(badge);
    const circle=document.createElement('div'); circle.className='avaCircle';
    if(av) circle.style.backgroundImage=`url('${av}')`;
    if(h){
      if(lockedSlots.has(s)){
        const lock=document.createElement('span');
        lock.className='slotLock';
        lock.innerHTML=SVG.lock;
        lock.title='阵位已锁定';
        d.appendChild(lock);
      }
      const sub=document.createElement('div'); sub.className='nodeSub';
      sub.innerHTML=`<div class="st">${'★'.repeat(h.stars)}</div><div class="tags">${h.tags.map((t,i)=>t?icon(i,28):'').join('')}</div>`;
      d.append(circle,sub);
      const oldHero=changed?heroById(assign[s]):null;
      const changeHint=changed?`<div class="hint">建议变动：原为 ${escAttr(oldHero?oldHero.name:'空位')}</div>`:'';
      const needsHint=needs?`<div class="jobNeeds">需启用：${isSpOnly(h,slotUnit[s])?'SP · ':''}${UNITS[slotUnit[s]].n}</div>`:'';
      d.dataset.tip=`<div class="hint">${s} · 要求${UNITS[slotUnit[s]].n}</div>${changeHint}${needsHint}`+heroTipHTML(h);
    } else {
      circle.innerHTML=`<div class="slotId">${s}</div><div class="st emptyHint">空</div>`;
      d.append(circle);
      const oldHero=changed?heroById(assign[s]):null;
      d.dataset.tip=`${s}（要求兵种：${UNITS[slotUnit[s]].n}）`+(changed?` · 原为 ${escAttr(oldHero?oldHero.name:'空位')}`:'');
    }
    if(needs||changed){
      const tag=document.createElement('span');
      tag.className='previewTag'+(needs?' needs':'');
      tag.textContent=needs?(isSpOnly(h,slotUnit[s])?'SP':'转职'):(assign[s]==null?'新':'换');
      d.appendChild(tag);
    }
    d.addEventListener('click',ev=>{
      ev.stopPropagation();
      if(preview) return;
      selSlot=s; renderAll(false);
    });
    board.appendChild(d);
  }
}
function renderScore(){
  const preview=previewRes();
  const sc=scoreAll(displayAssign());
  const scOld=preview?scoreAll(assign):null;
  const diffSpan=(cur,old)=>{
    if(!preview) return '';
    const d=Math.round((cur-old)*10)/10;
    if(!d) return '';
    return ` <b style="color:${d>0?'var(--good)':'var(--red)'};font-size:12px">(${d>0?'+':''}${d.toFixed(1)})</b>`;
  };
  const names=['综合之契','制木之契','采石之契','铸铁之契'];
  let html='';
  CIRCLES.forEach((c,i)=>{
    html+=`<div><span class="hint">${c.short}阵（${names[i]}）</span><br><span class="big">+${sc.per[i].bonus.toFixed(1)}%</span>${diffSpan(sc.per[i].bonus,scOld?.per[i].bonus)} <span class="hint">${sc.per[i].lines}条·${sc.per[i].stars}★</span></div>`;
  });
  html+=`<div><span class="hint">${preview?'正在预览优化建议 · ':''}${lex()?'目标：优先综合之契，其余之和次之':'目标：3×综合+木+石+铁 总产量'}</span><br><span class="big">三坊加成合计 +${sc.total3.toFixed(1)}%</span>${diffSpan(sc.total3,scOld?.total3)} <span class="hint">（综合阵收益同时计入木/石/铁）</span></div>`;
  $('scoreBar').innerHTML=html;
}
function renderPicker(){
  const box=$('picker'); box.innerHTML='';
  const pc=$('pickerCard'); if(pc) pc.style.borderColor=!boardPreview&&selSlot?'var(--cyan)':'';
  if(boardPreview){
    const row=document.createElement('div'); row.className='row';
    row.innerHTML='<span class="hint">当前处于「棋盘预览」模式，切换上方标签可查看各阵变动，退出预览后可手动调整阵位。</span>';
    const exit=document.createElement('button'); exit.className='mini'; exit.textContent='退出预览';
    exit.onclick=()=>setBoardPreview(false);
    row.appendChild(exit);
    box.appendChild(row);
    return;
  }
  if(!selSlot){ box.innerHTML='<div class="hint">点击左侧法阵中的格子选中，然后点候选英雄放置、更换或直接互换。</div>'; return; }
  const slotByHero=new Map();
  for(const s of SLOT_IDS) if(assign[s]!=null) slotByHero.set(assign[s],s);
  const head=document.createElement('div'); head.className='row';
  const cname=CIRCLES[SLOT_CIRCLE[selSlot]].name;
  head.innerHTML=`<span class="hint">当前选中：<b>${selSlot}</b>（${cname}）要求兵种：</span>`;
  const sel=document.createElement('select');
  UNIT_ORDER.forEach(i=>{const o=document.createElement('option');o.value=i;o.textContent=UNITS[i].n;sel.appendChild(o);});
  sel.value=slotUnit[selSlot];
  const locked=lockedSlots.has(selSlot);
  sel.disabled=locked;
  sel.onchange=()=>{
    pushUndo();
    slotUnit[selSlot]=+sel.value;
    const h=heroById(assign[selSlot]);
    if(h&&!h.unit[slotUnit[selSlot]]) assign[selSlot]=null;
    renderAll();
  };
  head.appendChild(sel);
  if(assign[selSlot]!=null){
    const lock=document.createElement('button');
    lock.className='mini';
    lock.innerHTML=SVG.lock+(locked?'解锁阵位':'锁定阵位');
    lock.setAttribute('aria-pressed',String(locked));
    lock.onclick=()=>{
      pushUndo();
      if(locked) lockedSlots.delete(selSlot);
      else lockedSlots.add(selSlot);
      renderAll();
    };
    head.appendChild(lock);
  }
  if(locked){
    const hint=document.createElement('span');
    hint.className='hint';
    hint.textContent='优化和清空时保留此英雄。';
    head.appendChild(hint);
    box.appendChild(head);
    return;
  }
  const rm=document.createElement('button'); rm.style.padding='2px 8px'; rm.textContent='✕ 移除该格英雄';
  rm.onclick=()=>{pushUndo(); const s=selSlot; assign[selSlot]=null; renderAll(); renderHeroes(); pulseSlot(s);};
  head.appendChild(rm);
  box.appendChild(head);
  const cid=SLOT_CIRCLE[selSlot];
  const baseSc=scoreAll(assign);
  const baseBonus=baseSc.per[cid].bonus, baseTotal3=baseSc.total3;
  const curH=heroById(assign[selSlot]);
  const cands=eligibleFor(selSlot).map(h=>{
    const here=assign[selSlot]===h.id;
    const otherSlot=!here?slotByHero.get(h.id)||null:null;
    if(!otherSlot){
      const delta=here?0:roundTenth(circleDetail({...assign,[selSlot]:h.id},cid).bonus-baseBonus);
      return {h,here,otherSlot:null,canSwap:false,dis:false,group:here?1:0,delta,deltaTotal3:roundTenth(delta*(cid===0?3:1)),reason:''};
    }
    const otherCid=SLOT_CIRCLE[otherSlot];
    const otherLocked=lockedSlots.has(otherSlot);
    const canSwap=!otherLocked&&(!curH||!!curH.unit[slotUnit[otherSlot]]);
    if(canSwap){
      const next={...assign,[selSlot]:h.id,[otherSlot]:curH?curH.id:null};
      const nextSc=scoreAll(next);
      const dSelf=roundTenth(nextSc.per[cid].bonus-baseBonus);
      const dOther=roundTenth(nextSc.per[otherCid].bonus-baseSc.per[otherCid].bonus);
      const deltaTotal3=roundTenth(nextSc.total3-baseTotal3);
      return {h,here:false,otherSlot,otherCid,canSwap:true,dis:false,group:2,delta:dSelf,dOther,deltaTotal3,reason:''};
    }
    const reason=otherLocked?`已锁定·${placedIn(h.id)}`:`已占用·${placedIn(h.id)}（${curH.name}不含${UNITS[slotUnit[otherSlot]].n}）`;
    return {h,here:false,otherSlot,otherCid,canSwap:false,dis:true,group:3,delta:0,deltaTotal3:0,reason};
  }).sort((a,b)=>a.group-b.group||(a.group===2?b.deltaTotal3-a.deltaTotal3:b.delta-a.delta));
  if(!cands.length){ box.appendChild(Object.assign(document.createElement('div'),{className:'hint',textContent:`英雄池里还没有已勾选「${UNITS[slotUnit[selSlot]].n}」兵种的英雄。`})); return; }
  for(const item of cands){
    const {h,dis,here,canSwap,otherSlot,otherCid,delta,dOther,deltaTotal3,reason}=item;
    const c=document.createElement('span');
    c.className='chip'+(dis?' dis':'')+(canSwap?' swap':'');
    let extraTip='';
    if(canSwap){
      const act=curH?`将 ${curH.name} 换至 ${placedIn(h.id)}`:`从 ${placedIn(h.id)} 调入当前空位`;
      const cirDiff=otherCid===cid
        ?`${CIRCLES[cid].short}阵 ${delta>=0?'+':''}${delta.toFixed(1)}%`
        :`${CIRCLES[cid].short}阵 ${delta>=0?'+':''}${delta.toFixed(1)}% · ${CIRCLES[otherCid].short}阵 ${dOther>=0?'+':''}${dOther.toFixed(1)}%`;
      extraTip=`<div>${escAttr(act)}</div><div>${escAttr(cirDiff)}（三坊合计 ${deltaTotal3>=0?'+':''}${deltaTotal3.toFixed(1)}%）</div>`;
    } else if(dis){
      extraTip=`<div>${escAttr(reason)}</div>`;
    }
    c.dataset.tip=heroTipHTML(h)+extraTip;
    const fmtDelta=(val,label,title)=>` <b style="color:${val>=0?'var(--good)':'var(--red)'}" title="${title}">${label}${val>=0?'+':''}${val.toFixed(1)}%</b>`;
    let change='';
    if(!dis&&!here&&!canSwap) change=fmtDelta(delta,'Δ','换上该英雄后的本阵加成变化');
    else if(canSwap) change=fmtDelta(deltaTotal3,'三坊Δ','互换后的三坊加成合计变化');
    const swapBadge=canSwap?`<span class="swapTag">${curH?'⇄ 互换':'→ 调自'}·${CIRCLES[otherCid].short} ${otherSlot}</span>`:'';
    c.innerHTML=`<b>${escAttr(h.name)}</b> ${'★'.repeat(h.stars)} <span style="display:inline-flex;gap:2px;align-items:center">${h.tags.map((t,i)=>t?icon(i,13):'').join('')}</span>${change} ${here?'<b style="color:var(--good)">·已放置</b>':''}${swapBadge}${dis?`<i>（${escAttr(reason)}）</i>`:''}`;
    const cav=avaImg(h.name,18,'chipAva'); if(cav) c.prepend(cav);
    if(!dis&&!here){
      c.onclick=()=>{
        pushUndo();
        if(canSwap){
          assign[selSlot]=h.id;
          assign[otherSlot]=curH?curH.id:null;
          renderAll(); renderHeroes();
          pulseSlot(selSlot);
          if(otherCid===curCircle) pulseSlot(otherSlot);
        } else {
          assign[selSlot]=h.id;
          renderAll(); renderHeroes();
          pulseSlot(selSlot);
        }
      };
    }
    box.appendChild(c);
  }
}
function placedIn(id){ for(const s of SLOT_IDS) if(assign[s]===id) return `${CIRCLES[SLOT_CIRCLE[s]].short}阵 ${s}`; return ''; }
function resultHero(h){
  if(!h) return '<span class="hint">空位</span>';
  const avatar=avaSrc(h.name);
  return `<span data-tip="${escAttr(heroTipHTML(h))}">${avatar?`<img class="tdAva" src="${escAttr(avatar)}" data-hide-broken>`:''}${escAttr(h.name)}</span>`;
}
function bonusChange(before,after){
  const delta=Math.round((after-before)*10)/10;
  const color=delta>0?'var(--good)':delta<0?'var(--red)':'var(--dim)';
  return `${before.toFixed(1)}% → <b>${after.toFixed(1)}%</b> <span style="color:${color}">${delta?`(${delta>0?'+':''}${delta.toFixed(1)})`:'持平'}</span>`;
}
function stoneAlternatives(a,slots){
  const used=new Set(Object.values(a));
  const base=scoreAll(a).per;
  const rows=[];
  for(const s of slots){
    const hero=heroById(a[s]);
    if(!hero||lockedSlots.has(s)||hero.unit[slotUnit[s]]) continue;
    const cid=SLOT_CIRCLE[s];
    let replacement=null;
    let best=-Infinity;
    for(const h of eligibleFor(s)){
      if(used.has(h.id)) continue;
      const bonus=circleDetail({...a,[s]:h.id},cid).bonus;
      if(bonus>best+1e-9){ best=bonus; replacement=h; }
    }
    if(!replacement) best=circleDetail({...a,[s]:null},cid).bonus;
    // Integer tenths keep ties and zero-loss comparisons stable.
    const delta=Math.round((best-base[cid].bonus)*10);
    rows.push({s,hero,replacement,delta,total:delta*(cid===0?3:1)});
  }
  return rows.sort((x,y)=>y.total-x.total);
}
function stoneChange(tenths){
  const color=tenths<0?'var(--red)':'var(--good)';
  const text=tenths?`${tenths>0?'+':''}${(tenths/10).toFixed(1)}`:'持平';
  return `<b style="color:${color}">${text}</b>`;
}
function showStoneAnalysis(res,missing){
  const base=res.assign;
  const rows=stoneAlternatives(base,missing);
  if(!rows.length) return;
  const selected=new Set();
  const free=rows.filter(r=>r.replacement&&r.delta>=0);
  let descending=true;
  const sort=$('stoneSort');
  const filter=$('stoneFree');
  filter.checked=false;
  filter.disabled=!free.length;
  const source=res.joint?'联合替换建议':res.circleId===null?'四阵建议':CIRCLES[res.circleId].short+'阵建议';
  $('stoneSummary').textContent=`${rows.length} 个未启用兵种 · ${free.length} 个可无损替换 · ${rows.filter(r=>!r.replacement).length} 个无替补`;
  const updateSelection=()=>{
    $('stoneJoint').disabled=!selected.size;
    $('stoneReset').disabled=!selected.size;
    const hidden=filter.checked?selected.size-free.filter(r=>selected.has(r.s)).length:0;
    $('stoneSelection').textContent=`已选 ${selected.size} 人${hidden?`（含筛选隐藏的 ${hidden} 人）`:''}`;
  };
  const render=()=>{
    sort.textContent=`三坊合计变化 ${descending?'↓':'↑'}`;
    sort.parentElement.setAttribute('aria-sort',descending?'descending':'ascending');
    const visible=filter.checked?free:rows;
    $('stoneRows').innerHTML=(descending?visible:[...visible].reverse()).map(({s,hero,replacement,delta,total})=>{
      const unit=slotUnit[s];
      return `<tr><td><input type="checkbox" value="${s}" aria-label="替换 ${s} ${escAttr(hero.name)}" ${selected.has(s)?'checked':''}></td>
        <td>${CIRCLES[SLOT_CIRCLE[s]].short} ${s}</td><td>${resultHero(hero)}</td>
        <td>${unitIcon(unit,16)} ${UNITS[unit].n}<span class="jobNeeds">${isSpOnly(hero,unit)?'需 SP':'需转职'}</span></td>
        <td>${replacement?resultHero(replacement):'<span class="hint">无替补（留空）</span>'}</td>
        <td class="num">${stoneChange(delta)}</td><td class="num">${stoneChange(total)}</td>
        <td><button type="button" class="mini" data-enable-slot="${s}" title="立即在英雄池启用此兵种，保留当前建议">启用</button></td></tr>`;
    }).join('');
    updateSelection();
  };
  $('stoneRows').onchange=({target})=>{
    if(target.type!=='checkbox') return;
    if(target.checked) selected.add(target.value);
    else selected.delete(target.value);
    updateSelection();
  };
  $('stoneRows').onclick=e=>{
    const btn=e.target.closest('button[data-enable-slot]');
    if(!btn) return;
    const s=btn.dataset.enableSlot;
    const h=heroById(base[s]), u=slotUnit[s];
    if(!h||h.unit[u]) return;
    const label=UNITS[u].n+(isSpOnly(h,u)?'（SP）':'');
    if(!confirm(`确认在英雄池中启用「${h.name}」的「${label}」兵种？\n将保留当前优化建议，可撤销。`)) return;
    pushUndo(true);
    if(!h.jobs?.length) h.jobs=availableJobs(h);
    if(!h.jobs.includes(u)) h.jobs.push(u);
    h.unit[u]=true;
    if(classEvalState) classEvalState.stale=true;
    renderHeroes();
    renderClassEval();
    renderPlans();
    renderResult(res);
    if(boardPreview){ renderTabs(); renderBoard(); renderScore(); }
    save();
    $('saveStatus').textContent=`✔ 已启用 ${h.name} · ${label}，可撤销`;
  };
  filter.onchange=render;
  sort.onclick=()=>{ descending=!descending; render(); };
  $('stoneMissing').onclick=()=>{
    for(const r of filter.checked?free:rows) selected.add(r.s);
    render();
  };
  $('stoneReset').onclick=()=>{ selected.clear(); render(); };
  $('stoneJoint').onclick=()=>{
    if(!selected.size||activeSearch) return;
    const slots=[...selected];
    const removed=new Set(slots.map(s=>base[s]));
    // The worker drops unavailable starters and keeps all other slots fixed.
    runSearch(null,{
      heroes:heroes.filter(h=>!removed.has(h.id)),assign:base,priority:false,
      lockedSlots:new Set(SLOT_IDS.filter(s=>!selected.has(s))),
    },{base,slots,source});
  };
  render();
  $('stoneAnalysis').hidden=false;
}
/* ================= untrained multi-class hero evaluation ================= */
function untrainedMultiClassHeroes(){
  return heroes.filter(h=>!h.excluded&&availableJobs(h).length>=2&&!h.unit.some(Boolean));
}
function openClassEval(show){
  $('classEval').hidden=!show;
  $('btnClassEval').setAttribute('aria-expanded',String(show));
  if(!show) return;
  if(!classEvalState||classEvalState.stale) runClassEval();
  else {
    renderClassEval();
    $('classEval').scrollIntoView({block:'nearest'});
  }
}
function runClassEval(){
  if(activeSearch) return;
  if(boardPreview) setBoardPreview(false);
  $('classEval').hidden=false;
  $('btnClassEval').setAttribute('aria-expanded','true');
  const targets=untrainedMultiClassHeroes();
  if(!targets.length){
    classEvalState={baseline:null,results:[],priority:lex(),stale:false,elapsed:0};
    renderClassEval();
    $('classEval').scrollIntoView({block:'nearest'});
    return;
  }
  const tasks=targets.map(h=>({heroId:h.id,units:[...availableJobs(h)]}));
  const totalLines=tasks.reduce((n,t)=>n+t.units.length,0);
  const saMs=Number($('saMs').value);
  const baseMs=saMs<=1500?800:saMs<=5000?1600:2800;
  const basePerLine=saMs<=1500?240:saMs<=5000?450:900;
  const maxBudget=saMs<=1500?15000:saMs<=5000?30000:60000;
  const lineMs=Math.max(100,Math.min(basePerLine,Math.floor(maxBudget/Math.max(1,totalLines))));
  const estLinesMs=tasks.reduce((sum,t)=>sum+t.units.reduce((s,u)=>{
    const cnt=SLOT_IDS.filter(k=>!lockedSlots.has(k)&&slotUnit[k]===u).length;
    return s+(cnt?Math.max(25,Math.floor(lineMs/cnt))*cnt:0);
  },0),0);
  const estTotal=baseMs+estLinesMs;
  const start=performance.now();
  const failure='后台评估失败，请刷新后重试';
  $('searchNotice').textContent='';
  try{
    const worker=createSearchWorker();
    const progress={done:0,total:totalLines,label:'正在计算当前练度最优基准…'};
    const update=()=>{
      const elapsed=performance.now()-start;
      const pct=progress.done?Math.min(99,Math.round(progress.done/Math.max(1,progress.total)*100)):Math.min(15,Math.round(elapsed/Math.max(1,estTotal)*100));
      $('searchBar').value=pct;
      $('searchScope').textContent=progress.done?`正在评估职业线 (${progress.done}/${progress.total})`:'正在评估未转职英雄职业线';
      $('searchTime').textContent=progress.label;
    };
    const job={worker,timer:setInterval(update,120),joint:null,classEval:true};
    activeSearch=job;
    optimizeButtons.forEach(b=>{ b.disabled=true; });
    $('stoneAnalysis').inert=true;
    $('classEval').inert=true;
    update();
    $('searchProgress').hidden=false;
    worker.onerror=worker.onmessageerror=()=>{
      if(activeSearch===job) stopSearch(failure);
    };
    worker.onmessage=({data})=>{
      if(activeSearch!==job) return;
      if(data.type==='progress'){
        progress.done=data.done;
        progress.total=data.total;
        if(data.stage==='baseline') progress.label='正在计算当前练度最优基准…';
        else {
          const h=heroById(data.heroId);
          progress.label=h?`已完成：${h.name} · ${UNITS[data.unit].n}`:`已完成 ${data.done}/${data.total}`;
        }
        update();
        return;
      }
      if(data.type==='done'){
        classEvalState={
          baseline:data.data.baseline,
          results:data.data.results,
          priority:lex(),
          stale:false,
          elapsed:performance.now()-start,
        };
        stopSearch();
        renderClassEval();
        $('classEval').scrollIntoView({block:'start'});
      }
    };
    worker.postMessage({
      type:'classEval',
      heroes,
      assign,
      slotUnit,
      lockedSlots,
      CIRCLES,
      SLOT_IDS,
      SLOT_CIRCLE,
      priority:lex(),
      tasks,
      baseMs,
      lineMs,
    });
  }catch(e){ stopSearch(failure); }
}
function renderClassEval(){
  if($('classEval').hidden||!classEvalState) return;
  const rowsBox=$('classEvalRows');
  const summary=$('classEvalSummary');
  const notice=$('classEvalNotice');
  if(!classEvalState.baseline){
    summary.textContent='当前没有符合条件的英雄';
    notice.textContent='英雄池中暂无「未禁用、拥有至少 2 个职业且尚未启用任何兵种」的英雄。';
    rowsBox.innerHTML='';
    return;
  }
  const showSp=$('classEvalShowSp').checked;
  const gainOnly=$('classEvalGainOnly').checked;
  const grouped=new Map();
  for(const r of classEvalState.results){
    const h=heroById(r.heroId);
    if(!h||h.excluded) continue;
    if(!showSp&&isSpOnly(h,r.unit)) continue;
    if(!grouped.has(h.id)) grouped.set(h.id,{hero:h,lines:[]});
    grouped.get(h.id).lines.push(r);
  }
  const goalVal=v=>v==null?-1e15:v;
  const groups=[...grouped.values()].map(g=>{
    g.lines.sort((a,b)=>goalVal(b.dGoal)-goalVal(a.dGoal)||goalVal(b.dTotal3Tenths)-goalVal(a.dTotal3Tenths)||goalVal(b.dCompTenths)-goalVal(a.dCompTenths)||a.unit-b.unit);
    const top=g.lines[0];
    g.bestGoal=top?.dGoal??null;
    g.bestTotal3=top?.dTotal3Tenths??null;
    g.hasGain=g.lines.some(l=>l.placedSlot&&l.dGoal>=0);
    return g;
  }).sort((a,b)=>goalVal(b.bestGoal)-goalVal(a.bestGoal)||goalVal(b.bestTotal3)-goalVal(a.bestTotal3)||b.hero.stars-a.hero.stars||a.hero.id-b.hero.id);

  const visible=gainOnly?groups.filter(g=>g.hasGain):groups;
  const totalLines=groups.reduce((n,g)=>n+g.lines.length,0);
  const gainHeroes=groups.filter(g=>g.lines.some(l=>l.improved)).length;
  const zeroLossHeroes=groups.filter(g=>g.hasGain).length;
  const bCir=classEvalState.baseline.cirT;
  const bRest=bCir[1]+bCir[2]+bCir[3];
  const bTotal3=3*bCir[0]+bRest;
  summary.textContent=`共 ${groups.length} 名英雄（${totalLines} 条职业线）· ${gainHeroes} 名正提升 · ${zeroLossHeroes} 名无损/提升 · 用时 ${(classEvalState.elapsed/1000).toFixed(1)} 秒`;

  const notices=[`基准：综合 +${(bCir[0]/10).toFixed(1)}% · 三坊合计 +${(bTotal3/10).toFixed(1)}%（${classEvalState.priority?'综合优先':'总产量优先'}，强制上阵后重排其余阵位）`];
  const curSc=scoreAll(assign);
  const curCompT=Math.round(curSc.per[0].bonus*10);
  const curRestT=Math.round((curSc.per[1].bonus+curSc.per[2].bonus+curSc.per[3].bonus)*10);
  const curTotal3T=Math.round(curSc.total3*10);
  const baseBeatsCurrent=classEvalState.priority
    ?(bCir[0]>curCompT||(bCir[0]===curCompT&&bRest>curRestT))
    :bTotal3>curTotal3T;
  if(baseBeatsCurrent) notices.push('当前摆法低于当前练度最优，本表按最优基准测算变化');
  if(classEvalState.stale) notices.push('数据或设置已变动，请点「重新评估」后再预览');
  notice.textContent=notices.join(' · ');

  if(!visible.length){
    rowsBox.innerHTML=`<tr><td colspan="7" class="hint">${gainOnly?'所有候选职业线强制上阵后均有轻微损失，取消「只看无损/提升」可对比各线损失大小。':'当前筛选条件下无可显示的职业线。'}</td></tr>`;
    return;
  }
  const html=[];
  for(const g of visible){
    const h=g.hero;
    const deployable=g.lines.filter(l=>l.placedSlot!=null);
    const worstGoal=deployable.length?deployable[deployable.length-1].dGoal:null;
    g.lines.forEach((l,idx)=>{
      const isTop=Boolean(l.placedSlot&&l.dGoal===g.bestGoal);
      const isGain=Boolean(l.placedSlot&&l.dGoal>0);
      const isBestChoice=isTop&&(isGain||(deployable.length>=2&&l.dGoal>worstGoal));
      const trCls=[idx===0?'groupStart':'',isGain?'bestLine':(isBestChoice?'optLine':'')].filter(Boolean).join(' ');
      const heroCells=idx===0
        ?`<td rowspan="${g.lines.length}">${resultHero(h)}</td><td rowspan="${g.lines.length}">${h.stars}★</td>`
        :'';
      let rec='';
      if(isGain&&isTop) rec='<span class="recTag">推荐</span>';
      else if(isBestChoice) rec='<span class="recTag opt">最优线</span>';
      const slotText=l.placedSlot?`${CIRCLES[SLOT_CIRCLE[l.placedSlot]].short} ${l.placedSlot}`:'<span class="hint">无可放阵位</span>';
      const compText=l.placedSlot?stoneChange(l.dCompTenths):'<span class="hint">—</span>';
      const totalText=l.placedSlot?stoneChange(l.dTotal3Tenths):'<span class="hint">—</span>';
      const enabled=Boolean(h.unit[l.unit]);
      const canPreviewLine=Boolean(l.placedSlot&&!classEvalState.stale);
      const previewTip=classEvalState.stale?'数据已变动，请先重新评估':'在棋盘和建议表中预览该职业线强制上阵后的最优摆法';
      html.push(`<tr class="${trCls}">${heroCells}
        <td>${jobIcon(h,l.unit,16)} ${UNITS[l.unit].n}${rec}</td>
        <td>${slotText}</td>
        <td class="num">${compText}</td>
        <td class="num">${totalText}</td>
        <td><button type="button" class="mini" data-eval-preview="${h.id}:${l.unit}" ${canPreviewLine?'':'disabled'} title="${previewTip}">预览</button><button type="button" class="mini" data-eval-enable="${h.id}:${l.unit}" ${enabled?'disabled':''} title="在英雄池中启用该兵种">${enabled?'已启用':'启用'}</button></td></tr>`);
    });
  }
  rowsBox.innerHTML=html.join('');
}
$('btnClassEval').onclick=()=>openClassEval($('classEval').hidden);
$('closeClassEval').onclick=()=>openClassEval(false);
$('recalcClassEval').onclick=runClassEval;
$('classEvalGainOnly').onchange=renderClassEval;
$('classEvalShowSp').onchange=renderClassEval;
$('classEvalRows').onclick=e=>{
  if(activeSearch) return;
  const previewBtn=e.target.closest('button[data-eval-preview]');
  if(previewBtn&&classEvalState&&!classEvalState.stale){
    const [hid,uid]=previewBtn.dataset.evalPreview.split(':').map(Number);
    const item=classEvalState.results.find(r=>r.heroId===hid&&r.unit===uid);
    const h=heroById(hid);
    if(!item||!item.placedSlot||!h||h.excluded) return;
    renderResult({
      assign:item.assign,
      slots:SLOT_IDS,
      circleId:null,
      evaluations:item.evaluations,
      elapsed:item.elapsed,
      mode:'current',
      classEval:{heroName:h.name,unit:uid,spOnly:isSpOnly(h,uid)},
    });
    setBoardPreview(true);
    $('result').scrollIntoView({block:'start'});
    return;
  }
  const enableBtn=e.target.closest('button[data-eval-enable]');
  if(enableBtn){
    const [hid,uid]=enableBtn.dataset.evalEnable.split(':').map(Number);
    const h=heroById(hid);
    if(!h||h.excluded||h.unit[uid]||!availableJobs(h).includes(uid)) return;
    const label=UNITS[uid].n+(isSpOnly(h,uid)?'（SP）':'');
    if(!confirm(`确认在英雄池中启用「${h.name}」的「${label}」兵种？\n支持单步撤销。`)) return;
    pushUndo(true);
    if(!h.jobs?.length) h.jobs=availableJobs(h);
    if(!h.jobs.includes(uid)) h.jobs.push(uid);
    h.unit[uid]=true;
    if(classEvalState) classEvalState.stale=true;
    renderHeroes();
    renderClassEval();
    renderPlans();
    const activeRes=$('resultBody')._res;
    if(activeRes) renderResult(activeRes);
    save();
    $('saveStatus').textContent=`✔ 已启用 ${h.name} · ${label}，可撤销`;
  }
};
/* ================= saved layouts ================= */
function openPlans(show,source='current'){
  $('plans').hidden=!show;
  if(!show) $('saveHistory').open=false;
  $('btnPlans').setAttribute('aria-expanded',String(show));
  if(!show) return;
  $('planSource').value=source;
  renderPlans();
  $('plans').scrollIntoView({block:'start'});
}
function savePlan(res){
  const name=$('planName').value.trim();
  const status=$('planStatus');
  if(!name){ status.textContent='请填写方案名称'; $('planName').focus(); return; }
  const index=plans.findIndex(p=>p.name===name);
  if(index>=0&&!confirm(`覆盖已有方案「${name}」？`)) return;
  const a=res?res.assign:assign;
  const names=Object.fromEntries(SLOT_IDS.map(s=>[s,heroById(a[s])?.name??null]));
  const plan={name,names,units:{...slotUnit}};
  pushUndo(true);
  if(index<0) plans.push(plan);
  else plans[index]=plan;
  $('planName').value='';
  renderPlans(); save();
  status.textContent=`已保存「${name}」`;
}
function resolvePlan(plan,byName){
  const a={},issues=[],changes=[],used=new Set();
  for(const s of SLOT_IDS){
    const name=plan.names[s], unit=plan.units[s];
    const h=byName.get(name);
    a[s]=h?.id??null;
    if(!Number.isInteger(unit)||!UNITS[unit]) issues.push(`${s} 兵种无效`);
    else if(name!=null&&!h) issues.push(`${s} ${name} 不在英雄池`);
    else if(h?.excluded) issues.push(`${s} ${name} 已禁用`);
    else if(h&&!h.unit[unit]) issues.push(`${s} ${name} 未勾选${UNITS[unit].n}`);
    else if(h&&used.has(h.id)) issues.push(`${s} ${name} 重复上阵`);
    if(h) used.add(h.id);
    if(a[s]!==assign[s]||unit!==slotUnit[s]){
      changes.push(s);
      if(lockedSlots.has(s)) issues.push(`${s} 已锁定`);
    }
  }
  return {a,issues,changes};
}
function comparePlan(plan,{a,changes}){
  const box=$('planCompare');
  if(!changes.length){ box.textContent='与当前摆法相同'; return; }
  const row=(id,u)=>`${unitIcon(u,16)} ${UNITS[u].n} · ${resultHero(heroById(id))}`;
  box.innerHTML=`<b>${escAttr(plan.name)} · ${changes.length} 个阵位变动</b>
    <table><thead><tr><th>阵位</th><th>当前摆法</th><th>方案摆法</th></tr></thead><tbody>`+
    changes.map(s=>`<tr><td>${CIRCLES[SLOT_CIRCLE[s]].short} ${s}</td><td>${row(assign[s],slotUnit[s])}</td><td>${row(a[s],plan.units[s])}</td></tr>`).join('')+'</tbody></table>';
  box.scrollIntoView({block:'nearest'});
}
function renderPlans(){
  if($('plans').hidden) return;
  const body=$('planRows'),byName=new Map(heroes.map(h=>[h.name,h]));
  $('planCompare').textContent='';
  $('planStatus').textContent='';
  const cells=a=>{
    const sc=scoreAll(a);
    return [...sc.per.map(c=>c.bonus),sc.total3].map(n=>`<td>${n.toFixed(1)}%</td>`).join('');
  };
  body.innerHTML=`<tr><td>当前摆法</td>${cells(assign)}<td>${plans.length} 套已保存</td></tr>`;
  for(const plan of plans){
    const resolved=resolvePlan(plan,byName);
    const {a,issues,changes}=resolved;
    const tr=body.insertRow();
    tr.insertCell().textContent=plan.name;
    if(issues.length){
      const msg=tr.insertCell();
      msg.colSpan=5; msg.className='conflict'; msg.textContent=issues.join('；');
    }else tr.insertAdjacentHTML('beforeend',cells(a));
    const actions=tr.insertCell();
    const button=(label,click)=>{
      const b=document.createElement('button');
      b.className='mini'; b.textContent=label; b.onclick=click;
      actions.appendChild(b);
    };
    if(!issues.length&&changes.length){
      button('对比',()=>comparePlan(plan,resolved));
      button('切换',()=>{
        pushUndo();
        assign={...a}; slotUnit={...plan.units}; selSlot=null;
        renderHeroes(); renderAll();
        $('planStatus').textContent=`已切换至「${plan.name}」，可撤销`;
      });
    }else if(!issues.length) actions.append('与当前相同 ');
    button('删除',()=>{
      if(!confirm(`删除方案「${plan.name}」？`)) return;
      pushUndo(true);
      plans=plans.filter(p=>p!==plan);
      renderPlans(); save();
      $('planStatus').textContent='方案已删除，可撤销';
    });
  }
}
$('btnPlans').onclick=()=>openPlans($('plans').hidden);
$('closePlans').onclick=()=>openPlans(false);
$('planForm').onsubmit=e=>{
  e.preventDefault();
  savePlan($('planSource').value==='suggestion'?$('resultBody')._res:null);
};
function syncPreviewControls(){
  const res=$('resultBody')._res;
  const active=Boolean(boardPreview&&res);
  $('previewBanner').hidden=!active;
  const btn=$('btnPreview');
  btn.textContent=active?'退出预览':'棋盘预览';
  btn.setAttribute('aria-pressed',String(active));
  const needsEnable=!$('btnEnableApply').hidden;
  const bannerApply=$('btnBannerApply');
  bannerApply.textContent=needsEnable?'启用所需兵种并应用':'应用';
  bannerApply.disabled=needsEnable?false:$('btnApply').disabled;
}
function setBoardPreview(on){
  const res=$('resultBody')._res;
  boardPreview=Boolean(on&&res);
  if(boardPreview&&res.circleId!==null) curCircle=res.circleId;
  syncPreviewControls();
  renderTabs(); renderBoard(); renderPicker(); renderScore();
}
function applySuggestion(enableMissing=false){
  const res=$('resultBody')._res;
  if(!res) return;
  for(const s of res.slots){
    if(lockedSlots.has(s)&&assign[s]!==res.assign[s]){
      $('saveStatus').textContent='⚠ 建议与当前锁定阵位冲突，请重新计算';
      return;
    }
    const id=res.assign[s];
    if(id!=null){
      const h=heroById(id);
      if(!h||h.excluded){
        $('saveStatus').textContent='⚠ 建议包含已删除或已禁用英雄，请重新计算';
        return;
      }
      if(!h.unit[slotUnit[s]]&&(!enableMissing||!availableJobs(h).includes(slotUnit[s]))){
        $('saveStatus').textContent=`⚠ ${h.name} 无法转职为${UNITS[slotUnit[s]].n}，请重新计算`;
        return;
      }
    }
  }
  const changes=res.slots.filter(s=>assign[s]!==res.assign[s]);
  const missing=res.slots.filter(s=>{
    const h=heroById(res.assign[s]);
    return h&&!h.unit[slotUnit[s]];
  });
  if(!changes.length&&!missing.length) return;
  if(missing.length&&!enableMissing) return;
  if(enableMissing&&missing.length){
    const seen=new Set();
    const lines=[];
    for(const s of missing){
      const h=heroById(res.assign[s]), u=slotUnit[s], key=`${h.id}:${u}`;
      if(seen.has(key)) continue;
      seen.add(key);
      lines.push(`· ${h.name}：${UNITS[u].n}${isSpOnly(h,u)?'（SP）':''}`);
    }
    if(!confirm(`确认在英雄池中启用以下 ${lines.length} 个兵种并应用本次摆阵建议？\n${lines.join('\n')}\n\n启用与应用合并为一步操作，支持单步撤销。`)) return;
  }
  pushUndo();
  if(enableMissing){
    for(const s of missing){
      const h=heroById(res.assign[s]), u=slotUnit[s];
      if(!h||!availableJobs(h).includes(u)) continue;
      if(!h.jobs?.length) h.jobs=availableJobs(h);
      if(!h.jobs.includes(u)) h.jobs.push(u);
      h.unit[u]=true;
    }
  }
  for(const s of res.slots) assign[s]=res.assign[s];
  if(res.circleId!==null) curCircle=res.circleId;
  selSlot=null;
  renderHeroes(); renderAll();
  changes.forEach(pulseSlot);
  if(enableMissing) $('saveStatus').textContent='✔ 已启用所需兵种并应用建议，可撤销';
}
function renderResult(res){
  $('stoneAnalysis').hidden=true;
  $('stoneRows').replaceChildren();
  if(!res&&activeSearch) stopSearch('数据已更改，计算已取消');
  const wasPreview=boardPreview;
  if(!res) boardPreview=false;
  const box=$('result'), body=$('resultBody');
  body._res=res;
  $('planSource').options[1].disabled=!res;
  if(!res) $('planSource').value='current';
  if(!res){
    box.style.display='none';
    $('btnEnableApply').hidden=true;
    syncPreviewControls();
    if(wasPreview){ renderTabs(); renderBoard(); renderPicker(); renderScore(); }
    return;
  }
  box.style.display='block';
  const circle=res.circleId===null?null:CIRCLES[res.circleId];
  const modeLabel=$('jobMode').querySelector(`option[value="${res.mode||$('jobMode').value}"]`).text;
  $('resultTitle').textContent=res.classEval
    ?`转职评估预览 · ${res.classEval.heroName}（${res.classEval.spOnly?'SP · ':''}${UNITS[res.classEval.unit].n}）`
    :res.joint?'联合替换建议':(circle?`${circle.short}阵摆放建议`:'四阵摆放建议')+' · '+modeLabel;
  const scNew=scoreAll(res.assign), scOld=scoreAll(assign);
  const changes=res.slots.filter(s=>assign[s]!==res.assign[s]);
  const missing=res.slots.filter(s=>{
    const h=heroById(res.assign[s]);
    return h&&!h.unit[slotUnit[s]];
  });
  $('btnApply').disabled=!changes.length||missing.length>0;
  $('btnApply').hidden=missing.length>0;
  $('btnEnableApply').hidden=missing.length===0;
  const canPreview=changes.length>0||missing.length>0;
  if(!canPreview) boardPreview=false;
  $('btnPreview').disabled=!canPreview;
  syncPreviewControls();
  if(wasPreview||boardPreview){ renderTabs(); renderBoard(); renderPicker(); renderScore(); }
  let html='';
  if(res.joint){
    const {base,slots,source}=res.joint;
    const empty=slots.filter(s=>res.assign[s]==null);
    html+=`<b>相对${source} · 三坊合计：${bonusChange(scoreAll(base).total3,scNew.total3)}</b>`;
    if(empty.length) html+=`<p class="jobNeeds">以下阵位将留空：${empty.join('、')}</p>`;
    html+='<div class="resultTable"><table><thead><tr><th>阵位</th><th>原英雄</th><th>联合替补</th></tr></thead><tbody>';
    for(const s of slots) html+=`<tr><td>${s}</td><td>${resultHero(heroById(base[s]))}</td><td>${resultHero(heroById(res.assign[s]))}</td></tr>`;
    html+='</tbody></table></div>';
    if(SLOT_IDS.some(s=>base[s]!==assign[s])) html+='<p class="hint">以下与当前摆法对比。应用时会一并采用建议中的其他阵位。</p>';
  }
  html+='<div class="row resultBonuses" title="括号内为加成变化，单位：百分点">';
  for(const c of circle?[circle]:CIRCLES){
    html+=`<span>${c.short}阵：${bonusChange(scOld.per[c.id].bonus,scNew.per[c.id].bonus)}</span>`;
  }
  const fixed=res.slots.filter(s=>lockedSlots.has(s));
  if(!circle) html+=`<span>三坊加成合计：${bonusChange(scOld.total3,scNew.total3)}</span>`;
  const summary=res.joint?'替补按三坊合计寻优':circle?'其他三阵不变':lex()?'综合之契优先':'总产量优先';
  const unchanged=res.joint?'与当前摆法相同':res.evaluations?'本次未找到更高收益的摆法':'阵位均已锁定，无需优化';
  html+=`</div><div class="row resultSummary"><b>${changes.length?`${changes.length} / ${res.slots.length} 个阵位变动`:unchanged}</b>
    <span class="hint">${summary}${res.joint?'':' · 同收益优先少换阵位'}${fixed.length?` · 已锁定 ${fixed.join('、')}`:''}</span>`;
  if(res.evaluations) html+=`<span class="hint" title="评分次数包含重复摆法">用时 ${(res.elapsed/1000).toFixed(2)} 秒 · 评分 ${res.evaluations.toLocaleString('zh-CN')} 次</span>`;
  html+='<button class="mini" id="btnPlanPreview">保存为方案</button>';
  if(changes.length&&changes.length<res.slots.length) html+='<label><input type="checkbox" id="onlyChanges"> 只看变动</label>';
  html+='</div>';
  if(missing.length){
    const needs=missing.map(s=>{
      const h=heroById(res.assign[s]), i=slotUnit[s];
      return `${escAttr(h.name)}（${isSpOnly(h,i)?'SP · ':''}${UNITS[i].n}）`;
    });
    html+=`<p class="jobNeeds">需启用 ${missing.length} 个兵种：${needs.join('、')}。可先保存方案，或在下方查看替补和收益变化。</p>`;
  }
  html+='<div class="resultTable"><table id="placementChanges"><thead><tr><th>法阵</th><th>格</th><th>兵种</th><th>当前英雄</th><th>建议英雄</th><th>建议星级</th></tr></thead><tbody>';
  for(const s of res.slots){
    const old=heroById(assign[s]), next=heroById(res.assign[s]);
    const changed=changes.includes(s);
    const stars=next?Array.from({length:6},(_,i)=>starIcon(i<next.stars)).join(''):'';
    html+=`<tr class="${changed?'changed':'unchanged'}">
      <td>${CIRCLES[SLOT_CIRCLE[s]].short}</td><td>${s}</td>
      <td title="${UNITS[slotUnit[s]].n}">${unitIcon(slotUnit[s],16)}${missing.includes(s)?`<span class="jobNeeds">${isSpOnly(next,slotUnit[s])?'需 SP':'需转职'}</span>`:''}</td>
      <td>${resultHero(old)}</td>
      <td>${changed?resultHero(next):`<span class="hint">${lockedSlots.has(s)?'已锁定':'不变'}</span>`}</td>
      <td>${stars}</td></tr>`;
  }
  html+='</tbody></table></div>';
  body.innerHTML=html;
  if(missing.length&&!res.classEval) showStoneAnalysis(res,missing);
  $('btnPlanPreview').onclick=()=>{ openPlans(true,'suggestion'); $('planName').focus(); };
  const filter=$('onlyChanges');
  if(filter) filter.onchange=()=>$('placementChanges').classList.toggle('onlyChanges',filter.checked);
}
function renderAll(persist=true){
  for(const s of lockedSlots) if(assign[s]==null) lockedSlots.delete(s);
  $('btnClear').textContent=lockedSlots.size?'清空未锁定阵位':'清空全部';
  renderTabs(); renderBoard(); renderPicker(); renderScore(); renderPlans(); renderClassEval();
  if(persist) save();
}

/* ================= themes ================= */
const THEMES=[
  {id:'gold',n:'暗金（默认）',sw:'#d9b45b'},
  {id:'light',n:'浅色',sw:'#f2ede3'},
  {id:'blue',n:'深蓝',sw:'#3f6ea5'},
  {id:'auto',n:'跟随系统',sw:'linear-gradient(90deg,#f2ede3 50%,#26231e 50%)'},
];
let themeId='gold';
try{ themeId=localStorage.getItem('tlc-theme')||'gold'; }catch(e){}
if(!['gold','light','blue','auto'].includes(themeId)){ themeId='gold'; try{ localStorage.setItem('tlc-theme','gold'); }catch(e){} } // removed legacy themes fall back to default
const themeMQ=window.matchMedia('(prefers-color-scheme: light)');
function applyTheme(){
  const resolved=themeId==='auto'?(themeMQ.matches?'light':'gold'):themeId;
  document.documentElement.dataset.theme=resolved;
  renderThemeRow();
  renderBoard(); // re-read semantic line colors from theme variables
}
function renderThemeRow(){
  const box=$('themeRow'); box.innerHTML='<span class="hint">主题</span>';
  THEMES.forEach(t=>{
    const b=document.createElement('button'); b.className='swatch'+(t.id===themeId?' on':'');
    b.style.background=t.sw; b.title=t.n;
    b.onclick=()=>{ themeId=t.id; try{localStorage.setItem('tlc-theme',t.id);}catch(e){} applyTheme(); };
    box.appendChild(b);
  });
}
themeMQ.addEventListener('change',()=>{ if(themeId==='auto') applyTheme(); });

/* ================= undo / redo ================= */
const captureSnapshot=()=>JSON.stringify({heroes,assign,slotUnit,heroSeq,tagNames:[...tagNames],lockedSlots:[...lockedSlots],plans});
function updateUndoButtons(){
  if($('btnUndo')) $('btnUndo').disabled=!undoStack.length;
  if($('btnRedo')) $('btnRedo').disabled=!redoStack.length;
}
function restoreSnapshot(raw){
  renderResult(null);
  const d=JSON.parse(raw); heroes=d.heroes; assign=d.assign; slotUnit=d.slotUnit; heroSeq=d.heroSeq; selSlot=null;
  if(Array.isArray(d.tagNames)&&d.tagNames.length===12&&d.tagNames.every(t=>typeof t==='string')) tagNames=d.tagNames;
  lockedSlots=new Set(d.lockedSlots);
  plans=d.plans;
  fillMissingJobs();
  if(classEvalState) classEvalState.stale=true;
  renderFilterChips(); renderHeroes(); renderAll();
  updateUndoButtons();
}
function pushUndo(keepPreview=false){
  if(!keepPreview){
    renderResult(null);
    if(classEvalState) classEvalState.stale=true;
  }
  undoStack.push(captureSnapshot());
  if(undoStack.length>50) undoStack.shift();
  redoStack=[];
  updateUndoButtons();
}
function undo(){
  const s=undoStack.pop();
  const el=$('saveStatus');
  if(!s){ if(el) el.textContent='↩ 没有可撤销的操作'; updateUndoButtons(); return; }
  redoStack.push(captureSnapshot());
  if(redoStack.length>50) redoStack.shift();
  restoreSnapshot(s);
  if(el) el.textContent='↩ 已撤销 '+new Date().toLocaleTimeString();
}
function redo(){
  const s=redoStack.pop();
  const el=$('saveStatus');
  if(!s){ if(el) el.textContent='↪ 没有可重做的操作'; updateUndoButtons(); return; }
  undoStack.push(captureSnapshot());
  if(undoStack.length>50) undoStack.shift();
  restoreSnapshot(s);
  if(el) el.textContent='↪ 已重做 '+new Date().toLocaleTimeString();
}
document.addEventListener('keydown',e=>{
  const t=e.target;
  if(t&&(/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)||t.isContentEditable)) return;
  if($('archMask').style.display==='flex'||$('poolMask').style.display==='flex'||document.body.inert) return;
  if(!(e.ctrlKey||e.metaKey)) return;
  const k=e.key.toLowerCase();
  if(k==='z'&&!e.shiftKey){ e.preventDefault(); undo(); }
  else if(k==='y'||(k==='z'&&e.shiftKey)){ e.preventDefault(); redo(); }
});

/* ================= archive import ================= */
let archData=null; const archCampsSel=new Set(), archUnitsSel=new Set(), archStars={}, archSel=new Set();
const archTags=camps=>{const t=Array(12).fill(false);(camps||'').split(',').forEach(c=>{const i=campIdx(c);if(i>=0)t[i]=true;});return t;};
const archUnits=troops=>{const u=Array(UNITS.length).fill(false);(troops||[]).forEach(t=>{const i=unitIdx(t);if(i>=0)u[i]=true;});return u;};
const enabledJobs=unit=>unit.flatMap((on,i)=>on?[i]:[]);
// Matthew's alternate archer route is missing from the catalogue and older saves.
function availableJobs(h){
  const jobs=h.jobs?.length?h.jobs:enabledJobs(h.unit);
  const archer=unitIdx('弓兵');
  return h.name==='马修'&&!jobs.includes(archer)?[...jobs,archer].sort((a,b)=>a-b):jobs;
}
let spTroops=SP_ONLY;
const isSpOnly=(h,i)=>spTroops.get(h.name)===UNITS[i].n;
const jobIcon=(h,i,size)=>unitIcon(i,size)+(isSpOnly(h,i)?'<span class="spMark" title="SP 独占兵种，添加后可在英雄池中启用">SP</span>':'');
function fillMissingJobs(){
  if(!archData) return;
  const byName=new Map(archData.heroes.map(h=>[h.name,h]));
  for(const h of heroes){
    const entry=byName.get(h.name);
    if(!entry||!Array.isArray(entry.troops)) continue;
    const allowed=archUnits(entry.troops);
    if(h.jobs?.length){
      // Catalogue updates extend eligibility without changing training choices.
      const known=availableJobs(h);
      for(const i of enabledJobs(allowed)) if(!known.includes(i)) h.jobs.push(i);
    }else{
      h.jobs=enabledJobs(allowed);
      h.unit=allowed.map((valid,i)=>valid&&!!h.unit[i]);
      h.dropped=archDropped(entry);
    }
  }
}
async function archLoad(){
  if(archData) return archData;
  const r=await fetch('shaiyou_archive.json');
  if(!r.ok) throw new Error(r.status);
  const data=await r.json();
  if(!Array.isArray(data?.heroes)) throw new Error('Invalid hero catalogue');
  const matthew=data.heroes.find(h=>h.name==='马修');
  if(matthew&&Array.isArray(matthew.troops)&&!matthew.troops.includes('弓兵')) matthew.troops.push('弓兵');
  archData=data;
  spTroops=new Map(SP_ONLY);
  for(const h of data.heroes) if(h.spOnly!==undefined) spTroops.set(h.name,h.spOnly);
  return data;
}
function openArchDlg(src){
  showMask('archMask',src);
  $('archMsg').textContent='';
  archLoad().then(renderArch,()=>{
    $('archDlg').classList.add('manual');
    $('manualHero').hidden=false;
    $('archCount').textContent='手动录入';
  });
}
function updArchSel(){ $('archAddSel').innerHTML=SVG.plus+' 添加勾选 ('+archSel.size+')'; }
function archDropped(h){ return (h.troops||[]).filter(t=>!UNITS.some(u=>u.n===(UNIT_ALIAS[t]||t))); }
for(const [id,options] of [['manualCamps',TAG_NAMES],['manualUnits',UNIT_ORDER.map(i=>UNITS[i].n)]]){
  for(const value of options){
    const label=document.createElement('label'), input=document.createElement('input');
    input.type='checkbox'; input.name=id; input.value=value;
    label.append(input,value); $(id).appendChild(label);
  }
}
$('manualHero').onsubmit=e=>{
  e.preventDefault();
  const form=e.currentTarget, data=new FormData(form);
  const name=data.get('heroName').trim(), camps=data.getAll('manualCamps'), troops=data.getAll('manualUnits');
  const msg=$('archMsg');
  if(!name){ msg.textContent='请输入英雄名'; return; }
  if(!camps.length||!troops.length){ msg.textContent='请至少选择一个阵营和一个兵种'; return; }
  if(!addArchHero({name,camps:camps.join(','),troops},Number(data.get('stars')),true,true)){
    msg.textContent='该英雄已在池中'; return;
  }
  renderHeroes(); renderAll(); form.reset();
  msg.textContent='已添加 '+name;
};
function addArchHero(h,stars,recordUndo=true,manual=false){
  if(!Number.isInteger(stars)||stars<1||stars>6) return false;
  if(heroes.some(x=>x.name===h.name)) return false;
  const unit=archUnits(h.troops);
  if(!unit.some(Boolean)) return false; // dragon/assassin/navy only: no circle requires them, import blocked
  const jobs=enabledJobs(unit);
  if(!manual) for(const i of jobs) if(isSpOnly(h,i)) unit[i]=false;
  if(recordUndo) pushUndo();
  heroes.push({id:heroSeq++,name:h.name,stars,tags:archTags(h.camps),unit,dropped:archDropped(h),seq:h.sort_order,jobs});
  return true;
}
function renderArch(){
  if(!archData) return;
  $('archDlg').classList.remove('manual');
  $('manualHero').hidden=true;
  $('archCount').textContent=`共 ${archData.heroes.length} 英雄`;
  const cb=$('archCamps'); cb.innerHTML='';
  TAG_NAMES.forEach((n,i)=>{
    const b=document.createElement('span'); b.className='fbtn '+(archCampsSel.has(i)?'on':'off');
    b.innerHTML=icon(i,14)+'<span>'+n+'</span>';
    b.onclick=()=>{ archCampsSel.has(i)?archCampsSel.delete(i):archCampsSel.add(i); renderArch(); };
    cb.appendChild(b);
  });
  const ub=$('archUnits'); ub.innerHTML='';
  UNIT_ORDER.forEach(i=>{
    const u=UNITS[i];
    const b=document.createElement('span'); b.className='fbtn '+(archUnitsSel.has(i)?'on':'off');
    b.innerHTML=unitIcon(i,14)+'<span>'+u.n+'</span>';
    b.onclick=()=>{ archUnitsSel.has(i)?archUnitsSel.delete(i):archUnitsSel.add(i); renderArch(); };
    ub.appendChild(b);
  });
  const q=$('archSearch').value.trim().toLowerCase(), hideIn=$('archHideIn').checked;
  const list=archData.heroes.filter(h=>{
    if(hideIn&&heroes.some(x=>x.name===h.name)) return false;
    if(q&&!(h.name.toLowerCase().includes(q)||(h.nickname||'').toLowerCase().includes(q))) return false;
    if(archCampsSel.size){ const t=archTags(h.camps); if(![...archCampsSel].some(i=>t[i])) return false; }
    if(archUnitsSel.size){ const u=archUnits(h.troops); if(![...archUnitsSel].some(i=>u[i])) return false; }
    return true;
  });
  $('archShown').textContent=`显示 ${list.length}`;
  const grid=$('archGrid'); const keepScroll=grid.scrollTop; grid.innerHTML='';
  for(const h of list){
    const inpool=heroes.some(x=>x.name===h.name);
    const cur=()=>archStars[h.pkey]!=null?archStars[h.pkey]:3;
    const card=document.createElement('div'); card.className='archCard'+(inpool?' inpool':'');
    const sel=document.createElement('input'); sel.type='checkbox'; sel.className='archSel'; sel.checked=archSel.has(h.pkey); sel.disabled=inpool;
    sel.onchange=()=>{ sel.checked?archSel.add(h.pkey):archSel.delete(h.pkey); updArchSel(); };
    const ava=document.createElement('img'); ava.className='archAva'; ava.loading='lazy'; ava.alt=h.name;
    const local=avaSrc(h.name);
    ava.src=local||h.icon;
    ava.onerror=()=>{ if(local&&ava.src!==h.icon){ ava.src=h.icon; } else { const ini=document.createElement('div'); ini.className='archAva ini'; ini.textContent=h.name[0]; ava.replaceWith(ini); } };
    const info=document.createElement('div'); info.className='archInfo';
    const tags=archTags(h.camps), units=archUnits(h.troops);
    const dropped=archDropped(h), nouse=!units.some(Boolean);
    if(nouse) card.classList.add('nouse');
    sel.disabled=inpool||nouse;
    info.innerHTML=`<div class="archName" title="${escAttr(h.name)}">${escAttr(h.name)} <span class="hint">${escAttr(h.rarity||'')}</span></div><div class="archMeta">${tags.map((t,i)=>t?icon(i,12):'').join('')}<span style="margin-left:4px">${units.map((t,i)=>t?jobIcon(h,i,12):'').join('')}</span>${dropped.map(t=>`<span class="dropTag" title="${escAttr(t)}：不在计算器兵种表，四阵均无此要求">${escAttr(t)}</span>`).join('')}</div>`;
    const st=document.createElement('div'); st.className='archStars';
    st.appendChild(starPick(cur(), v=>{ archStars[h.pkey]=v; renderArch(); }));
    const add=document.createElement('button'); add.className='mini'; add.innerHTML=inpool?'已在池':(nouse?'无可用兵种':SVG.plus+' 添加'); add.disabled=inpool||nouse;
    add.onclick=()=>{ if(addArchHero(h,cur())){ renderHeroes(); renderAll(); renderArch(); const el=$('saveStatus'); if(el) el.textContent='✔ 已添加 '+h.name+' '+new Date().toLocaleTimeString(); } };
    card.append(sel,ava,info,st,add);
    grid.appendChild(card);
  }
  updArchSel();
  grid.scrollTop=keepScroll;
}
$('archClose').onclick=()=>hideMask('archMask');
$('archMask').onclick=e=>{ if(e.target===$('archMask')) hideMask('archMask'); };
$('archSearch').oninput=()=>renderArch();
$('archHideIn').onchange=()=>renderArch();
$('archFilterClear').onclick=()=>{ archCampsSel.clear(); archUnitsSel.clear(); $('archSearch').value=''; renderArch(); };
$('archAddSel').onclick=()=>{
  let n=0;
  if(!archData) return;
  const byKey=new Map(archData.heroes.map(h=>[h.pkey,h]));
  for(const pk of archSel){
    const h=byKey.get(pk);
    // Only the first successful addition snapshots the pre-batch state.
    if(h&&addArchHero(h,archStars[pk]??3,n===0)) n++;
  }
  archSel.clear();
  renderHeroes(); renderAll(); renderArch();
  const el=$('saveStatus'); if(el) el.textContent='✔ 批量添加 '+n+' 英雄 '+new Date().toLocaleTimeString();
};

/* ================= micro-interactions ================= */
const tipEl=document.createElement('div'); tipEl.id='tip'; document.body.appendChild(tipEl);
function moveTip(e){
  const r=tipEl.getBoundingClientRect();
  let x=e.clientX+14, y=e.clientY+16;
  if(x+r.width>document.documentElement.clientWidth-8) x=e.clientX-r.width-14;
  if(y+r.height>document.documentElement.clientHeight-8) y=e.clientY-r.height-12;
  tipEl.style.left=Math.max(8,x)+'px'; tipEl.style.top=Math.max(8,y)+'px';
}
document.addEventListener('pointerover',e=>{
  const t=e.target.closest('[data-tip]');
  if(t){ tipEl.innerHTML=t.dataset.tip; tipEl.style.display='block'; moveTip(e); }
  else tipEl.style.display='none';
});
document.addEventListener('pointermove',e=>{ if(tipEl.style.display==='block') moveTip(e); });
document.addEventListener('pointerout',e=>{ if(!e.relatedTarget||!e.relatedTarget.closest||!e.relatedTarget.closest('[data-tip]')) tipEl.style.display='none'; });
document.addEventListener('click',()=>{ tipEl.style.display='none'; },true);
window.addEventListener('scroll',()=>{ tipEl.style.display='none'; },true);
function pulseSlot(s){
  const n=document.querySelector(`#board .node[data-slot="${s}"]`);
  if(n){ n.classList.add('pulse'); n.addEventListener('animationend',()=>n.classList.remove('pulse'),{once:true}); }
}

/* ================= events ================= */
function showMask(id,src){
  const m=$(id); m.style.display='flex'; m.classList.remove('out','in');
  const dlg=m.firstElementChild;
  const dr=dlg.getBoundingClientRect();
  let ox=0, oy=0;
  if(src){ const sr=src.getBoundingClientRect(); ox=sr.left+sr.width/2-(dr.left+dr.width/2); oy=sr.top+sr.height/2-(dr.top+dr.height/2); }
  dlg.style.setProperty('--gx',ox+'px'); dlg.style.setProperty('--gy',oy+'px');
  void m.offsetWidth; // restart animation
  m.classList.add('in');
}
function hideMask(id){
  const m=$(id); if(m.style.display!=='flex') return;
  m.classList.remove('in'); m.classList.add('out');
  let timer=null;
  const finish=()=>{ if(timer) clearTimeout(timer); m.style.display='none'; m.classList.remove('out'); m.removeEventListener('animationend',done); };
  const done=e=>{ if(e.target!==m) return; finish(); };
  m.addEventListener('animationend',done);
  // fallback: background tabs freeze animations so animationend never fires; force-close on timeout
  timer=setTimeout(finish,260);
}
$('btnAddHero').onclick=e=>openArchDlg(e.currentTarget);
$('btnAddHero').innerHTML=SVG.plus+' 添加英雄';
$('poolClose').innerHTML=SVG.x+' 关闭';
$('archClose').innerHTML=SVG.x+' 关闭';
$('archUpdate').innerHTML=SVG.refresh+' 更新';
$('archUpdate').onclick=async()=>{
  const b=$('archUpdate'); b.disabled=true; b.textContent='更新中…';
  try{
    const r=await fetch(API.replace('/api/data','/api/update-archive'),{method:'POST'});
    const j=await r.json(); if(!j.ok) throw new Error(j.error||('HTTP '+r.status));
    archData=null; await archLoad();
    fillMissingJobs();
    if(classEvalState) classEvalState.stale=true;
    renderResult(null); renderHeroes(); renderAll(); renderArch();
    $('archMsg').textContent='已更新：共 '+j.total+(j.added.length?'，新增 '+j.added.length+'：'+j.added.join('、'):'')+(j.removed.length?'，移除 '+j.removed.length+'：'+j.removed.join('、'):'');
  }catch(e){ $('archMsg').textContent='更新失败：'+e.message+'（需本地服务器模式与有效凭证）'; }
  b.disabled=false; b.innerHTML=SVG.refresh+' 更新';
};
$('poolLegend').innerHTML=SVG.sword+' 已上阵';
$('btnPool').onclick=()=>{ showMask('poolMask',$('btnPool')); renderHeroes(); };
$('poolClose').onclick=()=>hideMask('poolMask');
$('poolMask').onclick=e=>{ if(e.target===$('poolMask')) hideMask('poolMask'); };
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ if($('archMask').style.display==='flex') hideMask('archMask'); else if($('poolMask').style.display==='flex') hideMask('poolMask'); else if(boardPreview) setBoardPreview(false); } });
// Build the worker from the same optimizer functions used by the main thread.
// A Blob also works when the four frontend files are opened via file://.
function createSearchWorker(){
  const functions=[sharedCount,evalSearchGoal,buildSearchModel,initSearchState,
    deltaReplace,deltaSwap,deltaTransfer,randomFillFast,greedyFillFast,
    hillClimbFast,annealFast,optimize,evaluateClassLines];
  const source=`'use strict';
    self.onmessage=({data})=>{
      const {heroes,slotUnit,lockedSlots,CIRCLES,SLOT_IDS,SLOT_CIRCLE}=data;
      let assign=data.assign;
      const lex=()=>data.priority;
      ${functions.join('\n')}
      if(data.type==='classEval'){
        const out=evaluateClassLines(data.tasks,data.baseMs,data.lineMs,p=>self.postMessage({type:'progress',...p}));
        self.postMessage({type:'done',data:out});
      }else{
        self.postMessage(optimize(data.circleId,data.ms));
      }
    };`;
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try{ return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}
const jobModes=[$('jobMode'),$('globalJobMode')];
$('globalJobMode').innerHTML=$('jobMode').innerHTML;
const jobHints={
  current:$('jobHint').textContent,
  normal:'普通职业全开：模拟所有普通职业，保留已勾选的 SP 独占兵种。不会修改英雄池。',
  all:'全职业含 SP：模拟所有可转职兵种，包括未勾选的 SP 独占兵种。不会修改英雄池。',
};
for(const select of jobModes){
  select.value='current';
  select.title=jobHints.current;
  select.onchange=()=>{
    for(const el of jobModes){
      el.value=select.value;
      el.title=jobHints[select.value];
    }
    $('jobHint').textContent=jobHints[select.value];
    renderResult(null);
  };
}
function searchHeroes(mode){
  if(mode==='current') return heroes;
  return heroes.map(h=>{
    const unit=[...h.unit];
    for(const i of availableJobs(h)) if(mode==='all'||!isSpOnly(h,i)) unit[i]=true;
    return {...h,unit};
  });
}
const optimizeButtons=[$('btnOptimize'),$('btnOptimizeCircle'),$('btnClassEval'),$('recalcClassEval'),$('saMs'),...jobModes];
let activeSearch=null;
function stopSearch(message=''){
  const wasClassEval=Boolean(activeSearch?.classEval);
  if(activeSearch){
    $('stoneAnalysis').inert=false;
    $('classEval').inert=false;
    clearInterval(activeSearch.timer);
    activeSearch.worker.terminate();
    activeSearch=null;
  }
  if(wasClassEval&&!classEvalState&&message) openClassEval(false);
  optimizeButtons.forEach(b=>{ b.disabled=false; });
  $('searchProgress').hidden=true;
  $('searchNotice').textContent=message;
}
function previewOptimization(circleId){
  if(activeSearch) return;
  renderResult(null);
  runSearch(circleId,{heroes:searchHeroes($('jobMode').value),assign,lockedSlots,priority:lex()});
}
function runSearch(circleId,input,joint=null){
  if(boardPreview) setBoardPreview(false);
  $('searchNotice').textContent='';
  const ms=Number($('saMs').value);
  const start=performance.now();
  const update=()=>{
    const elapsed=performance.now()-start;
    $('searchBar').value=Math.min(99,elapsed/ms*100);
    $('searchTime').textContent=elapsed<ms?`预计剩余 ${((ms-elapsed)/1000).toFixed(1)} 秒`:'正在整理结果…';
  };
  const failure='后台计算失败，请刷新后重试';
  try{
    const worker=createSearchWorker();
    const job={worker,timer:setInterval(update,100),joint};
    activeSearch=job;
    optimizeButtons.forEach(b=>{ b.disabled=true; });
    $('stoneAnalysis').inert=true;
    $('classEval').inert=true;
    $('searchScope').textContent=job.joint?'正在计算联合替换':`正在优化${circleId===null?'四阵':CIRCLES[circleId].short+'阵'}`;
    update();
    $('searchProgress').hidden=false;
    worker.onerror=worker.onmessageerror=()=>{
      if(activeSearch===job) stopSearch(failure);
    };
    worker.onmessage=({data})=>{
      if(activeSearch!==job) return;
      data.elapsed=performance.now()-start;
      stopSearch();
      data.joint=joint;
      data.mode=$('jobMode').value;
      renderResult(data);
      $('result').scrollIntoView({block:'start'});
    };
    worker.postMessage({...input,slotUnit,CIRCLES,SLOT_IDS,SLOT_CIRCLE,circleId,ms});
  }catch(e){ stopSearch(failure); }
}
$('cancelSearch').onclick=()=>stopSearch('已取消计算');
$('btnOptimize').onclick=()=>previewOptimization(null);
$('btnOptimizeCircle').onclick=()=>previewOptimization(curCircle);
$('btnPreview').onclick=()=>setBoardPreview(!boardPreview);
$('btnBannerExit').onclick=()=>setBoardPreview(false);
$('btnBannerApply').onclick=()=>applySuggestion(!$('btnEnableApply').hidden);
$('btnApply').onclick=()=>applySuggestion(false);
$('btnEnableApply').onclick=()=>applySuggestion(true);
$('btnBack').onclick=()=>renderResult(null);
$('btnClear').onclick=()=>{ pushUndo(); for(const s of SLOT_IDS) if(!lockedSlots.has(s)) assign[s]=null; selSlot=null; renderAll(); renderHeroes(); };
$('lexMode').onchange=()=>{ renderResult(null); if(classEvalState){ classEvalState.stale=true; renderClassEval(); } renderAll(false); };
$('searchName').oninput=e=>{ searchQ=e.target.value.trim().toLowerCase(); renderHeroes(); };
$('poolSort').onchange=renderHeroes;
$('onlyDeployed').onchange=renderHeroes;
$('onlyExcluded').onchange=renderHeroes;
$('btnUndo').onclick=undo;
$('btnRedo').onclick=redo;
$('btnFilterClear').onclick=()=>{ filterTags.clear(); filterUnits.clear(); searchQ=''; $('searchName').value=''; $('onlyDeployed').checked=false; $('onlyExcluded').checked=false; renderFilterChips(); renderHeroes(); };

/* ================= JSON import / export ================= */
const validSaveData=d=>Array.isArray(d?.heroes)&&d.heroes.every(h=>
  typeof h?.name==='string'&&Array.isArray(h.unit)&&Array.isArray(h.tags))&&
  d.assign&&typeof d.assign==='object'&&!Array.isArray(d.assign)&&
  d.slotUnit&&typeof d.slotUnit==='object'&&!Array.isArray(d.slotUnit);
$('btnExport').onclick=()=>{
  const now=new Date();
  const stamp=`${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
  const data={fmtVer:2,heroes,heroSeq,assign,slotUnit,tagNames,lockedSlots:[...lockedSlots],plans,savedAt:Date.now()};
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=document.createElement('a');
  a.href=url; a.download=`tisreo_save_${stamp}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('saveStatus').textContent=`✔ 已导出存档 tisreo_save_${stamp}.json`;
};
$('btnImport').onclick=()=>{
  if(conflict||serverVersion==='damaged'){ $('saveStatus').textContent=serverVersion==='damaged'?'⚠ 主存档损坏，请先从「我的方案 → 自动存档备份」恢复':'⚠ 其他页面已更新共享存档，请先刷新后再导入'; return; }
  $('importFile').click();
};
$('importFile').onchange=async e=>{
  const file=e.target.files?.[0];
  e.target.value='';
  if(!file) return;
  if(conflict||serverVersion==='damaged'){
    $('saveStatus').textContent=serverVersion==='damaged'?'⚠ 主存档损坏，请先从「我的方案 → 自动存档备份」恢复':'⚠ 其他页面已更新共享存档，请先刷新后再导入';
    return;
  }
  try{
    const d=JSON.parse(await file.text());
    if(!validSaveData(d)) throw new Error('存档格式不正确');
    const placed=Object.values(d.assign).filter(v=>v!=null).length;
    const planCount=Array.isArray(d.plans)?d.plans.length:0;
    if(!confirm(`确认导入「${file.name}」？\n包含 ${d.heroes.length} 名英雄、${placed} 个已上阵阵位、${planCount} 套方案。\n当前数据将被替换（支持撤销）。`)) return;
    if(conflict||serverVersion==='damaged'){
      $('saveStatus').textContent=serverVersion==='damaged'?'⚠ 主存档损坏，已取消导入':'⚠ 其他页面已更新共享存档，已取消导入';
      return;
    }
    pushUndo();
    applySave(d);
    selSlot=null;
    renderFilterChips(); renderHeroes(); renderAll();
    $('saveStatus').textContent=`✔ 已导入存档（${heroes.length} 英雄），可撤销`;
  }catch(err){
    $('saveStatus').textContent='⚠ 导入失败：'+err.message;
  }
};

/* ================= persistence (localStorage) ================= */
const LS_KEY='tlc-save-v1';
let serverMode=false, saveTimer=null, writing=false, localOK=true;
let temporaryPool=false;
let pendingPayload=null, lastSavedAt=0, probeTimer=null, lastState=null;
let serverVersion=0, conflict=false;
const API='/api/data';
const sharedMode=location.protocol==='http:'||location.protocol==='https:';
const saveURL=()=>`${API}?base=${serverVersion}`;
function blockWrites(damaged){
  clearTimeout(saveTimer);
  if(damaged) serverVersion='damaged';
  conflict=!damaged;
  const warning=$('syncWarning');
  warning.hidden=false;
  warning.textContent=damaged
    ?'主存档损坏，已暂停写入。请打开「我的方案 → 自动存档备份」恢复历史版本。'
    :'其他页面已更新共享存档，已暂停写入。请刷新页面载入最新存档。';
}
function keepConflict(payload){
  try{ localStorage.setItem(LS_KEY+'-conflict',payload); }
  catch(e){ $('saveStatus').textContent='⚠ 未同步的改动无法备份，请勿关闭页面'; }
}
$('saveHistory').hidden=!sharedMode;
async function listBackups(){
  const list=$('backupList'), status=$('backupStatus');
  list.replaceChildren();
  $('restoreBackup').disabled=true;
  $('refreshBackups').disabled=true;
  status.textContent='正在读取备份…';
  try{
    const r=await fetch('/api/backups',{cache:'no-store'});
    if(!r.ok) throw new Error(r.status);
    const entries=await r.json();
    for(const d of entries){
      const time=new Date(d.savedAt).toLocaleString('zh-CN',{hour12:false});
      list.add(new Option(`${time} · ${d.heroes} 英雄 · ${d.placed} 上阵 · ${d.plans} 方案`,d.id));
    }
    $('restoreBackup').disabled=!entries.length;
    status.textContent=entries.length?`共 ${entries.length} 份`:'暂无备份，下次存档变更时自动生成。';
  }catch(e){ status.textContent='无法读取备份，请检查本地服务。'; }
  finally{ $('refreshBackups').disabled=false; }
}
$('saveHistory').ontoggle=()=>{ if($('saveHistory').open) listBackups(); };
$('refreshBackups').onclick=listBackups;
$('restoreBackup').onclick=async()=>{
  const option=$('backupList').selectedOptions[0], status=$('backupStatus');
  if(!option) return;
  if(conflict){ status.textContent='请刷新页面后再恢复。'; return; }
  if(!serverMode||writing||pendingPayload){
    status.textContent='请等待当前存档同步完成后再恢复。';
    return;
  }
  if(!confirm(`恢复「${option.text}」？\n当前存档会先备份。其他已打开的计算器页面请在恢复后刷新。`)) return;
  document.body.inert=true;
  try{
    const r=await fetch('/api/backups/'+option.value,{method:'POST',headers:{'If-Match':`"${serverVersion}"`}});
    if(r.status===409){ status.textContent='共享存档已变更，请刷新页面后重试。'; return; }
    if(!r.ok) throw new Error(r.status);
    const d=await r.json();
    const damaged=serverVersion==='damaged';
    if(damaged){ undoStack=[]; redoStack=[]; updateUndoButtons(); }
    else pushUndo();
    $('syncWarning').hidden=true;
    selSlot=null;
    restoreSave(d,true,null);
    renderHeroes(); renderAll(false);
    $('saveHistory').open=false;
    $('saveStatus').textContent=damaged?'已恢复历史存档，损坏的原文件已单独保留':'已恢复历史存档，可撤销';
  }catch(e){ status.textContent='恢复未确认，请刷新页面核对存档。'; }
  finally{ document.body.inert=false; }
};
function backup(payload){
  try{ localStorage.setItem(LS_KEY,payload); localOK=true; }
  catch(e){ localOK=false; $('saveStatus').textContent='⚠ 浏览器本地备份失败'; }
}
function queueSave(payload){
  if(conflict||serverVersion==='damaged') return;
  pendingPayload=payload;
  clearTimeout(saveTimer);
  if(serverMode) saveTimer=setTimeout(flushSave,250);
}
function save(){
  const state={fmtVer:2,heroes,heroSeq,assign,slotUnit,tagNames,lockedSlots:[...lockedSlots],plans};
  const serialized=JSON.stringify(state);
  if(serialized===lastState) return;
  if(temporaryPool&&lastState!==null) state.offlineEdited=true;
  lastState=serialized;
  // A temporary offline pool must never outrank an existing server save.
  lastSavedAt=temporaryPool?0:Math.max(Date.now(),lastSavedAt+1);
  const payload=JSON.stringify({...state,savedAt:lastSavedAt});
  if(conflict||serverVersion==='damaged'){ keepConflict(payload); return; }
  backup(sharedMode?JSON.stringify({...state,savedAt:lastSavedAt,baseVersion:serverVersion}):payload);
  queueSave(payload);
}
function restoreSave(d,fromServer,local){
  if(fromServer) serverVersion=d.savedAt||0;
  temporaryPool=sharedMode&&!serverMode&&d.savedAt===0;
  // Capture the original before applySave migrates classes and repairs invalid slots.
  lastState=JSON.stringify({fmtVer:d.fmtVer,heroes:d.heroes,heroSeq:d.heroSeq,assign:d.assign,
    slotUnit:d.slotUnit,tagNames:d.tagNames,lockedSlots:d.lockedSlots||[],plans:d.plans||[]});
  lastSavedAt=d.savedAt||0;
  pendingPayload=null;
  applySave(d);
  const payload=JSON.stringify(d);
  if(fromServer){
    if(local?.savedAt===0&&local.offlineEdited){
      try{ localStorage.setItem(LS_KEY+'-offline',JSON.stringify(local)); }catch(e){}
    }
    if(!local||JSON.stringify(local)!==payload) backup(payload);
  }else if(serverMode&&d.savedAt===0) lastState=null;
  else queueSave(payload);
  save();
}
async function flushSave(){
  if(!serverMode||!pendingPayload||writing||conflict||serverVersion==='damaged') return;
  const body=pendingPayload;
  writing=true;
  try{
    const r=await fetch(saveURL(),{method:'POST',headers:{'Content-Type':'application/json'},body});
    if(r.status===409||r.status===422){
      keepConflict(pendingPayload);
      pendingPayload=null;
      blockWrites(r.status===422);
      return;
    }
    if(!r.ok) throw new Error(r.status);
    serverVersion=JSON.parse(body).savedAt;
    if(pendingPayload===body){
      pendingPayload=null;
      if(localOK) backup(body);
    }else if(pendingPayload) backup(JSON.stringify({...JSON.parse(pendingPayload),baseVersion:serverVersion}));
    const el=$('saveStatus');
    if(localOK&&/^(⚠|✔ 已实时写入|🌐)/.test(el.textContent)) el.textContent='';
  }catch(e){
    $('saveStatus').textContent=localOK?'⚠ 服务端存档失败：改动已存浏览器，自动重试中…':'⚠ 本地和服务器存档均失败，正在重试，请勿关闭页面';
    clearTimeout(saveTimer);
    saveTimer=setTimeout(flushSave,3000);
    return;
  }finally{ writing=false; }
  // An edit may have arrived while the previous request was in flight.
  if(pendingPayload) flushSave();
}
function startProbe(){
  if(probeTimer) return;
  probeTimer=setInterval(async()=>{
    try{
      const r=await fetch(API,{cache:'no-store'});
      if(r.status===422){
        clearInterval(probeTimer); probeTimer=null; serverMode=true;
        pendingPayload=null; blockWrites(true); return;
      }
      if(!r.ok) return;
      const d=await r.json();
      clearInterval(probeTimer); probeTimer=null; serverMode=true;
      if(d&&(!lastSavedAt||(d.savedAt||0)>lastSavedAt)){ restoreSave(d,true,pendingPayload?JSON.parse(pendingPayload):null); undoStack=[]; redoStack=[]; updateUndoButtons(); selSlot=null; renderHeroes(); renderAll(false);
        const el=$('saveStatus'); if(el) el.textContent='🌐 服务器已恢复：载入服务器较新数据'; }
      else if(!d){ serverVersion=0; temporaryPool=false; lastState=null; save(); }
      else if((d.savedAt||0)<lastSavedAt) flushSave();
      else { serverVersion=d.savedAt||0; pendingPayload=null; $('saveStatus').textContent=''; }
    }catch(e){}
  },4000);
}
window.addEventListener('pagehide',()=>{
  if(serverMode&&pendingPayload&&!conflict&&serverVersion!=='damaged'){ try{ navigator.sendBeacon(saveURL(),new Blob([pendingPayload],{type:'text/plain'})); }catch(e){} }
});
function applySave(d){
  if(!d||!Array.isArray(d.heroes)) return false;
  renderResult(null);
  classEvalState=null;
  if(typeof $==='function'&&$('classEval')&&!$('classEval').hidden) openClassEval(false);
  plans=Array.isArray(d.plans)?d.plans.filter(p=>typeof p?.name==='string'&&p.names&&typeof p.names==='object'&&p.units&&typeof p.units==='object'):[];
  const usedIds=new Set();
  let maxId=0;
  for(const h of d.heroes){
    if(Number.isSafeInteger(h?.id)&&h.id>0&&!usedIds.has(h.id)){
      usedIds.add(h.id);
      if(h.id>maxId) maxId=h.id;
    }
  }
  const seenIds=new Set();
  const cleanHeroes=[];
  for(const h of d.heroes){
    if(!h||typeof h.name!=='string') continue;
    let id=h.id;
    if(!Number.isSafeInteger(id)||id<=0||seenIds.has(id)) id=++maxId;
    seenIds.add(id);
    h.id=id;
    // length-based safe migration of unit arrays (old 9 entries: idx7=assassin, idx8=flier -> new 8: idx7=flier)
    const rawUnit=Array.isArray(h.unit)?[...h.unit]:[];
    if(rawUnit.length===9) rawUnit.splice(7,1);
    h.unit=Array.from({length:UNITS.length},(_,i)=>Boolean(rawUnit[i]));
    const rawTags=Array.isArray(h.tags)?h.tags:[];
    h.tags=Array.from({length:12},(_,i)=>Boolean(rawTags[i]));
    // Older versions allowed clearing the selected star.
    h.stars=Math.max(1,Math.min(6,Number.isFinite(h.stars)?Math.trunc(h.stars)||1:1));
    if(Array.isArray(h.jobs)){
      const validJobs=[...new Set(h.jobs.filter(i=>Number.isInteger(i)&&i>=0&&i<UNITS.length))];
      if(validJobs.length) h.jobs=validJobs;
      else delete h.jobs;
    } else delete h.jobs;
    if(Array.isArray(h.dropped)) h.dropped=h.dropped.filter(t=>typeof t==='string');
    else delete h.dropped;
    cleanHeroes.push(h);
  }
  heroes=cleanHeroes;
  heroSeq=Math.max(Number.isSafeInteger(d.heroSeq)&&d.heroSeq>0?d.heroSeq:1,maxId+1);
  fillMissingJobs();
  // Always start from game defaults so partial fmtVer:2 imports never bleed stale slot classes.
  SLOT_IDS.forEach(s=>{ slotUnit[s]=CIRCLES[SLOT_CIRCLE[s]].unitDef[s]; });
  if(d.fmtVer===2&&d.slotUnit&&typeof d.slotUnit==='object'){
    SLOT_IDS.forEach(s=>{
      const u=d.slotUnit[s];
      if(Number.isInteger(u)&&u>=0&&u<UNITS.length) slotUnit[s]=u;
    });
  }
  const byId=new Map(heroes.map(h=>[h.id,h]));
  const placedIds=new Set();
  SLOT_IDS.forEach(s=>{
    const id=d.assign&&d.assign[s]!=null?d.assign[s]:null;
    const h=id!=null?byId.get(id):null;
    // Enforce global exclusivity and self-heal invalid/excluded placements.
    if(h&&!placedIds.has(h.id)&&!h.excluded&&h.unit[slotUnit[s]]){
      assign[s]=h.id;
      placedIds.add(h.id);
    } else {
      assign[s]=null;
    }
  });
  lockedSlots=new Set(Array.isArray(d.lockedSlots)?SLOT_IDS.filter(s=>assign[s]!=null&&d.lockedSlots.includes(s)):[]);
  if(Array.isArray(d.tagNames)&&d.tagNames.length===12&&d.tagNames.every(t=>typeof t==='string')){
    // legacy short-name saves -> migrate to full archive names (index order unchanged)
    tagNames=(d.tagNames.join(',')==='主角,光辉,起源,帝国,黑暗,公主,战略,流星,传说,时空,超凡,转生')?[...TAG_NAMES]:[...d.tagNames];
  } else {
    tagNames=[...TAG_NAMES];
  }
  return true;
}

async function boot(){
  let local=null; try{ local=JSON.parse(localStorage.getItem(LS_KEY)); }catch(e){}
  let server=null;
  if(sharedMode){
    try{
      const r=await fetch(API,{cache:'no-store'});
      if(r.ok){ server=await r.json(); serverMode=true; }
      else if(r.status===422){ serverMode=true; blockWrites(true); }
    }catch(e){}
  }else{
    $('archUpdate').disabled=true;
    $('saveStatus').textContent='本地文件模式：仅保存在此浏览器，不同步到共享存档';
  }
  const sT=(server&&server.savedAt)||0, lT=(local&&local.savedAt)||0;
  if(serverVersion!=='damaged') serverVersion=serverMode?sT:local?.baseVersion??lT;
  // A stale tab can have a newer wall-clock timestamp but an older parent save.
  if(server&&lT>sT&&local.baseVersion!==sT){
    keepConflict(JSON.stringify(local));
    local=null;
  }
  if(local) delete local.baseVersion;
  const pick=server&&(!local||sT>=lT)?server:local;
  // Load SP labels even when all saved heroes already have their job lists.
  try{ await archLoad(); }catch(e){}
  if(server||local){
    if(sharedMode&&!serverMode) $('saveStatus').textContent=pick.savedAt===0?'⚠ 暂用本地英雄池，重连后优先载入已有共享存档':'⚠ 服务器未连接：先用本地备份，恢复后同步';
    restoreSave(pick,pick===server,local);
  } else {
    temporaryPool=sharedMode&&!serverMode;
    if(temporaryPool) $('saveStatus').textContent='⚠ 暂用本地英雄池，重连后优先载入已有共享存档';
    save();
  }
  if(sharedMode&&!serverMode) startProbe();
  try{ const ar=await fetch('assets/avatars/index.json',{cache:'no-store'}); if(ar.ok) AVA_INDEX=await ar.json(); }catch(e){}
  try{ const ir=await fetch('assets/icons/index.json',{cache:'no-store'}); if(ir.ok) ICON_INDEX=await ir.json(); }catch(e){}
  renderFilterChips(); renderHeroes(); applyTheme(); renderAll(false);
}
boot();

