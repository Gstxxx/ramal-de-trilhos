/* Ramal de Trilhos — núcleo puro: gerador, solucionador e níveis (LV).
   Usado pelo jogo no navegador (<script src="core.js">: tudo vira global, como quando morava no index.html) e pelo
   servidor (require('../core.js') em api/week.js, que refaz o mapa a partir da seed para conferir a solução).
   Mexer aqui muda os mapas de todas as seeds: compare P.sol de um lote de seeds antes e depois. */
//CORE-START
const N=1,E=2,S=4,W=8, DIRS=[N,E,S,W];
const DX={1:0,2:1,4:0,8:-1}, DY={1:-1,2:0,4:1,8:0}, OPP={1:4,2:8,4:1,8:2};
const pop=m=>(m&1)+(m>>1&1)+(m>>2&1)+(m>>3&1);
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function outsideDirs(i,n){const r=(i/n)|0,c=i%n,d=[];if(r===0)d.push(N);if(r===n-1)d.push(S);if(c===0)d.push(W);if(c===n-1)d.push(E);return d}
function step(i,d,n){const r=((i/n)|0)+DY[d],c=i%n+DX[d];return(r<0||c<0||r>=n||c>=n)?-1:r*n+c}
function shuf(a,rand){for(let k=a.length-1;k>0;k--){const j=rand()*(k+1)|0;[a[k],a[j]]=[a[j],a[k]]}return a}
// tipos de casa (P.cell): 1 rio, 2 montanha, 3 casa = obstáculos, nunca levam trilho
// 4 estação: o trem tem que passar por ela; 5 ponte: trilho reto; 6 curva: trilho em curva
// 7 posto de combustível: o trem anda no máximo P.K casas seguidas sem passar por um
// 8 cruzamento: o caminho passa duas vezes, reto nos dois sentidos (peça 15), e a casa conta 2 nas placas
const RIO=1,MONTE=2,CASA=3,EST=4,PONTE=5,CURVA=6,POSTO=7,CRUZ=8, isObs=k=>k>=RIO&&k<=CASA;
const MASKS=[0,N|S,E|W,N|E,N|W,S|E,S|W], TRACK=MASKS.slice(1), RETO=[N|S,E|W], CURVO=[N|E,N|W,S|E,S|W];
const isCurve=m=>m===(N|E)||m===(N|W)||m===(S|E)||m===(S|W);
const X4=N|E|S|W, wt=m=>m===X4?2:m?1:0;

// cr = cruzamentos exigidos: o passeio pode atravessar em linha reta uma casa já percorrida reta no outro sentido
// ln = número de linhas (cada uma da borda até a borda); devolve a lista de caminhos
function makePath(n,rand,cr,ln){
  cr=cr||0; ln=ln||1;
  const lo=Math.floor(n*n*.42), hi=Math.floor(n*n*.64), border=[];
  for(let i=0;i<n*n;i++) if(outsideDirs(i,n).length) border.push(i);
  for(let a=0;a<50000;a++){
    const target=lo+Math.floor(rand()*(hi-lo+1)), tgt=Math.ceil(target/ln), max=Math.ceil(hi/ln)+cr;
    const seen=new Uint8Array(n*n), msk=new Uint8Array(n*n), lines=[]; let crosses=0;
    for(let l=0;l<ln;l++){
      const free=border.filter(i=>!seen[i]); if(!free.length) break;
      const s=free[rand()*free.length|0]; seen[s]=1; const path=[s];
      for(;;){
        const cur=path[path.length-1];
        if(path.length>=tgt && outsideDirs(cur,n).length && (l<ln-1||crosses>=cr)){ lines.push(path); break }
        if(path.length>=max) break;
        const opts=[]; for(const d of DIRS){const j=step(cur,d,n); if(j<0) continue;
          if(!seen[j]) opts.push([d,j]);
          else if(cr&&crosses<=cr&&msk[j]===((d&(N|S))?(E|W):(N|S))){const k=step(j,d,n); if(k>=0&&!seen[k]) opts.push([d,j,k],[d,j,k])}}
        if(!opts.length) break;
        const o=opts[rand()*opts.length|0], d=o[0], nx=o[o.length-1]; msk[cur]|=d;
        if(o.length===3){ msk[o[1]]=X4; path.push(o[1]); crosses++ }
        msk[nx]|=OPP[d]; seen[nx]=1; path.push(nx);
      }
      if(lines.length<=l) break;
    }
    if(lines.length===ln) return lines;
  }
  return null;
}

