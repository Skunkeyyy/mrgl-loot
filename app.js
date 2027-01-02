import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getFirestore, collection, doc, onSnapshot, runTransaction, setDoc, deleteDoc, getDoc, getDocs } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

// Web-Konfiguration ist öffentlich; Schreibrechte regeln die Firestore-Regeln.
const app = initializeApp({
  apiKey: "AIzaSyDG_yT6CGJjxemhOSCB9tBA0byODzdyDs0",
  authDomain: "mrgl-loot.firebaseapp.com",
  projectId: "mrgl-loot",
  storageBucket: "mrgl-loot.firebasestorage.app",
  messagingSenderId: "271110250304",
  appId: "1:271110250304:web:ba4ad7e58e63e319a364a5"
});
const db = getFirestore(app), auth = getAuth(app);

/* ---------- Konstanten ---------- */
const CLASS = { warrior:'Krieger', paladin:'Paladin', hunter:'Jäger', rogue:'Schurke', priest:'Priester', shaman:'Schamane', mage:'Magier', warlock:'Hexenmeister', druid:'Druide' };
const CLASS_ID = { 1:'warrior', 2:'paladin', 3:'hunter', 4:'rogue', 5:'priest', 7:'shaman', 8:'mage', 9:'warlock', 11:'druid' };
const SPECS = {
  warrior:['Waffen','Furor','Schutz'], paladin:['Heilig','Schutz','Vergeltung'], hunter:['Tierherrschaft','Treffsicherheit','Überleben'],
  rogue:['Meucheln','Kampf','Täuschung'], priest:['Disziplin','Heilig','Schatten'], shaman:['Elementar','Verstärkung','Wiederherstellung'],
  mage:['Arkan','Feuer','Frost'], warlock:['Gebrechen','Dämonologie','Zerstörung'], druid:['Gleichgewicht','Wildheit (Katze)','Wildheit (Bär)','Wiederherstellung']
};

