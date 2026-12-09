/* Ramal de Trilhos — visual isométrico (opcional).
   Desenha o mesmo estado que a malha SVG clássica mostra, num canvas em perspectiva 2:1: maquete com relevo,
   trilhos com lastro e dormentes, cenário em 3D, placas em postes e o trem da vitória.
   O index.html chama ISO.render(view) no lugar do SVG quando o visual está ligado, ISO.pointAt() no toque
   e ISO.trainStart/trainHead/trainPuff durante o trem (o ritmo e o som continuam no index.html).
   Nada aqui olha P.sol para enfeitar o mapa: o cenário só usa o que o jogador já vê. */
(function(){
'use strict';
const N=1,E=2,S=4,W=8,X4=15, DIRS=[N,E,S,W];
const DX={1:0,2:1,4:0,8:-1}, DY={1:-1,2:0,4:1,8:0};
const RIO=1,MONTE=2,CASA=3,EST=4,PONTE=5,CURVA=6,POSTO=7,CRUZ=8;
const isObs=k=>k>=RIO&&k<=CASA;

/* ---------- Projeção 2:1 (unidades de casa; x = coluna, y = linha, z = altura) ---------- */
const HW=32, HH=16, ZS=36, VD=.889;
const ZT=.1, ZW=-.05, ZB=.115, ZSL=.14, ZR=.17, SZ=-.5; // topo da casa, água, lastro, dormente, trilho, fundo da maquete
const pj=(x,y,z=0)=>[(x-y)*HW,(x+y)*HH-z*ZS];
const FU=.42; // boca do túnel, a partir da borda da malha
const TONGUE_U=2.3; // até onde vai o aterro da entrada

/* ---------- Cores (as do jogo + extras do cenário) ---------- */
const C={}; let dark=false;
const EXTRA={
  light:{grass:'#a6cd80',grass2:'#9ac575',grass3:'#82b062',grassdk:'#5f9048',hill:'#90bc6c',soil:'#a37b55',soil2:'#7b5a3d',
    water:'#7db1e2',water2:'#5d95cf',snow:'#f6f9fb',wall:'#f5efe3',foliage:'#5ea862',pine:'#2f7d52',steel:'#c8d1d9',trunk:'#7a5536'},
  dark:{grass:'#46744c',grass2:'#406c46',grass3:'#33593a',grassdk:'#26452d',hill:'#3f6c47',soil:'#634a35',soil2:'#463424',
    water:'#2f619a',water2:'#254f80',snow:'#d8e2ea',wall:'#cdc5b3',foliage:'#33734a',pine:'#235a3b',steel:'#a3b0bb',trunk:'#5b3f28'}
};
const hex=h=>{h=String(h).trim().replace('#','');if(h.length===3)h=h.replace(/./g,c=>c+c);const v=parseInt(h,16);return isNaN(v)?[136,136,136]:[v>>16&255,v>>8&255,v&255]};
const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const rgb=(a,al)=>al==null||al>=1?`rgb(${a[0]|0},${a[1]|0},${a[2]|0})`:`rgba(${a[0]|0},${a[1]|0},${a[2]|0},${al})`;
const COOL=[16,24,36], WHITE=[255,255,255];
const shadeA=(c,f)=>f>=1?mix(c,WHITE,Math.min(f-1,1)):mix(c,COOL,1-f);
const shade=(c,f,al)=>rgb(shadeA(c,f),al);
function readPalette(el){
  const cs=getComputedStyle(el), v=k=>cs.getPropertyValue('--'+k).trim();
  for(const k of ['bg','board','tile','ink','muted','line','given','rail','draw','sleeper','ballast','go','go2','signal','lamp','stone','tunnel','on-solid'])
    C[k]=hex(v(k)||'#888');
  dark=(.299*C.bg[0]+.587*C.bg[1]+.114*C.bg[2])<110;
  const ex=EXTRA[dark?'dark':'light']; for(const k in ex) C[k]=hex(ex[k]);
  C.font=v('display')||'sans-serif';
  C.iron=dark?mix(C.tunnel,C.stone,.4):mix(C.ink,COOL,.1);
  const opt=k=>{const s=v(k);return s?hex(s):null};
  // coleção: locomotiva e trilho escolhidos (data-loco / data-skin na malha)
  C.loco1=opt('loco1')||C.go; C.loco2=opt('loco2')||C.go2;
  C.bal=opt('sk-bl')||C.ballast; C.slp=opt('sk-sl')||C.sleeper; C.fixRail=opt('sk-rl')||C.steel;
}

/* ---------- Utilidades de desenho (da demo) ---------- */
let g=null, noShadow=false;
function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v;
function path3(pts){g.beginPath();for(let i=0;i<pts.length;i++){const p=pj(pts[i][0],pts[i][1],pts[i][2]);i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1])}g.closePath()}
function fill3(pts,col,seam){path3(pts);g.fillStyle=col;g.fill();if(seam){g.strokeStyle=col;g.lineWidth=.6;g.stroke()}}
function normal(p){let x=0,y=0,z=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];x+=(a[1]-b[1])*(a[2]+b[2]);y+=(a[2]-b[2])*(a[0]+b[0]);z+=(a[0]-b[0])*(a[1]+b[1])}const l=Math.hypot(x,y,z)||1;return[x/l,y/l,z/l]}
const facing=v=>v[0]+v[1]+VD*v[2];
const lightF=v=>.62+.38*(.1*v[0]+.5*v[1]+.95*v[2]);
function flat(z,fn){g.save();g.translate(0,-z*ZS);g.transform(HW,HH,-HW,HH,0,0);fn();g.restore()}
function centroid(p){let x=0,y=0,z=0;for(const q of p){x+=q[0];y+=q[1];z+=q[2]}return[x/p.length,y/p.length,z/p.length]}
function mesh(faces,ctr,seam=true){
  const out=[];
  for(const f of faces){
    let nv=normal(f.p); const fc=centroid(f.p);
    if((fc[0]-ctr[0])*nv[0]+(fc[1]-ctr[1])*nv[1]+(fc[2]-ctr[2])*nv[2]<0) nv=[-nv[0],-nv[1],-nv[2]];
    if(facing(nv)<=1e-3) continue;
    const lf=lightF(nv); fill3(f.p,shade(f.c,lf*(f.k||1)),seam); out.push({p:f.p,n:nv,lf});
  }
  return out;
}
function prism(ring,z0,z1,c,cTop){
  const top=ring.map(q=>[q[0],q[1],z1]), bot=ring.map(q=>[q[0],q[1],z0]), faces=[{p:top,c:cTop||c},{p:bot,c}];
  for(let i=0;i<ring.length;i++){const j=(i+1)%ring.length;faces.push({p:[bot[i],bot[j],top[j],top[i]],c})}
  const cx=ring.reduce((s,q)=>s+q[0],0)/ring.length, cy=ring.reduce((s,q)=>s+q[1],0)/ring.length;
  return mesh(faces,[cx,cy,(z0+z1)/2]);
}
const rect=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
function box(x0,y0,x1,y1,z0,z1,c,cTop){return prism(rect(x0,y0,x1,y1),z0,z1,c,cTop)}
function cone(cx,cy,z0,r,z1,sides,rot,c){
  const ring=[];for(let i=0;i<sides;i++){const a=rot+i*2*Math.PI/sides;ring.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r,z0])}
  const ap=[cx,cy,z1], faces=[{p:ring.slice().reverse(),c}];
  for(let i=0;i<sides;i++) faces.push({p:[ring[i],ring[(i+1)%sides],ap],c});
  return mesh(faces,[cx,cy,z0+(z1-z0)*.3]);
}
function sphere(x,y,z,r,c){
  const [X,Y]=pj(x,y,z), R=r*ZS, gr=g.createRadialGradient(X-R*.35,Y-R*.4,R*.1,X,Y,R);
  gr.addColorStop(0,shade(c,1.18));gr.addColorStop(.55,rgb(c));gr.addColorStop(1,shade(c,.72));
  g.beginPath();g.arc(X,Y,R,0,Math.PI*2);g.fillStyle=gr;g.fill();
}
function groundShadow(x,y,z,rx,ry,al=.2){ if(noShadow) return; flat(z,()=>{g.beginPath();g.ellipse(x+.06,y+.03,rx,ry,0,0,Math.PI*2);g.fillStyle=`rgba(10,20,15,${al})`;g.fill()}) }
function frame(ox,oy,oz,fx,fy){return{ox,oy,oz,fx,fy,px:-fy,py:fx}}
const L=(F,l,w,z)=>[F.ox+l*F.fx+w*F.px,F.oy+l*F.fy+w*F.py,F.oz+z];
function oBox(F,l0,l1,w0,w1,z0,z1,c,cTop){
  const b=[[l0,w0],[l1,w0],[l1,w1],[l0,w1]].map(q=>L(F,q[0],q[1],z0)), t=[[l0,w0],[l1,w0],[l1,w1],[l0,w1]].map(q=>L(F,q[0],q[1],z1));
  const faces=[{p:t,c:cTop||c},{p:b,c}];for(let i=0;i<4;i++){const j=(i+1)%4;faces.push({p:[b[i],b[j],t[j],t[i]],c})}
  return mesh(faces,L(F,(l0+l1)/2,(w0+w1)/2,(z0+z1)/2));
}
function oPrismL(F,sec,l0,l1,c,cFront,cBack){
  const a=sec.map(q=>L(F,l0,q[0],q[1])), b=sec.map(q=>L(F,l1,q[0],q[1])), faces=[{p:a,c:cBack||c},{p:b,c:cFront||c}];
  for(let i=0;i<sec.length;i++){const j=(i+1)%sec.length;faces.push({p:[a[i],a[j],b[j],b[i]],c})}
  const cw=sec.reduce((s,q)=>s+q[0],0)/sec.length, cz=sec.reduce((s,q)=>s+q[1],0)/sec.length;
  return mesh(faces,L(F,(l0+l1)/2,cw,cz));
}
function oPanel(F,pts,nv,col){ if(facing(nv)<=0) return; fill3(pts.map(q=>L(F,q[0],q[1],q[2])),col) }
const ring8=(r,cz,cw=0)=>Array.from({length:8},(_,i)=>{const a=i*Math.PI/4+Math.PI/8;return[cw+Math.cos(a)*r,cz+Math.sin(a)*r]});
function rr(x,y,w,h,r){g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()}

/* ---------- Trilhos ---------- */
// peças de uma casa; no cruzamento cada sentido assentado é meia peça reta (como no SVG)
function cellSegs(x,y,m,cross){
  const s=[], half=d=>s.push({t:'L',ax:x+.5,ay:y+.5,bx:x+.5+DX[d]*.5,by:y+.5+DY[d]*.5});
  if(cross){ for(const d of DIRS) if(m&d) half(d); return s }
  if(m===(N|S)) s.push({t:'L',ax:x+.5,ay:y,bx:x+.5,by:y+1});
  else if(m===(E|W)) s.push({t:'L',ax:x,ay:y+.5,bx:x+1,by:y+.5});
  else{
    const cor={[N|E]:[1,0,Math.PI/2,Math.PI],[N|W]:[0,0,0,Math.PI/2],[S|E]:[1,1,Math.PI,Math.PI*1.5],[S|W]:[0,1,-Math.PI/2,0]}[m];
    if(cor) s.push({t:'A',cx:x+cor[0],cy:y+cor[1],r:.5,a0:cor[2],a1:cor[3]});
    else for(const d of DIRS) if(m&d) half(d); // ponta solta durante o arraste
  }
  return s;
}
const segLen=s=>s.t==='L'?Math.hypot(s.bx-s.ax,s.by-s.ay):Math.abs(s.a1-s.a0)*s.r;
function segAt(s,t){ if(s.t==='L') return [s.ax+(s.bx-s.ax)*t,s.ay+(s.by-s.ay)*t,s.bx-s.ax,s.by-s.ay];
  const a=s.a0+(s.a1-s.a0)*t; return [s.cx+Math.cos(a)*s.r,s.cy+Math.sin(a)*s.r,-Math.sin(a),Math.cos(a)] }