// cada locomotiva tem que chegar ao seu túnel, e juntas cobrir todo trilho do tabuleiro (total)
function traceOK(p,m,total){
  const n=p.n; let cnt=0;
  for(const L of p.lines){
    let cur=L.start,inDir=L.startDir,run=0;
    for(let g=0;;g++){
      const k=m[cur]; if(g>2*n*n||k!==X4&&pop(k)!==2||!(k&inDir)) return false; cnt++;
      if(p.K){ run=p.cell[cur]===POSTO?0:run+1; if(run>p.K) return false }
      const out=k===X4?OPP[inDir]:k&~inDir;
      if(cur===L.end&&out===L.endDir) break;
      const nx=step(cur,out,n); if(nx<0) return false;
      cur=nx; inDir=OPP[out];
    }
  }
  return cnt===total;
}

function solve(p,fixed,limit,cap){
  const n=p.n,m=new Uint8Array(n*n),colCnt=new Int16Array(n),sols=[];let nodes=0,aborted=false;
  const opn=new Uint8Array(n*n); for(const L of p.lines){ opn[L.start]|=L.startDir; opn[L.end]|=L.endDir }
  const open=(i,d)=>!!(opn[i]&d);
  // peças possíveis por casa e quanto ainda cabe à direita (linha) / abaixo (coluna)
  // (o mesmo para curvas, nas placas de curva)
  const al=[],mx=new Uint8Array(n*n),mc=new Uint8Array(n*n),rRem=new Int16Array(n*n),cRem=new Int16Array(n*n),rRemC=new Int16Array(n*n),cRemC=new Int16Array(n*n),colCv=new Int16Array(n);
  for(let i=0;i<n*n;i++){ al[i]=fixed[i]?[fixed[i]]:isObs(p.cell[i])?[0]:({[EST]:TRACK,[PONTE]:RETO,[CURVA]:CURVO,[CRUZ]:[X4]})[p.cell[i]]||MASKS; mx[i]=Math.max(...al[i].map(wt)); mc[i]=al[i].some(isCurve)?1:0 }
  for(let r=0;r<n;r++) for(let c=n-2;c>=0;c--){ const i=r*n+c; rRem[i]=rRem[i+1]+mx[i+1]; rRemC[i]=rRemC[i+1]+mc[i+1] }
  for(let c=0;c<n;c++) for(let r=n-2;r>=0;r--){ const i=r*n+c; cRem[i]=cRem[i+n]+mx[i+n]; cRemC[i]=cRemC[i+n]+mc[i+n] }
  (function rec(i,rowCnt,rowCv){
    if(aborted||sols.length>=limit) return;
    // o total vem do próprio tabuleiro: com placa oculta o jogador não sabe o comprimento do caminho
    if(i===n*n){ if(traceOK(p,m,m.reduce((a,v)=>a+wt(v),0))) sols.push(m.slice()); return; }
    if(++nodes>cap){aborted=true;return}
    const r=(i/n)|0,c=i%n; let inM=0;
    if(r===0){ if(open(i,N)) inM|=N } else if(m[i-n]&S) inM|=N;
    if(c===0){ if(open(i,W)) inM|=W } else if(m[i-1]&E) inM|=W;
    for(const mask of al[i]){
      if((mask&(N|W))!==inM) continue;
      if(c===n-1 && !!(mask&E)!==open(i,E)) continue;
      if(r===n-1 && !!(mask&S)!==open(i,S)) continue;
      const t=wt(mask);
      if(!p.hr[r] && (rowCnt+t>p.rows[r] || rowCnt+t+rRem[i]<p.rows[r])) continue;
      if(!p.hc[c] && (colCnt[c]+t>p.cols[c] || colCnt[c]+t+cRem[i]<p.cols[c])) continue;
      const v=isCurve(mask)?1:0;
      if(p.rv[r]>=0 && (rowCv+v>p.rv[r] || rowCv+v+rRemC[i]<p.rv[r])) continue;
      if(p.cv[c]>=0 && (colCv[c]+v>p.cv[c] || colCv[c]+v+cRemC[i]<p.cv[c])) continue;
      m[i]=mask; colCnt[c]+=t; colCv[c]+=v;
      rec(i+1, c===n-1?0:rowCnt+t, c===n-1?0:rowCv+v);
      colCnt[c]-=t; colCv[c]-=v;
    }
    m[i]=0;
  })(0,0,0);
  return {sols,aborted};
}

