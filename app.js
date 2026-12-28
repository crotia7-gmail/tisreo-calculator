// Application logic: state, scoring, optimizer, rendering, dialogs, persistence, archive, themes.
/* global UNITS, TAG_NAMES, TAG_ICONS, CIRCLES, SLOT_IDS, SLOT_CIRCLE, UNIT_ALIAS, SP_ONLY, campIdx, unitIdx */
/* ================= state ================= */
let tagNames = [...TAG_NAMES];
let heroes = [];   // {id,name,stars,tags:[bool×12],unit:[bool×9]}
let heroSeq=1, selSlot=null, curCircle=0;
let filterTags=new Set(), filterUnits=new Set(); // multi-select filters: OR within group, AND across groups
let undoStack=[], searchQ='';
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
const avaSrc=name=>AVA_INDEX[name]?('assets/avatars/'+AVA_INDEX[name]):'';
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
const escAttr=s=>s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
const wLine=()=>0.5; // weights fixed (customization removed 2026-12)
const wStar=()=>0.1;
const lex=()=>$('lexMode').checked;
const icon=(i,s)=>ICON_INDEX.camp&&ICON_INDEX.camp[i]?`<img class="icn" src="assets/icons/${ICON_INDEX.camp[i]}" width="${s}" height="${s}" title="${tagNames[i]}" alt="${tagNames[i]}">`:`<svg class="icn" viewBox="0 0 24 24" width="${s}" height="${s}" title="${tagNames[i]}">${TAG_ICONS[i]}</svg>`;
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