function segPath(s,off){
  if(s.t==='L'){const l=segLen(s)||1,px=-(s.by-s.ay)/l*off,py=(s.bx-s.ax)/l*off;g.moveTo(s.ax+px,s.ay+py);g.lineTo(s.bx+px,s.by+py)}
  else{const r=s.r+off;g.moveTo(s.cx+Math.cos(s.a0)*r,s.cy+Math.sin(s.a0)*r);g.arc(s.cx,s.cy,r,s.a0,s.a1,s.a1<s.a0)}
}
const GAUGE=.12;
function drawBallast(segs,seed){
  if(!segs.length) return;
  for(const [z,w,c] of [[ZT,.56,shade(C.bal,.78)],[ZB,.5,rgb(C.bal)]]) flat(z,()=>{
    g.beginPath();for(const s of segs) segPath(s,0);g.lineWidth=w;g.lineCap='butt';g.strokeStyle=c;g.stroke();
  });
  flat(ZB,()=>{ const r=rng(seed||segs.length*977); g.fillStyle=shade(C.bal,dark?1.18:.86);
    for(const s of segs){const len=segLen(s);for(let k=0;k<len*26;k++){const p=segAt(s,r()),l=Math.hypot(p[2],p[3])||1,o=(r()-.5)*.46;g.fillRect(p[0]-p[3]/l*o,p[1]+p[2]/l*o,.018,.018)}} });
}
function drawSleepers(segs){
  const top=rgb(C.slp), side=shade(C.slp,.62);
  for(const [z,col] of [[ZSL-.022,side],[ZSL,top]]) flat(z,()=>{
    g.fillStyle=col;
    for(const s of segs){const len=segLen(s),cnt=Math.max(1,Math.round(len/.2));
      for(let i=0;i<cnt;i++){const p=segAt(s,(i+.5)/cnt),l=Math.hypot(p[2],p[3])||1,tx=p[2]/l,ty=p[3]/l,nx=-ty,ny=tx,a=.042,b=.22;
        g.beginPath();g.moveTo(p[0]+tx*a+nx*b,p[1]+ty*a+ny*b);g.lineTo(p[0]-tx*a+nx*b,p[1]-ty*a+ny*b);g.lineTo(p[0]-tx*a-nx*b,p[1]-ty*a-ny*b);g.lineTo(p[0]+tx*a-nx*b,p[1]+ty*a-ny*b);g.fill()}}
  });
}
function drawRails(segs,headCol,base=true){
  if(base) flat(ZR-.03,()=>{g.beginPath();for(const s of segs){segPath(s,GAUGE);segPath(s,-GAUGE)}g.lineWidth=.05;g.strokeStyle=rgb(C.iron);g.lineCap='butt';g.stroke()});
  flat(ZR,()=>{g.beginPath();for(const s of segs){segPath(s,GAUGE);segPath(s,-GAUGE)}g.lineWidth=.028;g.lineCap='butt';g.strokeStyle=headCol;g.stroke()});
}

/* ---------- Estado ---------- */
let host=null, cv=null, ctx=null, styleEl=null, active=false;
const mk=()=>document.createElement('canvas');
const Lb=mk(), Lg=mk(), Lp=mk(), Lf=mk();   // base (relevo/casas), chão (base + trilhos/marcas), objetos, frente (túneis)
let K=1, dpr=1, OX=0, OY=0, B={x0:0,y0:0}, CSS=1;
let V=null, Gm=null, baseKey='', palKey='', sized=false;
let props=[], signs=[], fronts=[], frontProps=[], hasFront=false, ends=[], order=null, water=[];
let hangSigns=[], anims=[], trains=[], puffs=[], derailT0=0, lastSolved=false, lastLost=false, lastP=null, ghost=null;
const reduceMQ=window.matchMedia?matchMedia('(prefers-reduced-motion: reduce)'):null;
let reduced=!!(reduceMQ&&reduceMQ.matches);

/* ---------- Geometria do cenário (por mapa): bordas, aterros, morros e túneis ---------- */
// cada ponta de linha que sai da malha: entrada (locomotiva, aterro) ou saída (túnel no morro)
// referencial local: u = distância para fora da borda, v = ao longo da borda
const Wp=(o,u,v,z=0)=>[o.ex+u*o.ox+v*o.lx,o.ey+u*o.oy+v*o.ly,z];
function rectLocal(o,u0,u1,v0,v1){const a=Wp(o,u0,v0),b=Wp(o,u1,v1);return{x0:Math.min(a[0],b[0]),x1:Math.max(a[0],b[0]),y0:Math.min(a[1],b[1]),y1:Math.max(a[1],b[1])}}
function buildGeo(P,n){
  const ops=[];
  P.lines.forEach((Ln,l)=>{ ops.push({l,inn:true,i:Ln.start,d:Ln.startDir}); ops.push({l,inn:false,i:Ln.end,d:Ln.endDir}) });
  for(const o of ops){
    const r=(o.i/n)|0,c=o.i%n; o.ex=c+.5+DX[o.d]*.5; o.ey=r+.5+DY[o.d]*.5;
    o.ox=DX[o.d]; o.oy=DY[o.d]; o.lx=o.oy?1:0; o.ly=o.ox?1:0; o.lat=o.oy?o.ex:o.ey; o.back=o.d===N||o.d===W;
  }
  const M={[N]:.8,[E]:.8,[S]:.8,[W]:.8};
  for(const o of ops) if(!o.inn) M[o.d]=Math.max(M[o.d],o.back?1.75:1.85);
  const slab={x0:-M[W],x1:n+M[E],y0:-M[N],y1:n+M[S]};
  for(const o of ops){
    let gap=9; for(const q of ops) if(q!==o&&q.d===o.d) gap=Math.min(gap,Math.abs(q.lat-o.lat));
    o.M=M[o.d]; o.gap=gap;
    if(o.inn) o.tongue=o.M<TONGUE_U?rectLocal(o,o.M-.02,TONGUE_U,-.45,.45):null;
    else{
      o.fw=Math.min(.53,gap/2-.04); o.vmax=Math.max(.35,Math.min(o.back?1.3:1.05,gap-.6));
      o.u0=o.back?.25:.36; o.u1=o.back?o.M:1.66; o.hillBox=rectLocal(o,o.u0,o.u1,-o.vmax,o.vmax);
    }
  }
  // semente do cenário: só o que o jogador vê (tamanho, pontas, tipos de casa)
  let h=2166136261; const mixh=v=>{h^=v;h=Math.imul(h,16777619)};
  mixh(n); for(const o of ops){mixh(o.i);mixh(o.d)} for(const v of P.cell) mixh(v+1);
  return {n,ops,M,slab,seed:(h>>>0)%1e6};
}
function opens(P,n,d,k){ return P.lines.some(Ln=>[[Ln.start,Ln.startDir],[Ln.end,Ln.endDir]].some(([i,dd])=>dd===d&&((d===W||d===E)?((i/n)|0):i%n)===k)) }
function hillH(o,u,v){
  if(Math.abs(v)>o.vmax||u<o.u0||u>o.u1) return 0;
  let h;
  const p=Wp(o,u,v), r=rng(((p[0]*97)|0)*7919+((p[1]*89)|0));
  if(o.back){
    const uu=u<1.2?(1.2-u)/1.0:(1.2-u)/.95, ry=(1.3-.45*clamp((o.M-u)/1.45))*o.vmax/1.3, dy=v/ry, q=1-uu*uu-dy*dy; if(q<=0) return 0;
    h=1.75*Math.pow(q,.62)+(r()-.5)*.1*Math.min(1,q*4);
    if(u<.47) h*=clamp((Math.abs(v)-.56)/.3);
  }else{
    const uu=(u-1.0)/.64, dy=v/o.vmax, q=1-uu*uu-dy*dy; if(q<=0) return 0;
    h=1.0*Math.pow(q,.62)+(r()-.5)*.08*Math.min(1,q*4);
    if(u>1.3) h*=clamp((Math.abs(v)-.5)/.3);
  }
  // não passa da borda da maquete
  const SL=Gm.slab, de=Math.min(p[0]-SL.x0,SL.x1-p[0],p[1]-SL.y0,SL.y1-p[1]);
  return Math.max(0,h*clamp(de/.25));
}
function groundZ(x,y){
  let z=0;
  for(const o of Gm.ops) if(!o.inn){ const u=(x-o.ex)*o.ox+(y-o.ey)*o.oy, v=(x-o.ex)*o.lx+(y-o.ey)*o.ly; z=Math.max(z,hillH(o,u,v)) }
  return z;
}

/* ---------- Medidas de tela ---------- */
function signMetrics(cvRow){
  const kc=K/dpr, w=clamp(32*kc-2,15,23), fs=clamp(w*.8,11.5,15), fs2=Math.max(9,fs*.7), pad=3;
  let h=pad+fs+4+fs+pad; if(cvRow) h+=fs2+fs2+4;
  return {w,h,fs,fs2,pad};
}
// borda externa da maquete (ou do aterro de uma entrada) no lado da frente d, na posição lateral lat
function frontEdge(d,lat){
  const SL=Gm.slab; let e=d===E?SL.x1:SL.y1;
  for(const o of Gm.ops) if(o.tongue&&o.d===d&&Math.abs(o.lat-lat)<.5) e=Math.max(e,d===E?o.tongue.x1:o.tongue.y1);
  return e-.04;
}
function signSpots(){
  const P=V.P,n=V.n,out=[];
  for(let k=0;k<n;k++){
    const cs=opens(P,n,N,k), rs=opens(P,n,W,k);
    out.push({row:false,k,x:k+.5,y:cs?frontEdge(S,k+.5):-.5,front:cs});
    out.push({row:true,k,x:rs?frontEdge(E,k+.5):-.5,y:k+.5,front:rs});
  }
  // placas da frente ficam penduradas abaixo do chão (na lateral da maquete) para não cobrir a última fileira;
  // se caírem no morro de um túnel da frente, ficam de pé na encosta
  for(const s of out){ s.zb=groundZ(s.x,s.y); s.hang=s.front&&s.zb<.05; s.z1=s.hang?s.zb:s.zb+.38; s.cvx=(s.row?V.P.rv:V.P.cv)[s.k]>=0 }
  return out;
}
// retângulo da placa em px do mundo: [x0,x1,y0,y1]
function signRect(s,m){
  const [X,Y]=pj(s.x,s.y,s.z1), w=m.w*CSS, h=m.h*CSS, y0=s.hang?Y+3*CSS:Y-h;
  return [X-w/2,X+w/2,y0,y0+h];
}
function resize(){
  if(!host||!cv) return false;
  const w=host.clientWidth, h=host.clientHeight; if(!w||!h||!V) return false;
  dpr=Math.min(window.devicePixelRatio||1,2);
  const W2=Math.round(w*dpr), H2=Math.round(h*dpr);
  for(const c of [cv,Lb,Lg,Lp,Lf]) if(c.width!==W2||c.height!==H2){ c.width=W2; c.height=H2 }
  // limites da cena: maquete, aterros, morros, montanhas e placas (estas em tamanho fixo de tela)
  const SL=Gm.slab, n=V.n, pts=[];
  const add=(x,y,z)=>pts.push(pj(x,y,z));
  for(const [x,y] of [[SL.x0,SL.y0],[SL.x1,SL.y0],[SL.x0,SL.y1],[SL.x1,SL.y1]]){ add(x,y,SZ); add(x,y,.3) }
  for(const o of Gm.ops){
    if(o.tongue){ const t=o.tongue; for(const [x,y] of [[t.x0,t.y0],[t.x1,t.y0],[t.x0,t.y1],[t.x1,t.y1]]){ add(x,y,SZ); add(x,y,.4) } }
    if(!o.inn){ const t=o.hillBox, zt=o.back?2.4:1.6; for(const [x,y] of [[t.x0,t.y0],[t.x1,t.y0],[t.x0,t.y1],[t.x1,t.y1]]) add(x,y,zt) }
  }
  for(let i=0;i<n*n;i++) if(V.P.cell[i]===MONTE) add(i%n+.5,((i/n)|0)+.5,1.45);
  const sp=signSpots(), pad=6;
  K=1;
  for(let it=0;it<3;it++){
    CSS=dpr/K; let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    for(const p of pts){ x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]) }
    for(const s of sp){ const r=signRect(s,signMetrics(s.cvx)); x0=Math.min(x0,r[0]); x1=Math.max(x1,r[1]+2*CSS); y0=Math.min(y0,r[2]-3*CSS); y1=Math.max(y1,r[3]+3*CSS) }
    x0-=pad*CSS; x1+=pad*CSS; y0-=pad*CSS; y1+=pad*CSS;
    K=Math.min(W2/(x1-x0),H2/(y1-y0)); B={x0,y0,x1,y1};
  }
  CSS=dpr/K;
  OX=(W2-(B.x1-B.x0)*K)/2; OY=(H2-(B.y1-B.y0)*K)/2;
  sized=true; return true;
}
function setW(c){ c.setTransform(K,0,0,K,OX-B.x0*K,OY-B.y0*K) }
function begin(layer){ g=layer.getContext('2d'); g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,layer.width,layer.height); setW(g); return g }