// lines: [{path,startDir,endDir}]; P.path junta todas, P.start/P.end/... são os da primeira linha
function puzzleFromLines(n,lines){
  const sol=new Uint8Array(n*n), rows=new Array(n).fill(0), cols=new Array(n).fill(0), fixed=new Uint8Array(n*n);
  const dirTo=(a,b)=>DIRS.find(d=>step(a,d,n)===b);
  for(const L of lines){
    const path=L.path; L.start=path[0]; L.end=path[path.length-1];
    path.forEach((i,k)=>{
      sol[i]|=(k?dirTo(i,path[k-1]):L.startDir)|(k<path.length-1?dirTo(i,path[k+1]):L.endDir);
      rows[(i/n)|0]++; cols[i%n]++;
    });
  }
  for(const L of lines){ fixed[L.start]=sol[L.start]; fixed[L.end]=sol[L.end] }
  const path=lines.flatMap(L=>L.path), {start,end,startDir,endDir}=lines[0];
  return {n,lines,path,sol,rows,cols,start,end,startDir,endDir,total:path.length,fixed,hints:2*lines.length,cell:sol.map(v=>v===X4?CRUZ:0),hr:new Uint8Array(n),hc:new Uint8Array(n),rv:new Array(n).fill(-1),cv:new Array(n).fill(-1),K:0};
}
function puzzleFromPath(n,path,startDir,endDir){ return puzzleFromLines(n,[{path,startDir,endDir}]) }
// enfeita o tabuleiro com as mecânicas do nível (cfg) antes de conferir a unicidade
function decorate(p,rand,cfg){
  const n=p.n,{sol,cell}=p;
  if(cfg.ob){
    const free=shuf([...sol.keys()].filter(i=>!sol[i]),rand);
    for(const i of free.slice(0,Math.round(free.length*cfg.ob))){
      // vizinho do mesmo tipo forma rios e serras contínuos
      const nb=DIRS.map(d=>step(i,d,n)).filter(j=>j>=0&&isObs(cell[j]));
      cell[i]=nb.length&&rand()<.6?cell[nb[rand()*nb.length|0]]:1+(rand()*3|0);
    }
  }
  // placas ocultas: mostram "?" (k<n = linha k, senão coluna k-n)
  // casas do caminho que podem ganhar marcação (fora as pontas)
  const ends=new Set(p.lines.flatMap(L=>[L.start,L.end]));
  const inner=shuf(p.path.filter(i=>!ends.has(i)&&!cell[i]),rand);
  if(cfg.st) for(const i of inner.splice(0,cfg.st)) cell[i]=EST;
  if(cfg.sh) for(const i of inner.splice(0,cfg.sh)) cell[i]=isCurve(sol[i])?CURVA:PONTE;
  if(cfg.fu){
    // postos ao longo do caminho, um a cada K/2..K casas; o K mostrado é o maior trecho sem posto
    for(const {path} of p.lines){
      const L=path.length,ok=k=>k>0&&k<L-1&&!cell[path[k]];
      for(let last=-1;L-1-last>cfg.fu;){
        const hi=Math.min(L-2,last+cfg.fu+1),lo=last+1+Math.ceil(cfg.fu/2);
        let k=lo+(rand()*(hi-lo+1)|0); while(k>last&&!ok(k)) k--; if(k<=last) break;
        cell[path[k]]=POSTO; last=k;
      }
      let run=0; for(const i of path){ run=cell[i]===POSTO?0:run+1; p.K=Math.max(p.K,run) }
    }
    // um posto fora do caminho, pra não entregar o traçado
    const off=[...sol.keys()].filter(i=>!sol[i]&&!cell[i]); if(off.length) cell[off[rand()*off.length|0]]=POSTO;
  }
  const ks=shuf([...Array(2*n).keys()],rand);
  if(cfg.hid) for(const k of ks.splice(0,cfg.hid)) (k<n?p.hr:p.hc)[k%n]=1;
  // placas de curva: segundo número com quantas curvas a linha/coluna tem
  if(cfg.cv) for(const k of ks.splice(0,cfg.cv)){ let c=0; for(let j=0;j<n;j++) c+=isCurve(sol[k<n?k*n+j:j*n+k-n])?1:0; (k<n?p.rv:p.cv)[k%n]=c }
}
function candidate(n,rand,cfg){
  cfg=cfg||{}; const paths=makePath(n,rand,cfg.cr,cfg.ln); if(!paths) return null;
  const pick=a=>a[rand()*a.length|0], used=[], lines=[];
  // pontas abertas em lados opostos da mesma linha/coluna tirariam o lugar da placa
  const clash=(i,d)=>used.some(([j,e])=>(d|e)===(W|E)&&((i/n)|0)===((j/n)|0)||(d|e)===(N|S)&&i%n===j%n);
  for(const path of paths){
    const dd=[path[0],path[path.length-1]].map(i=>{ const o=outsideDirs(i,n).filter(d=>!clash(i,d)); if(!o.length) return 0; const d=pick(o); used.push([i,d]); return d });
    if(!dd[0]||!dd[1]) return null;
    lines.push({path,startDir:dd[0],endDir:dd[1]});
  }
  const p=puzzleFromLines(n,lines), {sol,fixed,path}=p, ends=new Set(lines.flatMap(L=>[L.start,L.end]));
  decorate(p,rand,cfg);
  const CAP=150000;
  for(let g=0;g<n*n;g++){
    const res=solve(p,fixed,2,CAP);
    let pool;
    if(res.aborted){ pool=path.filter(i=>!fixed[i]) }
    else{
      const other=res.sols.find(s=>s.some((v,i)=>v!==sol[i]));
      if(!other) break;
      pool=path.filter(i=>!fixed[i]&&other[i]!==sol[i]);
    }
    if(!pool.length) break;
    const i=pick(pool); fixed[i]=sol[i];
  }
  const extras=shuf(path.filter(i=>fixed[i]&&!ends.has(i)),rand);
  for(const i of extras){
    fixed[i]=0; const res=solve(p,fixed,2,CAP);
    if(res.aborted||res.sols.length!==1) fixed[i]=sol[i];
  }
  p.hints=fixed.reduce((a,v)=>a+(v?1:0),0);
  return p;
}