// Raid-Helper specName -> [Klasse, Spec]; die Ziffer 1 unterscheidet gleichnamige Specs.
const RH_SPEC = {
  Guardian:['druid','Wildheit (Bär)'], Feral:['druid','Wildheit (Katze)'], Balance:['druid','Gleichgewicht'], Restoration:['druid','Wiederherstellung'], Restoration1:['shaman','Wiederherstellung'],
  Elemental:['shaman','Elementar'], Enhancement:['shaman','Verstärkung'], Arms:['warrior','Waffen'], Fury:['warrior','Furor'], Protection:['warrior','Schutz'],
  Protection1:['paladin','Schutz'], Holy1:['paladin','Heilig'], Retribution:['paladin','Vergeltung'], Holy:['priest','Heilig'], Discipline:['priest','Disziplin'], Shadow:['priest','Schatten'],
  Assassination:['rogue','Meucheln'], Combat:['rogue','Kampf'], Subtlety:['rogue','Täuschung'], Affliction:['warlock','Gebrechen'], Demonology:['warlock','Dämonologie'], Destruction:['warlock','Zerstörung'],
  Arcane:['mage','Arkan'], Fire:['mage','Feuer'], Frost:['mage','Frost'], Beastmastery:['hunter','Tierherrschaft'], Marksmanship:['hunter','Treffsicherheit'], Survival:['hunter','Überleben']
};
// Firestore-Dokument-IDs dürfen keinen Schrägstrich enthalten.
const mid = n => n.replace(/\//g,'∕'), unmid = n => n.replace(/∕/g,'/');

/* ---------- Zustand ---------- */
const S = { raids:[], members:{}, profiles:{}, links:{}, by:'player', st:'all', roll:'all', sort:{}, user:null, editor:false, owner:false, editors:[], size:'all', cls:'all', q:'', open:new Set(), loaded:false, pending:null };
const $ = (s, r=document) => r.querySelector(s);
const view = $('#view'), dlg = $('#dlg');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toast = m => { const t=$('#toast'); t.textContent=m; t.classList.add('show'); clearTimeout(t._x); t._x=setTimeout(()=>t.classList.remove('show'),4500); };
const dayFmt = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'});
// Vergaben nach Mitternacht (bis 6 Uhr) zählen zum Vorabend.
const raidDay = ts => dayFmt.format(new Date((ts - 6*3600)*1000));
const niceDay = d => new Date(d+'T12:00:00Z').toLocaleDateString('de-DE',{weekday:'short',day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const isDE = n => /^\|de\|$|disenchant/i.test(n);
const norm = n => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim();

/* ---------- Spielerprofile ---------- */
// profiles: öffentlich {name, chars}. links: nur für Gildenrat, Discord-ID -> {pid, dn}.
const profileOf = c => { const e=Object.entries(S.profiles).find(([,p])=>p.chars?.includes(c)); return e ? {id:e[0], ...e[1]} : null; };
const keyOf = c => S.by==='player' ? (profileOf(c)?.id || c) : c;
const newId = () => 'p'+Math.random().toString(36).slice(2,8)+Date.now().toString(36);
async function saveProfile(id, data){
  if (!data.chars.length){ delete S.profiles[id]; return deleteDoc(doc(db,'profiles',id)); }
  S.profiles[id]=data; await setDoc(doc(db,'profiles',id), data);
}
async function saveLink(uid, data){ S.links[uid]=data; await setDoc(doc(db,'links',uid), data); }
async function ensureProfile(char){
  const p=profileOf(char); if (p) return p.id;
  const id=newId(); await saveProfile(id,{name:char, chars:[char]}); return id;
}
// Charakter zum Spieler von "base" hinzufügen; hat er schon ein eigenes Profil, werden beide vereint.
async function addChar(base, char){
  const id=await ensureProfile(base), other=profileOf(char);
  if (other?.id===id) return;
  const me=S.profiles[id];
  await saveProfile(id,{...me, chars:[...new Set([...me.chars, ...(other?other.chars:[char])])]});
  if (other){
    await saveProfile(other.id,{name:other.name, chars:[]});
    for (const [uid,l] of Object.entries(S.links)) if (l.pid===other.id) await saveLink(uid,{...l, pid:id});
  }
}
// Hat der Name je Loot bekommen oder gewürfelt, ist es ein echter Charakter.
const isReal = n => S.raids.some(r=>['gargul','log'].includes(r.roster?.[n]?.src) || Object.values(r.awards||{}).some(a=>(a.roll!=='DE' && a.w===n) || (a.rolls||[]).some(x=>x.p===n)));

// "src" gehört zu "dst". asTwink: zweiter Charakter. Sonst: nur ein anderer Name, src verschwindet.
async function mergePlayers(src, dst, asTwink){
  const srcP=profileOf(src), dstId=await ensureProfile(dst), dstP=S.profiles[dstId];
  const chars=new Set([...dstP.chars, ...(srcP?.chars||[]), src]);
  if (!asTwink) chars.delete(src);
  await saveProfile(dstId,{...dstP, chars:[...chars]});
  if (srcP && srcP.id!==dstId) await saveProfile(srcP.id,{name:srcP.name, chars:[]});
  for (const [uid,l] of Object.entries(S.links)) if ((srcP && l.pid===srcP.id) || l.dn===src) await saveLink(uid,{...l, pid:dstId});
  if (asTwink) return;
  for (const r of S.raids){
    if (!r.roster?.[src] && !Object.values(r.awards||{}).some(a=>a.w===src)) continue;
    await edit(r.id, x=>{
      const a=x.roster[src];
      if (a){
        const b=x.roster[dst]; delete x.roster[src];
        x.roster[dst]=b ? {...a, ...b, present: b.manual ? b.present : a.manual ? a.present : !!(a.present||b.present), ...((a.manual||b.manual)?{manual:true}:{}), src:(a.src==='gargul'||b.src==='gargul')?'gargul':b.src} : a;
      }
      for (const w of Object.values(x.awards)) if (w.w===src) w.w=dst;
      return x;
    });
  }
  const sp=special();
  if (Object.values(sp.has).some(l=>l.includes(src))) await saveSpecial({items:sp.items, has:Object.fromEntries(Object.entries(sp.has).map(([k,l])=>[k,[...new Set(l.map(n=>n===src?dst:n))]]))});
  const m=S.members[dst]||{}, alias=[...new Set([...(m.alias||'').split(',').map(v=>v.trim()), src].filter(Boolean))].join(', ');
  await setDoc(doc(db,'members',mid(dst)),{cls:m.cls||'', main:m.main||'', off:m.off||'', alias});
  if (S.members[src]){ await deleteDoc(doc(db,'members',mid(src))); delete S.members[src]; }
}

/* ---------- Was zählt als Loot? ---------- */
// Für „leer ausgegangen“ zählt nur epische Ausrüstung für Main Spec: kein Off Spec, keine grünen
// oder blauen Items, keine Taschen, keine Rezepte oder Bücher. Der Onyxia-Kopf zählt (Quest gibt Gear).
// a.counts überschreibt das von Hand.
const ITEMS = (()=>{ try{ return JSON.parse(localStorage.getItem('items')||'{}'); }catch{ return {}; } })();
const pending = new Set();
const RECIPE = /^(Rezept|Muster|Pläne|Formel|Bauplan|Anleitung|Handbuch|Foliant|Vorlage|Schnittmuster|Buch)\b/;
function loadItems(){
  const need=[...new Set(S.raids.flatMap(r=>Object.values(r.awards||{}).map(a=>Number(a.item))))].filter(id=>id && !ITEMS[id] && !pending.has(id));
  if (!need.length) return;
  need.forEach(id=>pending.add(id));
  Promise.all(need.map(async id=>{
    try{
      const j=await (await fetch(`https://nether.wowhead.com/tooltip/item/${id}?dataEnv=16&locale=3`)).json();
      if (typeof j.quality==='number') ITEMS[id]={ q:j.quality, bag:/Platz (Behälter|Tasche)/.test(j.tooltip||''), recipe:RECIPE.test(j.name||'') };
    }catch(e){ console.warn('Item nicht ladbar', id, e); }
  })).then(()=>{ try{ localStorage.setItem('items',JSON.stringify(ITEMS)); }catch{} render(); });
}
const isGear = a => { const i=ITEMS[a.item]; return !i || (i.q>=4 && !i.bag && !i.recipe); };
const counts = a => a.roll!=='DE' && (a.counts ?? (a.roll==='MS' && isGear(a)));

/* ---------- Auswertung ---------- */
const sortedRaids = () => [...S.raids].sort((a,b)=> a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
const awardsOf = r => Object.values(r.awards||{}).filter(a=>!a.del).sort((a,b)=>a.ts-b.ts);

function classOf(name){
  if (S.members[name]?.cls) return S.members[name].cls;
  for (const r of S.raids) if (r.roster?.[name]?.cls) return r.roster[name].cls;
  for (const r of S.raids) for (const a of Object.values(r.awards||{})){
    if (a.w===name && a.wc && !a.orig) return a.wc;
    const roll=(a.rolls||[]).find(x=>x.p===name); if (roll?.k) return roll.k;
  }
  return 'unknown';
}
const who = (name) => `<button class="link c-${classOf(name)}" data-act="member" data-name="${esc(name)}">${esc(name)}</button>`;
const itemLink = a => `<a class="item" href="https://www.wowhead.com/forever/item=${Number(a.item)}" target="_blank" rel="noopener">${esc(a.name)}</a>`;

function stats(){
  const M = {};
  const get = c => {
    const k=keyOf(c);
    if (!M[k]){ const pr=S.by==='player'?profileOf(c):null; M[k]={ key:k, name:pr?pr.chars[0]:c, label:pr&&pr.chars.length>1?pr.name:c, chars:pr?pr.chars:[c], attended:0, ms:0, os:0, gear:0, items:[], streak:0, dry:0, last:null }; }
    return M[k];
  };
  for (const r of sortedRaids().filter(r=>S.size==='all' || String(r.size)===S.size)){
    const got = new Set(), here = new Map();
    for (const a of awardsOf(r)){
      if (a.roll==='DE') continue;
      const m=get(a.w); if (counts(a)){ got.add(m.key); m.gear++; } m.items.push({...a, raid:r}); a.roll==='OS'? m.os++ : m.ms++; m.last=r.day;
    }
    for (const [n,p] of Object.entries(r.roster||{})) if (p.present){ const m=get(n); here.set(m.key,m); }
    for (const m of here.values()){
      m.attended++;
      if (got.has(m.key)) m.streak=0; else { m.streak++; m.dry++; }
    }
  }
  return Object.values(M).map(m=>({...m, cls:classOf(m.name), total:m.ms+m.os}));
}
const label = m => `<button class="link c-${m.cls}" data-act="member" data-name="${esc(m.name)}">${esc(m.label)}</button>${m.chars.length>1?`<div class="muted">${m.chars.map(c=>`<span class="c-${classOf(c)}">${esc(c)}</span>`).join(', ')}</div>`:''}`;
// „Zuletzt erhalten“ zeigt nur Items, die auch zählen.
const lastCell = m => { const a=m.items.filter(counts).at(-1), d=a?.raid.day;
  return `<td data-v="${esc(d||'')}">${a?`${itemLink(a)} <span class="muted">${esc(d.slice(8))}.${esc(d.slice(5,7))}.</span>`:'<span class="muted">noch nichts</span>'}</td>`; };
const streakPill = m => m.streak>=3 ? `<span class="pill bad">${m.streak} Raids in Folge leer</span>`
  : m.streak===2 ? `<span class="pill warn">2 Raids in Folge leer</span>` : '';
const specText = n => { const m=S.members[n]||{}; if (m.main||m.off) return `${esc(m.main||'–')}${m.off?` <span class="muted">/ ${esc(m.off)}</span>`:''}`;
  const rh=sortedRaids().reverse().map(r=>r.roster?.[n]?.spec).find(Boolean);
  return rh ? `${esc(rh)} <span class="muted">(Raid-Helper)</span>` : '<span class="muted">–</span>'; };

/* ---------- Besondere Items ---------- */
// Liste und Häkchen von Hand liegen in members/_special.
const SPECIAL = [{id:17966, name:'Rucksack aus Onyxias Haut'},{id:18423, name:'Onyxias Kopf'}];
const special = () => ({ items: S.special?.items || SPECIAL, has: S.special?.has || {} });
const saveSpecial = v => setDoc(doc(db,'members','_special'), v);
function specialView(){
  const {items,has}=special();
  const raids=sortedRaids(), seen={};
  for (const r of raids){
    for (const [n,p] of Object.entries(r.roster||{})) if (p.present) seen[n]=(seen[n]||0)+1;
    for (const a of awardsOf(r)) if (a.roll!=='DE') seen[a.w] ||= 0;
  }
  const q=norm(S.q||'');
  const show = n => (S.cls==='all' || classOf(n)===S.cls) && (!q || norm(n).includes(q));
  const chip = (n, extra, act, id, title) => S.editor && act
    ? `<button class="who c-${classOf(n)}" data-act="${act}" data-id="${id}" data-name="${esc(n)}" title="${title}">${esc(n)}${extra}</button>`
    : `<span class="who c-${classOf(n)}">${esc(n)}${extra}</span>`;
  const panels=items.map(it=>{
    const got={};
    for (const r of raids) for (const a of awardsOf(r)) if (Number(a.item)===it.id && a.roll!=='DE') got[a.w]=r.day;
    const manual=(has[it.id]||[]).filter(n=>!got[n]);
    const all=[...new Set([...Object.keys(seen), ...Object.keys(got), ...manual])];
    const yes=all.filter(n=>got[n]||manual.includes(n)), no=all.filter(n=>!got[n]&&!manual.includes(n));
    const byName=(a,b)=>a.localeCompare(b,'de');
    const yesChips=yes.filter(show).sort(byName).map(n=>got[n]
      ? chip(n, ` <span class="muted">${got[n].slice(8)}.${got[n].slice(5,7)}.</span>`)
      : chip(n, ' <span class="muted">✓ von Hand</span>', 'sp-unmark', it.id, 'Häkchen entfernen')).join('');
    const noChips=no.filter(show).sort((a,b)=>(seen[b]||0)-(seen[a]||0)||byName(a,b)).map(n=>chip(n, ` <span class="muted">${seen[n]||0}×</span>`, 'sp-mark', it.id, 'Als „hat es schon“ abhaken')).join('');
    return `<section class="panel" style="margin-bottom:14px">
      <div class="bar"><h2 style="margin:0">${itemLink({item:it.id,name:it.name})}</h2>
        <span class="pill ok">${yes.length} haben es</span><span class="pill warn">${no.length} noch nicht</span>
        ${S.editor?`<button data-act="sp-del" data-id="${it.id}" title="Item aus dieser Übersicht entfernen">Entfernen</button>`:''}</div>
      <h3>Schon bekommen</h3><div class="chips">${yesChips||'<span class="muted">niemand</span>'}</div>
      <h3>Noch nicht</h3><div class="chips">${noChips||'<span class="muted">niemand</span>'}</div></section>`;
  }).join('');
  const have=new Set(items.map(i=>i.id)), loot=new Map();
  for (const r of raids) for (const a of awardsOf(r)) if (!have.has(Number(a.item))) loot.set(Number(a.item), a.name);
  const options=[...loot].sort((a,b)=>a[1].localeCompare(b[1],'de')).map(([id,n])=>`<option value="${id}">${esc(n)}</option>`).join('');
  return `<div class="bar">
    <select id="f-cls" aria-label="Klasse"><option value="all">alle Klassen</option>${Object.entries(CLASS).map(([k,v])=>`<option value="${k}" ${S.cls===k?'selected':''}>${v}</option>`).join('')}</select>
    <input id="f-q" type="search" placeholder="Spieler suchen" aria-label="Suchen" value="${esc(S.q)}">
    ${S.editor?`<select id="sp-new" aria-label="Item hinzufügen"><option value="">Item aus dem Loot wählen …</option>${options}</select><button data-act="sp-add">Hinzufügen</button>`:''}</div>
  <p class="muted">Je Charakter. Gezählt werden alle, die bei einem Raid dabei waren; die Zahl hinter dem Namen ist die Anzahl der Raids.${S.editor?' Wer ein Item schon vor der Erfassung bekommen hat: unter „Noch nicht“ auf den Namen klicken.':''}</p>
  ${panels||'<p class="empty">Noch keine Items ausgewählt.</p>'}`;
}

/* ---------- Ansichten ---------- */
function filterBar(){
  return `<div class="bar">
    <select id="f-size" aria-label="Raidgröße"><option value="all">20er und 40er</option><option value="20">nur 20er</option><option value="40">nur 40er</option></select>
    <select id="f-cls" aria-label="Klasse"><option value="all">alle Klassen</option>${Object.entries(CLASS).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
    <input id="f-q" type="search" placeholder="Spieler oder Item suchen" aria-label="Suchen" value="${esc(S.q)}">
    ${(location.hash||'#uebersicht')==='#raids'
      ? `<select id="f-roll" aria-label="Vergabeart"><option value="all">alle Vergaben</option><option value="MS">Main Spec</option><option value="OS">Off Spec</option><option value="DE">entzaubert</option><option value="bis">nur BiS</option><option value="trade">nur getauscht</option></select>`
      : `<select id="f-st" aria-label="Status"><option value="all">jeder Status</option><option value="dry">2+ Raids in Folge leer</option><option value="none">noch nie Main-Spec-Gear</option><option value="got">schon Main-Spec-Gear</option></select>
    <select id="f-by" aria-label="Zählweise"><option value="player">je Spieler (mit Twinks)</option><option value="char">je Charakter</option></select>`}
    <button data-act="discord">Für Discord kopieren</button>
  </div>`;
}
function overview(){
  const q=norm(S.q);
  const all=stats();
  const byStatus={all:()=>true, dry:m=>m.streak>=2, none:m=>!m.gear, got:m=>m.gear>0}[S.st];
  const list=all.filter(m=>byStatus(m) && (S.cls==='all'||m.cls===S.cls) && (!q || norm(m.label).includes(q) || m.chars.some(c=>norm(c).includes(q)) || m.items.some(i=>norm(i.name).includes(q))))
    .sort((a,b)=> b.streak-a.streak || a.total-b.total || a.label.localeCompare(b.label,'de'));
  const care=all.filter(m=>m.streak>=2).sort((a,b)=>b.streak-a.streak);
  const never=all.filter(m=>!m.gear && m.attended>0).sort((a,b)=>b.attended-a.attended || a.label.localeCompare(b.label,'de'));
  return filterBar() + (care.length ? `<section class="panel care"><h3>Im nächsten Raid gern bedenken</h3>
      <p>Mehrere Raids dabei und kein episches Main-Spec-Item bekommen. Wenn ihr etwas nicht dringend braucht, gebt es gern an diese Leute weiter.</p>
      <div class="chips">${care.map(m=>`<span class="who">${label(m)} ${streakPill(m)}</span>`).join('')}</div></section>` : '')
    + (never.length ? `<section class="panel never"><h3>Noch ganz ohne Loot</h3>
      <p>Schon dabei gewesen, aber noch nie ein episches Main-Spec-Item bekommen.</p>
      <div class="chips">${never.map(m=>`<span class="who">${label(m)} <span class="pill">${m.attended} ${m.attended===1?'Raid':'Raids'} dabei</span></span>`).join('')}</div></section>` : '')
    + (list.length ? `<div class="panel scroll"><table data-t="over"><thead><tr><th>Spieler</th><th>Klasse</th><th>Main / Off Spec</th><th>Raids dabei</th><th>Main Spec</th><th>Off Spec</th><th>Zuletzt erhalten</th><th>Status</th></tr></thead><tbody>
      ${list.map(m=>`<tr class="${m.streak>=3?'s3':m.streak===2?'s2':''}"><td data-v="${esc(m.label)}">${label(m)}</td><td class="c-${m.cls}">${CLASS[m.cls]||'?'}</td><td>${specText(m.name)}</td><td>${m.attended}</td><td>${m.ms}</td><td>${m.os}</td>
      ${lastCell(m)}<td data-v="${m.streak}">${streakPill(m)}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="empty">${all.length?'Niemand passt zu diesen Filtern.':'Noch keine Einträge.'}</p>`);
}
function raidsView(){
  const q=norm(S.q);
  const list=sortedRaids().reverse().filter(r=>S.size==='all'||String(r.size)===S.size);
  if (!list.length) return filterBar()+'<p class="empty">Noch keine Raids importiert.</p>';
  const filtered = q || S.cls!=='all' || S.roll!=='all';
  const match = a => (S.cls==='all'||classOf(a.w)===S.cls) && (!q || norm(a.name).includes(q) || norm(a.w).includes(q))
    && (S.roll==='all' || (S.roll==='bis'?a.bis : S.roll==='trade'?a.orig : a.roll===S.roll));
  const hits = filtered ? list.filter(r=>awardsOf(r).some(match)) : list;
  if (!hits.length) return filterBar()+'<p class="empty">Keine Vergabe passt zu diesen Filtern.</p>';
  return filterBar()+hits.map((r,i)=>{
    const rows=awardsOf(r).filter(match);
    const roster=Object.entries(r.roster||{}).sort((a,b)=>classOf(a[0]).localeCompare(classOf(b[0]))||a[0].localeCompare(b[0],'de'));
    const n=roster.filter(([,p])=>p.present).length;
    const open=filtered || S.open.has(r.id) || (!S.open.size && i===0);
    return `<details class="panel raid" data-id="${esc(r.id)}" ${open?'open':''}><summary>${esc(niceDay(r.day))} · ${esc(r.title)} <span class="pill">${r.size}er</span> ${n>r.size?`<span class="pill bad" title="${n-r.size} mehr als für den Raid vorgesehen. Anwesenheit prüfen.">❗ ${n}/${r.size} dabei</span>`:`<span class="muted">${n}/${r.size} dabei</span>`} <span class="muted">· ${awardsOf(r).length} Vergaben</span></summary>
    <div class="roster">${roster.map(([name,p])=> S.editor
        ? `<button class="who c-${classOf(name)} ${p.present?'':'out'}" data-act="presence" data-raid="${esc(r.id)}" data-name="${esc(name)}" title="Anwesenheit umschalten${p.note?' · '+esc(p.note):''}">${esc(name)}</button>`
        : `<span class="who c-${classOf(name)} ${p.present?'':'out'}" title="${esc(p.note||'')}">${esc(name)}</span>`).join('')}</div>
    ${S.editor?`<div class="bar"><button data-act="raid-edit" data-raid="${esc(r.id)}">Raid bearbeiten / Kader ergänzen</button></div>`:''}
    <div class="scroll"><table data-t="raid"><thead><tr><th>Item</th><th>An</th><th>Art</th><th>Würfe</th>${S.editor?'<th data-nosort></th>':''}</tr></thead><tbody>
    ${rows.map(a=>`<tr><td>${a.bis?'<span title="Als BiS markiert">★</span> ':''}${itemLink(a)}${a.roll==='MS'&&!counts(a)?' <span class="muted">(zählt nicht)</span>':''}</td>
      <td>${a.roll==='DE'?'<span class="muted">entzaubert</span>':who(a.w)}${a.orig?`<div class="muted">getauscht, zuerst an ${esc(a.orig)}</div>`:''}</td>
      <td>${a.roll==='OS'?'<span class="pill os">Off Spec</span>':a.roll==='DE'?'<span class="pill">DE</span>':'<span class="pill ok">Main Spec</span>'}</td>
      <td class="muted" data-v="${(a.rolls||[]).length}">${(a.rolls||[]).length?`<button class="link muted" data-act="rolls" data-raid="${esc(r.id)}" data-id="${esc(a.id)}">${a.rolls.length} ansehen</button>`:'–'}</td>
      ${S.editor?`<td><button data-act="award" data-raid="${esc(r.id)}" data-id="${esc(a.id)}">Ändern</button></td>`:''}</tr>`).join('')}
    </tbody></table></div></details>`;
  }).join('');
}
function adminView(){
  if (!S.editor) return '<p class="empty">Zum Pflegen bitte anmelden. Freigeschaltet sind die Gildenleitung und eingetragene Gildenräte.</p>';
  return `<section class="panel"><h2 style="margin-top:0">1. Gargul-Export einlesen</h2>
    <p class="muted">Im Spiel <b>/gl export</b>, Format „Detailliert (JSON)“. Mehrere Raidtage auf einmal sind möglich. Schon vorhandene Vergaben werden übersprungen, deine Änderungen bleiben erhalten.</p>
    <textarea id="imp" placeholder='[{"awardedTo":"…"}]' aria-label="Gargul-Export"></textarea>
    <div class="bar"><button class="primary" data-act="parse">Export prüfen</button></div>
    <div id="preview"></div></section>
  <section class="panel" style="margin-top:14px"><h2 style="margin-top:0">2. Kader je Raid ergänzen</h2>
    <p class="muted">Raid-Helper-Links einfügen, einen pro Zeile. Zugeordnet wird nach Datum. Unter <a href="#raids">Raids</a> schaltet ein Klick auf einen Namen dabei / nicht dabei um.</p>
    <textarea id="rh-links" placeholder="https://raid-helper.xyz/event/…" aria-label="Raid-Helper-Links"></textarea>
    <div class="bar"><button class="primary" data-act="rh-fetch">Kader holen</button></div><div id="rh-log"></div></section>
  <section class="panel" style="margin-top:14px"><h2 style="margin-top:0">3. Anwesenheit aus Warcraft Logs</h2>
    <p class="muted">Einmal einrichten: diesen Link in die Lesezeichenleiste ziehen: <a id="bm" href="${BOOKMARKLET}">Anwesenheit kopieren</a>. Dann auf der <a href="${LOGS.replace('reports-list','attendance')}" target="_blank" rel="noopener">Anwesenheits-Seite der Logs</a> das Lesezeichen anklicken und das Ergebnis hier einfügen. Das Log gilt dann vor Aufstellung und früheren Klicks.</p>
    <textarea id="wcl" aria-label="Anwesenheit aus Warcraft Logs"></textarea>
    <div class="bar"><button class="primary" data-act="wcl">Anwesenheit übernehmen</button></div><div id="wcl-log"></div></section>
  ${S.owner?`<section class="panel" style="margin-top:14px"><h2 style="margin-top:0">Gildenrat freischalten</h2>
    <div class="bar"><input id="ed-mail" type="email" placeholder="Google-E-Mail-Adresse" aria-label="E-Mail"><button data-act="ed-add">Freischalten</button></div>
    ${S.editors.length?S.editors.map(e=>`<div class="bar"><span>${esc(e)}</span><button data-act="ed-del" data-mail="${esc(e)}">Entfernen</button></div>`).join(''):'<p class="muted">Bisher nur du.</p>'}</section>`:''}`;
}

/* ---------- Sortieren ---------- */
const cellValue = td => (td?.dataset.v ?? td?.textContent ?? '').trim();
function applySort(root){
  root.querySelectorAll('table[data-t]').forEach(t=>{
    const cur=S.sort[t.dataset.t];
    t.querySelectorAll('thead th').forEach((th,i)=>{
      if (th.hasAttribute('data-nosort')) return;
      th.classList.add('sortable'); th.tabIndex=0; th.title='Sortieren';
      th.setAttribute('aria-sort', cur?.col===i ? (cur.dir>0?'ascending':'descending') : 'none');
    });
    if (!cur) return;
    const body=t.tBodies[0];
    [...body.rows].sort((a,b)=>cur.dir*cellValue(a.cells[cur.col]).localeCompare(cellValue(b.cells[cur.col]),'de',{numeric:true}))
      .forEach(r=>body.appendChild(r));
  });
}
function sortBy(th){
  const t=th.closest('table[data-t]'); if (!t || !th.classList.contains('sortable')) return;
  const col=th.cellIndex, cur=S.sort[t.dataset.t];
  S.sort[t.dataset.t]={col, dir: cur?.col===col ? -cur.dir : 1};
  applySort(dlg.open?dlg:view);
}
document.addEventListener('click', e=>{ const th=e.target.closest('th'); if(th) sortBy(th); });
document.addEventListener('keydown', e=>{ if((e.key==='Enter'||e.key===' ') && e.target.matches('th.sortable')){ e.preventDefault(); sortBy(e.target); } });
function playersView(){
  if (!S.editor) return '<p class="empty">Zum Pflegen bitte anmelden.</p>';
  const links=Object.values(S.links);
  const open=[...new Set(links.filter(l=>!S.profiles[l.pid]).map(l=>l.dn))];
  const names=[...new Set([...knownNames(), ...open])].sort((a,b)=>a.localeCompare(b,'de'));
  const opt=n=>{ const p=profileOf(n); return `<option value="${esc(n)}">${esc(n)}${p&&p.chars.length>1?` (${esc(p.name)})`:''}${isReal(n)?'':' · ohne Loot'}</option>`; };
  const options='<option value="">– wählen –</option>'+names.map(opt).join('');
  const dnsOf=id=>Object.entries(S.links).filter(([,l])=>l.pid===id);
  const rows=Object.entries(S.profiles).map(([id,p])=>({id,name:p.name,chars:p.chars,dns:dnsOf(id)}));
  const inProfile=new Set(rows.flatMap(r=>r.chars));
  for (const n of names) if (!inProfile.has(n)) rows.push({id:'', name:n, chars:open.includes(n)?[]:[n], dns:open.includes(n)?[['',{dn:n}]]:[]});
  rows.sort((a,b)=>a.name.localeCompare(b.name,'de'));
  return `<section class="panel"><h2 style="margin-top:0">Zusammenlegen</h2>
    <p class="muted">Gilt für alle Raids. „Anderer Name“: zum Beispiel „Per“ ist Elanri selbst. „Twink“: ein zweiter Charakter derselben Person.</p>
    <div class="bar"><label>Eintrag <select id="mg-src">${options}</select></label>
    <label>gehört zu <select id="mg-dst">${options}</select></label>
    <input id="mg-new" placeholder="oder neuer Charaktername" aria-label="Neuer Charaktername">
    <label>als <select id="mg-mode"><option value="alias">anderer Name</option><option value="twink">Twink</option></select></label>
    <button class="primary" data-act="mg">Zusammenlegen</button></div></section>
  <section class="panel" style="margin-top:14px"><h2 style="margin-top:0">Alle Spieler</h2>
    <div class="scroll"><table data-t="prof"><thead><tr><th>Spieler</th><th>Charaktere</th><th>Discord-Namen</th></tr></thead><tbody>${rows.map(r=>`<tr>
      <td>${esc(r.name)}</td>
      <td>${r.chars.length?r.chars.map(c=>`${who(c)}${r.chars.length>1?` <button data-act="pf-del" data-name="${esc(c)}" title="Aus dem Profil lösen">×</button>`:''}`).join(', '):'<span class="pill warn">ohne Charakter</span>'}</td>
      <td class="muted">${r.dns.map(([uid,l])=>`${esc(l.dn)}${uid?` <button data-act="ln-del" data-uid="${esc(uid)}" title="Verknüpfung lösen">×</button>`:''}`).join(', ')||'–'}</td></tr>`).join('')}</tbody></table></div></section>`;
}
function render(){
  const tab=(location.hash.slice(1)||'uebersicht');
  document.querySelectorAll('#tabs a').forEach(a=>a.classList.toggle('on',a.hash==='#'+tab));
  $('#tab-admin').hidden=!S.editor; $('#tab-players').hidden=!S.editor;
  $('#auth').innerHTML = S.user ? `<span class="muted">${esc(S.user.displayName||S.user.email)}${S.editor?'':' · nur Ansicht'}</span> <button data-act="logout">Abmelden</button>` : '<button data-act="login">Anmelden zum Pflegen</button>';
  if (!S.loaded) return;
  // Eingaben im Import-Feld beim Neuzeichnen behalten
  const keep=$('#imp')?.value, links=$('#rh-links')?.value, log=$('#rh-log')?.innerHTML, wcl=$('#wcl')?.value, wlog=$('#wcl-log')?.innerHTML, focus=document.activeElement?.id;
  view.innerHTML = tab==='raids'?raidsView() : tab==='items'?specialView() : tab==='verwaltung'?adminView() : tab==='spieler'?playersView() : overview();
  applySort(view);
  if ($('#f-size')){ if ($('#f-by')){ $('#f-by').value=S.by; $('#f-st').value=S.st; } if ($('#f-roll')) $('#f-roll').value=S.roll; $('#f-size').value=S.size; $('#f-cls').value=S.cls; }
  if (keep && $('#imp')) $('#imp').value=keep;
  if (links && $('#rh-links')) $('#rh-links').value=links;
  if (log && $('#rh-log')) $('#rh-log').innerHTML=log;
  if (wcl && $('#wcl')) $('#wcl').value=wcl;
  if (wlog && $('#wcl-log')) $('#wcl-log').innerHTML=wlog;
  if (focus==='f-q'){ const f=$('#f-q'); f.focus(); f.setSelectionRange(f.value.length,f.value.length); }
  window.$WowheadPower?.refreshLinks?.();
}

/* ---------- Import ---------- */
function parseGargul(text){
  const t=text.trim(); const list=JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']')+1));
  if (!Array.isArray(list)) throw new Error('keine Liste');
  const days={};
  for (const e of list){
    if (!e.timestamp || !e.awardedTo || !e.itemID || !e.checksum) continue;
    const d=raidDay(e.timestamp);
    const g=days[d] ||= { day:d, awards:{}, roster:{} };
    const rolls=(e.Rolls||[]).map(x=>({p:x.player, c:x.classification||'', k:x.class||'', a:x.amount}));
    g.awards[e.checksum]={ id:String(e.checksum), item:e.itemID, name:String(e.itemLink||'').replace(/^.*?\[|\].*$/g,''), ts:e.timestamp,
      w:e.awardedTo, wc:CLASS_ID[e.winnerClass]||'', roll:isDE(e.awardedTo)?'DE':(e.OS?'OS':'MS'), rolls };
    const seen=(n,k)=>{ if(!n||isDE(n))return; const p=g.roster[n] ||= {present:true, src:'gargul'}; if(k) p.cls=k; };
    seen(e.awardedBy); rolls.forEach(x=>seen(x.p,x.k)); seen(e.awardedTo, CLASS_ID[e.winnerClass]);
  }
  // Vergeben und kurz darauf entzaubert: vermutlich nur ein Stück.
  for (const g of Object.values(days)){
    const all=Object.values(g.awards);
    g.pairs=all.filter(a=>a.roll!=='DE' && all.some(d=>d.roll==='DE' && d.item===a.item && d.ts>=a.ts && d.ts-a.ts<=60)).map(a=>a.id);
  }
  return Object.values(days).sort((a,b)=>a.day.localeCompare(b.day));
}
function showPreview(){
  try { S.pending=parseGargul($('#imp').value); }
  catch(err){ toast('Das ist kein gültiger JSON-Export: '+err.message); return; }
  if (!S.pending.length){ toast('Keine Vergaben im Text gefunden.'); return; }
  $('#preview').innerHTML = S.pending.map((g,i)=>{
    const ex=S.raids.find(r=>r.day===g.day);
    const ony=Object.values(g.awards).some(a=>a.item===18423);
    const neu=Object.keys(g.awards).filter(k=>!S.raids.some(r=>r.awards?.[k])).length;
    return `<div class="bar"><b>${esc(niceDay(g.day))}</b><span class="muted">${neu} neue Vergaben, ${Object.keys(g.roster).length} Namen gesehen</span>
      ${ex?`<span class="pill">wird ergänzt: ${esc(ex.title)}</span>`:`<input data-i="${i}" class="p-title" aria-label="Raidname" value="${ony?'Onyxias Hort':'Hyjal Summit'}">
      <select data-i="${i}" class="p-size" aria-label="Raidgröße"><option value="20" ${ony?'':'selected'}>20er</option><option value="40" ${ony?'selected':''}>40er</option></select>`}</div>`
      + g.pairs.filter(k=>!S.raids.some(r=>r.awards?.[k])).map(k=>`<div class="bar"><label><input type="checkbox" class="p-pair" data-i="${i}" data-id="${esc(k)}" checked> ${esc(g.awards[k].name)} ging an ${esc(g.awards[k].w)} und wurde direkt danach entzaubert: war nur ein Stück, nicht als Loot zählen</label></div>`).join('');
  }).join('') + '<button class="primary" data-act="import">Importieren</button>';
}
const raidRef = id => doc(db,'raids',id);
const edit = (id, fn) => runTransaction(db, async tx => {
  const snap=await tx.get(raidRef(id)); const data=snap.exists()?snap.data():null;
  const next=fn(data); if (next) tx.set(raidRef(id), next);
});
async function doImport(){
  // Eingaben vorab lesen: jedes Speichern zeichnet die Seite neu.
  const jobs=S.pending.map((g,i)=>({ g, title:$(`.p-title[data-i="${i}"]`)?.value.trim() || 'Raid', size:Number($(`.p-size[data-i="${i}"]`)?.value || 20) }));
  document.querySelectorAll('.p-pair:checked').forEach(c=>{ S.pending[c.dataset.i].awards[c.dataset.id].del=true; });
  $('#imp').value='';
  for (const {g,title,size} of jobs){
    const id=S.raids.find(r=>r.day===g.day)?.id || g.day;
    await edit(id, old => {
      const r=old || { day:g.day, title, size, awards:{}, roster:{} };
      for (const [k,a] of Object.entries(g.awards)) if (!r.awards[k]) r.awards[k]=a;
      for (const [n,p] of Object.entries(g.roster)){
        const hit=r.roster[n];
        if (!hit) r.roster[n]=p; else { if(p.cls) hit.cls=p.cls; }
      }
      return r;
    });
  }
  S.pending=null; toast('Import gespeichert.'); location.hash='raids';
}

/* ---------- Kader aus Raid-Helper ---------- */
const RH_CLASS = Object.fromEntries(Object.keys(CLASS).map(k=>[k,k]));
function parseRoster(text){
  const t=text.trim();
  if (t.startsWith('{')) return fromEvent(JSON.parse(t));
  return t.split(/\n|,|;/).map(n=>({name:n.replace(/^\s*[\d.)-]+\s*/,'').trim(), cls:'', status:''})).filter(x=>x.name);
}
function fromEvent(j){
  return (j.signUps||j.signups||[]).map(x=>{
    const cn=String(x.className||'').toLowerCase();
    const status=['absence','tentative','bench','late'].find(v=>v===cn)||'';
    const sp=RH_SPEC[x.specName];
    return { name:x.name, uid:/^\d{17,20}$/.test(x.userId)?x.userId:'', cls:sp?.[0]||RH_CLASS[cn]||'', spec:sp?.[1]||'', status };
  }).filter(x=>x.name && x.status!=='absence');
}
const eventIds = text => [...new Set(String(text).match(/\d{17,20}/g)||[])];
async function fetchEvent(id){
  const res=await fetch('https://raid-helper.dev/api/v4/events/'+id);
  if (!res.ok) throw new Error('Raid-Helper antwortet mit '+res.status);
  return res.json();
}
// Die veröffentlichte Aufstellung geht vor; wer nur angemeldet war, zählt zunächst nicht als dabei.
// Plätze ohne Discord-ID sind freie Platzhalter.
async function fetchRoster(eid){
  const event=await fetchEvent(eid), signed=fromEvent(event);
  let slots=[];
  try{
    const res=await fetch('https://raid-helper.dev/api/v4/comps/'+eid);
    if (res.ok) slots=((await res.json()).slots||[]).filter(x=>/^\d{17,20}$/.test(x.userId));
  }catch(e){ console.warn('Keine Aufstellung', e); }
  if (!slots.length) return { event, list:signed, info:`${signed.length} Anmeldungen (keine Aufstellung veröffentlicht).` };
  const lineup=fromEvent({ signUps:slots });
  const inLineup=new Set(lineup.map(x=>x.uid));
  const rest=signed.filter(x=>!inLineup.has(x.uid)).map(x=>({...x, status:'extra'}));
  return { event, list:[...lineup, ...rest], info:`${lineup.length} in der Aufstellung, ${rest.length} weitere nur angemeldet.` };
}
function knownNames(){
  const s=new Set(Object.keys(S.members));
  for (const r of S.raids) Object.keys(r.roster||{}).forEach(n=>s.add(n));
  Object.values(S.profiles).forEach(p=>p.chars.forEach(c=>s.add(c)));
  return [...s];
}
function charNames(){
  const s=new Set(Object.keys(S.members));
  Object.values(S.profiles).forEach(p=>p.chars.forEach(c=>s.add(c)));
  for (const r of S.raids){
    for (const [n,p] of Object.entries(r.roster||{})) if (p.src==='gargul' || p.src==='log') s.add(n);
    for (const a of Object.values(r.awards||{})){ if (a.roll!=='DE') s.add(a.w); (a.rolls||[]).forEach(x=>s.add(x.p)); }
  }
  return [...s];
}
// Discord-Anzeigenamen wie "Joe / Binxi Quickspark" auf Charakternamen abbilden.
const key = n => norm(n).replace(/[0-9 ]/g,'').replace(/c/g,'k');
function matchName(raw, names){
  const parts=[raw, ...raw.split(/[|/()\[\]]| - /)].map(x=>x.trim()).filter(x=>key(x));
  const words = n => norm(n).split(' ').map(key);
  for (const p of parts){
    const hit=names.find(n=>String(S.members[n]?.alias||'').split(',').some(a=>key(a)===key(p)));
    if (hit) return hit;
  }
  const rules=[
    (p,n)=>key(n)===key(p),
    (p,n)=>words(n)[0]===words(p)[0],
    (p,n)=>key(p).length>=5 && (key(n).startsWith(key(p)) || words(n).some(w=>w.startsWith(key(p))))
  ];
  for (const rule of rules) for (const p of parts){
    const hit=names.filter(n=>rule(p,n));
    if (hit.length===1) return hit[0];
  }
  return raw.trim();
}
// Gespeicherte Discord-ID geht vor Namensähnlichkeit. Bei Twinks zählt der Charakter, der an dem Abend im Loot auftaucht.
function resolve(x, roster, names){
  const pr=S.profiles[S.links[x.uid]?.pid];
  if (pr){
    const inRaid=pr.chars.filter(c=>roster[c]);
    const pool=inRaid.length?inRaid:pr.chars;
    return { n: pool.find(c=>classOf(c)===x.cls) || pool[0], known:true };
  }
  const n=matchName(x.name, names);
  return { n, known:names.includes(n) };
}
async function applyRoster(id, list, names){
  let found=[];
  await edit(id, r => {
    found=[];
    for (const x of list){
      const {n,known}=resolve(x, r.roster, names);
      found.push({x,n,known});
      const p=r.roster[n];
      const note={bench:'Bank',tentative:'Vielleicht',late:'Verspätet',extra:'angemeldet, nicht in der Aufstellung'}[x.status];
      const present=!['bench','tentative','extra'].includes(x.status);
      if (p){
        // Erneuter Abruf korrigiert die Anwesenheit; Loot-Teilnahme und Klicks von Hand bleiben.
        if (p.src==='raidhelper' && !p.manual){ p.present=present; if (note) p.note=note; else delete p.note; }
        if(!p.cls && x.cls) p.cls=x.cls; if(x.spec) p.spec=x.spec; if(x.uid) p.dn=x.name; continue; }
      r.roster[n]={ present, src:'raidhelper', ...(x.uid?{dn:x.name}:{}), ...(x.cls?{cls:x.cls}:{}), ...(x.spec?{spec:x.spec}:{}),
        ...(note?{note}:{}) };
    }
    return r;
  });
  const fresh=[];
  for (const {x,n,known} of found){
    if (!known) fresh.push(n);
    if (!x.uid) continue;
    const l=S.links[x.uid];
    if (l?.pid && S.profiles[l.pid]){ if (l.dn!==x.name) await saveLink(x.uid,{pid:l.pid, dn:x.name}); }
    else await saveLink(x.uid,{ pid: known ? await ensureProfile(n) : null, dn:x.name });
  }
  return fresh;
}
async function addRoster(id, text){
  let list;
  try { list = /raid-helper|^\s*\d{17,20}\s*$/.test(text) && !text.trim().startsWith('{') ? (await fetchRoster(eventIds(text)[0])).list : parseRoster(text); }
  catch(e){ toast('Kader nicht lesbar: '+e.message); return; }
  if (!list.length){ toast('Keine Namen gefunden.'); return; }
  await applyRoster(id, list, charNames());
  toast(`${list.length} Namen übernommen.`);
}
async function fetchRosters(text){
  const ids=eventIds(text);
  if (!ids.length){ toast('Keine Event-Links gefunden.'); return; }
  const names=charNames(), log=[];
  for (const eid of ids){
    try{
      const {event:j, list, info}=await fetchRoster(eid);
      const day=String(j.date).split('-').reverse().map(x=>x.padStart(2,'0')).join('-');
      const raid=S.raids.find(r=>r.day===day);
      if (!raid){ log.push(`${j.title}: kein importierter Raid an diesem Tag, erst den Gargul-Export einlesen.`); continue; }
      const fresh=await applyRoster(raid.id, list, names);
      log.push(`${j.title}: ${info}${fresh.length?' Noch zuzuordnen (Reiter „Spieler“): '+fresh.join(', '):''}`);
    }catch(e){ console.error(e); log.push(`Event ${eid}: ${e.message}`); }
  }
  const out=$('#rh-log'); if (out) out.innerHTML=log.map(l=>`<p>${esc(l)}</p>`).join('');
}

/* ---------- Anwesenheit aus Warcraft Logs ---------- */
const LOGS = 'https://de.forever.warcraftlogs.com/guild/reports-list/843548';
// Lesezeichen: liest auf der Anwesenheits-Seite von Warcraft Logs die Tabelle und kopiert sie.
const BOOKMARKLET = 'javascript:' + encodeURIComponent(`(()=>{const t=[...document.querySelectorAll('table')].sort((a,b)=>b.rows.length-a.rows.length)[0];if(!t){alert('Keine Tabelle gefunden');return}const h=[...t.rows[0].cells].map(c=>c.innerText.replace(/\\s+/g,' ').trim());const days={},cls={};[...t.rows].slice(1).forEach(r=>{const n=r.cells[0].innerText.trim();cls[n]=r.cells[0].className.trim().toLowerCase();[...r.cells].slice(2).forEach((c,i)=>{if(/present|bench/.test(c.className))(days[h[i+2]]||=[]).push(n)})});const s=JSON.stringify({wcl:days,cls});navigator.clipboard.writeText(s).then(()=>alert('Anwesenheit kopiert. Jetzt auf der Loot-Seite unter Verwaltung einfügen.'),()=>prompt('Bitte kopieren:',s))})()`);
async function applyLogs(text){
  let data; try { data=JSON.parse(text); if (!data.wcl) throw 0; } catch { toast('Das ist kein Export vom Lesezeichen.'); return; }
  const byRaid=new Map(), skipped=[], out=[];
  for (const [col,names] of Object.entries(data.wcl)){
    const m=col.match(/(\d{1,2})[\/.](\d{1,2})/); if (!m) continue;
    const md=`${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    const raid=S.raids.filter(r=>r.day.slice(5)===md).sort((a,b)=>b.day.localeCompare(a.day))[0];
    if (!raid){ skipped.push(col); continue; }
    if (!byRaid.has(raid.id)) byRaid.set(raid.id,new Set());
    names.forEach(n=>byRaid.get(raid.id).add(n));
  }
  const known=charNames();
  for (const [id,names] of byRaid){
    let added, removed, loot, total, day;
    await edit(id, r=>{
      added=[]; removed=[]; loot=[]; day=r.day;
      const here=new Set();
      for (const n of names){
        const pool=[...Object.keys(r.roster), ...known];
        const k=pool.find(x=>key(x)===key(n)) || pool.find(x=>String(S.members[x]?.alias||'').split(',').some(a=>key(a)===key(n))) || n;
        here.add(k);
        const p=r.roster[k], c=data.cls?.[n];
        if (!p){ r.roster[k]={present:true, src:'log', manual:true, ...(c?{cls:c}:{})}; added.push(k); continue; }
        if (!p.present) added.push(k);
        p.present=true; p.manual=true; delete p.note; if (!p.cls && c) p.cls=c;
      }
      // Wer Loot bekommen hat, war da, auch wenn das Log ihn nicht kennt.
      const winners=new Set(Object.values(r.awards||{}).filter(a=>!a.del && a.roll!=='DE').map(a=>a.w));
      for (const [k,p] of Object.entries(r.roster)){
        if (here.has(k)) continue;
        if (winners.has(k)){ loot.push(k); continue; }
        if (p.present){ removed.push(k); p.present=false; p.note='nicht im Log'; }
        p.manual=true;
      }
      total=Object.values(r.roster).filter(p=>p.present).length;
      return r;
    });
    out.push(`${niceDay(day)}: ${total} dabei.${added.length?' Neu dabei: '+added.join(', ')+'.':''}${removed.length?' Nicht im Log, abgehakt: '+removed.join(', ')+'.':''}${loot.length?' Mit Loot, aber nicht im Log (bleibt dabei): '+loot.join(', ')+'.':''}`);
  }
  if (skipped.length) out.push('Ohne importierten Raid an dem Tag: '+skipped.join(', '));
  const el=$('#wcl-log'); if (el) el.innerHTML=out.map(l=>`<p>${esc(l)}</p>`).join('');
}

/* ---------- Dialoge ---------- */
// Klick neben das Popup schließt es. Nur wenn Drücken UND Loslassen außen waren (nicht beim Markieren von Text).
const outside = e => { if (e.target!==dlg) return false; const b=dlg.getBoundingClientRect(); return e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom; };
let downOutside=false;
dlg.addEventListener('mousedown', e=>{ downOutside=outside(e); });
dlg.addEventListener('click', e=>{ if (downOutside && outside(e)) dlg.close(); downOutside=false; });
function openDlg(html){ dlg.innerHTML=html+'<div class="bar" style="margin:14px 0 0"><button data-act="close">Schließen</button></div>'; dlg.showModal(); window.$WowheadPower?.refreshLinks?.(); applySort(dlg); }
// Würfe auf Items, die am Ende jemand anderes bekommen hat (nur Main und Off Spec, kein Passen).
function lostRolls(chars){
  const mine=new Set(chars), out=[], had={};
  const raids=sortedRaids().filter(r=>S.size==='all' || String(r.size)===S.size);
  for (const r of raids) for (const a of awardsOf(r)) if (a.roll!=='DE' && mine.has(a.w)) had[a.item]=r.day;
  for (const r of raids){
    const seen=new Set();
    for (const a of awardsOf(r)){
      const own=(a.rolls||[]).filter(x=>mine.has(x.p) && (x.c==='MS'||x.c==='OS'));
      if (!own.length || mine.has(a.w)) continue;
      // Selbst bekommen und später weitergetauscht ist nicht „verloren“.
      if (mine.has(a.orig)) continue;
      // Gleiches Item am selben Abend mehrfach: nur einmal zeigen, und gar nicht, wenn man eines davon bekam.
      if (seen.has(a.item) || awardsOf(r).some(b=>b.item===a.item && b.roll!=='DE' && mine.has(b.w))) continue;
      seen.add(a.item);
      const best=[...own].sort((x,y)=>x.c.localeCompare(y.c) || y.a-x.a)[0];
      const win=(a.rolls||[]).filter(x=>x.p===a.w).sort((x,y)=>y.a-x.a)[0];
      out.push({a, day:r.day, best, win, later: had[a.item]>r.day});
    }
  }
  return out.reverse();
}
const lostTable = lost => `<h3>Gewürfelt, aber nicht bekommen</h3>${lost.length?`<div class="scroll"><table class="items" data-t="lost"><thead><tr><th>Item</th><th>Eigener Wurf</th><th>Ging an</th><th>Raid</th></tr></thead><tbody>${lost.map(l=>`<tr>
    <td>${itemLink(l.a)}${l.later?' <span class="pill ok">später bekommen</span>':''}</td>
    <td data-v="${l.best.c} ${Number(l.best.a)}">${l.best.c==='OS'?'Off Spec':'Main Spec'} ${Number(l.best.a)}</td>
    <td>${l.a.roll==='DE'?'<span class="muted">entzaubert</span>':`<span class="c-${classOf(l.a.w)}">${esc(l.a.w)}</span>${l.win?` <span class="muted">(${l.win.c==='OS'?'OS':l.win.c==='MS'?'MS':esc(l.win.c)} ${Number(l.win.a)})</span>`:''}`}</td>
    <td class="muted" data-v="${esc(l.day)}">${esc(niceDay(l.day))}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">Keine verlorenen Würfe.</p>'}`;

// Forever hat keine Realms: die Armory-Adresse besteht aus Vor- und Nachname.
const armoryUrl = n => 'https://worldofwarcraft.blizzard.com/de-de/forever/eu/armory/character/'+encodeURIComponent(n.trim().toLowerCase().replace(/\s+/g,'-'));
const armoryLinks = chars => { const full=chars.filter(c=>c.trim().includes(' '));
  return full.length?`<p>${full.map(c=>`<a href="${armoryUrl(c)}" target="_blank" rel="noopener">Armory: ${esc(c)} ↗</a>`).join(' · ')}</p>`:''; };

function memberDlg(name){
  const m=stats().find(x=>x.name===name || x.chars.includes(name)) || {items:[],attended:0,ms:0,os:0,streak:0};
  const pr=profileOf(name), others=charNames().filter(c=>c!==name && !pr?.chars.includes(c)).sort((a,b)=>a.localeCompare(b,'de'));
  const dns=[...new Set(Object.values(S.links).filter(l=>pr && l.pid===pr.id).map(l=>l.dn))];
  const cls=classOf(name), mm=S.members[name]||{};
  const specOpts=v=>'<option value="">–</option>'+(SPECS[cls]||[]).map(s=>`<option ${s===v?'selected':''}>${s}</option>`).join('');
  openDlg(`<h2 style="margin-top:0" class="c-${cls}">${esc(name)}</h2>
    <p class="muted">${CLASS[cls]||'Klasse unbekannt'} · ${m.attended} Raids dabei · ${m.ms} Main Spec · ${m.os} Off Spec ${streakPill(m)}</p>
    ${S.editor?`<div class="bar"><label>Klasse <select id="m-cls"><option value="">automatisch</option>${Object.entries(CLASS).map(([k,v])=>`<option value="${k}" ${mm.cls===k?'selected':''}>${v}</option>`).join('')}</select></label>
      <label>Main <select id="m-main">${specOpts(mm.main)}</select></label><label>Off <select id="m-off">${specOpts(mm.off)}</select></label>
      <label>Discord-Name <input id="m-alias" value="${esc(mm.alias||'')}" placeholder="falls abweichend"></label>
      <button class="primary" data-act="m-save" data-name="${esc(name)}">Speichern</button></div>`:`<p>Main / Off Spec: ${specText(name)}</p>`}
    ${armoryLinks(pr?.chars||[name])}
    <h3>Spielerprofil</h3>
    <p>${(pr?.chars||[name]).map(c=>`<span class="who c-${classOf(c)}">${who(c)}${S.editor&&pr&&pr.chars.length>1?` <button data-act="pf-del" data-name="${esc(c)}" title="Aus dem Profil lösen">×</button>`:''}</span>`).join(' ')}</p>
    ${S.editor?`<div class="bar"><label>Spielername <input id="pf-name" value="${esc(pr?.name||name)}"></label><button data-act="pf-name" data-name="${esc(name)}">Umbenennen</button></div>
      <div class="bar"><label>Twink zuordnen <select id="pf-char"><option value="">–</option>${others.map(c=>`<option>${esc(c)}</option>`).join('')}</select></label>
      <input id="pf-new" placeholder="oder neuer Charaktername" aria-label="Neuer Charaktername"><button data-act="pf-add" data-name="${esc(name)}">Zuordnen</button></div>
      <p class="muted">Discord: ${dns.length?esc(dns.join(', ')):'noch nicht verknüpft'}</p>`:''}
    <p><a href="https://wowtbc.gg/" target="_blank" rel="noopener">BiS-Listen auf wowtbc.gg</a></p>
    <h3>Bekommen</h3>
    <table class="items" data-t="items"><thead><tr><th>Item</th><th>Art</th><th>Raid</th></tr></thead><tbody>${[...m.items].reverse().map(a=>`<tr><td>${a.bis?'★ ':''}${itemLink(a)}</td><td>${a.roll==='OS'?'Off Spec':'Main Spec'}</td><td class="muted" data-v="${esc(a.raid.day)}">${esc(niceDay(a.raid.day))}</td></tr>`).join('')||'<tr><td class="muted">Noch keine Items.</td></tr>'}</tbody></table>
    ${lostTable(lostRolls(pr?.chars||[name]))}`);
}
function awardDlg(rid,id){
  const r=S.raids.find(x=>x.id===rid), a=r.awards[id];
  const names=Object.keys(r.roster).sort((x,y)=>x.localeCompare(y,'de'));
  if (a.roll!=='DE' && !names.includes(a.w)) names.push(a.w);
  openDlg(`<h2 style="margin-top:0">${esc(a.name)}</h2>
    <div class="bar"><label>Empfänger <select id="a-w">${names.map(n=>`<option ${n===a.w?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
    <label>Art <select id="a-roll"><option value="MS">Main Spec</option><option value="OS">Off Spec</option><option value="DE">entzaubert</option></select></label>
    <label><input type="checkbox" id="a-bis" ${a.bis?'checked':''}> BiS</label>
    <label>Zählt als Loot <select id="a-counts"><option value="">automatisch</option><option value="1" ${a.counts===true?'selected':''}>ja</option><option value="0" ${a.counts===false?'selected':''}>nein</option></select></label></div>
    <div class="bar"><button class="primary" data-act="a-save" data-raid="${esc(rid)}" data-id="${esc(id)}">Speichern</button>
    <button data-act="a-del" data-raid="${esc(rid)}" data-id="${esc(id)}">Eintrag ausblenden</button></div>`);
  $('#a-roll').value=a.roll;
}
function raidDlg(rid){
  const r=S.raids.find(x=>x.id===rid);
  openDlg(`<h2 style="margin-top:0">${esc(niceDay(r.day))}</h2>
    <div class="bar"><input id="r-title" aria-label="Raidname" value="${esc(r.title)}"><select id="r-size" aria-label="Raidgröße"><option value="20">20er</option><option value="40">40er</option></select>
      <button class="primary" data-act="r-save" data-raid="${esc(rid)}">Speichern</button></div>
    <h3>Kader ergänzen</h3><p class="muted">Raid-Helper-Link einfügen oder Namen, einer pro Zeile. Bei einem Link gilt die veröffentlichte Aufstellung, sonst die Anmeldungen.</p>
    <textarea id="r-roster" aria-label="Kader"></textarea>
    <div class="bar"><button data-act="r-roster" data-raid="${esc(rid)}">Kader übernehmen</button></div>
    <h3>Aus diesem Kader entfernen</h3>
    <div class="bar"><select id="r-from" aria-label="Name">${Object.keys(r.roster).sort().map(n=>`<option>${esc(n)}</option>`).join('')}</select>
      <button data-act="r-remove" data-raid="${esc(rid)}">Entfernen</button></div>
    <p class="muted">Namen zusammenlegen geht im Reiter <a href="#spieler" data-act="close">Spieler</a>.</p>`);
  $('#r-size').value=String(r.size);
}
function rollsDlg(rid,id){
  const a=S.raids.find(x=>x.id===rid).awards[id];
  openDlg(`<h2 style="margin-top:0">${esc(a.name)}</h2><table data-t="rolls"><thead><tr><th>Spieler</th><th>Art</th><th>Wurf</th></tr></thead><tbody>${[...a.rolls].sort((x,y)=>x.c.localeCompare(y.c)||y.a-x.a).map(x=>`<tr><td class="c-${esc(x.k)}">${esc(x.p)}</td><td>${x.c==='OS'?'Off Spec':x.c==='MS'?'Main Spec':esc(x.c)}</td><td>${Number(x.a)}</td></tr>`).join('')}</tbody></table>`);
}
function discordText(){
  const care=stats().filter(m=>m.streak>=2).sort((a,b)=>b.streak-a.streak);
  const url=location.origin+location.pathname;
  return care.length ? `**Im nächsten Raid gern bedenken** (mehrere Raids dabei, kein episches Main-Spec-Item):\n${care.map(m=>`• ${m.label} – ${m.streak} Raids`).join('\n')}\nAlle Infos: ${url}` : `Aktuell ist niemand mehrere Raids in Folge leer ausgegangen. Übersicht: ${url}`;
}

/* ---------- Ereignisse ---------- */
document.addEventListener('click', async ev=>{
  const b=ev.target.closest('[data-act]'); if(!b) return;
  const {act,name,raid,id,mail}=b.dataset;
  try{
    if (act==='login') await signInWithPopup(auth,new GoogleAuthProvider());
    else if (act==='logout') await signOut(auth);
    else if (act==='close') dlg.close();
    else if (act==='sp-mark' || act==='sp-unmark'){
      const v=special(), list=new Set(v.has[id]||[]); act==='sp-mark' ? list.add(name) : list.delete(name);
      await saveSpecial({items:v.items, has:{...v.has, [id]:[...list]}}); toast(act==='sp-mark' ? `${name} abgehakt.` : `Häkchen bei ${name} entfernt.`); }
    else if (act==='sp-add'){
      const sel=$('#sp-new'), v=special(); if (!sel.value) return;
      await saveSpecial({items:[...v.items,{id:Number(sel.value), name:sel.options[sel.selectedIndex].text}], has:v.has}); }
    else if (act==='sp-del'){ const v=special(); await saveSpecial({items:v.items.filter(i=>i.id!==Number(id)), has:v.has}); }
    else if (act==='member') memberDlg(name);
    else if (act==='rolls') rollsDlg(raid,id);
    else if (act==='discord'){ await navigator.clipboard.writeText(discordText()); toast('Kopiert. In Discord einfügen.'); }
    else if (act==='parse') showPreview();
    else if (act==='pf-add'){ const c=$('#pf-new').value.trim()||$('#pf-char').value; if(!c)return; await addChar(name,c); dlg.close(); memberDlg(name); render(); }
    else if (act==='pf-name'){ const v=$('#pf-name').value.trim(); if(!v)return; const id=await ensureProfile(name); await saveProfile(id,{...S.profiles[id], name:v}); toast('Gespeichert.'); render(); }
    else if (act==='pf-del'){ const p=profileOf(name); await saveProfile(p.id,{name:p.name, chars:p.chars.filter(c=>c!==name)}); dlg.close(); render(); toast('Aus dem Profil gelöst.'); }
    else if (act==='mg'){
      const src=$('#mg-src').value, dst=$('#mg-new').value.trim()||$('#mg-dst').value, twink=$('#mg-mode').value==='twink';
      if (!src || !dst || src===dst){ toast('Bitte zwei verschiedene Einträge wählen.'); return; }
      b.disabled=true; await mergePlayers(src,dst,twink); render(); toast(`${src} gehört jetzt zu ${dst}.`);
    }
    else if (act==='ln-del'){ const l=S.links[b.dataset.uid]; await saveLink(b.dataset.uid,{dn:l.dn, pid:null}); render(); toast('Verknüpfung gelöst.'); }
    else if (act==='wcl'){ b.disabled=true; await applyLogs($('#wcl').value); b.disabled=false; }
    else if (act==='rh-fetch'){ b.disabled=true; await fetchRosters($('#rh-links').value); b.disabled=false; }
    else if (act==='import'){ b.disabled=true; await doImport(); }
    else if (act==='presence') await edit(raid, r=>{ r.roster[name].present=!r.roster[name].present; r.roster[name].manual=true; return r; });
    else if (act==='award') awardDlg(raid,id);
    else if (act==='raid-edit') raidDlg(raid);
    else if (act==='a-save'){
      const w=$('#a-w').value, roll=$('#a-roll').value, bis=$('#a-bis').checked, c=$('#a-counts').value;
      await edit(raid, r=>{ const a=r.awards[id];
        if (roll!=='DE' && w!==a.w){ const orig=a.orig||a.w; a.w=w; a.wc=r.roster[w]?.cls||''; if (w===orig) delete a.orig; else if(!isDE(orig)) a.orig=orig; }
        a.roll=roll; a.bis=bis; if (c) a.counts=c==='1'; else delete a.counts; return r; });
      dlg.close(); toast('Gespeichert.');
    }
    else if (act==='a-del'){ await edit(raid, r=>{ r.awards[id].del=true; return r; }); dlg.close(); toast('Eintrag ausgeblendet.'); }
    else if (act==='r-save'){ const title=$('#r-title').value.trim()||'Raid', size=Number($('#r-size').value); await edit(raid, r=>({...r,title,size})); dlg.close(); }
    else if (act==='r-roster'){ await addRoster(raid,$('#r-roster').value); dlg.close(); }
    else if (act==='r-remove'){ const from=$('#r-from').value; await edit(raid, r=>{ delete r.roster[from]; return r; }); dlg.close(); toast('Aus dem Kader entfernt.'); }
    else if (act==='m-save'){ await setDoc(doc(db,'members',mid(name)),{cls:$('#m-cls').value,main:$('#m-main').value,off:$('#m-off').value,alias:$('#m-alias').value.trim()}); dlg.close(); toast('Gespeichert.'); }
    else if (act==='ed-add'){ const m=$('#ed-mail').value.trim().toLowerCase(); if(!/^\S+@\S+\.\S+$/.test(m)){toast('Bitte eine gültige E-Mail eingeben.');return;} await setDoc(doc(db,'editors',m),{added:Date.now()}); await loadEditors(); }
    else if (act==='ed-del'){ await deleteDoc(doc(db,'editors',mail)); await loadEditors(); }
  }catch(err){
    console.error(err);
    toast(err.code==='permission-denied'?'Dafür fehlt dir die Freischaltung.':'Das hat nicht geklappt: '+(err.code||err.message));
    b.disabled=false;
  }
});
document.addEventListener('change', e=>{ if(e.target.id==='mg-src' && e.target.value) $('#mg-mode').value=isReal(e.target.value)?'twink':'alias'; if(e.target.id==='f-by'){S.by=e.target.value;render();} if(e.target.id==='f-st'){S.st=e.target.value;render();} if(e.target.id==='f-roll'){S.roll=e.target.value;render();} if(e.target.id==='f-size'){S.size=e.target.value;render();} if(e.target.id==='f-cls'){S.cls=e.target.value;render();} });
document.addEventListener('input', e=>{ if(e.target.id==='f-q'){S.q=e.target.value;render();} });
document.addEventListener('toggle', e=>{ const id=e.target.dataset?.id; if(e.target.matches?.('details.raid')) e.target.open?S.open.add(id):S.open.delete(id); }, true);
addEventListener('hashchange', render);

/* ---------- Daten ---------- */
async function loadEditors(){ S.editors=(await getDocs(collection(db,'editors'))).docs.map(d=>d.id); S.owner=true; render(); }
let stopLinks;
onAuthStateChanged(auth, async user=>{
  stopLinks?.(); stopLinks=null; S.links={};
  S.user=user; S.editor=false; S.owner=false; S.editors=[];
  if (user){
    try { await loadEditors(); S.editor=true; }
    catch { try { S.editor=(await getDoc(doc(db,'editors',user.email.toLowerCase()))).exists(); } catch {} }
  }
  if (S.editor) stopLinks=onSnapshot(collection(db,'links'), s=>{ S.links=Object.fromEntries(s.docs.map(d=>[d.id,d.data()])); render(); }, e=>console.error(e));
  render();
});
const fail = err => { console.error(err); view.innerHTML='<p class="empty">Die Raid-Daten konnten nicht geladen werden. Bitte Seite neu laden.</p>'; };
onSnapshot(collection(db,'raids'), s=>{ S.raids=s.docs.map(d=>({id:d.id,...d.data()})); S.loaded=true; loadItems(); render(); }, fail);
onSnapshot(collection(db,'profiles'), s=>{ S.profiles=Object.fromEntries(s.docs.map(d=>[d.id,d.data()])); render(); }, fail);
onSnapshot(collection(db,'members'), s=>{ const all=Object.fromEntries(s.docs.map(d=>[unmid(d.id),d.data()])); S.special=all._special; delete all._special; S.members=all; render(); }, fail);