/* ---------- Base: maquete, morros, aterros, casas ---------- */
const cellAt0=(x,y)=>V.P.cell[y*V.n+x];
const isWater=(x,y)=>{ if(x<0||y<0||x>=V.n||y>=V.n) return false; const k=cellAt0(x,y); return k===RIO||k===PONTE };
function slabFaces(R){
  const layers=[[0,-.06,C.grass3],[-.06,-.3,C.soil],[-.3,SZ,mix(C.stone,C.soil2,.35)]];
  for(const [za,zb,c] of layers){
    fill3([[R.x0,R.y1,za],[R.x1,R.y1,za],[R.x1,R.y1,zb],[R.x0,R.y1,zb]],shade(c,lightF([0,1,0])),true);
    fill3([[R.x1,R.y0,za],[R.x1,R.y1,za],[R.x1,R.y1,zb],[R.x1,R.y0,zb]],shade(c,lightF([1,0,0])),true);
  }
  const r=rng((R.x1*31+R.y1*17)|0); g.fillStyle=shade(C.soil2,.9);
  for(let k=0;k<(R.x1-R.x0+R.y1-R.y0)*9;k++){ const onY=r()<(R.x1-R.x0)/((R.x1-R.x0)+(R.y1-R.y0)), z=-.1-r()*.18;
    const p=onY?pj(R.x0+r()*(R.x1-R.x0),R.y1,z):pj(R.x1,R.y0+r()*(R.y1-R.y0),z); g.beginPath();g.ellipse(p[0],p[1],1.4+r()*1.4,.9+r()*.6,0,0,7);g.fill() }
  fill3([[R.x0,R.y0,0],[R.x1,R.y0,0],[R.x1,R.y1,0],[R.x0,R.y1,0]],rgb(C.grass3),true);
}
function tufts(x0,y0,x1,y1,z,count,seed,base){
  const r=rng(seed), dk=shade(base,.8), lt=shade(base,1.12);
  for(let k=0;k<count;k++){
    const [X,Y]=pj(x0+r()*(x1-x0),y0+r()*(y1-y0),z), s=1.6+r()*1.6;
    if(r()<.6){g.strokeStyle=dk;g.lineWidth=.8;g.beginPath();g.moveTo(X-s*.7,Y-s);g.lineTo(X,Y);g.lineTo(X+s*.7,Y-s);g.moveTo(X,Y);g.lineTo(X,Y-s*1.2);g.stroke()}
    else{g.fillStyle=lt;g.fillRect(X,Y,1.3,1)}
  }
}
function drawBorder(){
  const SL=Gm.slab, n=V.n, r=rng(99+Gm.seed), dk=shade(C.grass3,.8);
  for(let k=0;k<Math.round((SL.x1-SL.x0)*(SL.y1-SL.y0)*3.2);k++){ const x=SL.x0+r()*(SL.x1-SL.x0), y=SL.y0+r()*(SL.y1-SL.y0); if(x>-.05&&x<n+.05&&y>-.05&&y<n+.05) continue;
    const [X,Y]=pj(x,y,0),s=1.5+r()*1.5; g.strokeStyle=dk;g.lineWidth=.8;g.beginPath();g.moveTo(X-s*.7,Y-s);g.lineTo(X,Y);g.lineTo(X+s*.7,Y-s);g.stroke() }
  // trilha de terra contornando a malha
  flat(0,()=>{g.strokeStyle=rgb(mix(C.grass3,C.soil,.35),.5);g.lineWidth=.14;g.lineJoin='round';g.strokeRect(-.3,-.3,n+.6,n+.6)});
}
function drawTile(x,y){
  const n=V.n, i=y*n+x, k=V.P.cell[i], e=.022, r=rng(i*131+7+Gm.seed);
  if(k===RIO||k===PONTE) return drawWaterTile(x,y,k===PONTE);
  const given=!!V.given[i];
  let base;
  if(k===EST) base=mix(mix(C.ballast,C.board,.35),C.lamp,dark?.22:.3);
  else if(given) base=mix(C.given,C.ballast,.4);
  else{ base=(x+y)&1?C.grass2:C.grass; base=mix(base,(r()<.5?C.grassdk:WHITE),r()*.07) }
  const a=x+e,b=y+e,c=x+1-e,d=y+1-e, zE=isWater(x+1,y)?ZW:0, zS=isWater(x,y+1)?ZW:0;
  fill3([[c,b,ZT],[c,d,ZT],[c,d,zE],[c,b,zE]],shade(mix(base,C.soil,.55),lightF([1,0,0])),true);
  fill3([[a,d,ZT],[c,d,ZT],[c,d,zS],[a,d,zS]],shade(mix(base,C.soil,.55),lightF([0,1,0])),true);
  fill3([[a,b,ZT],[c,b,ZT],[c,d,ZT],[a,d,ZT]],rgb(base),true);
  g.strokeStyle=shade(base,1.14);g.lineWidth=.9;g.beginPath();let p=pj(a,d,ZT);g.moveTo(p[0],p[1]);p=pj(a,b,ZT);g.lineTo(p[0],p[1]);p=pj(c,b,ZT);g.lineTo(p[0],p[1]);g.stroke();
  if(k===EST){ // calçamento da estação
    flat(ZT,()=>{g.strokeStyle=shade(base,.86);g.lineWidth=.012;g.beginPath();for(let t=.25;t<1;t+=.25){g.moveTo(x+t,y+.04);g.lineTo(x+t,y+.96)}for(let t=.125;t<1;t+=.125){g.moveTo(x+.04,y+t);g.lineTo(x+.96,y+t)}g.stroke()});
  }else if(given){ flat(ZT,()=>{g.strokeStyle=shade(base,.86);g.lineWidth=.012;g.beginPath();for(let t=.2;t<1;t+=.2){g.moveTo(x+t,y+.04);g.lineTo(x+t,y+.96);g.moveTo(x+.04,y+t);g.lineTo(x+.96,y+t)}g.stroke()}) }
  else{
    tufts(a+.04,b+.04,c-.04,d-.04,ZT,k?12:20,i*53+1+Gm.seed,base);
    if(!k&&r()<.6){ const fl=[C.snow,C.lamp,mix(C.signal,WHITE,.35)]; for(let j=0;j<3;j++){const [X,Y]=pj(x+.15+r()*.7,y+.15+r()*.7,ZT); g.fillStyle=rgb(fl[(r()*3)|0]); g.beginPath();g.arc(X,Y,1.1,0,7);g.fill()} }
  }
  if(k===CRUZ) flat(ZT,()=>{g.setLineDash([.08,.07]);g.strokeStyle=rgb(C.muted,.75);g.lineWidth=.07;g.beginPath();g.moveTo(x+.5,y+.12);g.lineTo(x+.5,y+.88);g.moveTo(x+.12,y+.5);g.lineTo(x+.88,y+.5);g.stroke();g.setLineDash([])});
}
function drawWaterTile(x,y,bridge){
  const x0=x,y0=y,x1=x+1,y1=y+1;
  if(!isWater(x-1,y)) fill3([[x0,y0,x>0?ZT:0],[x0,y1,x>0?ZT:0],[x0,y1,ZW],[x0,y0,ZW]],shade(C.soil,lightF([1,0,0])),true);
  if(!isWater(x,y-1)) fill3([[x0,y0,y>0?ZT:0],[x1,y0,y>0?ZT:0],[x1,y0,ZW],[x0,y0,ZW]],shade(C.soil,lightF([0,1,0])),true);
  const a=pj(x0,y0,ZW), b=pj(x1,y1,ZW), gr=g.createLinearGradient(a[0],a[1],b[0],b[1]);
  gr.addColorStop(0,rgb(C.water2));gr.addColorStop(.35,rgb(C.water));gr.addColorStop(1,rgb(mix(C.water,WHITE,.12)));
  fill3([[x0,y0,ZW],[x1,y0,ZW],[x1,y1,ZW],[x0,y1,ZW]],gr,false);
  path3([[x0,y0,ZW],[x1,y0,ZW],[x1,y1,ZW],[x0,y1,ZW]]);g.strokeStyle=rgb(C.water);g.lineWidth=.6;g.stroke();
  if(bridge){ // ponte: cabeceiras de pedra nos cantos e pilar no meio (o tabuleiro aparece com o trilho)
    const st=mix(C.stone,C.soil2,.15);
    for(const [u,v] of [[.03,.03],[.85,.03],[.03,.85],[.85,.85]]) box(x+u,y+v,x+u+.12,y+v+.12,ZW,ZT+.02,st,mix(st,WHITE,.12));
    box(x+.4,y+.4,x+.6,y+.6,ZW,ZT-.04,C.stone);
  }
}
function drawTongue(t){ slabFaces({x0:t.x0,x1:t.x1,y0:t.y0,y1:t.y1}) }
function archPts(o,u,inset=0){
  const loc=[[u,-.3+inset,0],[u,-.3+inset,.4]], r=.3-inset;
  for(let k=1;k<12;k++){const a=Math.PI-k*Math.PI/12;loc.push([u,Math.cos(a)*r,.4+Math.sin(a)*r])}
  loc.push([u,.3-inset,.4],[u,.3-inset,0]);
  return loc.map(q=>Wp(o,q[0],q[1],q[2]));
}
function polyPath(polys){ g.beginPath(); for(const poly of polys){ poly.forEach((q,i)=>{const p=pj(q[0],q[1],q[2]);i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1])}); g.closePath() } }
function lineCol(l){ return V.P.lines.length>1?(l?C.lamp:C.go):null }
function drawHill(o){
  const st=.125, us=[], vs=[];
  for(let u=o.u0;u<o.u1-1e-6;u+=st) us.push(+u.toFixed(4)); us.push(o.u1);
  for(let v=-o.vmax;v<o.vmax-1e-6;v+=st) vs.push(+v.toFixed(4)); vs.push(o.vmax);
  const H=us.map(u=>vs.map(v=>hillH(o,u,v)));
  const cells=[];
  for(let i=0;i<us.length-1;i++)for(let j=0;j<vs.length-1;j++){const c=Wp(o,(us[i]+us[i+1])/2,(vs[j]+vs[j+1])/2);cells.push([i,j,c[0]+c[1]])}
  cells.sort((a,b)=>a[2]-b[2]);
  const hs=o.back?1.75:1.0;
  for(const [i,j] of cells){
    const h00=H[i][j],h10=H[i+1][j],h01=H[i][j+1],h11=H[i+1][j+1]; if(!(h00||h10||h01||h11)) continue;
    const P00=Wp(o,us[i],vs[j],h00),P10=Wp(o,us[i+1],vs[j],h10),P01=Wp(o,us[i],vs[j+1],h01),P11=Wp(o,us[i+1],vs[j+1],h11);
    for(const t of [[P00,P10,P01],[P10,P11,P01]]){
      let nv=normal(t); if(nv[2]<0) nv=nv.map(v=>-v);
      const hz=(t[0][2]+t[1][2]+t[2][2])/3, rock=clamp((.6-nv[2])*2.6)*clamp(hz*3), hi=clamp((hz-.5*hs)/(.45*hs));
      const c=mix(mix(C.hill,C.grassdk,hi*.45),mix(C.stone,C.soil2,.25),rock*.7);
      fill3(t,shade(c,lightF(nv)),true);
    }
  }
  // pinheiros no morro
  const r=rng(4242+o.i*13), spots=o.back
    ?[[1.5,-.8,.8],[1.3,.85,.9],[1.62,.4,.7],[.95,-.65,.65],[1.55,-.3,.75],[.8,.7,.7],[1.15,-.15,.6],[1.05,.35,.7]]
    :[[1.0,-.62,.55],[1.18,.6,.6],[.78,.36,.5]];
  const list=[];
  for(const [u,v0,s] of spots){ const v=v0*o.vmax/(o.back?1.3:1.05); if(u>o.u1-.12) continue; const z=hillH(o,u,v); if(z<.12) continue; const p=Wp(o,u,v); list.push([p[0],p[1],z-.02,s,p[0]+p[1]]) }
  list.sort((a,b)=>a[4]-b[4]); for(const [x,y,z,s] of list) pine(x,y,z,s,r);
}
function trackStub(o,u0,u1){
  const a=Wp(o,u0,0), b=Wp(o,u1,0), seg=[{t:'L',ax:a[0],ay:a[1],bx:b[0],by:b[1]}];
  const R=rectLocal(o,Math.min(u0,u1),Math.max(u0,u1),-.25,.25);
  box(R.x0,R.y0,R.x1,R.y1,0,ZT,mix(C.bal,C.soil,.2));
  drawBallast(seg,o.i*31+7); drawSleepers(seg); drawRails(seg,rgb(C.steel));
}
// fachada de pedra do túnel; sg=-1 olha para a malha, +1 para fora
function drawPortal(o,u,sg){
  const fw=o.fw, zt=.8, stone=C.stone, nf=[o.ox*sg,o.oy*sg,0]; if(facing(nf)<=0) return;
  const ub=u-sg*.1, lc=lineCol(o.l);
  for(const sv of [-1,1]){ const nv=[o.lx*sv,o.ly*sv,0]; if(facing(nv)>0) fill3([Wp(o,ub,sv*fw,0),Wp(o,u,sv*fw,0),Wp(o,u,sv*fw,zt),Wp(o,ub,sv*fw,zt)],shade(stone,lightF(nv)),true) }
  const face=[Wp(o,u,-fw,0),Wp(o,u,fw,0),Wp(o,u,fw,zt),Wp(o,u,-fw,zt)];
  polyPath([face,archPts(o,u)]); g.fillStyle=shade(lc?mix(stone,lc,.3):stone,lightF(nf)*1.05); g.fill('evenodd');
  g.save(); polyPath([face,archPts(o,u,-.07)]); g.clip('evenodd');
  g.strokeStyle=shade(stone,.6); g.lineWidth=.7; g.beginPath();
  for(let z=.16,row=0;z<zt;z+=.16,row++){ let p=pj(...Wp(o,u,-fw,z)); g.moveTo(p[0],p[1]); p=pj(...Wp(o,u,fw,z)); g.lineTo(p[0],p[1]);
    for(let v=-fw+(row%2?.09:.18);v<fw;v+=.18){ p=pj(...Wp(o,u,v,z)); g.moveTo(p[0],p[1]); p=pj(...Wp(o,u,v,z-.16)); g.lineTo(p[0],p[1]) } }
  g.stroke(); g.restore();
  const ring=archPts(o,u,-.07).slice(1,-1), inner=archPts(o,u).slice(1,-1);
  g.beginPath(); ring.forEach((q,i)=>{const p=pj(...q);i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1])}); inner.slice().reverse().forEach(q=>{const p=pj(...q);g.lineTo(p[0],p[1])}); g.closePath();
  g.fillStyle=shade(mix(stone,WHITE,.15),lightF(nf)*1.08); g.fill();
  g.strokeStyle=shade(stone,.62); g.lineWidth=.6; g.beginPath(); for(let k=0;k<inner.length;k+=2){const a=pj(...inner[k]),b=pj(...ring[k]);g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1])} g.stroke();
  const ks=archPts(o,u,-.08)[7], ki=archPts(o,u)[7], kv=(p,dv)=>[p[0]+o.lx*dv,p[1]+o.ly*dv,p[2]];
  fill3([kv(ks,-.05),kv(ks,.05),kv(ki,.04),kv(ki,-.04)],shade(lc||C.lamp,lightF(nf)));
  const cr=rectLocal(o,Math.min(u-sg*.14,u+sg*.04),Math.max(u-sg*.14,u+sg*.04),-fw-.04,fw+.04);
  box(cr.x0,cr.y0,cr.x1,cr.y1,zt,zt+.07,mix(stone,C.ink,.15),mix(stone,WHITE,.1));
  // sinal em cima: vermelho até o ramal fechar (com duas linhas, a cor da linha)
  const sv=-fw+.075, m=Wp(o,u-sg*.035,sv), hd=Wp(o,u-sg*.035,sv);
  box(m[0]-.015,m[1]-.015,m[0]+.015,m[1]+.015,zt+.07,zt+.3,C.iron);
  box(hd[0]-.04,hd[1]-.04,hd[0]+.04,hd[1]+.04,zt+.24,zt+.42,C.iron);
  const on=V.solved?C.go:lc||C.signal, lp=Wp(o,u+sg*.045,sv,zt+.34), p=pj(...lp);
  const gl=g.createRadialGradient(p[0],p[1],1,p[0],p[1],12); gl.addColorStop(0,rgb(on,.55)); gl.addColorStop(1,rgb(on,0)); g.fillStyle=gl; g.beginPath(); g.arc(p[0],p[1],12,0,7); g.fill();
  g.fillStyle=rgb(on); g.beginPath(); g.ellipse(p[0],p[1],2.6,3,0,0,7); g.fill();
}
function buildBase(){
  begin(Lb);
  const SL=Gm.slab, n=V.n;
  // sombra da maquete
  g.save(); g.shadowColor=dark?'rgba(0,0,0,.55)':'rgba(30,45,60,.32)'; g.shadowBlur=28*K; g.shadowOffsetY=22*K;
  fill3([[SL.x0,SL.y0,SZ],[SL.x1,SL.y0,SZ],[SL.x1,SL.y1,SZ],[SL.x0,SL.y1,SZ]],rgb(C.soil2));
  for(const o of Gm.ops) if(o.tongue){const t=o.tongue; fill3([[t.x0,t.y0,SZ],[t.x1,t.y0,SZ],[t.x1,t.y1,SZ],[t.x0,t.y1,SZ]],rgb(C.soil2))}
  g.restore();
  for(const o of Gm.ops) if(o.tongue&&o.back) drawTongue(o.tongue);
  slabFaces(SL); drawBorder();
  for(const o of Gm.ops) if(o.tongue&&!o.back) drawTongue(o.tongue);
  // túneis do fundo: morro, boca escura e trilho entrando
  for(const o of Gm.ops) if(!o.inn&&o.back){ drawHill(o); fill3(archPts(o,FU),rgb(C.tunnel)); trackStub(o,0,FU) }
  // túneis da frente: o morro vem na camada da frente; aqui só o trilho até ele e o que sai do outro lado
  for(const o of Gm.ops) if(!o.inn&&!o.back) trackStub(o,0,.75);
  const cells=[];for(let y=0;y<n;y++)for(let x=0;x<n;x++)cells.push([x,y]);
  cells.sort((a,b)=>(a[0]+a[1])-(b[0]+b[1])||a[0]-b[0]);
  for(const [x,y] of cells) drawTile(x,y);
  // aterro e trilho de cada entrada
  for(const o of Gm.ops) if(o.inn) trackStub(o,0,TONGUE_U-.06);
  water=[]; for(let i=0;i<n*n;i++) if(V.P.cell[i]===RIO) water.push(i);
}