function buildPuzzle(n,seed,extra,cfg){
  const rand=mulberry32((seed*7919+n*104729)|0); let best=null;
  for(let k=0;k<40&&(k<4||!best);k++){ const p=candidate(n,rand,cfg); if(p&&(!best||p.hints<best.hints)) best=p; if(best&&best.hints<=2*best.lines.length+1) break }
  // níveis fáceis mostram mais peças prontas
  const free=shuf(best.path.filter(i=>!best.fixed[i]),rand);
  for(const i of free.slice(0,Math.round((extra||0)*best.total))) best.fixed[i]=best.sol[i];
  return best;
}
//CORE-END

// mecânicas por nível: ob = fração das casas livres com obstáculo
// hid = placas ocultas, st = estações, sh = pontes/curvas, cv = placas de curva, fu = casas por tanque, cr = cruzamentos, ln = linhas
const LV=[{n:5,x:.3,t:120,ob:.3},{n:6,x:.2,t:210,ob:.25,hid:2,st:2},{n:7,x:.1,t:300,ob:.2,hid:2,st:2,sh:3,cv:3},{n:8,x:0,t:480,ob:.15,hid:3,st:2,sh:3,cv:3,fu:6,cr:1},
  {n:8,x:0,t:540,ob:.12,hid:2,st:2,sh:2,cv:2,fu:6,cr:1,ln:2}];