/* ================= optimizer (multi-start hill climb, cross-circle exclusivity) ================= */
function eligibleFor(slot){ return heroes.filter(h=>!h.excluded&&h.unit[slotUnit[slot]]); }
// Each worker owns a fresh snapshot. Dense indices stay local even for sparse save IDs.
function indexSearch(count,filter){
  const candidates=new Map();
  for(const s of SLOT_IDS){
    const unit=slotUnit[s];
    if(!candidates.has(unit)) candidates.set(unit,filter(s));
  }
  const n=heroes.length;
  const lines=new Uint8Array(n*n);
  for(let i=0;i<n;i++){
    heroes[i].searchIndex=i;
    for(let j=0;j<=i;j++){
      lines[i*n+j]=lines[j*n+i]=count(heroes[i],heroes[j]);
    }
  }
  return {
    eligibleFor:s=>candidates.get(slotUnit[s]),
    sharedCount:(a,b)=>lines[a.searchIndex*n+b.searchIndex],
  };
}
function randomFill(slots,locked){
  const a={...locked}, used=new Set(Object.values(locked));
  for(const s of [...slots].sort(()=>Math.random()-0.5)){
    const c=eligibleFor(s).filter(h=>!used.has(h.id));
    if(c.length){ const h=c[Math.floor(Math.random()*c.length)]; a[s]=h.id; used.add(h.id); } else a[s]=null;
  }
  return a;
}
function hillClimb(a0,slots,score){
  let a={...a0}, cur=score(a), improved=true;
  while(improved){
    improved=false; let bestDelta=0, best=null;
    const filled=slots.filter(s=>a[s]!=null);
    for(let i=0;i<filled.length;i++) for(let j=i+1;j<filled.length;j++){
      const s1=filled[i], s2=filled[j];
      const h1=heroById(a[s1]), h2=heroById(a[s2]);
      if(!h1.unit[slotUnit[s2]]||!h2.unit[slotUnit[s1]]) continue;
      const t={...a}; t[s1]=h2.id; t[s2]=h1.id;
      const d=score(t)-cur;
      if(d>bestDelta+1e-9){bestDelta=d;best=t;}
    }
    const used=new Set(Object.values(a).filter(x=>x));
    for(const s of slots){
      for(const h of eligibleFor(s).filter(h=>!used.has(h.id))){
        const t={...a}; t[s]=h.id;
        const d=score(t)-cur;
        if(d>bestDelta+1e-9){bestDelta=d;best=t;}
      }
      if(a[s]!=null){ const t={...a}; t[s]=null; const d=score(t)-cur; if(d>bestDelta+1e-9){bestDelta=d;best=t;} }
    }
    if(best){ a=best; cur+=bestDelta; improved=true; }
  }
  return {a,cur};
}
function optimize(circleId,ms){
  const scope=circleId===null?SLOT_IDS:CIRCLES[circleId].slots;
  const slots=scope.filter(s=>!lockedSlots.has(s));
  let evaluations=0;
  if(!slots.length) return {assign:{...assign},slots:scope,circleId,evaluations};
  const score=a=>{
    evaluations++;
    const gain=circleId===null?scoreAll(a).goal:circleDetail(a,circleId).bonus;
    // Even 28 changed slots cost less than one 0.1-point gain. Keep this
    // tie-break local to search so displayed bonuses and annealing scale stay intact.
    let changes=0;
    for(const s of slots) if(a[s]!==assign[s]) changes++;
    return gain-changes*0.0001;
  };
  const locked={...assign};
  for(const s of slots) locked[s]=null;
  const start={...locked}, used=new Set(Object.values(locked));
  for(const s of slots){
    const h=heroById(assign[s]);
    if(h&&!h.excluded&&h.unit[slotUnit[s]]&&!used.has(h.id)){ start[s]=h.id; used.add(h.id); }
  }
  // time-budget scheduling: multi-start hill climb baseline -> simulated annealing refinement, best-so-far kept throughout
  const t0=Date.now();
  let best={a:start,cur:score(start)};
  const take=r=>{ if(r.cur>best.cur+1e-9)best=r; };
  take(hillClimb(start,slots,score));
  take(hillClimb(greedyFill(slots,locked,score),slots,score));
  while(Date.now()-t0<ms*0.3){ take(hillClimb(randomFill(slots,locked),slots,score)); }
  while(Date.now()-t0<ms){
    take(anneal(best.a, Math.min(900, ms-(Date.now()-t0)),slots,score));
  }
  take(hillClimb(best.a,slots,score));
  return {assign:best.a,slots:scope,circleId,evaluations};
}
function greedyFill(slots,locked,score){
  const a={...locked}, used=new Set(Object.values(locked));
  for(const s of [...slots].sort(()=>Math.random()-0.5)){
    let bh=null,bg=-1;
    for(const h of eligibleFor(s).filter(h=>!used.has(h.id))){
      const t={...a}; t[s]=h.id; const g=score(t);
      if(g>bg+1e-9){bg=g;bh=h;}
    }
    if(bh){a[s]=bh.id;used.add(bh.id);}
  }
  return a;
}
function propose(a,slots){
  const r=Math.random();
  const filled=slots.filter(s=>a[s]!=null);
  const used=new Set(Object.values(a).filter(x=>x));
  if(r<0.4){ // swap an unplaced hero into a slot (half the time greedily pick max shared camps with neighbors)
    const s=slots[Math.floor(Math.random()*slots.length)];
    const c=eligibleFor(s).filter(h=>!used.has(h.id));
    if(!c.length) return null;
    let pick;
    if(Math.random()<0.5){
      const hs=[];
      for(const [left,right] of circleLinks[SLOT_CIRCLE[s]]){
        if(left!==s&&right!==s) continue;
        const other=heroById(a[left===s?right:left]);
        if(other) hs.push(other);
      }
      let bs=-1; pick=c[0];
      for(const h of c){ let sc=0; for(const o of hs) sc+=sharedCount(h,o); if(sc>bs){bs=sc;pick=h;} }
    } else pick=c[Math.floor(Math.random()*c.length)];
    const t={...a}; t[s]=pick.id; return t;
  }
  if(r<0.75 && filled.length>1){ // swap between slots
    const s1=filled[Math.floor(Math.random()*filled.length)], s2=filled[Math.floor(Math.random()*filled.length)];
    if(s1===s2) return null;
    const h1=heroById(a[s1]), h2=heroById(a[s2]);
    if(!h1.unit[slotUnit[s2]]||!h2.unit[slotUnit[s1]]) return null;
    const t={...a}; t[s1]=h2.id; t[s2]=h1.id; return t;
  }
  if(filled.length){ // move to an empty slot
    const empt=slots.filter(s=>a[s]==null);
    if(!empt.length) return null;
    const s1=filled[Math.floor(Math.random()*filled.length)]; const h=heroById(a[s1]);
    const cands=empt.filter(s=>h.unit[slotUnit[s]]);
    if(!cands.length) return null;
    const t={...a}; t[s1]=null; t[cands[Math.floor(Math.random()*cands.length)]]=h.id; return t;
  }
  return null;
}
function anneal(seed,ms,slots,score){
  let a={...seed}, cur=score(a), bestA={...a}, best=cur;
  const end=Date.now()+ms; let T=0.6;
  while(Date.now()<end){
    for(let k=0;k<300;k++){
      const t=propose(a,slots); if(!t) continue;
      const g=score(t), d=g-cur;
      if(d>=0 || Math.random()<Math.exp(d/T)){
        a=t; cur=g;
        if(cur>best+1e-9){best=cur;bestA={...a};}
      }
    }
    T*=0.96; if(T<0.004) T=0.6; // periodic reheating
  }
  return {a:bestA, cur:best};
}