/* ---------- Chão do estado: trilhos, marcas, solução na derrota ---------- */
function railHead(i){ if(V.solved&&!running()) return rgb(C.go); return V.given[i]?rgb(C.fixRail):rgb(C.draw) }
function buildGround(){
  begin(Lg); g.setTransform(1,0,0,1,0,0); g.drawImage(Lb,0,0); setW(g);
  const P=V.P,n=V.n,pm=V.pm, cells=[], solCells=[];
  for(let i=0;i<n*n;i++){
    const x=i%n,y=(i/n)|0, cross=P.cell[i]===CRUZ;
    if(V.lost&&P.sol[i]&&pm[i]!==P.sol[i]){ solCells.push({i,x,y,segs:cellSegs(x,y,P.sol[i],cross)}); continue }
    if(pm[i]) cells.push({i,x,y,segs:cellSegs(x,y,pm[i],cross),bridge:P.cell[i]===PONTE});
  }
  // plataforma da estação ao lado do trilho reto
  for(const c of cells) if(P.cell[c.i]===EST){ const m=pm[c.i]; const x=c.x,y=c.y, pl=mix(C.given,C.board,.4), tp=mix(C.ballast,C.board,.5);
    if(m&(N|S)&&!(m&(E|W))) box(x+.03,y+.06,x+.2,y+.94,ZT,ZT+.05,pl,tp);
    else if(m&(E|W)&&!(m&(N|S))) box(x+.06,y+.03,x+.94,y+.2,ZT,ZT+.05,pl,tp); }
  drawBallast(cells.filter(c=>!c.bridge).flatMap(c=>c.segs),Gm.seed+17);
  for(const c of cells) if(c.bridge) bridgeDeck(c.x,c.y,pm[c.i]&(N|S)?'ns':'ew');
  drawSleepers(cells.flatMap(c=>c.segs));
  for(const c of cells) drawRails(c.segs,railHead(c.i));
  if(solCells.length){ g.save(); g.globalAlpha=.55; drawSleepers(solCells.flatMap(c=>c.segs)); for(const c of solCells) drawRails(c.segs,rgb(C.signal)); g.restore() }
  // marcas: ✕, trilho anotado e ✕ claro onde a placa já fechou
  const c=V.c;
  for(let i=0;i<n*n;i++){
    const x=i%n,y=(i/n)|0; if(pm[i]||isObs(P.cell[i])||P.cell[i]===CRUZ) continue;
    if(V.lost&&P.sol[i]) continue;
    const auto=!V.marks[i]&&((!P.hr[y]&&c.rc[y]>=P.rows[y])||(!P.hc[x]&&c.cc[x]>=P.cols[x]));
    const z=P.cell[i]===PONTE?ZW+.01:ZT;
    if(V.marks[i]===2) flat(z,()=>{ g.lineCap='round'; g.lineWidth=.06; g.strokeStyle=rgb(C.draw,.75); g.beginPath();
      g.moveTo(x+.28,y+.4);g.lineTo(x+.72,y+.4);g.moveTo(x+.28,y+.6);g.lineTo(x+.72,y+.6);g.moveTo(x+.38,y+.3);g.lineTo(x+.38,y+.7);g.moveTo(x+.62,y+.3);g.lineTo(x+.62,y+.7);g.stroke() });
    else if(V.marks[i]) flat(z,()=>{ g.lineCap='round';
      for(const [w,col] of [[.14,rgb(C.board,.6)],[.08,rgb(C.ink,dark?.85:.75)]]){g.lineWidth=w;g.strokeStyle=col;g.beginPath();g.moveTo(x+.28,y+.5);g.lineTo(x+.72,y+.5);g.moveTo(x+.5,y+.28);g.lineTo(x+.5,y+.72);g.stroke()} });
    else if(auto) flat(z,()=>{ g.lineCap='round'; g.lineWidth=.055; g.strokeStyle=rgb(dark?C.line:mix(C.line,C.ink,.15),.9); g.beginPath(); g.moveTo(x+.32,y+.5);g.lineTo(x+.68,y+.5);g.moveTo(x+.5,y+.32);g.lineTo(x+.5,y+.68);g.stroke() });
  }
  // moldura da malha: verde na vitória, vermelha na derrota
  flat(ZT+.003,()=>{ g.lineWidth=.035; g.strokeStyle=V.solved?rgb(C.go,.9):V.lost?rgb(C.signal,.9):rgb(C.ink,.28); g.strokeRect(0,0,n,n) });
}
function bridgeDeck(x,y,dir){
  const ns=dir==='ns', R=ns?[x+.17,y,x+.83,y+1]:[x,y+.17,x+1,y+.83];
  box(R[0],R[1],R[2],R[3],ZT-.04,ZB,mix(C.slp,C.soil2,.25),C.slp);
  flat(ZB,()=>{g.strokeStyle=shade(C.slp,.78);g.lineWidth=.012;g.beginPath();for(let t=.1;t<1;t+=.1){ if(ns){g.moveTo(x+.17,y+t);g.lineTo(x+.83,y+t)} else {g.moveTo(x+t,y+.17);g.lineTo(x+t,y+.83)} }g.stroke()});
}