// Semanal (R$ virtuais): dinheiro de mentira, competição da semana entre amigos. Nada se compra, nada se saca.
// As mesmas regras valem no jogo (projeção ao vivo) e no api/week.js (que paga de verdade... em R$ de mentira).
const WEEK={
  START:1000,                  // saldo de cada jogador na primeira ação da semana
  STAKES:[50,100,250,500],     // apostas fixas; "Tudo" aposta o saldo inteiro
  LEVEL_MULT:[1.3,1.6,2,2.5,3],// multiplicador por nível (Fácil .. Mestre+)
  TIME_MIN:.8, TIME_MAX:1.3,   // fator de tempo: 1.3 terminando na hora, caindo em linha reta até 0.8 sem tempo sobrando
  ERR_MULT:[1,.85,.7],         // fator por erros: 0, 1 e 2 (com 3 erros as vidas acabam e a aposta se perde)
  GRACE:60,                    // segundos depois do tempo do nível até uma rodada aberta expirar (perdida)
  SLACK:5,                     // segundos de tolerância de rede ao conferir o tempo de uma vitória
};
// fatores do prêmio: lm nível, tm tempo, em erros; m = lm·tm·em, prêmio = aposta × m
function weekMult(lvl,secs,errors){
  const T=LV[lvl].t, left=Math.max(0,Math.min(1,1-secs/T)), e=Math.max(0,Math.min(WEEK.ERR_MULT.length-1,errors|0));
  const lm=WEEK.LEVEL_MULT[lvl], tm=WEEK.TIME_MIN+(WEEK.TIME_MAX-WEEK.TIME_MIN)*left, em=WEEK.ERR_MULT[e];
  return {lm,tm,em,m:lm*tm*em};
}
const weekPayout=(stake,lvl,secs,errors)=>Math.round(stake*weekMult(lvl,secs,errors).m);
// Semana de segunda 00:00 a domingo 23:59 no horário de Brasília (UTC-3, sem horário de verão).
// Chave = semana ISO da data em Brasília, ex. '2026-W50'. weekEnd = instante (ms UTC) em que essa semana fecha.
const BRT=3*3600e3;
function weekKey(ms){
  const d=new Date((ms==null?Date.now():ms)-BRT); d.setUTCHours(0,0,0,0);
  d.setUTCDate(d.getUTCDate()+3-(d.getUTCDay()+6)%7); // quinta-feira da mesma semana decide o ano ISO
  const y=d.getUTCFullYear(), wk=Math.floor((d-Date.UTC(y,0,1))/864e5/7)+1;
  return y+'-W'+String(wk).padStart(2,'0');
}
function weekEnd(ms){
  const d=new Date((ms==null?Date.now():ms)-BRT); d.setUTCHours(0,0,0,0);
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7+7); // próxima segunda 00:00 em Brasília
  return d.getTime()+BRT;
}

if(typeof module!=='undefined'&&module.exports) module.exports={N,E,S,W,DIRS,DX,DY,OPP,pop,mulberry32,outsideDirs,step,shuf,
  RIO,MONTE,CASA,EST,PONTE,CURVA,POSTO,CRUZ,isObs,MASKS,TRACK,RETO,CURVO,isCurve,X4,wt,
  makePath,traceOK,solve,puzzleFromLines,puzzleFromPath,decorate,candidate,buildPuzzle,LV,
  WEEK,weekMult,weekPayout,weekKey,weekEnd};
