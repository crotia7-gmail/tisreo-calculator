// Game model constants. Loaded before app.js; classic script, no build.
/* exported UNITS, UNIT_ORDER, TAG_NAMES, TAG_ICONS, CIRCLES, SLOT_IDS, SLOT_CIRCLE, CAMP_ALIAS, UNIT_ALIAS, campIdx, unitIdx */
/* ================= domain model (structural changes only here) ================= */
const UNITS=[
  {n:'法师',c:'<circle cx="12" cy="12" r="10" fill="#8b8f98"/><path d="M12 20V9.5" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="6" r="3" fill="#fff"/>'},
  {n:'僧侣',c:'<circle cx="12" cy="12" r="10" fill="#dfe3e8"/><path d="M10.5 5h3v5.5H19v3h-5.5V19h-3v-5.5H5v-3h5.5z" fill="#55606e"/>'},
  {n:'魔物',c:'<circle cx="12" cy="12" r="10" fill="#23262b"/><path d="M6.5 7.5l2.8 2h5.4l2.8-2-.8 6.2a5.6 5.6 0 0 1-9.4 0z" fill="#e8e2d4"/><circle cx="9.6" cy="12.6" r="1.2" fill="#23262b"/><circle cx="14.4" cy="12.6" r="1.2" fill="#23262b"/>'},
  {n:'骑兵',c:'<circle cx="12" cy="12" r="10" fill="#3568b0"/><text x="12" y="17.5" font-size="15" text-anchor="middle" fill="#fff">♞</text>'},
  {n:'枪兵',c:'<circle cx="12" cy="12" r="10" fill="#2f8f3f"/><path d="M7 17L14.5 9.5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M13.5 5.5l4 2-2.8 3.2z" fill="#fff"/>'},
  {n:'步兵',c:'<circle cx="12" cy="12" r="10" fill="#a02c2c"/><path d="M12 5v8.5" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M8.5 13.5h7" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="17.5" r="1.4" fill="#fff"/>'},
  {n:'弓兵',c:'<circle cx="12" cy="12" r="10" fill="#b030a0"/><path d="M8.5 5.5c5.5 3 5.5 10 0 13" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M8.5 12h6.5" stroke="#fff" stroke-width="1.5"/><path d="M13 9.5l3.5 2.5-3.5 2.5z" fill="#fff"/>'},
  {n:'飞兵',c:'<circle cx="12" cy="12" r="10" fill="#c8b420"/><path d="M5 16c4.2-.4 7.4-3.6 9-9 1 3 2.9 4.7 6 5.4-2.2 3-5.3 4.6-9 5-2.4.3-4.6 0-6-1.4z" fill="#fff" opacity=".92"/>'},
];
const U_MAGE=0,U_PRIEST=1,U_MONSTER=2,U_CAV=3,U_LANCE=4,U_INF=5,U_ARCH=6,U_FLY=7;
// In-game filter display order (internal UNITS indices remain fixed for save compatibility).
const UNIT_ORDER=[U_INF,U_LANCE,U_CAV,U_MAGE,U_ARCH,U_FLY,U_PRIEST,U_MONSTER];
/* camp icons: hand-drawn in game filter-bar style (viewBox 0 0 24 24); order: Protagonist Glory Origin Empire Dark Princess Strategy Meteor Legend Space-Time Beyond Reincarnation */
const TAG_NAMES = ['主角光环','光辉军团','光之起源','帝国之辉','黑暗轮回','公主联盟','战略大师','流星直击','传说彼端','时空枢纽','超凡领域','梦幻转生'];
/* names aligned with the assistant archive (2026-12): full camp names, holy->monk; legacy short names kept via aliases */
const CAMP_ALIAS={'主角':'主角光环','光辉':'光辉军团','起源':'光之起源','帝国':'帝国之辉','黑暗':'黑暗轮回','公主':'公主联盟','战略':'战略大师','流星':'流星直击','传说':'传说彼端','时空':'时空枢纽','超凡':'超凡领域','转生':'梦幻转生'};
const UNIT_ALIAS={'圣职':'僧侣'};
/* exported SP_ONLY */
// Fallback for older catalogues and offline saves.
const SP_ONLY=new Map(Object.entries({
  艾梅达:'法师',艾尔文:'骑兵',雪莉:'僧侣',路因:'枪兵',兰芳特:'飞兵',欧米伽:'步兵',
}));
const campIdx=t=>{let i=TAG_NAMES.indexOf(t);if(i<0)i=TAG_NAMES.indexOf(CAMP_ALIAS[t]||'');if(i<0)i=TAG_NAMES.findIndex(s=>t.includes(s)||s.includes(t));return i;};
const unitIdx=t=>{let i=UNITS.findIndex(x=>x.n===t);if(i<0)i=UNITS.findIndex(x=>x.n===(UNIT_ALIAS[t]||''));return i;};
const TAG_ICONS=[
  '<circle cx="12" cy="12" r="9.5" fill="#b3415e"/><circle cx="12" cy="9" r="3" fill="#f6dbe2"/><path d="M6.5 18.5c1.6-3.2 9.4-3.2 11 0z" fill="#f6dbe2"/>',
  '<rect x="5.5" y="5.5" width="13" height="13" fill="#e8b93f" transform="rotate(45 12 12)"/><rect x="5.5" y="5.5" width="13" height="13" fill="#e8b93f"/><circle cx="12" cy="12" r="3" fill="#fdf0c2"/>',
  '<path d="M12 2l8 3v6.5c0 5-3.6 8.2-8 10.5C7.6 19.7 4 16.5 4 11.5V5z" fill="#3f8f4f"/><path d="M12 6.5v9M8.8 9.5h6.4" stroke="#dff0d8" stroke-width="2" stroke-linecap="round" fill="none"/>',
  '<path d="M12 2l10 10-10 10L2 12z" fill="#3e5f8a"/><path d="M8.5 11h7v2.5a3.5 3.5 0 0 1-7 0z" fill="#a9c3e0"/><rect x="10.6" y="6.5" width="2.8" height="4" fill="#a9c3e0"/>',
  '<path d="M12 3a7 7 0 0 1 7 7v1.6c0 1-.5 1.5-1 2-.6.5-.5 1.3-.5 2 0 1.2-.9 1.9-2.1 1.9h-.7L14.3 16h-4.6l-.4 1.5h-.7c-1.2 0-2.1-.7-2.1-1.9 0-.7.1-1.5-.5-2-.5-.5-1-1-1-2V10a7 7 0 0 1 7-7z" fill="#c9cdd2"/><circle cx="9.4" cy="11" r="1.8" fill="#22252a"/><circle cx="14.6" cy="11" r="1.8" fill="#22252a"/><path d="M12 13.2l-1 1.8h2z" fill="#22252a"/>',
  '<path d="M3 8l4.5 4L12 4.5 16.5 12 21 8l-2 11.5H5z" fill="#d0679e"/>',
  '<path d="M4.7 3.3l13.3 13.3-1.4 1.4L3.3 4.7zM19.3 3.3L6 16.6l1.4 1.4L20.7 4.7z" fill="#9d5fc0"/><path d="M3.5 16.5l3 3-1.8 1.8-3-3z" fill="#7a44a0"/>',
  '<path d="M12 2.5l8.2 4.7v9.6L12 21.5 3.8 16.8V7.2z" fill="#d07a2a"/><circle cx="13.2" cy="10.6" r="3" fill="#ffe2b0"/><path d="M6.5 17.5l4.4-4.4" stroke="#ffe2b0" stroke-width="2.2" stroke-linecap="round"/>',
  '<path d="M12 2.5l8.2 4.7v9.6L12 21.5 3.8 16.8V7.2z" fill="none" stroke="#3fa89c" stroke-width="2"/><path d="M12 7.5l3.8 2.2v4.6L12 16.5l-3.8-2.2V9.7z" fill="#3fa89c"/>',
  '<path d="M12 5.5a6.5 6.5 0 1 1-6.3 8.2" fill="none" stroke="#8a6fd6" stroke-width="2.4" stroke-linecap="round"/><path d="M12 9a3 3 0 1 0 2.9 3.8" fill="none" stroke="#b7a4ec" stroke-width="2.2" stroke-linecap="round"/><path d="M17.8 4.2l-2.6 4 4.4-.6z" fill="#8a6fd6"/>',
  '<path d="M2.5 12s4-6.2 9.5-6.2S21.5 12 21.5 12s-4 6.2-9.5 6.2S2.5 12 2.5 12z" fill="none" stroke="#b8c1cc" stroke-width="1.8"/><circle cx="12" cy="12" r="2.7" fill="#b8c1cc"/>',
  '<path d="M12 7.5l4.5 4.5-4.5 4.5-4.5-4.5z" fill="#5b8bd0"/><path d="M7.5 12L3.5 8v8zM16.5 12l4-4v8z" fill="#d05555"/>',
];
const CIRCLES=[
  { id:0, name:'综合之契（木·石·铁）', short:'综合',
    slots:['A1','A2','A3','B1','B2','B3','C1','C2','C3','C4'],
    pos:{ A1:{x:17,y:16},A2:{x:50,y:16},A3:{x:83,y:16},B1:{x:27,y:48},B2:{x:50,y:48},B3:{x:73,y:48},C1:{x:12,y:80},C2:{x:37,y:80},C3:{x:63,y:80},C4:{x:88,y:80} },
    edges:['A1|A2','A2|A3','A1|B1','A2|B1','A2|B2','A2|B3','A3|B3','B1|B2','B2|B3','B1|C1','B1|C2','B2|C2','B2|C3','B3|C3','B3|C4','C1|C2','C2|C3','C3|C4'],
    unitDef:{A1:U_MAGE,A2:U_MAGE,A3:U_MAGE,B1:U_PRIEST,B2:U_PRIEST,B3:U_PRIEST,C1:U_FLY,C2:U_FLY,C3:U_FLY,C4:U_FLY} },
  { id:1, name:'制木工坊之契', short:'木工',
    slots:['W1','W2','W3','W4','W5','W6'],
    pos:{ W1:{x:18,y:16},W2:{x:50,y:16},W3:{x:82,y:16},W4:{x:34,y:48},W5:{x:66,y:48},W6:{x:50,y:80} },
    edges:['W1|W2','W2|W3','W1|W4','W2|W4','W2|W5','W3|W5','W4|W5','W4|W6','W5|W6'],
    unitDef:{W1:U_PRIEST,W2:U_PRIEST,W3:U_PRIEST,W4:U_MAGE,W5:U_MAGE,W6:U_CAV} },
  { id:2, name:'采石工厂之契', short:'采石',
    slots:['S1','S2','S3','S4','S5','S6'],
    pos:{ S1:{x:20,y:16},S2:{x:80,y:16},S3:{x:36,y:48},S4:{x:64,y:48},S5:{x:20,y:80},S6:{x:80,y:80} },
    edges:['S1|S2','S1|S3','S1|S5','S2|S4','S2|S6','S3|S4','S3|S5','S4|S6','S5|S6'],
    unitDef:{S1:U_CAV,S2:U_CAV,S3:U_ARCH,S4:U_ARCH,S5:U_LANCE,S6:U_LANCE} },
  { id:3, name:'铸铁工地之契', short:'铸铁',
    slots:['I1','I2','I3','I4','I5','I6'],
    pos:{ I1:{x:50,y:16},I2:{x:33,y:48},I3:{x:67,y:48},I4:{x:16,y:80},I5:{x:50,y:80},I6:{x:84,y:80} },
    edges:['I1|I2','I1|I3','I2|I3','I2|I4','I2|I5','I3|I5','I3|I6','I4|I5','I5|I6'],
    unitDef:{I1:U_FLY,I2:U_INF,I3:U_INF,I4:U_MONSTER,I5:U_MONSTER,I6:U_MONSTER} },
];
const SLOT_CIRCLE={}, SLOT_IDS=[];
for(const c of CIRCLES) for(const s of c.slots){ SLOT_CIRCLE[s]=c.id; SLOT_IDS.push(s); }