/* ---------- Objetos com altura ---------- */
function pine(x,y,z0,s,r){
  groundShadow(x+.05*s,y+.02,z0+.002,.17*s,.14*s,.18);
  box(x-.025*s,y-.025*s,x+.025*s,y+.025*s,z0,z0+.1*s,C.trunk);
  const base=mix(C.pine,C.foliage,r()*.35), rot=r()*Math.PI;
  for(let k=0;k<3;k++){const rr2=.2*s*(1-.24*k),zb=z0+.07*s+k*.15*s,zt=zb+.3*s*(1-.12*k); cone(x,y,zb,rr2,zt,7,rot+k*.4,mix(base,C.foliage,k*.18))}
}
function bush(x,y,z0,s,c){ groundShadow(x,y,z0+.002,.13*s,.1*s,.16); sphere(x-.04*s,y+.02*s,z0+.06*s,.08*s,c); sphere(x+.04*s,y-.02*s,z0+.07*s,.09*s,c); sphere(x+.01*s,y+.04*s,z0+.05*s,.07*s,mix(c,WHITE,.08)) }
function pebble(x,y,z0,rad,h,r,c){
  const fs=Array.from({length:7},()=>.8+r()*.25), rot=r()*Math.PI, ring=(k,z)=>fs.map((f,i)=>{const a=rot+i*2*Math.PI/7;return[x+Math.cos(a)*rad*f*k,y+Math.sin(a)*rad*f*k*.9,z]});
  const A=ring(1,z0),Bq=ring(.82,z0+h*.6),T=ring(.45,z0+h), faces=[{p:T,c},{p:A.slice().reverse(),c}];
  for(let i=0;i<7;i++){const j=(i+1)%7;faces.push({p:[A[i],A[j],Bq[j],Bq[i]],c},{p:[Bq[i],Bq[j],T[j],T[i]],c})}
  groundShadow(x,y,z0+.002,rad*1.1,rad*.9,.18); mesh(faces,[x,y,z0+h*.4]);
}
function mountain(cx,cy,rad,h,r,snow){
  const k=8, fs=Array.from({length:k},()=>.82+r()*.18), ring=fs.map((f,i)=>{const a=i*2*Math.PI/k+.2;return[cx+Math.cos(a)*rad*f,cy+Math.sin(a)*rad*f,ZT]});
  const ap=[cx+(r()-.5)*.08,cy+(r()-.5)*.08,ZT+h], col=mix(C.stone,C.soil2,.18);
  const faces=[];for(let i=0;i<k;i++) faces.push({p:[ring[i],ring[(i+1)%k],ap],c:col,k:.94+r()*.1});
  const vis=mesh(faces,[cx,cy,ZT+h*.25]);
  if(!snow) return;
  const fv=Array.from({length:k},()=>.3+r()*.12), lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
  for(let i=0;i<k;i++){ const j=(i+1)%k, Pp=ring[i],Q=ring[j], v=vis.find(o=>o.p[0]===Pp); if(!v) continue;
    const m=[(Pp[0]+Q[0])/2,(Pp[1]+Q[1])/2,ZT];
    fill3([ap,lerp(ap,Pp,fv[i]),lerp(ap,m,i%2?.2:.45),lerp(ap,Q,fv[j])],shade(C.snow,v.lf*1.04),true) }
}
function house(cx,cy,alongX,roofC){
  const F=alongX?frame(cx,cy,0,1,0):frame(cx,cy,0,0,1), a=.25,b=.17,zw=ZT+.24,zr=ZT+.42, wall=C.wall;
  groundShadow(cx+.05,cy+.03,ZT+.002,.36,.3,.16);
  const sec=[[-b,ZT],[b,ZT],[b,zw],[0,zr-.03],[-b,zw]];
  oPrismL(F,sec,-a,a,wall);
  const win=dark?C.lamp:mix(C.ink,C.draw,.35);
  for(const sg of [1,-1]){
    const nw=[F.px*sg,F.py*sg,0];
    if(facing(nw)>0){ const w=sg*(b+.002);
      if(sg===1) oPanel(F,[[-.04,w,ZT],[.04,w,ZT],[.04,w,ZT+.16],[-.04,w,ZT+.16]],nw,shade(C.sleeper,.7));
      for(const l of sg===1?[-.16,.16]:[-.12,.12]) oPanel(F,[[l-.045,w,ZT+.1],[l+.045,w,ZT+.1],[l+.045,w,ZT+.18],[l-.045,w,ZT+.18]],nw,rgb(win));
    }
    const nl=[F.fx*sg,F.fy*sg,0];
    if(facing(nl)>0){ const l=sg*(a+.002); oPanel(F,[[l,-.045,ZT+.12],[l,.045,ZT+.12],[l,.045,ZT+.2],[l,-.045,ZT+.2]],nl,rgb(win)) }
  }
  const slope=sg=>[L(F,-a-.04,sg*(b+.05),zw-.035),L(F,a+.04,sg*(b+.05),zw-.035),L(F,a+.04,0,zr),L(F,-a-.04,0,zr)];
  const sl=[1,-1].map(sg=>{const p=slope(sg),nv=normal(p);return{p,nv:nv[2]<0?nv.map(v=>-v):nv,sg}}).sort((m,o)=>facing(m.nv)-facing(o.nv));
  const drawSlope=s=>{ if(facing(s.nv)<=0) return; fill3(s.p,shade(roofC,lightF(s.nv)),true);
    g.strokeStyle=shade(roofC,lightF(s.nv)*.85);g.lineWidth=.7;g.beginPath();
    for(let t=.25;t<1;t+=.25){const A=L(F,-a-.04,s.sg*(b+.05)*(1-t),zw-.035+(zr-zw+.035)*t),Bp=L(F,a+.04,s.sg*(b+.05)*(1-t),zw-.035+(zr-zw+.035)*t);let p=pj(...A);g.moveTo(p[0],p[1]);p=pj(...Bp);g.lineTo(p[0],p[1])}g.stroke();
    const e0=pj(...s.p[0]),e1=pj(...s.p[1]);g.strokeStyle=shade(roofC,.55);g.lineWidth=1.4;g.beginPath();g.moveTo(e0[0],e0[1]+.7);g.lineTo(e1[0],e1[1]+.7);g.stroke(); };
  drawSlope(sl[0]);
  const ch=L(F,a*.5,-b*.45*(sl[0].sg===-1?1:-1),0); box(ch[0]-.03,ch[1]-.03,ch[0]+.03,ch[1]+.03,zw+.05,zr+.06,mix(C.stone,C.soil,.3));
  drawSlope(sl[1]);
}
// estação: bandeira amarela no canto (fica verde com trilho) e marquise ao lado do trilho reto
function stationFlag(x,y,on){
  const fp=[x+.13,y+.13], col=on?C.go:C.lamp;
  groundShadow(fp[0],fp[1],ZT+.05,.05,.04,.18);
  box(fp[0]-.012,fp[1]-.012,fp[0]+.012,fp[1]+.012,ZT+.03,ZT+.66,C.iron);
  fill3([[fp[0],fp[1],ZT+.66],[fp[0]+.2,fp[1]+.02,ZT+.6],[fp[0],fp[1],ZT+.53]],rgb(col),true);
  sphere(fp[0],fp[1],ZT+.68,.018,C.lamp);
}
function canopy(x,y,ns){
  const F=ns?frame(x+.12,y+.55,0,0,1):frame(x+.55,y+.12,0,1,0), roof=C.lamp;
  for(const l of [-.28,.28]) oBox(F,l-.014,l+.014,-.014,.014,ZT+.05,ZT+.34,C.iron);
  oBox(F,-.36,.36,-.1,.1,ZT+.34,ZT+.37,shade(roof,.9),mix(roof,WHITE,.12));
}
function pump(cx,cy,on){
  groundShadow(cx+.02,cy+.02,ZT+.002,.09,.09,.18);
  box(cx-.07,cy-.08,cx+.07,cy+.08,ZT,ZT+.03,mix(C.ballast,C.stone,.3));
  box(cx-.05,cy-.06,cx+.05,cy+.06,ZT+.03,ZT+.3,C.signal);
  fill3([[cx-.035,cy+.0605,ZT+.17],[cx+.035,cy+.0605,ZT+.17],[cx+.035,cy+.0605,ZT+.25],[cx-.035,cy+.0605,ZT+.25]],rgb(C.board));
  fill3([[cx+.0505,cy-.03,ZT+.2],[cx+.0505,cy+.03,ZT+.2],[cx+.0505,cy+.03,ZT+.22],[cx+.0505,cy-.03,ZT+.22]],rgb(C.iron));
  box(cx-.06,cy-.07,cx+.06,cy+.07,ZT+.3,ZT+.33,C.iron);
  sphere(cx,cy,ZT+.38,.04,on?C.go:(dark?C.lamp:mix(C.board,C.lamp,.2)));
  g.strokeStyle=rgb(C.iron);g.lineWidth=1.2;g.beginPath();let p=pj(cx+.05,cy+.04,ZT+.14);g.moveTo(p[0],p[1]);const q=pj(cx+.11,cy+.08,ZT+.05),e=pj(cx+.065,cy+.08,ZT+.2);g.quadraticCurveTo(q[0],q[1],e[0],e[1]);g.stroke();
}
function railing(x0,y0,x1,y1){ // ao longo de x (y0===y1) ou de y (x0===x1)
  const c=dark?mix(C.steel,C.ink,.2):mix(C.ink,C.steel,.25), alongY=x0===x1;
  for(const t of [.05,.35,.65,.95]){ const px=alongY?x0:x0+(x1-x0)*t, py=alongY?y0+(y1-y0)*t:y0; box(px-.018,py-.018,px+.018,py+.018,ZB,ZB+.17,c) }
  if(alongY) box(x0-.02,y0+.02,x0+.02,y1-.02,ZB+.15,ZB+.18,c); else box(x0+.02,y0-.02,x1-.02,y0+.02,ZB+.15,ZB+.18,c);
  g.strokeStyle=rgb(c);g.lineWidth=1;g.beginPath();let p=alongY?pj(x0,y0+.05,ZB+.08):pj(x0+.05,y0,ZB+.08);g.moveTo(p[0],p[1]);p=alongY?pj(x0,y1-.05,ZB+.08):pj(x1-.05,y0,ZB+.08);g.lineTo(p[0],p[1]);g.stroke();
}
function bufferStop(o){
  const p=Wp(o,TONGUE_U-.1,0), F=frame(p[0],p[1],0,o.ox,o.oy);
  oBox(F,-.05,.05,-.22,.22,ZT,ZT+.16,C.signal);
  const s1=L(F,0,-.12,0), s2=L(F,0,.12,0); sphere(s1[0],s1[1],ZT+.2,.03,C.signal); sphere(s2[0],s2[1],ZT+.2,.03,C.signal);
}
// selo de ponte (=) e de curva, como no SVG: disco no canto da casa, verde com trilho
function badge(x,y,kind,on){
  const px=x+.2,py=y+.2, [X,Y]=pj(px,py,ZT+.34), [Xb,Yb]=pj(px,py,ZT), r=clamp(9*K/dpr,6.5,11)*CSS;
  g.strokeStyle=rgb(C.iron,.7); g.lineWidth=1*CSS; g.beginPath(); g.moveTo(Xb,Yb); g.lineTo(X,Y); g.stroke();
  g.beginPath(); g.arc(X,Y,r,0,7); g.fillStyle=rgb(on?C.go:C.ink); g.fill(); g.lineWidth=1.2*CSS; g.strokeStyle=rgb(C.board); g.stroke();
  const s=r/.14; g.save(); g.translate(X,Y); g.scale(s,s); g.strokeStyle=rgb(on?C['on-solid']:C.bg); g.lineWidth=.035; g.lineCap='round'; g.beginPath();
  if(kind===PONTE){ g.moveTo(-.075,-.035);g.lineTo(.075,-.035);g.moveTo(-.075,.035);g.lineTo(.075,.035) }
  else { g.moveTo(-.04,.08);g.lineTo(-.04,.03);g.arc(.03,.03,.07,Math.PI,Math.PI*1.5);g.lineTo(.08,-.04) }
  g.stroke(); g.restore();
}
// placa num poste: trilhos colocados sobre necessários (como uma fração), curvas embaixo
function sign(s){
  const m=s.m, u=CSS, ok=s.ok, foc=s.focus;
  if(s.zb<-.01) box(s.x-.07,s.y-.07,s.x+.07,s.y+.07,s.zb,.03,C.stone);
  groundShadow(s.x,s.y,Math.max(s.zb,0)+.002,.06,.05,.2);
  if(!s.hang) box(s.x-.022,s.y-.022,s.x+.022,s.y+.022,Math.max(s.zb,0),s.z1,C.sleeper);
  const R=signRect(s,m), X=(R[0]+R[1])/2, w=m.w*u, h=m.h*u, x0=R[0], y0=R[2];
  rr(x0+1.6*u,y0+2*u,w,h,4*u); g.fillStyle=rgb(ok?C.go2:mix(C.line,C.ink,.3),.9); g.fill();
  rr(x0,y0,w,h,4*u); g.fillStyle=rgb(ok?C.go:C.board); g.fill();
  if(foc){ g.lineWidth=3*u; g.strokeStyle=rgb(C.lamp); g.stroke() }
  g.lineWidth=1.3*u; g.strokeStyle=rgb(ok?C.go2:C.ink); rr(x0,y0,w,h,4*u); g.stroke();
  const ink=ok?C['on-solid']:C.ink, sub=ok?C['on-solid']:C.muted;
  g.textAlign='center'; g.textBaseline='middle';
  const fit=(t,f)=>{ g.font=`800 ${f*u}px ${C.font}`; const mw=g.measureText(t).width; return mw>w-3*u?f*(w-3*u)/mw:f };
  let yy=y0+m.pad*u+m.fs*u/2+.5*u;
  const a=String(s.have), b=s.hid?'?':String(s.want);
  g.fillStyle=rgb(ink); g.font=`800 ${fit(a,m.fs)*u}px ${C.font}`; g.fillText(a,X,yy);
  yy+=m.fs*u/2+2*u;
  g.strokeStyle=rgb(sub,ok?.8:1); g.lineWidth=1.2*u; g.beginPath(); g.moveTo(X-w*.3,yy); g.lineTo(X+w*.3,yy); g.stroke();
  yy+=2*u+m.fs*u/2;
  g.fillStyle=rgb(ink); g.font=`800 ${fit(b,m.fs)*u}px ${C.font}`; g.fillText(b,X,yy);
  if(s.cvx){
    yy+=m.fs*u/2+2*u;
    // ícone de curva e "curvas colocadas/necessárias" em letra menor
    const f2=m.fs2, cy=yy+f2*.5*u, ic=f2*.42*u;
    g.strokeStyle=rgb(sub); g.lineWidth=1.3*u; g.lineCap='round'; g.beginPath(); g.moveTo(X-ic,cy+ic); g.lineTo(X-ic,cy); g.arc(X,cy,ic,Math.PI,Math.PI*1.5); g.lineTo(X+ic,cy-ic); g.stroke();
    yy+=f2*u+1*u;
    const t=`${s.ch}/${s.cw}`; g.fillStyle=rgb(ink); g.font=`700 ${fit(t,f2)*u}px ${C.font}`; g.fillText(t,X,yy+f2*u/2);
  }
}
// objeto ordenável: pegada (x0..x1, y0..y1), altura e função de desenho
const obj=(x0,y0,x1,y1,z1,draw,z0=0)=>({x0,y0,x1,y1,z0,z1,draw,k:(x0+x1+y0+y1)/2});
function buildPropList(){
  const P=V.P,n=V.n,pm=V.pm,list=[];
  for(let y=0;y<n;y++) for(let x=0;x<n;x++){
    const i=y*n+x, k=P.cell[i], seed=i+1+Gm.seed;
    if(k===MONTE){ const r=rng(seed*313), s1=r(),s2=r(),s3=r();
      list.push(obj(x+.06,y+.02,x+.52,y+.5,ZT+.7,()=>mountain(x+.3,y+.27,.26,.55+s1*.1,rng(seed*5+1),true)));
      list.push(obj(x+.05,y+.05,x+.95,y+.95,ZT+1.15,()=>mountain(x+.52,y+.52,.44,1.0+s2*.12,rng(seed*5+2),true)));
      list.push(obj(x+.55,y+.55,x+.97,y+.97,ZT+.5,()=>mountain(x+.76,y+.78,.2,.36+s3*.08,rng(seed*5+3),false))); }
    else if(k===CASA){ const r=rng(seed*97), along=(x+y)%2===0, roofC=r()<.5?C.signal:mix(C.signal,C.sleeper,.45);
      list.push(obj(x+.2,y+.2,x+.8,y+.8,ZT+.5,()=>house(x+.5,y+.52,along,roofC)));
      const bx=x+(along?.18:.82), by=y+(along?.86:.2);
      list.push(obj(bx-.12,by-.12,bx+.12,by+.12,ZT+.2,()=>bush(bx,by,ZT,1,mix(C.foliage,C.grassdk,.2)))); }
    else if(k===EST){ const m=pm[i], on=!!m;
      list.push(obj(x+.1,y+.1,x+.17,y+.17,ZT+.7,()=>stationFlag(x,y,on)));
      if(m&(N|S)&&!(m&(E|W))) list.push(obj(x+.02,y+.25,x+.22,y+.85,ZT+.37,()=>canopy(x,y,true)));
      else if(m&(E|W)&&!(m&(N|S))) list.push(obj(x+.25,y+.02,x+.85,y+.22,ZT+.37,()=>canopy(x,y,false))); }
    else if(k===POSTO){ const on=!!pm[i]; list.push(obj(x+.1,y+.09,x+.24,y+.25,ZT+.42,()=>pump(x+.17,y+.17,on))) }
    else if(k===PONTE&&pm[i]){
      if(pm[i]&(N|S)){ list.push(obj(x+.15,y,x+.19,y+1,ZB+.18,()=>railing(x+.17,y,x+.17,y+1))); list.push(obj(x+.81,y,x+.85,y+1,ZB+.18,()=>railing(x+.83,y,x+.83,y+1))) }
      else { list.push(obj(x,y+.15,x+1,y+.19,ZB+.18,()=>railing(x,y+.17,x+1,y+.17))); list.push(obj(x,y+.81,x+1,y+.85,ZB+.18,()=>railing(x,y+.83,x+1,y+.83))) }
    }
  }
  for(const o of Gm.ops) if(o.inn){ const p=Wp(o,TONGUE_U-.1,0); list.push(obj(p[0]-.12,p[1]-.12,p[0]+.12,p[1]+.12,ZT+.24,()=>bufferStop(o))) }
  // enfeites da borda: só fora da malha, longe de placas, aterros e morros; árvores altas só no fundo
  const SL=Gm.slab, r=rng(Gm.seed*7+3), sp=signs;
  for(let y=SL.y0+.2;y<SL.y1-.1;y+=.5) for(let x=SL.x0+.2;x<SL.x1-.1;x+=.5){
    const px=x+(r()-.5)*.3, py=y+(r()-.5)*.3, roll=r(), kind=r(), sz=.7+r()*.4, rs=rng(((px+9)*100+(py+9)*7)|0);
    if(roll>.4) continue;
    if(px>-.32&&px<n+.32&&py>-.32&&py<n+.32) continue;
    if(px<SL.x0+.15||px>SL.x1-.15||py<SL.y0+.15||py>SL.y1-.15) continue;
    if(sp.some(s=>Math.hypot(s.x-px,s.y-py)<.45)) continue;
    if(Gm.ops.some(o=>{const u=(px-o.ex)*o.ox+(py-o.ey)*o.oy, v=(px-o.ex)*o.lx+(py-o.ey)*o.ly; return u>-.2&&Math.abs(v)<.62&&u<(o.inn?TONGUE_U+.1:o.M+.1)})) continue;
    if(Gm.ops.some(o=>!o.inn&&px>o.hillBox.x0-.2&&px<o.hillBox.x1+.2&&py>o.hillBox.y0-.2&&py<o.hillBox.y1+.2)) continue;
    const front=(py>n&&px>-.32)||(px>n&&py>-.32), t=front?(kind<.6?'b':'r'):(kind<.5?'p':kind<.82?'b':'r'), rad=.18*sz;
    list.push(obj(px-rad,py-rad,px+rad,py+rad,t==='p'?.85*sz:.25,()=>t==='p'?pine(px,py,0,sz,rs):t==='b'?bush(px,py,0,sz*1.1,mix(C.foliage,C.grassdk,.25)):pebble(px,py,0,.1*sz,.09*sz,rs,mix(C.stone,C.soil2,.2))));
  }
  return list;
}
function buildSigns(){
  const P=V.P, c=V.c, out=[];
  for(const s of signSpots()){
    const k=s.k, have=s.row?c.rc[k]:c.cc[k], want=s.row?P.rows[k]:P.cols[k], hid=!!(s.row?P.hr:P.hc)[k], cw=(s.row?P.rv:P.cv)[k], ch=(s.row?c.rv:c.cv)[k];
    Object.assign(s,{have,want,hid,cw,ch,ok:V.ok[(s.row?'r':'c')+k]==='ok',focus:!!(V.focus&&V.focus.row===s.row&&V.focus.k===k),m:signMetrics(s.cvx)});
    const o=obj(s.x-.03,s.y-.03,s.x+.03,s.y+.03,s.z1+.5,()=>sign(s),Math.max(0,s.zb));
    const R=signRect(s,s.m), Yb=pj(s.x,s.y,Math.max(0,s.zb))[1];
    o.sb=[R[0]-1.6*CSS,R[1]+1.6*CSS,Math.min(R[2],Yb),Math.max(R[3]+2*CSS,Yb+2)]; o.sign=s; s.o=o; out.push(o);
  }
  return out;
}