/* ================= rendering ================= */
function renderTabs(){
  const box=$('tabs'); box.innerHTML='';
  const sc=scoreAll(assign);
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
    b.innerHTML=icon(i,14)+'<span>'+n+'</span>';
    b.onclick=()=>{ filterTags.has(i)?filterTags.delete(i):filterTags.add(i); renderFilterChips(); renderHeroes(); };
    tb.appendChild(b);
  });
  const ub=$('filterUnit'); ub.innerHTML='';
  UNITS.forEach((u,i)=>{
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
  let list=[...heroes];
  $('excludedCount').textContent=heroes.filter(h=>h.excluded).length;
  if($('onlyExcluded').checked) list=list.filter(h=>h.excluded);
  list.sort((a,b)=>(a.seq!=null?a.seq:1e9)-(b.seq!=null?b.seq:1e9)||a.id-b.id); // fixed ascending release order (seq)
  if(filterTags.size) list=list.filter(h=>[...filterTags].some(i=>h.tags[i]));
  if(filterUnits.size) list=list.filter(h=>[...filterUnits].some(i=>h.unit[i]));
  if(searchQ) list=list.filter(h=>h.name.toLowerCase().includes(searchQ));
  $('poolCount').textContent=`显示 ${list.length}/${heroes.length}`;
  const bp=$('btnPool'); if(bp) bp.innerHTML=SVG.users+' 英雄池 '+heroes.length;
  for(const h of list){
    const row=document.createElement('div'); row.className='heroRow'; row.dataset.tip=heroTipHTML(h);
    if(h.excluded) row.classList.add('excluded');
    const rav=avaImg(h.name,32,'rowAva'); if(rav) row.appendChild(rav);
    const dep=document.createElement('span'); dep.className='deployIcn';
    const placed=Object.values(assign).includes(h.id);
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
  const cs=getComputedStyle(document.documentElement);
  const COL=[0,1,2,3].map(i=>cs.getPropertyValue('--c'+i).trim());
  const WID=[1.5,3,4.5,6]; // screen-pixel line widths (non-scaling-stroke, no thickening on canvas stretch)
  for(const e of c.edges){
    const [a,b]=e.split('|'); if(!c.pos[a]||!c.pos[b]) continue;
    const h1=heroById(assign[a]), h2=heroById(assign[b]);
    const nRaw=(h1&&h2)?sharedCount(h1,h2):0, n=Math.min(nRaw,3);
    const col=COL[n];
    const mk=(w,op,dash)=>{
      const ln=document.createElementNS(NS,'line');
      ln.setAttribute('x1',c.pos[a].x); ln.setAttribute('y1',c.pos[a].y);
      ln.setAttribute('x2',c.pos[b].x); ln.setAttribute('y2',c.pos[b].y);
      ln.setAttribute('stroke',col); ln.setAttribute('stroke-width',w);
      ln.setAttribute('stroke-linecap','round'); ln.setAttribute('opacity',op);
      ln.setAttribute('vector-effect','non-scaling-stroke');
      if(dash) ln.setAttribute('stroke-dasharray',dash);
      svg.appendChild(ln);
    };
    if(n===0) mk(WID[0],0.5,'5 5');           // 0 lines: pale gold thin dashed
    else mk(WID[n],0.95);
    const mx=(c.pos[a].x+c.pos[b].x)/2, my=(c.pos[a].y+c.pos[b].y)/2;
    if(nRaw>0){
      const bd=document.createElement('div'); bd.className='badge'; bd.textContent=nRaw;
      bd.style.left=mx+'%'; bd.style.top=my+'%'; bd.style.color=col; bd.style.borderColor=col;
      const shared=[]; for(let i=0;i<12;i++) if(h1.tags[i]&&h2.tags[i]) shared.push(tagNames[i]);
      bd.title='共享阵营：'+shared.join('、')+'（'+nRaw+' 条契约）';
      board.appendChild(bd);
    }
  }
  for(const s of c.slots){
    const d=document.createElement('div');
    d.className='node'+(assign[s]?' filled':' empty')+(selSlot===s?' sel':'');
    d.dataset.slot=s;
    d.style.left=c.pos[s].x+'%'; d.style.top=c.pos[s].y+'%';
    const h=heroById(assign[s]);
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
      d.dataset.tip=`<div class="hint">${s} · 要求${UNITS[slotUnit[s]].n}</div>`+heroTipHTML(h);
    } else {
      circle.innerHTML=`<div class="slotId">${s}</div><div class="st emptyHint">空</div>`;
      d.append(circle);
      d.dataset.tip=`${s}（要求兵种：${UNITS[slotUnit[s]].n}）`;
    }
    d.addEventListener('click',ev=>{
      ev.stopPropagation();
      selSlot=s; renderAll(false);
    });
    board.appendChild(d);
  }
}
function renderScore(){
  const sc=scoreAll(assign);
  const names=['综合之契','制木之契','采石之契','铸铁之契'];
  let html='';
  CIRCLES.forEach((c,i)=>{
    html+=`<div><span class="hint">${c.short}阵（${names[i]}）</span><br><span class="big">+${sc.per[i].bonus.toFixed(1)}%</span> <span class="hint">${sc.per[i].lines}条·${sc.per[i].stars}★</span></div>`;
  });
  html+=`<div><span class="hint">${lex()?'目标：优先综合之契，其余之和次之':'目标：3×综合+木+石+铁 总产量'}</span><br><span class="big">三坊加成合计 +${sc.total3.toFixed(1)}%</span> <span class="hint">（综合阵收益同时计入木/石/铁）</span></div>`;
  $('scoreBar').innerHTML=html;
}
function renderPicker(){
  const box=$('picker'); box.innerHTML='';
  const pc=$('pickerCard'); if(pc) pc.style.borderColor=selSlot?'var(--cyan)':'';
  if(!selSlot){ box.innerHTML='<div class="hint">点击法阵中的格子选中，然后点候选英雄放置/更换。</div>'; return; }
  const used=new Set(Object.values(assign).filter(x=>x));
  const head=document.createElement('div'); head.className='row';
  const cname=CIRCLES[SLOT_CIRCLE[selSlot]].name;
  head.innerHTML=`<span class="hint">当前选中：<b>${selSlot}</b>（${cname}）要求兵种：</span>`;
  const sel=document.createElement('select');
  UNITS.forEach((u,i)=>{const o=document.createElement('option');o.value=i;o.textContent=u.n;sel.appendChild(o);});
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
  const cid=SLOT_CIRCLE[selSlot], baseBonus=circleDetail(assign,cid).bonus;
  const cands=eligibleFor(selSlot).map(h=>{
    const dis=used.has(h.id)&&assign[selSlot]!==h.id;
    const here=assign[selSlot]===h.id;
    const delta=dis||here?0:circleDetail({...assign,[selSlot]:h.id},cid).bonus-baseBonus;
    return {h,dis,here,delta};
  }).sort((a,b)=>(a.dis?1:0)-(b.dis?1:0)||b.delta-a.delta);
  if(!cands.length){ box.appendChild(Object.assign(document.createElement('div'),{className:'hint',textContent:`英雄池里还没有已勾选「${UNITS[slotUnit[selSlot]].n}」兵种的英雄（或都已被占用）。`})); return; }
  for(const {h,dis,here,delta} of cands){
    const c=document.createElement('span');
    c.className='chip'+(dis?' dis':'');
    c.dataset.tip=heroTipHTML(h)+(dis?`<div>已占用：${escAttr(placedIn(h.id))}</div>`:'');
    const change=(!dis&&!here)?` <b style="color:${delta>=0?'var(--good)':'var(--red)'}" title="换上该英雄后的本阵加成变化">Δ${delta>=0?'+':''}${delta.toFixed(1)}%</b>`:'';
    c.innerHTML=`<b>${escAttr(h.name)}</b> ${'★'.repeat(h.stars)} <span style="display:inline-flex;gap:2px;align-items:center">${h.tags.map((t,i)=>t?icon(i,13):'').join('')}</span>${change} ${here?'<b style="color:var(--good)">·已放置</b>':''}${dis?'<i>（已占用·'+placedIn(h.id)+'）</i>':''}`;
    const cav=avaImg(h.name,18,'chipAva'); if(cav) c.prepend(cav);
    if(!dis) c.onclick=()=>{pushUndo(); assign[selSlot]=h.id; renderAll(); renderHeroes(); pulseSlot(selSlot);};
    box.appendChild(c);
  }
}
function placedIn(id){ for(const s of SLOT_IDS) if(assign[s]===id) return s+'阵'+CIRCLES[SLOT_CIRCLE[s]].short; return ''; }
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
        <td>${stoneChange(delta)}</td><td>${stoneChange(total)}</td></tr>`;
    }).join('');
    updateSelection();
  };
  $('stoneRows').onchange=({target})=>{
    if(target.checked) selected.add(target.value);
    else selected.delete(target.value);
    updateSelection();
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
function renderResult(res){
  $('stoneAnalysis').hidden=true;
  $('stoneRows').replaceChildren();
  if(!res&&activeSearch) stopSearch('数据已更改，计算已取消');
  const box=$('result'), body=$('resultBody');
  body._res=res;
  $('planSource').options[1].disabled=!res;
  if(!res) $('planSource').value='current';
  if(!res){ box.style.display='none'; return; }
  box.style.display='block';
  const circle=res.circleId===null?null:CIRCLES[res.circleId];
  const modeLabel=$('jobMode').querySelector(`option[value="${res.mode||$('jobMode').value}"]`).text;
  $('resultTitle').textContent=res.joint?'联合替换建议':(circle?`${circle.short}阵摆放建议`:'四阵摆放建议')+' · '+modeLabel;
  const scNew=scoreAll(res.assign), scOld=scoreAll(assign);
  const changes=res.slots.filter(s=>assign[s]!==res.assign[s]);
  const missing=res.slots.filter(s=>{
    const h=heroById(res.assign[s]);
    return h&&!h.unit[slotUnit[s]];
  });
  $('btnApply').disabled=!changes.length||missing.length>0;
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
  if(missing.length) showStoneAnalysis(res,missing);
  $('btnPlanPreview').onclick=()=>{ openPlans(true,'suggestion'); $('planName').focus(); };
  const filter=$('onlyChanges');
  if(filter) filter.onchange=()=>$('placementChanges').classList.toggle('onlyChanges',filter.checked);
}
function renderAll(persist=true){
  for(const s of lockedSlots) if(assign[s]==null) lockedSlots.delete(s);
  $('btnClear').textContent=lockedSlots.size?'清空未锁定阵位':'清空全部';
  renderTabs(); renderBoard(); renderPicker(); renderScore(); renderPlans();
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

/* ================= undo ================= */
function pushUndo(keepPreview=false){
  if(!keepPreview) renderResult(null);
  undoStack.push(JSON.stringify({heroes,assign,slotUnit,heroSeq,lockedSlots:[...lockedSlots],plans}));
  if(undoStack.length>50) undoStack.shift();
}
function undo(){
  const s=undoStack.pop();
  const el=$('saveStatus');
  if(!s){ if(el) el.textContent='↩ 没有可撤销的操作'; return; }
  renderResult(null);
  const d=JSON.parse(s); heroes=d.heroes; assign=d.assign; slotUnit=d.slotUnit; heroSeq=d.heroSeq; selSlot=null;
  lockedSlots=new Set(d.lockedSlots);
  plans=d.plans;
  fillMissingJobs();
  renderHeroes(); renderAll();
  if(el) el.textContent='↩ 已撤销 '+new Date().toLocaleTimeString();
}
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'){
    const t=e.target; if(t&&/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
    e.preventDefault(); undo();
  }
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
for(const [id,options] of [['manualCamps',TAG_NAMES],['manualUnits',UNITS.map(u=>u.n)]]){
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
  UNITS.forEach((u,i)=>{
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
    fillMissingJobs(); renderResult(null); renderHeroes(); renderAll(); renderArch();
    $('archMsg').textContent='已更新：共 '+j.total+(j.added.length?'，新增 '+j.added.length+'：'+j.added.join('、'):'')+(j.removed.length?'，移除 '+j.removed.length+'：'+j.removed.join('、'):'');
  }catch(e){ $('archMsg').textContent='更新失败：'+e.message+'（需本地服务器模式与有效凭证）'; }
  b.disabled=false; b.innerHTML=SVG.refresh+' 更新';
};
$('poolLegend').innerHTML=SVG.sword+' 已上阵';
$('btnPool').onclick=()=>{ showMask('poolMask',$('btnPool')); renderHeroes(); };
$('poolClose').onclick=()=>hideMask('poolMask');
$('poolMask').onclick=e=>{ if(e.target===$('poolMask')) hideMask('poolMask'); };
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ if($('archMask').style.display==='flex') hideMask('archMask'); else if($('poolMask').style.display==='flex') hideMask('poolMask'); } });
// Build the worker from the same scoring functions used by the board.
// A Blob also works when the four frontend files are opened via file://.
function createSearchWorker(){
  const functions=[buildLinks,indexSearch,circleDetail,scoreAll,randomFill,hillClimb,
    optimize,greedyFill,propose,anneal];
  const source=`'use strict';
    self.onmessage=({data})=>{
      const {heroes,assign,slotUnit,lockedSlots,CIRCLES,SLOT_IDS,SLOT_CIRCLE}=data;
      const heroMap=new Map(heroes.map(h=>[h.id,h]));
      const heroById=${heroById}, wLine=${wLine}, wStar=${wStar}, lex=()=>data.priority;
      ${functions.join('\n')}
      const circleLinks=buildLinks();
      const {sharedCount,eligibleFor}=indexSearch(${sharedCount},${eligibleFor});
      self.postMessage(optimize(data.circleId,data.ms));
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
const optimizeButtons=[$('btnOptimize'),$('btnOptimizeCircle'),$('saMs'),...jobModes];
let activeSearch=null;
function stopSearch(message=''){
  if(activeSearch){
    $('stoneAnalysis').inert=false;
    clearInterval(activeSearch.timer);
    activeSearch.worker.terminate();
    activeSearch=null;
  }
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
$('btnApply').onclick=()=>{
  const res=$('resultBody')._res;
  if(!res||$('btnApply').disabled) return;
  pushUndo();
  const changed=res.slots.filter(s=>assign[s]!==res.assign[s]);
  for(const s of res.slots) assign[s]=res.assign[s];
  if(res.circleId!==null) curCircle=res.circleId;
  selSlot=null;
  renderAll(); renderHeroes();
  changed.forEach(pulseSlot);
};
$('btnBack').onclick=()=>renderResult(null);
$('btnClear').onclick=()=>{ pushUndo(); for(const s of SLOT_IDS) if(!lockedSlots.has(s)) assign[s]=null; selSlot=null; renderAll(); renderHeroes(); };
$('lexMode').onchange=()=>{ renderResult(null); renderAll(false); };
$('searchName').oninput=e=>{ searchQ=e.target.value.trim().toLowerCase(); renderHeroes(); };
$('onlyExcluded').onchange=renderHeroes;
$('btnUndo').onclick=undo;
$('btnFilterClear').onclick=()=>{ filterTags.clear(); filterUnits.clear(); $('onlyExcluded').checked=false; renderFilterChips(); renderHeroes(); };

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
    if(damaged) undoStack=[];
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
      if(d&&(!lastSavedAt||(d.savedAt||0)>lastSavedAt)){ restoreSave(d,true,pendingPayload?JSON.parse(pendingPayload):null); undoStack=[]; selSlot=null; renderHeroes(); renderAll(false);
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
  plans=Array.isArray(d.plans)?d.plans.filter(p=>typeof p?.name==='string'&&p.names&&p.units):[];
  // length-based safe migration of unit arrays (old 9 entries: idx7=assassin, idx8=flier -> new 8: idx7=flier)
  d.heroes.forEach(h=>{
    if(Array.isArray(h.unit)&&h.unit.length===9) h.unit.splice(7,1);
    // Older versions allowed clearing the selected star.
    h.stars=Math.max(1,Math.min(6,Math.trunc(h.stars)||1));
  });
  heroes=d.heroes; heroSeq=d.heroSeq||heroes.reduce((m,h)=>Math.max(m,h.id),0)+1;
  fillMissingJobs();
  SLOT_IDS.forEach(s=>{ assign[s]=(d.assign&&d.assign[s]!=null&&heroes.some(h=>h.id===d.assign[s]))?d.assign[s]:null; });
  if(d.fmtVer===2){
    if(d.slotUnit) SLOT_IDS.forEach(s=>{ if(d.slotUnit[s]!=null&&d.slotUnit[s]<UNITS.length) slotUnit[s]=d.slotUnit[s]; });
  } else {
    // saves written by old pages: unit indices untrusted (cascade mis-mapping pollution); rebuild slot requirements from game defaults
    SLOT_IDS.forEach(s=>{ slotUnit[s]=CIRCLES[SLOT_CIRCLE[s]].unitDef[s]; });
  }
  // self-heal: drop placements violating current slot unit requirements
  SLOT_IDS.forEach(s=>{ const h=heroes.find(x=>x.id===assign[s]); if(h&&(h.excluded||!h.unit[slotUnit[s]])) assign[s]=null; });
  lockedSlots=new Set(Array.isArray(d.lockedSlots)?SLOT_IDS.filter(s=>assign[s]!=null&&d.lockedSlots.includes(s)):[]);
  if(Array.isArray(d.tagNames)&&d.tagNames.length===12){
    // legacy short-name saves -> migrate to full archive names (index order unchanged)
    tagNames=(d.tagNames.join(',')==='主角,光辉,起源,帝国,黑暗,公主,战略,流星,传说,时空,超凡,转生')?[...TAG_NAMES]:d.tagNames;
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

