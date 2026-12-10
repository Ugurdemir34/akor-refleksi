// ================= NOTA STUDYOSU =================
// Piyanodan calinan notalar porteye yazilir. Bir notaya dokunup suresi secilir;
// olcuye sigmayan sure bolunur ve bagla sonraki olcuye tasir, satirlar
// kendiliginden kirilir. Cizim VexFlow 4 (vendor/vexflow.min.js, ilk acilista yuklenir).
//
// Bu dosya KENDI KUTUSUNDADIR: disariya yalnizca window.Studyo acilir. CSS
// siniflari "sty-" on ekiyle yazilir (tek dosyada kisa ad cakismasi bu projede
// alti kez oldu). Ana uygulamadan yalnizca su adlar okunur, hepsi typeof korumali:
// outKind, midiSend, synthChord, previewing.
//
// SURE BIRIMI: 1 = otuzikilik. Tam 32, yarim 16, dortluk 8, sekizlik 4, onaltilik 2.
// Noktali = 1.5 kat. Olcu uzunlugu = pay * (32 / payda).
(function(){
'use strict';

const KAYIT='akor-studyo-v1';
const AKOR_MS=70;                  // bu kadar ms icinde gelen notalar ayni akora eklenir
const SURELER=[                    // palet: [birim, ad, kisayol]
  [32,'Tam','7'],[16,'Yarım','6'],[8,'Dörtlük','5'],[4,'Sekizlik','4'],[2,'On altılık','3']
];
// tek bir nota olarak yazilabilen uzunluklar (buyukten kucuge) ve VexFlow karsiligi
const PARCA=[[32,'w',0],[24,'h',1],[16,'h',0],[12,'q',1],[8,'q',0],[6,'8',1],[4,'8',0],[3,'16',1],[2,'16',0],[1,'32',0]];
const OLCULER=['2/4','3/4','4/4','6/8'];
const TONLAR=[                     // [VexFlow anahtari, isaret sayisi (+diyez/-bemol), ad]
  ['C',0,'Do majör · La minör'],
  ['G',1,'Sol majör · Mi minör'],['D',2,'Re majör · Si minör'],['A',3,'La majör · Fa# minör'],
  ['E',4,'Mi majör · Do# minör'],['B',5,'Si majör · Sol# minör'],['F#',6,'Fa# majör · Re# minör'],
  ['C#',7,'Do# majör · La# minör'],
  ['F',-1,'Fa majör · Re minör'],['Bb',-2,'Si♭ majör · Sol minör'],['Eb',-3,'Mi♭ majör · Do minör'],
  ['Ab',-4,'La♭ majör · Fa minör'],['Db',-5,'Re♭ majör · Si♭ minör'],['Gb',-6,'Sol♭ majör · Mi♭ minör'],
  ['Cb',-7,'Do♭ majör · La♭ minör']
];
const HARF='cdefgab', HARF_PC=[0,2,4,5,7,9,11];
const DIYEZ_SIRA='fcgdaeb', BEMOL_SIRA='beadgcf';

// ---------- durum ----------
let D=yukle();                     // {ad, olcu, anahtar, ton, tempo, ev:[{p:[midi], u:birim}]}
let sec=-1;                        // secili olay (dizin), -1 = yok
let sure=8, nokta=false;           // siradaki notanin suresi
let gecmis=[];                     // geri al icin JSON kopyalar
let acik=false, sonEkleme=0, calan=-1, calZaman=[], kok=null, cizimKutu=null, vexYukleniyor=null;
let isabet=[];                     // dokunma icin cizilen nota kutulari
let silOnay=0;

function bos(){ return {ad:'', olcu:'4/4', anahtar:'treble', ton:'C', tempo:80, ev:[]}; }
function yukle(){
  try{ const d=JSON.parse(localStorage.getItem(KAYIT)); if(d && Array.isArray(d.ev)) return Object.assign(bos(),d); }catch(e){}
  return bos();
}
function kaydet(){ try{ localStorage.setItem(KAYIT, JSON.stringify(D)); }catch(e){} }
function anlik(){ gecmis.push(JSON.stringify(D)); if(gecmis.length>150) gecmis.shift(); }
function geriAl(){ if(!gecmis.length) return; D=JSON.parse(gecmis.pop()); if(sec>=D.ev.length) sec=D.ev.length-1; kaydet(); ciz(); }

const olcuBoy=()=>{ const [p,q]=D.olcu.split('/').map(Number); return p*(32/q); };

// ---------- yazim: midi -> VexFlow anahtari ----------
function tonHaritasi(){
  const n=(TONLAR.find(t=>t[0]===D.ton)||TONLAR[0])[1];
  const isaret={};                               // harf -> +1/-1
  if(n>0) for(let i=0;i<n;i++) isaret[DIYEZ_SIRA[i]]=1;
  if(n<0) for(let i=0;i<-n;i++) isaret[BEMOL_SIRA[i]]=-1;
  const pcAd={};                                 // pc -> [harf, isaret] (tonun kendi sesleri)
  for(let i=0;i<7;i++){ const h=HARF[i], a=isaret[h]||0; pcAd[((HARF_PC[i]+a)%12+12)%12]=[h,a]; }
  return {n,pcAd};
}
function yaz(m,th){
  const pc=((m%12)+12)%12;
  let h,a;
  if(th.pcAd[pc]) [h,a]=th.pcAd[pc];
  else{
    const dogal=HARF_PC.indexOf(pc);
    if(dogal>=0){ h=HARF[dogal]; a=0; }
    else if(th.n>=0){ h=HARF[HARF_PC.indexOf(pc-1)]; a=1; }
    else { h=HARF[HARF_PC.indexOf((pc+1)%12)]; a=-1; }
  }
  const okt=Math.floor((m-a)/12)-1;
  return h+(a>0?'#':a<0?'b':'')+'/'+okt;
}
const NOTA_TR={c:'Do',d:'Re',e:'Mi',f:'Fa',g:'Sol',a:'La',b:'Si'};
function adTr(m){ const k=yaz(m,tonHaritasi()); const [hh,o]=k.split('/'); return NOTA_TR[hh[0]]+(hh[1]==='#'?'#':hh[1]==='b'?'♭':'')+o; }

// ---------- uzunlugu yazilabilir parcalara bol ----------
function parcala(u){ const r=[]; for(const [b,d,n] of PARCA){ while(u>=b){ r.push({u:b,d,n}); u-=b; } } return r; }

// Olaylari olculere dagit. Sigmayan kisim bolunur, parcalar bagla baglanir.
function olculeriKur(){
  const L=olcuBoy(), olc=[[]];
  let poz=0;
  D.ev.forEach((e,i)=>{
    let kalan=e.u, ilk=true;
    while(kalan>0){
      const yer=L-(poz%L), al=Math.min(kalan,yer);
      parcala(al).forEach((pr,j,arr)=>{
        const son=(kalan-al===0) && j===arr.length-1;
        olc[olc.length-1].push({ev:i, u:pr.u, d:pr.d, n:pr.n, bagla:!son && e.p.length>0, ilk});
        ilk=false;
      });
      poz+=al; kalan-=al;
      if(poz%L===0) olc.push([]);
    }
  });
  // son olcunun bos kismi silik suslerle doldurulur (olcunun ne kadar yer kaldigini gosterir)
  const sonO=olc[olc.length-1], dolu=poz%L;
  if(dolu>0 || D.ev.length===0) parcala(L-dolu).forEach(pr=>sonO.push({ev:-1, u:pr.u, d:pr.d, n:pr.n, dolgu:true}));
  else if(olc.length>1 && sonO.length===0) olc.pop();
  return olc;
}

// ---------- VexFlow ----------
function vexYukle(){
  if(window.Vex) return Promise.resolve();
  if(vexYukleniyor) return vexYukleniyor;
  vexYukleniyor=new Promise((ok,hata)=>{
    const s=document.createElement('script'); s.src='vendor/vexflow.min.js';
    s.onload=()=>ok(); s.onerror=()=>hata(new Error('vexflow yüklenemedi'));
    document.head.appendChild(s);
  });
  return vexYukleniyor;
}

const RENK_SEC='#D9480F', RENK_CAL='#1971C2', RENK_DOLGU='#B8B2A6';
function notalariKur(olcu,th,isaretle){
  const VF=Vex.Flow, cl=D.anahtar;
  const notlar=olcu.map(pc=>{
    const ev=pc.ev>=0? D.ev[pc.ev] : null;
    const sus=!ev || !ev.p.length;
    const keys= sus? [cl==='bass'?'d/3':'b/4'] : ev.p.slice().sort((a,b)=>a-b).map(m=>yaz(m,th));
    const sn=new VF.StaveNote({clef:cl, keys, duration:pc.d+(pc.n?'d':'')+(sus?'r':''), auto_stem:true});
    if(pc.n) VF.Dot.buildAndAttach([sn],{all:true});
    if(isaretle){
      let renk=null;
      if(pc.dolgu) renk=RENK_DOLGU;
      else if(pc.ev===calan) renk=RENK_CAL;
      else if(pc.ev===sec) renk=RENK_SEC;
      if(renk) sn.setStyle({fillStyle:renk, strokeStyle:renk});
    }
    return sn;
  });
  const [p,q]=D.olcu.split('/').map(Number);
  const ses=new VF.Voice({num_beats:p, beat_value:q}).setMode(VF.Voice.Mode.SOFT);
  ses.addTickables(notlar);
  try{ VF.Accidental.applyAccidentals([ses], D.ton); }catch(e){}
  let kirisler=[];
  try{
    const gercek=notlar.filter((n,i)=>!olcu[i].dolgu);
    kirisler=VF.Beam.generateBeams(gercek,{groups:VF.Beam.getDefaultBeamGroups(D.olcu)});
  }catch(e){}
  return {notlar, ses, kirisler};
}

function basGenislik(ilkSatir){
  const VF=Vex.Flow, s=new VF.Stave(0,0,400);
  s.addClef(D.anahtar).addKeySignature(D.ton); if(ilkSatir) s.addTimeSignature(D.olcu);
  return s.getNoteStartX()-s.getX()+6;
}

function ciz(){
  if(!kok || !window.Vex) return;
  arayuzYaz();
  const VF=Vex.Flow, kap=kok.querySelector('.sty-nota');
  const W=Math.max(320, kap.clientWidth-8);
  const th=tonHaritasi(), olc=olculeriKur();

  // 1) her olcunun dogal genisligi
  const dogal=olc.map(o=>{
    const k=notalariKur(o,th,false);
    const f=new VF.Formatter(); f.joinVoices([k.ses]);
    let mw=40; try{ mw=f.preCalculateMinTotalWidth([k.ses]); }catch(e){}
    // sure tabanli pay: uzun nota daha cok yer alir (yoksa yarimlik olculer
    // ezilir, sekizlikli olculer sisip gorunur). Notanin cizim payi alt sinirdir.
    const sureli=o.reduce((t,p)=>t+18+10*Math.sqrt(p.u),0)+20;
    return Math.max(70, mw*1.2+28, sureli);
  });
  // 2) satirlara dagit
  const bas1=basGenislik(true), basN=basGenislik(false);
  const satirlar=[]; let sat=null;
  dogal.forEach((w,i)=>{
    if(!sat || sat.top + w > W){
      const b= satirlar.length===0? bas1 : basN;
      sat={olc:[], gen:[], top:b, bas:b}; satirlar.push(sat);
    }
    sat.olc.push(i); sat.gen.push(w); sat.top+=w;
  });
  // 3) satirlari genislige yay (son satir yalnizca doluysa)
  satirlar.forEach((s,si)=>{
    const son= si===satirlar.length-1;
    const ic=s.gen.reduce((a,b)=>a+b,0), bosluk=W-s.bas-ic;
    if(!son || ic+s.bas > W*0.7){ s.gen=s.gen.map(g=>g+bosluk*g/ic); }
  });

  const SATIR_H=128, UST=38;
  kap.innerHTML='';
  const r=new VF.Renderer(kap, VF.Renderer.Backends.SVG);
  r.resize(W+8, UST+satirlar.length*SATIR_H+20);
  const ctx=r.getContext();
  isabet=[];
  const notaHaritasi=[];          // [olcu][parca] -> {nota, satir}
  satirlar.forEach((s,si)=>{
    let x=4; const y=UST+si*SATIR_H-30;
    s.olc.forEach((oi,k)=>{
      const w=s.gen[k] + (k===0? s.bas : 0);
      const st=new VF.Stave(x,y,w);
      if(k===0){ st.addClef(D.anahtar).addKeySignature(D.ton); if(si===0) st.addTimeSignature(D.olcu); }
      if(si===satirlar.length-1 && k===s.olc.length-1) st.setEndBarType(VF.Barline.type.END);
      st.setContext(ctx).draw();
      const kk=notalariKur(olc[oi],th,true);
      try{ new VF.Formatter().joinVoices([kk.ses]).formatToStave([kk.ses], st); }catch(e){}
      kk.ses.draw(ctx,st);
      kk.kirisler.forEach(b=>b.setContext(ctx).draw());
      notaHaritasi[oi]=kk.notlar.map(n=>({n, satir:si}));
      kk.notlar.forEach((n,j)=>{
        const pc=olc[oi][j]; if(pc.dolgu) return;
        let nx=0; try{ nx=n.getAbsoluteX(); }catch(e){}
        isabet.push({ev:pc.ev, x:nx+6, y0:st.getYForLine(0)-34, y1:st.getYForLine(4)+34, satir:si});
      });
      x+=w;
    });
  });
  // 4) baglar (satir sonunda ikiye bolunur)
  const duz=[]; olc.forEach((o,oi)=>o.forEach((pc,j)=>duz.push({pc, h:notaHaritasi[oi]&&notaHaritasi[oi][j]})));
  duz.forEach((d,i)=>{
    if(!d.pc.bagla || !d.h) return;
    const s=duz[i+1]; if(!s || !s.h || s.pc.ev!==d.pc.ev) return;
    const idx=D.ev[d.pc.ev].p.map((_,k)=>k);
    try{
      if(d.h.satir===s.h.satir) new VF.StaveTie({first_note:d.h.n,last_note:s.h.n,first_indices:idx,last_indices:idx}).setContext(ctx).draw();
      else{
        new VF.StaveTie({first_note:d.h.n,last_note:null,first_indices:idx,last_indices:idx}).setContext(ctx).draw();
        new VF.StaveTie({first_note:null,last_note:s.h.n,first_indices:idx,last_indices:idx}).setContext(ctx).draw();
      }
    }catch(e){}
  });
  cizimKutu={satirlar:satirlar.length};
}

// ---------- duzenleme ----------
function olayEkle(p){
  anlik();
  const u=Math.round(sure*(nokta?1.5:1));
  D.ev.push({p, u}); sec=D.ev.length-1; kaydet(); ciz(); kaydir();
}
function sureUygula(b){
  sure=b;
  if(sec>=0 && D.ev[sec]){ anlik(); D.ev[sec].u=Math.round(b*(nokta?1.5:1)); kaydet(); }
  ciz();
}
function noktaDegis(){
  nokta=!nokta;
  if(sec>=0 && D.ev[sec]){ anlik(); D.ev[sec].u=Math.round(sure*(nokta?1.5:1)); kaydet(); }
  ciz();
}
function susEkle(){
  if(sec>=0 && D.ev[sec] && D.ev[sec].p.length){ anlik(); D.ev[sec].p=[]; kaydet(); ciz(); return; }
  olayEkle([]);
}
function sil(){
  const i= sec>=0? sec : D.ev.length-1; if(i<0) return;
  anlik(); D.ev.splice(i,1); sec=Math.min(i,D.ev.length-1); if(D.ev.length===0) sec=-1; kaydet(); ciz();
}
function kaydirPerde(d){
  if(sec<0||!D.ev[sec]||!D.ev[sec].p.length) return;
  anlik(); D.ev[sec].p=D.ev[sec].p.map(m=>Math.max(21,Math.min(108,m+d))); kaydet(); ciz();
  sesCal(D.ev[sec].p,300);
}
function secimDegis(i){
  sec=i;
  if(sec>=0 && D.ev[sec]){                         // paletin durumu secili notayi gostersin
    const u=D.ev[sec].u, duz=SURELER.find(s=>s[0]===u), nok=SURELER.find(s=>s[0]*1.5===u);
    if(duz){ sure=u; nokta=false; } else if(nok){ sure=nok[0]; nokta=true; }
    if(D.ev[sec].p.length) sesCal(D.ev[sec].p,350);
  }
  ciz();
}
function kaydir(){
  const k=kok&&kok.querySelector('.sty-kaydir'); if(!k) return;
  const s=isabet.filter(b=>b.ev===sec).pop(); if(!s) return;
  const y=s.y1; if(y>k.scrollTop+k.clientHeight-20 || y<k.scrollTop) k.scrollTop=Math.max(0,y-k.clientHeight/2);
}

// ---------- ses ----------
function cikis(){ try{ return typeof outKind==='function'? outKind() : 'synth'; }catch(e){ return 'synth'; } }
let kilitZ=null;
function sesCal(p,ms){
  const k=cikis(); if(k==='off'||!p.length) return;
  // piyanoya gonderilen ses geri donup yeni nota sanilmasin
  if(!calZaman.length){ onizlemeKilidi(true); clearTimeout(kilitZ); kilitZ=setTimeout(()=>{ if(!calZaman.length) onizlemeKilidi(false); }, ms+120); }
  if(k==='midi' && typeof midiSend==='function'){
    p.forEach(m=>midiSend([0x90,m,80]));
    setTimeout(()=>p.forEach(m=>midiSend([0x80,m,0])), ms);
  } else if(typeof synthChord==='function') synthChord(p,ms);
}
function onizlemeKilidi(v){ try{ previewing=v; }catch(e){} }
function cal(){
  if(calZaman.length){ durdur(); return; }
  if(!D.ev.length) return;
  const birim=60000/D.tempo/8;
  let t=0; const bas=Math.max(0,sec);
  onizlemeKilidi(true);
  for(let i=bas;i<D.ev.length;i++){
    const e=D.ev[i], ms=e.u*birim, ii=i;
    calZaman.push(setTimeout(()=>{ calan=ii; ciz(); sesCal(e.p, ms*0.92); }, t));
    t+=ms;
  }
  calZaman.push(setTimeout(()=>durdur(), t+80));
  arayuzYaz();
}
function durdur(){
  calZaman.forEach(clearTimeout); calZaman=[]; calan=-1; onizlemeKilidi(false); ciz();
}

// ---------- piyanodan giris ----------
function midi(basildi,n){
  if(!acik || !basildi) return;
  if(calZaman.length) return;                      // calarken piyanonun yankisi yazilmaz
  try{ if(previewing) return; }catch(e){}
  const t=performance.now();
  const son=D.ev[D.ev.length-1];
  if(son && son.p.length && t-sonEkleme<AKOR_MS && sec===D.ev.length-1){
    if(!son.p.includes(n)){ son.p.push(n); kaydet(); ciz(); }
    return;
  }
  sonEkleme=t;
  olayEkle([n]);
}

// ---------- arayuz ----------
function ikon(u){
  // basit nota ikonu: bas + sap + bayrak
  const bos=u>=16, sap=u<32, bayrak=u===4?1:u===2?2:0;
  let s='<svg viewBox="0 0 28 40" aria-hidden="true"><ellipse cx="10" cy="31" rx="6.2" ry="4.4" transform="rotate(-22 10 31)" '+
        (bos?'fill="none" stroke="currentColor" stroke-width="2"':'fill="currentColor"')+'/>';
  if(sap) s+='<path d="M15.6 29.5V5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
  for(let i=0;i<bayrak;i++) s+='<path d="M15.6 '+(5+i*7)+'c1 5 9 6 7 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
  return s+'</svg>';
}
function kur(){
  if(kok) return;
  const st=document.createElement('style'); st.textContent=CSS; document.head.appendChild(st);
  kok=document.createElement('section'); kok.className='sty'; kok.id='studyo'; kok.hidden=true;
  kok.innerHTML=
  '<div class="sty-ust">'+
    '<button type="button" class="sty-dugme sty-geri" data-is="kapat" title="Ana ekrana dön">‹ Ana ekran</button>'+
    '<input class="sty-ad" maxlength="60" placeholder="Başlıksız" aria-label="Parçanın adı">'+
    '<label class="sty-alan">Ölçü<select data-ayar="olcu">'+OLCULER.map(o=>'<option>'+o+'</option>').join('')+'</select></label>'+
    '<label class="sty-alan">Anahtar<select data-ayar="anahtar"><option value="treble">Sol</option><option value="bass">Fa</option></select></label>'+
    '<label class="sty-alan">Ton<select data-ayar="ton">'+TONLAR.map(t=>'<option value="'+t[0]+'">'+t[2]+'</option>').join('')+'</select></label>'+
    '<label class="sty-alan">Tempo<input type="number" data-ayar="tempo" min="30" max="240" step="5"></label>'+
  '</div>'+
  '<div class="sty-palet">'+
    SURELER.map(s=>'<button type="button" class="sty-sure" data-sure="'+s[0]+'" title="'+s[1]+' ('+s[2]+')">'+ikon(s[0])+'<span>'+s[1]+'</span></button>').join('')+
    '<button type="button" class="sty-sure" data-is="nokta" title="Noktalı (.)"><b class="sty-nok">•</b><span>Noktalı</span></button>'+
    '<button type="button" class="sty-sure" data-is="sus" title="Sus (0)"><b class="sty-nok">𝄽</b><span>Sus</span></button>'+
    '<span class="sty-ayrac"></span>'+
    '<button type="button" class="sty-dugme" data-is="cal">▶ Çal</button>'+
    '<button type="button" class="sty-dugme" data-is="geri">↶ Geri al</button>'+
    '<button type="button" class="sty-dugme" data-is="sil">⌫ Sil</button>'+
    '<button type="button" class="sty-dugme sty-tehlike" data-is="temizle">Hepsini sil</button>'+
  '</div>'+
  '<div class="sty-bilgi"></div>'+
  '<div class="sty-kaydir"><div class="sty-kagit"><div class="sty-baslik"></div><div class="sty-nota"></div></div></div>';
  document.body.appendChild(kok);

  kok.addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b) return;
    if(b.dataset.sure) return sureUygula(+b.dataset.sure);
    const is=b.dataset.is;
    if(is==='kapat') return kapat();
    if(is==='nokta') return noktaDegis();
    if(is==='sus') return susEkle();
    if(is==='cal') return cal();
    if(is==='geri') return geriAl();
    if(is==='sil') return sil();
    if(is==='temizle'){
      if(Date.now()-silOnay>3000){ silOnay=Date.now(); b.textContent='Emin misin? Tekrar bas'; setTimeout(()=>{ b.textContent='Hepsini sil'; },3000); return; }
      silOnay=0; anlik(); D.ev=[]; sec=-1; kaydet(); b.textContent='Hepsini sil'; ciz();
    }
  });
  kok.addEventListener('change',e=>{
    const a=e.target.dataset.ayar; if(!a) return;
    anlik(); D[a]= a==='tempo'? Math.max(30,Math.min(240,+e.target.value||80)) : e.target.value; kaydet(); ciz();
  });
  const ad=kok.querySelector('.sty-ad');
  ad.addEventListener('input',()=>{ D.ad=ad.value; kaydet(); kok.querySelector('.sty-baslik').textContent=D.ad||''; });
  // notaya dokun -> sec
  kok.querySelector('.sty-nota').addEventListener('pointerdown',e=>{
    const kap=e.currentTarget, rr=kap.getBoundingClientRect();
    const x=e.clientX-rr.left, y=e.clientY-rr.top;
    const ayni=isabet.filter(b=>y>=b.y0 && y<=b.y1);
    let en=null, ed=1e9;
    ayni.forEach(b=>{ const d=Math.abs(b.x-x); if(d<ed){ ed=d; en=b; } });
    secimDegis(en && ed<34 ? en.ev : -1);
  });
  document.addEventListener('keydown',tus,true);
  if(window.ResizeObserver) new ResizeObserver(()=>{ if(acik) ciz(); }).observe(kok.querySelector('.sty-kaydir'));
}
function tus(e){
  if(!acik) return;
  if(document.querySelector('.sheet.open') || document.querySelector('.modal.open')) return;
  const yaziyor=['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName);
  if(e.key==='Escape'){ if(sec>=0){ secimDegis(-1); e.stopPropagation(); } return; }
  if(yaziyor) return;
  const k=e.key; let ok=true;
  if((e.ctrlKey||e.metaKey) && k.toLowerCase()==='z') geriAl();
  else if(k==='Delete'||k==='Backspace') sil();
  else if(k==='ArrowLeft') secimDegis(sec<0? D.ev.length-1 : Math.max(0,sec-1));
  else if(k==='ArrowRight') secimDegis(sec<0? -1 : (sec+1<D.ev.length? sec+1 : -1));
  else if(k==='ArrowUp') kaydirPerde(e.shiftKey?12:1);
  else if(k==='ArrowDown') kaydirPerde(e.shiftKey?-12:-1);
  else if(k==='.') noktaDegis();
  else if(k==='0') susEkle();
  else if(k===' ') cal();
  else { const s=SURELER.find(x=>x[2]===k); if(s) sureUygula(s[0]); else ok=false; }
  if(ok){ e.preventDefault(); e.stopPropagation(); }
}
function arayuzYaz(){
  if(!kok) return;
  kok.querySelectorAll('[data-sure]').forEach(b=>b.classList.toggle('on', +b.dataset.sure===sure));
  kok.querySelector('[data-is="nokta"]').classList.toggle('on', nokta);
  kok.querySelector('[data-is="cal"]').textContent= calZaman.length? '■ Durdur' : '▶ Çal';
  kok.querySelectorAll('[data-ayar]').forEach(i=>{ if(document.activeElement!==i) i.value=D[i.dataset.ayar]; });
  const ad=kok.querySelector('.sty-ad'); if(document.activeElement!==ad) ad.value=D.ad||'';
  kok.querySelector('.sty-baslik').textContent=D.ad||'';
  const bilgi=kok.querySelector('.sty-bilgi');
  let piyano=false; try{ piyano= typeof midiOn==='function' && midiOn(); }catch(e){}
  const sn= sec>=0 && D.ev[sec];
  bilgi.innerHTML= sn
    ? '<b>Seçili:</b> '+(sn.p.length? sn.p.slice().sort((a,b)=>a-b).map(adTr).join(' + ') : 'sus')+
      ' — süresini yukarıdan seç. Ok tuşları: yandaki notaya geç, ↑↓ perdeyi değiştir. Boş yere dokununca seçim kalkar.'
    : (piyano? 'Piyanoda çal, notalar sona eklenir. ' : '<b>Piyano bağlı değil</b> — üstteki bağlantı düğmesinden bağla. ')+
      'Bir notaya dokun, süresini yukarıdan seç. Ölçüye sığmayan kısım bağla sonraki ölçüye geçer.';
}

// ---------- ac / kapat ----------
async function ac(){
  kur();
  const bar=document.querySelector('.appbar');
  kok.style.top=(bar? Math.round(bar.getBoundingClientRect().bottom) : 0)+'px';
  kok.hidden=false; acik=true; document.body.classList.add('studyoac');
  const kap=kok.querySelector('.sty-nota');
  if(!window.Vex){ kap.innerHTML='<p class="sty-yukle">Yükleniyor…</p>'; }
  try{ await vexYukle(); }catch(e){ kap.innerHTML='<p class="sty-yukle">Nota çizimi yüklenemedi.</p>'; return; }
  ciz();
}
function kapat(){
  if(calZaman.length) durdur();
  acik=false; if(kok) kok.hidden=true; document.body.classList.remove('studyoac');
}

const CSS=`
.sty{position:fixed;left:0;right:0;bottom:0;z-index:15;display:flex;flex-direction:column;
  background:#04070D;color:#E9EFFA;font-family:inherit}
.sty[hidden]{display:none}
.sty-ust,.sty-palet{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid #16202F}
.sty-ust{background:#0B131F}
.sty-ad{flex:1 1 180px;min-width:140px;background:#0C1421;border:1px solid #243249;color:#E9EFFA;
  border-radius:10px;padding:8px 12px;font:800 1rem "Bricolage Grotesque",system-ui,sans-serif}
.sty-alan{display:flex;align-items:center;gap:6px;font-size:.78rem;color:#AFC0DA;font-weight:700}
.sty-alan select,.sty-alan input{background:#0C1421;border:1px solid #243249;color:#E9EFFA;border-radius:9px;
  padding:7px 8px;font:inherit;font-size:.85rem;min-height:38px}
.sty-alan input{width:72px}
.sty-dugme{background:#111B2B;border:1px solid #243249;color:#E9EFFA;border-radius:11px;padding:9px 14px;
  font-weight:800;font-size:.88rem;cursor:pointer;min-height:44px}
.sty-dugme:hover{border-color:var(--accent,#F4B740)}
.sty-tehlike{color:#FCA5A5}
.sty-sure{display:grid;justify-items:center;gap:2px;min-width:64px;min-height:64px;padding:6px 8px;border-radius:12px;
  background:#0C1421;border:1.5px solid #243249;color:#E9EFFA;cursor:pointer}
.sty-sure svg{width:26px;height:36px}
.sty-sure span{font-size:.7rem;font-weight:700;color:#AFC0DA}
.sty-sure.on{border-color:var(--accent,#F4B740);background:#1A1608;color:var(--accent,#F4B740)}
.sty-sure.on span{color:var(--accent,#F4B740)}
.sty-nok{font-size:1.6rem;line-height:36px;height:36px}
.sty-ayrac{flex:1}
.sty-bilgi{padding:8px 18px;font-size:.84rem;color:#AFC0DA;min-height:20px}
.sty-bilgi b{color:#E9EFFA}
.sty-kaydir{flex:1 1 auto;min-height:0;overflow:auto;padding:6px 16px 40px}
.sty-kagit{max-width:1200px;margin:0 auto;background:#FBF8F1;color:#111;border-radius:6px;
  box-shadow:0 10px 40px rgba(0,0,0,.5);padding:22px 26px 30px;min-height:60vh}
.sty-baslik{text-align:center;font:800 1.5rem "Bricolage Grotesque",Georgia,serif;min-height:1.6em;color:#1d1d1d}
.sty-nota{touch-action:manipulation;cursor:pointer;user-select:none}
.sty-nota svg{display:block}
.sty-yukle{color:#666;text-align:center;padding:40px}
`;

window.Studyo={ ac, kapat, acik:()=>acik, midi,
  // tani ve test icin
  _durum:()=>({D:JSON.parse(JSON.stringify(D)), sec, sure, nokta, olculer:olculeriKur(), isabet:isabet.slice(), satir:cizimKutu&&cizimKutu.satirlar}),
  _yukle:(d)=>{ D=Object.assign(bos(),d); sec=-1; gecmis=[]; ciz(); },
  _sec:secimDegis, _sure:sureUygula, _nokta:noktaDegis, _sus:susEkle, _sil:sil, _geri:geriAl, _yaz:yaz, _ton:tonHaritasi
};
})();