/* ---------- Ordenação por profundidade (da demo) ---------- */
function sbox(o){if(o.sb) return o.sb; return[(o.x0-o.y1)*HW,(o.x1-o.y0)*HW,(o.x0+o.y0)*HH-o.z1*ZS,(o.x1+o.y1)*HH-o.z0*ZS]}
const overlap=(a,b)=>!(a[1]<=b[0]||b[1]<=a[0]||a[3]<=b[2]||b[3]<=a[2]);
const behind=(A,B)=>A.x1<=B.x0+1e-3||A.y1<=B.y0+1e-3; // A fica atrás de B
function depthSort(list){
  const m=list.length, bx=list.map(sbox), inc=new Array(m).fill(0), out=list.map(()=>[]);
  for(let i=0;i<m;i++)for(let j=i+1;j<m;j++){
    const a=bx[i],b=bx[j]; if(!overlap(a,b)) continue;
    const A=list[i],Bo=list[j], ab=behind(A,Bo), ba=behind(Bo,A);
    if(ab&&!ba){out[i].push(j);inc[j]++} else if(ba&&!ab){out[j].push(i);inc[i]++}
  }
  const done=new Array(m).fill(false), res=[];
  for(let c=0;c<m;c++){
    let best=-1; for(let i=0;i<m;i++) if(!done[i]&&inc[i]===0&&(best<0||list[i].k<list[best].k)) best=i;
    if(best<0) for(let i=0;i<m;i++) if(!done[i]&&(best<0||list[i].k<list[best].k)) best=i;
    done[best]=true; res.push(list[best]); for(const j of out[best]) inc[j]--;
  }
  return res;
}
// objetos que precisam ser redesenhados por cima de "seeds" (que vieram depois na pintura)
function frontClosure(seeds,pool){
  const out=new Set(), queue=seeds.slice();
  while(queue.length){ const s=queue.pop(), sb=sbox(s);
    for(const p of pool){ if(out.has(p)||seeds.includes(p)) continue; if(!overlap(sb,sbox(p))) continue;
      if(behind(p,s)&&!behind(s,p)) continue; out.add(p); queue.push(p) } }
  return [...out];
}
function drawObjs(list){ for(const o of list){ noShadow=!!o.redraw; o.draw(); noShadow=false } }

function buildProps(){
  signs=buildSigns(); props=buildPropList();
  begin(Lp);
  drawObjs(depthSort(props));
  // placas penduradas na frente vão por cima de tudo (até do trem parado no aterro): desenhadas no fim do quadro
  drawObjs(signs.filter(o=>!o.sign.hang).sort((a,b)=>a.k-b.k));
  hangSigns=signs.filter(o=>o.sign.hang);
  const P=V.P,n=V.n; for(let i=0;i<n*n;i++){ const k=P.cell[i]; if(k===PONTE||k===CURVA) badge(i%n,(i/n)|0,k,!!V.pm[i]) }
}
function buildFront(){
  fronts=[];
  for(const o of Gm.ops) if(!o.inn){
    if(o.back){ const R=rectLocal(o,FU-.14,FU+.04,-o.fw-.04,o.fw+.04); fronts.push(Object.assign(obj(R.x0,R.y0,R.x1,R.y1,1.3,()=>drawPortal(o,FU,-1)),{o})) }
    else{ const R=o.hillBox; fronts.push(Object.assign(obj(R.x0,R.y0,R.x1,R.y1,1.4,()=>{ drawHill(o); fill3(archPts(o,1.42),rgb(C.tunnel)); drawPortal(o,1.42,1); trackStub(o,1.42,o.M-.02) }),{o})) }
  }
  hasFront=fronts.length>0; begin(Lf); if(!hasFront){ frontProps=[]; return }
  drawObjs(depthSort(fronts));
  const pool=props.concat(signs.filter(o=>!o.sign.hang));
  frontProps=frontClosure(fronts,pool).map(p=>Object.assign(Object.create(p),{redraw:true}));
  drawObjs(depthSort(frontProps));
}

