(function () {
  "use strict";
  var D = window.__RB19__;
  if (!D) return;
  var PH = D.physics, TR = D.track, KMH = 3.6;

  // ---- Física compartida (mateix model que el simulador) ----
  function airDensity(alt){ return PH.rho0 * Math.exp(-alt / PH.scaleHeight); }
  function cdEff(p){ return p.cd * (p.drs ? (1 - PH.drsCdReduction) : 1); }
  function clEff(p){ return p.cl * (1 + (p.ge/100) * 0.6); }
  function drag(v, p){ return 0.5 * airDensity(p.alt) * v*v * p.area * cdEff(p); }
  function down(v, p){ return 0.5 * airDensity(p.alt) * v*v * p.area * clEff(p); }
  function topSpeed(p){
    var rho = airDensity(p.alt), v = 60;
    for (var i=0;i<90;i++){
      var fe = Math.min(PH.tractionMax, PH.powerW/Math.max(v,5));
      var fl = 0.5*rho*v*v*p.area*clEff(p);
      var fd = 0.5*rho*v*v*p.area*cdEff(p);
      var frr = PH.crr*(p.mass*PH.g+fl);
      v += (fe-fd-frr)>0 ? 0.6 : -0.6; if (v<5) v=5;
    }
    return v;
  }
  function cornerSpeed(p){
    var rho = airDensity(p.alt);
    var denom = (p.mass/TR.chicaneRadius) - 0.5*PH.mu*rho*p.area*clEff(p);
    if (denom<=0) return 140;
    return Math.sqrt(Math.max(PH.mu*p.mass*PH.g/denom,0));
  }
  function goesOff(p){
    var rho = airDensity(p.alt), vtop = topSpeed(p), vcor = cornerSpeed(p), vAvg=(vtop+vcor)/2;
    var fl = 0.5*rho*vAvg*vAvg*p.area*clEff(p);
    var aB = PH.mu*(PH.g+fl/p.mass) + (0.5*rho*vAvg*vAvg*p.area*cdEff(p))/p.mass;
    var d = (vtop*vtop - vcor*vcor)/(2*aB);
    return d > TR.brakeZone;
  }

  // ---- Referència real del RB19 a Monza (2023) ----
  var realRef = { name:"RB19 2023 · Monza", color:"#ffd400", cd:0.75, cl:1.85, ge:62, alt:162, area:1.45, mass:798, drs:false, real:true, vtopReal:344 };

  // ---- Proves desades per l'usuari (localStorage) ----
  var PALETTE = ["#18e0ff","#ff3355","#2e7bff","#7CFFB0","#ff9f1c","#c77dff","#ff6ec7","#9aff66"];
  function loadTests(){ try { return JSON.parse(localStorage.getItem("rb19_tests") || "[]"); } catch(e){ return []; } }
  function saveTests(arr){ try { localStorage.setItem("rb19_tests", JSON.stringify(arr)); } catch(e){} }
  function deleteTest(ts){ saveTests(loadTests().filter(function(t){ return t.ts !== ts; })); refreshAll(); }

  function testToSeries(t, i){
    return { name:t.name, color:PALETTE[i % PALETTE.length], cd:t.cd, cl:t.cl, ge:t.ge, alt:t.alt, area:t.area, mass:t.mass, drs:t.drs };
  }
  function seriesList(){
    return [realRef].concat(loadTests().map(testToSeries));
  }

  // ---- Chart rendering ----
  var cv = document.getElementById("bigChart"), ctx = cv.getContext("2d");
  function resize(){ var r=cv.getBoundingClientRect(); var dpr=Math.min(window.devicePixelRatio||1,2); cv.width=r.width*dpr; cv.height=r.height*dpr; ctx.setTransform(dpr,0,0,dpr,0,0); cv._w=r.width; cv._h=r.height; }
  window.addEventListener("resize", function(){ resize(); draw(); });

  var pad = { l:60, r:20, t:20, b:42 };
  function clear(){ ctx.clearRect(0,0,cv._w,cv._h); }
  function px(x, maxX){ return pad.l + (cv._w-pad.l-pad.r)*x/maxX; }
  function py(y, maxY){ return pad.t + (cv._h-pad.t-pad.b)*(1 - y/maxY); }

  function grid(maxY, unitY, maxX, unitX){
    var w=cv._w,h=cv._h, gw=w-pad.l-pad.r, gh=h-pad.t-pad.b;
    ctx.strokeStyle="rgba(255,255,255,.07)"; ctx.fillStyle="rgba(255,255,255,.45)"; ctx.font="11px 'JetBrains Mono', monospace"; ctx.lineWidth=1;
    for (var i=0;i<=5;i++){ var y=pad.t+gh*i/5; ctx.beginPath(); ctx.moveTo(pad.l,y); ctx.lineTo(w-pad.r,y); ctx.stroke(); ctx.textAlign="right"; ctx.fillText(Math.round(maxY*(5-i)/5), pad.l-8, y+4); }
    for (var j=0;j<=6;j++){ var x=pad.l+gw*j/6; ctx.textAlign="center"; ctx.fillText(Math.round(maxX*j/6), x, h-pad.b+18); }
    ctx.textAlign="center"; ctx.fillStyle="rgba(255,255,255,.6)"; ctx.fillText(unitX, w/2, h-6);
    ctx.save(); ctx.translate(14,h/2); ctx.rotate(-Math.PI/2); ctx.fillText(unitY,0,0); ctx.restore();
  }

  var anim = 0, animType = "drag";

  function drawLines(fn, maxY, unitY){
    var maxX=360, list=seriesList();
    clear(); grid(maxY, unitY, maxX, "Velocitat (km/h)");
    list.forEach(function(p){
      ctx.beginPath();
      for (var kmh=0; kmh<=maxX*anim; kmh+=4){
        var v=kmh/KMH, X=px(kmh,maxX), Y=py(fn(v,p),maxY);
        if (kmh===0) ctx.moveTo(X,Y); else ctx.lineTo(X,Y);
      }
      ctx.strokeStyle=p.color; ctx.lineWidth=p.real?3.4:2.4; if(p.real){ctx.setLineDash([]);} ctx.lineJoin="round"; ctx.stroke();
    });
  }

  function drawBars(){
    clear();
    var w=cv._w,h=cv._h, gh=h-pad.t-pad.b, list=seriesList(), maxY=380;
    ctx.strokeStyle="rgba(255,255,255,.07)"; ctx.fillStyle="rgba(255,255,255,.45)"; ctx.font="11px 'JetBrains Mono', monospace";
    for (var i=0;i<=5;i++){ var y=pad.t+gh*i/5; ctx.beginPath(); ctx.moveTo(pad.l,y); ctx.lineTo(w-pad.r,y); ctx.stroke(); ctx.textAlign="right"; ctx.fillText(Math.round(maxY*(5-i)/5), pad.l-8, y+4); }
    var n=list.length, gw=w-pad.l-pad.r, bw=Math.min(70, gw/n*0.55);
    list.forEach(function(p,idx){
      var top = (p.real && p.vtopReal ? p.vtopReal : topSpeed(p)*KMH) * anim, cx = pad.l + gw*(idx+0.5)/n, bh = gh*Math.min(top/maxY,1);
      var grad = ctx.createLinearGradient(0,pad.t+gh-bh,0,pad.t+gh); grad.addColorStop(0,p.color); grad.addColorStop(1,"rgba(255,255,255,.05)");
      ctx.fillStyle=grad; ctx.fillRect(cx-bw/2, pad.t+gh-bh, bw, bh);
      if (p.real){ ctx.strokeStyle=p.color; ctx.lineWidth=2; ctx.strokeRect(cx-bw/2, pad.t+gh-bh, bw, bh); }
      ctx.fillStyle="#fff"; ctx.font="bold 12px 'Orbitron', sans-serif"; ctx.textAlign="center"; ctx.fillText(Math.round(top), cx, pad.t+gh-bh-8);
      ctx.fillStyle="rgba(255,255,255,.55)"; ctx.font="10px 'JetBrains Mono', monospace";
      ctx.fillText((p.name.split(" · ")[0]||p.name).slice(0,12), cx, h-pad.b+18);
    });
    ctx.save(); ctx.translate(14,h/2); ctx.rotate(-Math.PI/2); ctx.fillStyle="rgba(255,255,255,.6)"; ctx.fillText("Velocitat punta (km/h)",0,0); ctx.restore();
  }

  function draw(){
    if (animType==="drag") drawLines(drag, 12000, "Drag (N)");
    else if (animType==="down") drawLines(down, 22000, "Downforce (N)");
    else drawBars();
  }
  function animateIn(){ anim=0; (function s(){ anim=Math.min(1,anim+0.04); draw(); if(anim<1) requestAnimationFrame(s); })(); }

  var TYPES = [
    { id:"drag", label:"Drag vs velocitat", title:"Resistència (drag) segons la velocitat", desc:"Com que el drag depèn de v², creix de manera quadràtica. La línia daurada és el RB19 real; les altres, les teves proves." },
    { id:"down", label:"Downforce vs velocitat", title:"Càrrega aerodinàmica segons la velocitat", desc:"Més aleró i efecte terra → més downforce. Compara les teves proves amb la referència real (daurada)." },
    { id:"top", label:"Velocitat punta", title:"Velocitat punta per configuració", desc:"Barres de velocitat punta. La primera (amb contorn daurat) és el RB19 real; la resta, les teves proves." }
  ];

  function buildControls(){
    var box = document.getElementById("chartControls"); box.innerHTML = "";
    TYPES.forEach(function(t,i){
      var b=document.createElement("button");
      b.className="btn "+(t.id===animType?"btn-primary":"btn-ghost"); b.textContent=t.label;
      b.addEventListener("click", function(){
        animType=t.id;
        document.querySelectorAll("#chartControls .btn").forEach(function(x){ x.className="btn btn-ghost"; });
        b.className="btn btn-primary";
        document.getElementById("chartTitle").textContent=t.title;
        document.getElementById("chartDesc").textContent=t.desc;
        animateIn();
      });
      box.appendChild(b);
    });
  }

  function buildLegend(){
    var box=document.getElementById("legend"); box.innerHTML="";
    seriesList().forEach(function(p){
      var s=document.createElement("span");
      s.innerHTML='<i style="background:'+p.color+'"></i>'+p.name + (p.real?' <b style="color:'+p.color+'">(REAL)</b>':'');
      box.appendChild(s);
    });
  }

  function statsOf(p){
    return { vtop:Math.round(topSpeed(p)*KMH), vcor:Math.round(cornerSpeed(p)*KMH), off:goesOff(p), drag300:Math.round(drag(300/KMH,p)), down300:Math.round(down(300/KMH,p)) };
  }

  function renderRealCard(){
    var box=document.getElementById("realRefCard"); if(!box) return;
    var s=statsOf(realRef);
    box.innerHTML =
      '<div class="real-card card">'+
        '<div class="real-badge">● REAL</div>'+
        '<h3>Red Bull RB19 · Monza 2023</h3>'+
        '<p class="muted" style="margin:.3rem 0 .9rem">Configuració de baixa càrrega (aleró Monza). Punt de comparació real.</p>'+
        '<div class="real-stats">'+
          stat("Velocitat punta", (realRef.vtopReal||s.vtop)+" km/h")+
          stat("Pas per xicana", s.vcor+" km/h")+
          stat("Drag a 300 km/h", s.drag300+" N")+
          stat("Downforce a 300", s.down300+" N")+
          stat("Cd / Cl", realRef.cd+" / "+realRef.cl)+
          stat("Resultat", s.off?"Surt de pista":"Completa la xicana")+
        '</div>'+
      '</div>';
    function stat(k,v){ return '<div class="rs"><span>'+k+'</span><b>'+v+'</b></div>'; }
  }

  function renderTestGrid(){
    var box=document.getElementById("testGrid"); if(!box) return;
    var tests=loadTests();
    if (!tests.length){
      box.innerHTML = '<div class="card empty-tests"><p class="muted">Encara no has desat cap prova. Ves al <a class="accent" href="simulador.html">simulador</a>, ajusta els paràmetres i prem <b>«Desa prova»</b>. Apareixeran aquí per comparar-les amb la real.</p></div>';
      return;
    }
    box.innerHTML = "";
    tests.forEach(function(t,i){
      var color=PALETTE[i%PALETTE.length];
      var c=document.createElement("div"); c.className="preset-card test-card card reveal is-visible";
      c.innerHTML =
        '<button class="test-del" title="Esborra" data-ts="'+t.ts+'">×</button>'+
        '<span class="tag" style="color:'+color+'">● Prova teva</span>'+
        '<h4>'+escapeHTML(t.name)+'</h4>'+
        (t.circuit?'<div class="muted" style="font-size:.78rem;margin-bottom:.3rem">Circuit: '+escapeHTML(t.circuit)+(t.drs?' · DRS':'')+'</div>':'')+
        '<ul>'+
          '<li>Velocitat punta <b>'+t.vtop+' km/h</b></li>'+
          '<li>Pas per xicana <b>'+t.vcor+' km/h</b></li>'+
          '<li>Temps del tram <b>'+(t.off?'—':t.time+' s')+'</b></li>'+
          '<li>Cd / Cl <b>'+t.cd+' / '+t.cl+'</b></li>'+
          '<li>Efecte terra / Massa <b>'+t.ge+'% / '+t.mass+' kg</b></li>'+
          '<li>Resultat <b style="color:'+(t.off?'#ff3355':'#7CFFB0')+'">'+(t.off?'Surt de pista':'Completa la xicana')+'</b></li>'+
        '</ul>';
      box.appendChild(c);
    });
    box.querySelectorAll(".test-del").forEach(function(btn){
      btn.addEventListener("click", function(){ deleteTest(parseInt(btn.getAttribute("data-ts"),10)); });
    });
  }

  function escapeHTML(s){ return String(s==null?"":s).replace(/[&<>"']/g, function(c){ return ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[c]; }); }

  function refreshAll(){ renderRealCard(); renderTestGrid(); buildLegend(); draw(); }

  function init(){
    resize();
    buildControls(); buildLegend(); renderRealCard(); renderTestGrid();
    document.getElementById("chartTitle").textContent=TYPES[0].title;
    document.getElementById("chartDesc").textContent=TYPES[0].desc;
    animateIn();
  }

  if (document.readyState==="loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