/* ---------- Trem ---------- */
const CARS=[{k:'loco',off:0,hl:.35},{k:'tender',off:-.65,hl:.25},{k:'coach',off:-1.27,hl:.32}];
function routeAt(r,d){ // mesmo cálculo do routeXY do jogo
  const p=r.pts,c=r.cum;
  if(d<=0){const a=p[0],b=p[1],l=c[1]||1; return [a[0]+(b[0]-a[0])/l*d,a[1]+(b[1]-a[1])/l*d]}
  let lo=0,hi=c.length-1; d=Math.min(d,c[hi]);
  while(hi-lo>1){const m=(lo+hi)>>1; if(c[m]<=d) lo=m; else hi=m}
  const a=p[lo],b=p[hi],t=(d-c[lo])/((c[hi]-c[lo])||1); return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
}
function carFrame(r,s,hl,bob){
  const f=routeAt(r,s+hl*.6), b=routeAt(r,s-hl*.6), l=Math.hypot(f[0]-b[0],f[1]-b[1])||1;
  return frame((f[0]+b[0])/2,(f[1]+b[1])/2,ZR+bob,(f[0]-b[0])/l,(f[1]-b[1])/l);
}
function wheels(F,ls,r){
  const sg=(F.px+F.py)>=0?1:-1, w=sg*.165, hubs=[];
  for(const l of ls){ const pts=[];for(let a=0;a<12;a++){const t=a/12*Math.PI*2;pts.push(L(F,l+Math.cos(t)*r,w,r+Math.sin(t)*r))}
    fill3(pts,rgb(C.iron)); const h=pj(...L(F,l,w+sg*.004,r)); hubs.push(h); g.fillStyle=rgb(C.steel); g.beginPath(); g.arc(h[0],h[1],1.3,0,7); g.fill() }
  return hubs;
}
function drawCar(c,F,alpha,c1,c2){
  g.save(); g.globalAlpha=alpha;
  const hl=c.hl+.03; flat(F.oz-.02,()=>{g.beginPath();[[-hl,-.2],[hl,-.2],[hl,.2],[-hl,.2]].forEach((q,i)=>{const p=L(F,q[0],q[1],0);i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1])});g.fillStyle='rgba(10,15,20,.22)';g.fill()});
  const ink=C.iron, frontVis=(F.fx+F.fy)>0, win=dark?C.lamp:mix(C.ink,C.draw,.3);
  oBox(F,-c.hl+.02,c.hl-.02,-.15,.15,.05,.11,ink);
  if(c.k==='loco'){
    const hubs=wheels(F,[-.22,0,.2],.075);
    g.strokeStyle=rgb(C.steel);g.lineWidth=1.5;g.beginPath();g.moveTo(hubs[0][0],hubs[0][1]);g.lineTo(hubs[2][0],hubs[2][1]);g.stroke();
    const parts=[
      {l:-.2,d:()=>{ oBox(F,-.34,-.06,-.17,.17,.11,.42,c2);
        const sg=(F.px+F.py)>=0?1:-1, nw=[F.px*sg,F.py*sg,0], w=sg*.1702;
        oPanel(F,[[-.3,w,.27],[-.12,w,.27],[-.12,w,.37],[-.3,w,.37]],nw,rgb(win));
        oBox(F,-.38,-.03,-.2,.2,.42,.46,c1,mix(c1,WHITE,.1)); }},
      {l:.14,d:()=>{
        oPrismL(F,ring8(.12,.25),-.06,.33,c1,ink,c2);
        oPrismL(F,ring8(.125,.25),.08,.105,c2); oPrismL(F,ring8(.125,.25),.22,.245,c2);
        if(frontVis){ const h=pj(...L(F,.335,0,.3)); g.fillStyle=rgb(C.lamp); g.beginPath(); g.arc(h[0],h[1],2.4,0,7); g.fill();
          if(dark){const gl=g.createRadialGradient(h[0],h[1],1,h[0],h[1],14);gl.addColorStop(0,rgb(C.lamp,.45));gl.addColorStop(1,rgb(C.lamp,0));g.fillStyle=gl;g.beginPath();g.arc(h[0],h[1],14,0,7);g.fill()} }
        const ch=L(F,.24,0,0);
        prism(ring8(.045,0).map(q=>[ch[0]+q[0],ch[1]+q[1]]),ch[2]+.34,ch[2]+.46,ink); prism(ring8(.062,0).map(q=>[ch[0]+q[0],ch[1]+q[1]]),ch[2]+.45,ch[2]+.49,ink);
        const dm=L(F,.08,0,.37); sphere(dm[0],dm[1],dm[2],.05,C.lamp);
      }},
      {l:.38,d:()=>{ const sec=[[-.14,.05],[.14,.05],[.14,.12],[-.14,.12]];
        const a=sec.map(q=>L(F,.33,q[0],q[1])), tip=[L(F,.42,-.14,.05),L(F,.42,.14,.05)];
        mesh([{p:[a[0],a[1],tip[1],tip[0]],c:C.signal},{p:[a[3],a[2],a[1],a[0]],c:C.signal},{p:[tip[0],tip[1],a[2],a[3]],c:C.signal},{p:[a[0],tip[0],a[3]],c:C.signal},{p:[a[1],a[2],tip[1]],c:C.signal}],L(F,.36,0,.08)); }},
    ];
    parts.sort((p,q)=>frontVis?p.l-q.l:q.l-p.l).forEach(p=>p.d());
  } else if(c.k==='tender'){
    wheels(F,[-.14,.14],.065);
    oBox(F,-.25,.25,-.16,.16,.11,.31,c2,mix(c2,WHITE,.08));
    fill3([[-.2,-.11],[.2,-.11],[.2,.11],[-.2,.11]].map(q=>L(F,q[0],q[1],.315)),rgb(C.tunnel));
    const r=rng(5); g.fillStyle=rgb(mix(C.tunnel,C.stone,.35)); for(let k=0;k<14;k++){const p=pj(...L(F,(r()-.5)*.36,(r()-.5)*.18,.33));g.beginPath();g.arc(p[0],p[1],1.4,0,7);g.fill()}
  } else {
    wheels(F,[-.2,.2],.065);
    const body=dark?mix(C.wall,C.board,.2):C.wall;
    oBox(F,-.32,.32,-.17,.17,.11,.37,body);
    const sg=(F.px+F.py)>=0?1:-1, nw=[F.px*sg,F.py*sg,0], w=sg*.1705;
    oPanel(F,[[-.32,w,.14],[.32,w,.14],[.32,w,.18],[-.32,w,.18]],nw,rgb(c1));
    for(const l of [-.21,-.07,.07,.21]) oPanel(F,[[l-.045,w,.22],[l+.045,w,.22],[l+.045,w,.31],[l-.045,w,.31]],nw,rgb(win));
    const ef=frontVis?1:-1, ne=[F.fx*ef,F.fy*ef,0], le=ef*.3205;
    oPanel(F,[[le,-.05,.13],[le,.05,.13],[le,.05,.31],[le,-.05,.31]],ne,shade(body,.62));
    oBox(F,-.34,.34,-.19,.19,.37,.395,c2);
    oBox(F,-.3,.3,-.12,.12,.395,.425,c2,mix(c2,WHITE,.1));
  }
  g.restore();
}
const running=()=>trains.some(T=>T.mode==='run');
function trainColors(l){ return l&&V.P.lines.length>1?[C.lamp,mix(C.lamp,COOL,.35)]:[C.loco1,C.loco2] }
const easeOut=t=>1-Math.pow(1-t,3);
function derailAngle(now){
  if(reduced||!derailT0) return 24*Math.PI/180;
  const p=clamp((now-derailT0)/600), a=p<.4?-14*easeOut(p/.4):-14+38*easeOut((p-.4)/.6);
  return a*Math.PI/180;
}
function carObjs(now,t){
  const out=[];
  trains.forEach((T,l)=>{
    const d=T.mode==='run'?T.d:0, idle=T.mode==='idle', [c1,c2]=trainColors(l);
    const bob=idle&&!reduced&&!V.ended?Math.sin(t*9+l)*.006:0;
    for(const c of CARS){
      const s=d+c.off, alpha=T.mode==='run'?clamp((T.r.mouth+.22-s)/.32):1; if(alpha<=.01) continue;
      let F=carFrame(T.r,s,c.hl,bob);
      if(V.lost&&c.k==='loco'){ const a=derailAngle(now), ca=Math.cos(a), sa=Math.sin(a), fx=F.fx*ca-F.fy*sa, fy=F.fx*sa+F.fy*ca;
        F=frame(F.ox+F.px*.05*Math.min(1,Math.abs(a)/.4),F.oy+F.py*.05*Math.min(1,Math.abs(a)/.4),F.oz-.01,fx,fy) }
      const hl=c.hl+.05, cs=[[-hl,-.2],[hl,-.2],[hl,.2],[-hl,.2]].map(q=>L(F,q[0],q[1],0)), xs=cs.map(p=>p[0]), ys=cs.map(p=>p[1]);
      const o=obj(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),ZR+.55,()=>drawCar(c,F,alpha,c1,c2),ZT);
      o.car=true; if(c.k==='loco'){ o.F=F; o.alpha=alpha; o.l=l } out.push(o);
    }
  });
  return out;
}
/* fumaça: uma baforada por batida do chug durante a corrida (o jogo avisa), devagar parado */
function puffAt(F,speed){
  const c=L(F,.24,0,.5);
  puffs.push({x:c[0],y:c[1],z:c[2],vx:-F.fx*speed*.25+.06,vy:-F.fy*speed*.25-.1,vz:.45+Math.random()*.15,t:0,life:1.5+Math.random()*.6,r0:.05+Math.random()*.02});
}
function stepSmoke(dt){ for(const p of puffs){p.t+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vz*=.985} puffs=puffs.filter(p=>p.t<p.life) }
function drawSmoke(){
  const base=dark?mix(C.muted,C.board,.2):mix(C.line,C.muted,.18);
  for(const p of puffs){ const u=clamp(p.t/p.life), [X,Y]=pj(p.x,p.y,p.z), R=(p.r0+u*.16)*ZS, a=(1-u)*(u<.1?u*10:1)*.85; if(!(R>0)||!(a>0)) continue;
    const gr=g.createRadialGradient(X-R*.3,Y-R*.35,R*.1,X,Y,R); gr.addColorStop(0,rgb(mix(base,WHITE,.4),a)); gr.addColorStop(.7,rgb(base,a*.9)); gr.addColorStop(1,rgb(shadeA(base,.8),0));
    g.fillStyle=gr; g.beginPath(); g.arc(X,Y,R,0,7); g.fill() }
}

/* ---------- Camada dinâmica do chão ---------- */
const topZ=i=>{ const k=V.P.cell[i]; return k===RIO||k===PONTE?ZW+.005:ZT+.004 };
function tintCell(i,col,al){ const n=V.n,x=i%n,y=(i/n)|0; flat(topZ(i),()=>{ g.fillStyle=rgb(col,al); g.fillRect(x+.02,y+.02,.96,.96) }) }
function drawWater(t){
  if(!water.length) return;
  const n=V.n;
  flat(ZW,()=>{
    g.lineCap='round';
    water.forEach(i=>{
      const x0=i%n,y0=(i/n)|0, r=rng(i*733+5), w=1;
      g.save(); g.beginPath(); g.rect(x0+.04,y0+.1,w-.08,.78); g.clip();
      for(let k=0;k<4;k++){ const v=y0+.2+k*.2+(r()-.5)*.06, ph=r(), u=((ph+t*.12)%1), cx=x0+u*(w+.3)-.15, al=Math.sin(u*Math.PI)*.6;
        g.strokeStyle=`rgba(255,255,255,${al.toFixed(3)})`; g.lineWidth=.022; g.beginPath(); g.moveTo(cx-.12,v); g.quadraticCurveTo(cx-.06,v-.04,cx,v); g.quadraticCurveTo(cx+.06,v+.04,cx+.12,v); g.stroke() }
      const per=2.6+r()*1.4, ph=r()*per, q=((t+ph)%per)/per, rx=x0+.25+r()*(w-.5), ry=y0+.3+r()*.4;
      if(q<.7){ const s=q/.7; g.strokeStyle=`rgba(255,255,255,${((1-s)*.55).toFixed(3)})`; g.lineWidth=.016; g.beginPath(); g.arc(rx,ry,.04+s*.2,0,Math.PI*2); g.stroke();
        if(s>.25){g.beginPath();g.arc(rx,ry,.04+(s-.25)*.2,0,Math.PI*2);g.stroke()} }
      g.restore();
    });
  });
}
const CHK=[[0,.38],[.06,.12],[.12,.38],[.2,.12],[.3,.38],[.75,.3],[1,0]];
function chkAlpha(p){ for(let k=1;k<CHK.length;k++) if(p<=CHK[k][0]){const a=CHK[k-1],b=CHK[k];return a[1]+(b[1]-a[1])*(p-a[0])/(b[0]-a[0])} return 0 }
function drawTints(now){
  const n=V.n;
  if(V.focus){ for(let j=0;j<n;j++) tintCell(V.focus.row?V.focus.k*n+j:j*n+V.focus.k,C.lamp,.2) }
  if(V.step) for(const i of V.step) tintCell(i,C.lamp,.3);
  const ck=V.check;
  if(ck){ const al=reduced?.3:chkAlpha(clamp((now-ck.t0)/2000));
    if(al>0){
      for(const k of ck.rows){ for(let j=0;j<n;j++) tintCell(k*n+j,C.signal,al); flat(0.002,()=>{g.fillStyle=rgb(C.signal,al);g.fillRect(-1,k,1,1);g.fillRect(n,k,1,1)}) }
      for(const k of ck.cols){ for(let j=0;j<n;j++) tintCell(j*n+k,C.signal,al); flat(0.002,()=>{g.fillStyle=rgb(C.signal,al);g.fillRect(k,-1,1,1);g.fillRect(k,n,1,1)}) }
      for(const i of ck.cells) tintCell(i,C.signal,al);
    } }
  for(const a of anims){
    const p=(now-a.t0)/a.dur;
    if(a.type==='flash') tintCell(a.i,C.signal,.6*(1-easeOut(clamp(p))));
    else if(a.type==='good'){
      const x=a.i%n+.5,y=((a.i/n)|0)+.5, z=topZ(a.i)+.01;
      tintCell(a.i,C.go,.6*(1-easeOut(clamp(p/.9))));
      flat(z,()=>{ const s=.3+1.2*easeOut(clamp(p)); g.beginPath(); g.arc(x,y,.42*s,0,7); g.lineWidth=.07; g.strokeStyle=rgb(C.go,.9*(1-clamp(p))); g.stroke() });
    }
  }
}
function drawSparks(now){
  const n=V.n;
  for(const a of anims) if(a.type==='good'){
    const p=clamp((now-a.t0)/550); if(p>=1) continue; const x=a.i%n+.5,y=((a.i/n)|0)+.5, z=topZ(a.i)+.15+.25*Math.sin(p*Math.PI), e=easeOut(p);
    for(let k=0;k<8;k++){ const an=k*Math.PI/4+.3, [X,Y]=pj(x+Math.cos(an)*.75*e,y+Math.sin(an)*.75*e,z); g.fillStyle=rgb(C.lamp,1-p); g.beginPath(); g.arc(X,Y,(1-.7*e)*2.6,0,7); g.fill() }
  }
}
function drawRailProgress(){
  if(!running()||!order) return;
  const P=V.P,n=V.n, col=rgb(C.go);
  for(const [i,l,thr] of order){ const T=trains[l]; if(!T||T.mode!=='run'||T.d<thr||!V.pm[i]) continue;
    drawRails(cellSegs(i%n,(i/n)|0,V.pm[i],P.cell[i]===CRUZ),col,false) }
}
function drawEnds(t){
  if(!ends.length) return;
  const sc=reduced?1:1+.6*(.5+.5*Math.sin(t*Math.PI*2-Math.PI/2)), al=reduced?1:1-.5*(.5+.5*Math.sin(t*Math.PI*2-Math.PI/2));
  flat(ZR+.01,()=>{ for(const [x,y] of ends){ g.beginPath(); g.arc(x,y,.11*sc,0,7); g.fillStyle=rgb(C.lamp,al); g.fill(); g.lineWidth=.03; g.strokeStyle=rgb(C.board,al); g.stroke() } });
}
function drawGhost(t){
  if(!ghost||reduced) return;
  const T=ghost.T, q=(t%T)/T, cells=ghost.cells, n=V.n;
  const pos=q<.15?0:q>.8?1:(q-.15)/.65, al=q<.15?q/.15*.45:q>.8?(1-(q-.8)/.2)*.45:.45;
  const f=pos*(cells.length-1), k=Math.min(cells.length-2,Math.floor(f)), u=f-k;
  const a=cells[Math.max(0,k)], b=cells[Math.min(cells.length-1,k+1)];
  const x=(a%n)+.5+((b%n)-(a%n))*u, y=((a/n)|0)+.5+(((b/n)|0)-((a/n)|0))*u;
  flat(ZR+.02,()=>{ g.beginPath(); g.arc(x,y,.24,0,7); g.fillStyle=rgb(C.draw,al); g.fill() });
}
function drawTexts(now){
  const n=V.n;
  for(const a of anims) if(a.type==='text'){
    const p=a.static?0:clamp((now-a.t0)/900), al=a.static?1:1-p;
    const [X,Y]=pj(a.i%n+.5,((a.i/n)|0)+.5,ZT+.35), fs=15*CSS, dy=-p*30*CSS;
    g.font=`800 ${fs}px ${C.font}`; g.textAlign='center'; g.textBaseline='middle'; g.lineJoin='round';
    g.lineWidth=4*CSS; g.strokeStyle=rgb(C.board,al); g.strokeText(a.t,X,Y+dy);
    g.fillStyle=rgb(a.c==='good'?C.go:C.signal,al); g.fillText(a.t,X,Y+dy);
  }
}

/* ---------- Quadro ---------- */
let raf=0, lastFrame=0, lastNow=0, lastIdlePuff=0;
function frameDraw(now){
  if(!sized||!V) return;
  const t=now/1000, dt=lastNow?clamp((now-lastNow)/1000,0,.05):0; lastNow=Math.max(lastNow,now);
  anims=anims.filter(a=>a.static||now-a.t0<a.dur);
  g=ctx; g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height); g.drawImage(Lg,0,0); setW(g);
  drawWater(reduced?0:t); drawTints(now); drawRailProgress(); drawEnds(t); drawGhost(t);
  g.setTransform(1,0,0,1,0,0); g.drawImage(Lp,0,0); setW(g);
  // trem: entre os objetos, e por baixo da fachada do túnel enquanto entra nele
  const cars=carObjs(now,t), pool=props.concat(signs.filter(o=>!o.sign.hang)), before=[], after=[];
  for(const c of cars) (fronts.some(f=>overlap(sbox(c),sbox(f))&&behind(f,c)&&!behind(c,f))?after:before).push(c);
  const paint=list=>{ if(!list.length) return; const extra=frontClosure(list,pool).map(p=>Object.assign(Object.create(p),{redraw:true})); drawObjs(depthSort(list.concat(extra))) };
  paint(before);
  if(hasFront){ g.setTransform(1,0,0,1,0,0); g.drawImage(Lf,0,0); setW(g) }
  paint(after);
  drawObjs(hangSigns);
  drawSparks(now);
  // fumaça
  if(!reduced){
    for(const c of cars) if(c.F&&trains[c.l]&&trains[c.l].mode==='idle'&&!V.ended&&now-lastIdlePuff>620/trains.length){ lastIdlePuff=now; puffAt(c.F,0) }
    stepSmoke(dt);
  }else puffs=[];
  drawSmoke();
  drawTexts(now);
}
function wantsAnim(now){
  if(!active||!V||!sized) return false;
  if(anims.some(a=>!a.static)||(V.check&&!reduced)) return true;
  if(trains.some(T=>T.mode==='run'&&now-T.last<500)) return true;
  if(V.lost&&derailT0&&now-derailT0<700&&!reduced) return true;
  if(reduced) return false;
  return puffs.length>0||water.length>0||ends.length>0||!!ghost||(!V.ended&&trains.some(T=>T.mode==='idle'));
}
function fastAnim(now){ return anims.some(a=>!a.static)||!!V.check||trains.some(T=>T.mode==='run'&&now-T.last<500)||(V.lost&&now-derailT0<700) }
function loop(now){
  raf=0; if(!wantsAnim(now)) return;
  // só o cenário (água, pontas piscando, fumaça parada): ~24 quadros por segundo bastam
  if(fastAnim(now)||now-lastFrame>=40){ lastFrame=now; frameDraw(now) }
  raf=requestAnimationFrame(loop);
}
function kick(){ if(!raf&&wantsAnim(performance.now())) raf=requestAnimationFrame(loop) }

/* ---------- Montagem ---------- */
function paletteKey(){
  const de=document.documentElement;
  return [de.dataset.theme||'',window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches,styleEl&&styleEl.dataset.loco,styleEl&&styleEl.dataset.skin].join('|');
}
let pid=0; const pids=new WeakMap();
function rebuild(full){
  if(!V||!active) return;
  const pk=paletteKey(); if(pk!==palKey){ palKey=pk; readPalette(styleEl); full=true }
  if(V.P!==lastP){ lastP=V.P; Gm=buildGeo(V.P,V.n); full=true }
  if(full||!sized){ if(!resize()) return; baseKey='' }
  if(!pids.has(V.P)) pids.set(V.P,++pid);
  const bk=[pids.get(V.P),Array.from(V.given).join(''),palKey,cv.width,cv.height,K.toFixed(5)].join('/');
  if(bk!==baseKey){ baseKey=bk; buildBase() }
  buildGround(); buildProps(); buildFront();
}
function takeView(v){
  const prev=V; V=v;
  const P=v.P,n=v.n,pm=v.pm, now=performance.now();
  reduced=!!v.reduced;
  // pontas soltas (como os pontos âmbar do SVG)
  ends=[];
  if(!v.ended) for(let i=0;i<n*n;i++){ if(!pm[i]) continue; const x=i%n,y=(i/n)|0;
    for(const d of DIRS) if(pm[i]&d){ const nx=x+DX[d],ny=y+DY[d]; if(nx<0||ny<0||nx>=n||ny>=n) continue; if(!(pm[ny*n+nx]&(d===N?S:d===S?N:d===E?W:E))) ends.push([x+.5+DX[d]*.5,y+.5+DY[d]*.5]) }
    if(!v.given[i]&&[N,E,S,W].filter(d=>pm[i]&d).length===1) ends.push([x+.5,y+.5]) }
  ghost=v.step&&v.step.length>1?{cells:v.step,T:.55*v.step.length+.9}:null;
  // efeitos do lance (vermelho no erro, verde e texto nos pontos)
  anims=prev&&prev.P===P?anims.filter(a=>!a.static):[];
  for(const i of v.flash||[]) if(!reduced) anims.push({type:'flash',i,t0:now,dur:500});
  for(const f of v.fx||[]){
    anims.push({type:'text',i:f.i,t:f.t,c:f.c,t0:now,dur:900,static:reduced});
    if(f.c==='good'&&!reduced) anims.push({type:'good',i:f.i,t0:now,dur:550});
  }
  // trens: parados na entrada até ganhar; correm quando o jogo manda
  const samePuzzle=prev&&prev.P===P;
  if(!samePuzzle){ trains=[]; puffs=[]; derailT0=0 }
  if(!v.solved) trains=P.lines.map((Ln,l)=>({r:v.route(Ln),mode:'idle',d:0,last:now}));
  else if(v.winAnim){ trains=P.lines.map((Ln,l)=>({r:v.route(Ln),mode:'run',d:0,last:now})) }
  else if(!running()) trains=[];
  if(v.lost&&!(samePuzzle&&prev.lost)) derailT0=now; if(!v.lost) derailT0=0;
  // ordem de cada casa no caminho, para o trilho ficar verde quando o trem passa
  order=null;
  if(v.solved){ order=[]; const seen=new Set();
    P.lines.forEach((Ln,l)=>{ const r=v.route(Ln); Ln.path.forEach((i,k)=>{ if(seen.has(i)) return; seen.add(i); order.push([i,l,r.cum[8*k+5]]) }) }) }
}

const ISO={
  ok:!!(document.createElement('canvas').getContext),
  get active(){ return active },
  attach(opt){
    host=opt.host; cv=opt.canvas; styleEl=opt.styleEl||document.documentElement; ctx=cv.getContext('2d');
    if(window.ResizeObserver) new ResizeObserver(()=>{ if(active&&V){ sized=false; rebuild(true); frameDraw(performance.now()); kick() } }).observe(host);
    else window.addEventListener('resize',()=>{ if(active&&V){ sized=false; rebuild(true); frameDraw(performance.now()) } });
    const re=()=>{ if(active&&V){ palKey=''; rebuild(true); frameDraw(performance.now()); kick() } };
    if(window.matchMedia){ const mq=matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener?mq.addEventListener('change',re):mq.addListener(re) }
    if(reduceMQ){ const f=()=>{ reduced=reduceMQ.matches; if(V) V.reduced=reduced; puffs=[]; if(active&&V){ frameDraw(performance.now()); kick() } }; reduceMQ.addEventListener?reduceMQ.addEventListener('change',f):reduceMQ.addListener(f) }
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(()=>{ if(active&&V){ buildProps(); buildFront(); frameDraw(performance.now()) } });
  },
  setActive(on){ active=!!on; if(!active){ cancelAnimationFrame(raf); raf=0; trains=trains.filter(T=>T.mode!=='run'); puffs=[] } },
  render(v){
    takeView(v); if(!active) return;
    rebuild(false); frameDraw(performance.now()); kick();
  },
  // ponto do toque em coordenadas da malha (x = coluna, y = linha); placas viram um ponto na faixa delas
  pointAt(clientX,clientY){
    if(!sized||!V) return null;
    const r=cv.getBoundingClientRect(); if(!r.width) return null;
    const dx=(clientX-r.left)*cv.width/r.width, dy=(clientY-r.top)*cv.height/r.height;
    const X=(dx-OX)/K+B.x0, Y=(dy-OY)/K+B.y0, a=X/HW, b=(Y+ZT*ZS)/HH, x=(a+b)/2, y=(b-a)/2, n=V.n;
    if(x>=0&&y>=0&&x<n&&y<n) return {x,y};
    const pad=4*CSS;
    for(let k=signs.length-1;k>=0;k--){ const o=signs[k], s=o.sign, sb=o.sb;
      if(X>=sb[0]-pad&&X<=sb[1]+pad&&Y>=sb[2]-pad&&Y<=sb[3]) return s.row?{x:-.5,y:s.k+.5}:{x:s.k+.5,y:-.5} }
    return {x,y};
  },
  cellAt(clientX,clientY){ const p=ISO.pointAt(clientX,clientY), n=V&&V.n; if(!p||p.x<0||p.y<0||p.x>=n||p.y>=n) return -1; return Math.floor(p.y)*n+Math.floor(p.x) },
  trainStart(){ const now=performance.now(); for(const T of trains){ T.mode='run'; T.d=0; T.last=now } kick() },
  trainHead(l,d){ const T=trains[l]; if(!T||T.mode!=='run') return; T.d=d; T.last=performance.now(); kick() },
  trainPuff(l,rate){ const T=trains[l]; if(!T||T.mode!=='run'||reduced) return; const F=carFrame(T.r,T.d,CARS[0].hl,0); puffAt(F,1.4*(rate||1)) }
};
window.ISO=ISO;
})();
