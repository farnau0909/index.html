(function () {
  "use strict";
  var D = window.__RB19__;
  if (!D) { console.warn("[sim] manifest no carregat"); return; }

  var PH = D.physics, R = D.ranges, DEF = D.defaults, WINGS = D.wings, TR = D.track;

  // ---------- Estat ----------
  var state = {
    cd: DEF.cd, area: DEF.area, cl: DEF.cl, groundEffect: DEF.groundEffect,
    altitude: DEF.altitude, drs: DEF.drs, v0: DEF.v0, mass: DEF.mass, wing: DEF.wing,
    circuit: ""
  };

  // velocitat simulada (m/s), distància (m), fase, off-track
  var sim = { v: 0, s: 0, phase: "RECTA", off: false, offT: 0, running: true, spin: 0, lateral: 0, accel: 0, lastV: 0, shift: 0 };

  // ---------- Helpers ----------
  function $(s){ return document.querySelector(s); }
  function $$(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  var KMH = 3.6;

  function airDensity(alt){ return PH.rho0 * Math.exp(-alt / PH.scaleHeight); }
  function cdEff(){ return state.cd * (state.drs ? (1 - PH.drsCdReduction) : 1); }
  function clEff(){ return state.cl * (1 + (state.groundEffect / 100) * 0.6); }

  function dragForce(v, rho){ return 0.5 * rho * v * v * state.area * cdEff(); }
  function downForce(v, rho){ return 0.5 * rho * v * v * state.area * clEff(); }

  // Velocitat punta (m/s): Fe(power) = Fdrag + rolling
  function topSpeed(rho){
    var v = 60; // m/s seed
    for (var i = 0; i < 60; i++){
      var fe = Math.min(PH.tractionMax, PH.powerW / Math.max(v, 5));
      var fd = dragForce(v, rho);
      var fl = downForce(v, rho);
      var frr = PH.crr * (state.mass * PH.g + fl);
      var net = fe - fd - frr;
      // ajust per bisecció simple
      v += net > 0 ? 0.8 : -0.8;
      if (v < 5) v = 5;
    }
    return v;
  }

  // Velocitat màxima de pas per la xicana (m/s) limitada per grip
  function cornerSpeed(rho){
    // m*v²/r = mu*(m*g + 0.5*rho*v²*A*Cl)
    // v²(m/r - 0.5*mu*rho*A*Cl) = mu*m*g
    var denom = (state.mass / TR.chicaneRadius) - 0.5 * PH.mu * rho * state.area * clEff();
    if (denom <= 0) return 140; // la càrrega creix més ràpid que la demanda: molt ràpid
    var v2 = PH.mu * state.mass * PH.g / denom;
    return Math.sqrt(Math.max(v2, 0));
  }

  // Desacceleració de frenada disponible (m/s²) a una velocitat v
  function brakeAccel(v, rho){
    var fl = downForce(v, rho);
    return PH.mu * (PH.g + fl / state.mass) + dragForce(v, rho) / state.mass;
  }

  // ---------- Càlcul derivat (per a HUD/alertes) ----------
  function derive(){
    var rho = airDensity(state.altitude);
    var vtop = topSpeed(rho);
    var vcor = cornerSpeed(rho);
    // distància de frenada necessària de vtop a vcor
    var vAvg = (vtop + vcor) / 2;
    var aBrake = brakeAccel(vAvg, rho);
    var brakeDist = aBrake > 0 ? (vtop*vtop - vcor*vcor) / (2 * aBrake) : Infinity;
    var willGoOff = brakeDist > TR.brakeZone;
    return { rho: rho, vtop: vtop, vcor: vcor, brakeDist: brakeDist, willGoOff: willGoOff, aBrake: aBrake };
  }

  // ====================================================
  //  SIMULACIÓ FÍSICA (loop)
  // ====================================================
  var derived = derive();
  var curMetrics = null;
  function currentParams(){
    return { cd: state.cd, cl: state.cl, area: state.area, groundEffect: state.groundEffect,
             altitude: state.altitude, mass: state.mass, drs: state.drs, v0: state.v0 };
  }
  function recompute(){
    derived = derive();
    curMetrics = metricsFor(currentParams());
    updateReadouts(); updateAlerts(); updateCompare();
  }

  function resetRun(){
    sim.v = state.v0 / KMH; sim.s = 0; sim.phase = "RECTA"; sim.off = false; sim.offT = 0; sim.spin = 0; sim.lateral = 0;
    sim.accel = 0; sim.lastV = sim.v; sim.shift = 0;
  }

  var SEG_STRAIGHT = TR.straightLength;        // recta
  var BRAKE_START = SEG_STRAIGHT - TR.brakeZone;
  var SEG_CHICANE = 70;                          // longitud arc xicana (m)
  var SEG_EXIT = 160;                            // sortida + retorn
  var SEG_TOTAL = SEG_STRAIGHT + SEG_CHICANE + SEG_EXIT;

  // Estimador independent del frame-rate: integra el mateix model físic
  // sobre tot el tram amb un dt fix i retorna temps, puntes i si surt de pista.
  function metricsFor(p){
    var rho = airDensity(p.altitude);
    var cdE = p.cd * (p.drs ? (1 - PH.drsCdReduction) : 1);
    var clE = p.cl * (1 + (p.groundEffect / 100) * 0.6);
    function dg(v){ return 0.5 * rho * v*v * p.area * cdE; }
    function dn(v){ return 0.5 * rho * v*v * p.area * clE; }
    // velocitat punta
    var vtop = 60;
    for (var i=0;i<90;i++){
      var fe = Math.min(PH.tractionMax, PH.powerW/Math.max(vtop,5));
      var frr = PH.crr*(p.mass*PH.g + dn(vtop));
      vtop += (fe - dg(vtop) - frr) > 0 ? 0.6 : -0.6; if (vtop<5) vtop=5;
    }
    // velocitat de pas per xicana (límit de grip)
    var denom = (p.mass/TR.chicaneRadius) - 0.5*PH.mu*rho*p.area*clE;
    var vcor = denom <= 0 ? 140 : Math.sqrt(Math.max(PH.mu*p.mass*PH.g/denom, 0));
    // surt de pista?
    var vAvg = (vtop+vcor)/2;
    var aB = PH.mu*(PH.g + dn(vAvg)/p.mass) + dg(vAvg)/p.mass;
    var brakeDist = aB > 0 ? (vtop*vtop - vcor*vcor)/(2*aB) : Infinity;
    var off = brakeDist > TR.brakeZone;
    // integració del temps al llarg del tram
    var v = p.v0/3.6, s = 0, t = 0, dt = 0.01, guard = 0;
    while (s < SEG_TOTAL && guard < 30000){
      guard++;
      if (off && s > SEG_STRAIGHT - 18) break; // no completa el tram
      if (s < BRAKE_START){
        var fe2 = Math.min(PH.tractionMax, PH.powerW/Math.max(v,5));
        var a = (fe2 - dg(v) - PH.crr*(p.mass*PH.g + dn(v)))/p.mass;
        v = Math.max(2, v + a*dt);
      } else if (s < SEG_STRAIGHT){
        var ab = PH.mu*(PH.g + dn(v)/p.mass) + dg(v)/p.mass;
        v = Math.max(vcor, v - ab*dt);
      } else if (s < SEG_STRAIGHT + SEG_CHICANE){
        v += (vcor - v) * Math.min(1, dt*3);
      } else {
        var fe3 = Math.min(PH.tractionMax, PH.powerW/Math.max(v,5));
        v = Math.max(2, v + (fe3 - dg(v))/p.mass * dt);
      }
      s += v*dt; t += dt;
    }
    return { time: t, vtop: vtop, vcor: vcor, off: off, dragAt300: dg(300/KMH) };
  }

  function stepPhysics(dt){
    if (!sim.running) return;
    var rho = derived.rho;

    if (sim.off){
      sim.offT += dt; sim.spin += dt * 4; sim.lateral += dt * (28 + sim.offT*10);
      sim.v *= (1 - dt*1.2);
      if (sim.offT > 2.6) resetRun();
      return;
    }

    if (sim.s < BRAKE_START){
      sim.phase = "RECTA";
      var fe = Math.min(PH.tractionMax, PH.powerW / Math.max(sim.v, 5));
      var fd = dragForce(sim.v, rho);
      var fl = downForce(sim.v, rho);
      var frr = PH.crr * (state.mass * PH.g + fl);
      var a = (fe - fd - frr) / state.mass;
      sim.v = Math.max(2, sim.v + a * dt);
    } else if (sim.s < SEG_STRAIGHT){
      sim.phase = "FRENADA";
      // si la frenada no és suficient → se'n va de pista a l'entrada de xicana
      if (derived.willGoOff && sim.s > SEG_STRAIGHT - 18){ sim.off = true; }
      var ab = brakeAccel(sim.v, rho);
      sim.v = Math.max(derived.vcor, sim.v - ab * dt);
    } else if (sim.s < SEG_STRAIGHT + SEG_CHICANE){
      sim.phase = "XICANA";
      // pas per la corba a velocitat de grip
      var target = derived.vcor;
      sim.v += (target - sim.v) * Math.min(1, dt * 3);
      sim.lateral = Math.sin((sim.s - SEG_STRAIGHT) / SEG_CHICANE * Math.PI * 2) ;
    } else {
      sim.phase = "SORTIDA";
      sim.lateral *= (1 - dt*3);
      var fe2 = Math.min(PH.tractionMax, PH.powerW / Math.max(sim.v, 5));
      var fd2 = dragForce(sim.v, rho);
      var a2 = (fe2 - fd2) / state.mass;
      sim.v = Math.max(2, sim.v + a2 * dt);
    }

    sim.s += sim.v * dt;
    if (sim.s >= SEG_TOTAL) resetRun();
  }

  // ====================================================
  //  RENDER CANVAS (vista lateral + mapa)
  // ====================================================
  var cv = $("#trackCanvas"), ctx = cv.getContext("2d");
  var W = cv.width, H = cv.height;
  var scroll = 0;

  function resizeCanvas(){
    var rect = cv.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(rect.width * dpr);
    cv.height = Math.round(rect.height * dpr);
    W = cv.width; H = cv.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    W = rect.width; H = rect.height;
  }

  // Dibuix del RB19 (vista lateral) centrat a (x,y), longitud ~ len px
  function drawCar(x, y, len, lean, spin){
    var u = len / 520; // escala respecte al viewBox base
    ctx.save();
    ctx.translate(x, y);
    if (spin) ctx.rotate(spin);
    if (lean) ctx.rotate(lean * 0.04);
    ctx.scale(u, u);
    ctx.translate(-260, -120);

    // ombra
    ctx.fillStyle = "rgba(0,0,0,.45)";
    ctx.beginPath(); ctx.ellipse(260, 182, 220, 14, 0, 0, Math.PI*2); ctx.fill();

    // roda posterior
    wheel(405, 150, 34);
    // roda davantera
    wheel(120, 150, 30);

    // plataforma (floor)
    ctx.fillStyle = "#11152e";
    poly([[70,150],[440,150],[430,138],[80,138]]);

    // cos
    var g = ctx.createLinearGradient(0,60,0,150);
    g.addColorStop(0,"#2b337a"); g.addColorStop(1,"#0f1442");
    ctx.fillStyle = g; ctx.strokeStyle = "#3a4490"; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(95,138);
    ctx.bezierCurveTo(120,96,175,92,210,96);
    ctx.lineTo(250,70);
    ctx.bezierCurveTo(280,60,320,64,332,84);
    ctx.lineTo(350,96);
    ctx.bezierCurveTo(400,98,430,112,440,138);
    ctx.lineTo(300,138);
    ctx.bezierCurveTo(295,118,250,116,245,138);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    // halo
    ctx.strokeStyle = "#e2002a"; ctx.lineWidth = 6; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(250,70); ctx.bezierCurveTo(262,50,300,50,312,70); ctx.stroke();
    ctx.fillStyle = "#070a14"; ctx.strokeStyle = "#444c80"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(281,86,9,0,Math.PI*2); ctx.fill(); ctx.stroke();

    // nas
    ctx.fillStyle = "#1a2050"; poly([[70,150],[100,124],[150,122],[120,150]]);
    // aleró davanter
    ctx.fillStyle = "#e2002a"; rrect(58,146,56,6,2);
    ctx.fillStyle = "#ffd400"; rrect(58,154,42,5,2);
    // aleró posterior
    ctx.fillStyle = "#e2002a"; rrect(420,70,58,9,2);
    ctx.fillStyle = "#1a2050"; ctx.fillRect(448,79,8,60);
    // accents
    ctx.fillStyle = "rgba(226,0,42,.85)"; poly([[210,96],[250,70],[260,78],[222,102]]);
    ctx.fillStyle = "#ffd400"; ctx.beginPath(); ctx.arc(200,120,6,0,Math.PI*2); ctx.fill();

    ctx.restore();

    function wheel(wx,wy,r){
      ctx.fillStyle = "#0a0c14"; ctx.strokeStyle = "#1b2138"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(wx,wy,r,0,Math.PI*2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#1b2138"; ctx.beginPath(); ctx.arc(wx,wy,r*0.36,0,Math.PI*2); ctx.fill();
    }
    function poly(pts){ ctx.beginPath(); ctx.moveTo(pts[0][0],pts[0][1]); for(var i=1;i<pts.length;i++) ctx.lineTo(pts[i][0],pts[i][1]); ctx.closePath(); ctx.fill(); }
    function rrect(x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.fill(); }
  }

  function arrow(x1,y1,x2,y2,color,width){
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
    var ang = Math.atan2(y2-y1, x2-x1), hl = width*3.2;
    ctx.beginPath();
    ctx.moveTo(x2,y2);
    ctx.lineTo(x2 - hl*Math.cos(ang - 0.4), y2 - hl*Math.sin(ang - 0.4));
    ctx.lineTo(x2 - hl*Math.cos(ang + 0.4), y2 - hl*Math.sin(ang + 0.4));
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // ---- Imatge real del RB19 (lleugera) com a cotxe del simulador ----
  // flip:true perquè a la imatge el morro apunta a l'esquerra i el cotxe avança cap a la dreta.
  var carSprite = { ready: false, canvas: null, ratio: 2, flip: true };

  function buildCarSprite(){
    var img = new Image();
    img.onload = function(){
      carSprite.canvas = img;
      carSprite.ratio = img.naturalWidth / img.naturalHeight;
      carSprite.ready = true;
    };
    img.onerror = function(){ console.warn("[sim] no s'ha pogut carregar la imatge del cotxe; es manté el dibuix"); };
    img.src = "assets/img/rb19-side.png";
  }

  function drawSprite(x, y, len, lean, spin){
    var img = carSprite.canvas, w = len * 1.12, h = w / carSprite.ratio;
    // ombra a terra (no gira amb el cotxe)
    ctx.save(); ctx.translate(x, y + h*0.10);
    ctx.fillStyle = "rgba(0,0,0,.4)"; ctx.beginPath(); ctx.ellipse(0, 0, w*0.34, h*0.05, 0, 0, Math.PI*2); ctx.fill();
    ctx.restore();
    // cotxe
    ctx.save(); ctx.translate(x, y);
    if (spin) ctx.rotate(spin);
    if (lean) ctx.rotate(lean * 0.04);
    ctx.rotate(-sim.accel * 0.003); // lleuger capcineig en accelerar/frenar
    if (carSprite.flip) ctx.scale(-1, 1);
    ctx.drawImage(img, -w/2, -h*0.66, w, h);
    ctx.restore();
  }

  function drawTrackMap(){
    // mini-mapa Monza (recta + xicana) a baix a la dreta
    var mw = Math.min(W*0.28, 230), mh = 56, mx = W - mw - 16, my = H - mh - 16;
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = "rgba(0,0,0,.45)"; rr(mx,my,mw,mh,10); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 1; rr(mx,my,mw,mh,10); ctx.stroke();
    // traçat
    var pad = 14, x0 = mx+pad, x1 = mx+mw-pad, ym = my+mh/2;
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 3; ctx.lineCap="round";
    ctx.beginPath();
    ctx.moveTo(x0, ym+8);
    var chx = x0 + (x1-x0)*0.74;
    ctx.lineTo(chx, ym+8);
    ctx.lineTo(chx+14, ym-8);
    ctx.lineTo(chx+30, ym+8);
    ctx.lineTo(x1, ym+8);
    ctx.stroke();
    // posició del cotxe
    var prog = Math.min(sim.s / SEG_TOTAL, 1);
    var px = x0 + (x1 - x0) * prog;
    ctx.fillStyle = sim.off ? "#ff3355" : "#18e0ff";
    ctx.beginPath(); ctx.arc(px, ym+8, 4.5, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.5)"; ctx.font = "10px 'JetBrains Mono', monospace";
    ctx.fillText("MONZA — Variante del Rettifilo", mx+pad, my+14);
    ctx.restore();
    function rr(x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
  }

  function render(dt){
    ctx.clearRect(0,0,W,H);

    // fons cel/asfalt
    var sky = ctx.createLinearGradient(0,0,0,H);
    sky.addColorStop(0,"#0a1226"); sky.addColorStop(0.55,"#0b1428"); sky.addColorStop(0.56,"#161a22"); sky.addColorStop(1,"#0a0c12");
    ctx.fillStyle = sky; ctx.fillRect(0,0,W,H);

    var horizon = H*0.56;
    var carY = H*0.74;

    // barreres llunyanes (parallax)
    ctx.fillStyle = "rgba(255,255,255,.04)";
    for (var b=0;b<14;b++){
      var bx = ((b*140 - scroll*0.25) % (W+140)); if (bx<0) bx+=W+140;
      ctx.fillRect(bx, horizon-26, 90, 26);
    }
    // tanca publicitària color
    ctx.fillStyle = "rgba(226,0,42,.12)"; ctx.fillRect(0,horizon-6,W,6);

    // asfalt
    ctx.fillStyle = "#15171f"; ctx.fillRect(0,horizon,W,H-horizon);

    // línies de carretera en moviment (sensació de velocitat)
    ctx.strokeStyle = "rgba(255,255,255,.5)"; ctx.lineWidth = 4;
    var dash = 60, gap = 60;
    var off = scroll % (dash+gap);
    ctx.beginPath();
    for (var x = -off; x < W; x += dash+gap){ ctx.moveTo(x, carY+46); ctx.lineTo(x+dash, carY+46); }
    ctx.stroke();
    // curbes (vermell/blanc) si fase XICANA
    if (sim.phase === "XICANA" || sim.phase === "FRENADA"){
      for (var c=-off;c<W;c+=44){
        ctx.fillStyle = (Math.floor((c+scroll)/44)%2===0) ? "#e2002a" : "#e9e9e9";
        ctx.fillRect(c, carY+58, 44, 8);
      }
    }

    // marques de derrapatge si off
    if (sim.off){
      ctx.strokeStyle = "rgba(20,20,20,.6)"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(W*0.5-120, carY+30); ctx.quadraticCurveTo(W*0.5, carY+10, W*0.5+80, carY-30); ctx.stroke();
    }

    // línies de velocitat (sensació de moviment, més denses com més ràpid)
    var kmhNow = sim.v * KMH;
    if (!sim.off && kmhNow > 60){
      var nLines = Math.min(18, Math.floor(kmhNow / 18));
      ctx.strokeStyle = "rgba(255,255,255,.16)"; ctx.lineWidth = 2;
      for (var sl = 0; sl < nLines; sl++){
        var ly = horizon + 30 + ((sl * 53 + (scroll*2)) % (H - horizon - 40));
        var lx = (W - ((scroll*3 + sl*180) % (W + 200)));
        var ll = 30 + kmhNow * 0.25;
        ctx.globalAlpha = 0.10 + 0.12 * (ly - horizon) / (H - horizon);
        ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx - ll, ly); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // el cotxe
    var len = Math.min(W*0.34, 360);
    var cx = W*0.46 + sim.shift * W*0.05; // es desplaça segons accelera/frena
    var cy = carY - (sim.lateral ? Math.abs(sim.lateral)*10 : 0) - (sim.off ? sim.lateral : 0);
    var bob = Math.sin(scroll*0.05) * (sim.v>20?2:0) + (sim.v>250?Math.sin(scroll*0.9)*1.2:0);
    if (carSprite.ready) drawSprite(cx, cy + bob, len, sim.lateral, sim.off ? sim.spin : 0);
    else drawCar(cx, cy + bob, len, sim.lateral, sim.off ? sim.spin : 0);

    // fum si off
    if (sim.off){
      for (var s=0;s<8;s++){
        ctx.fillStyle = "rgba(200,200,200," + (0.18 - s*0.02) + ")";
        ctx.beginPath(); ctx.arc(cx - 60 - s*22 + sim.lateral, cy+10 - s*6, 14 + s*4, 0, Math.PI*2); ctx.fill();
      }
    }

    // ----- vectors de força sobre el cotxe -----
    var rho = derived.rho;
    var fd = dragForce(sim.v, rho), fl = downForce(sim.v, rho);
    var refTop = dragForce(derived.vtop, rho) || 1;
    var dragLen = Math.min(len*0.5, (fd/Math.max(refTop,1)) * len*0.5);
    var downLen = Math.min(len*0.55, (fl/Math.max(refTop,1)) * len*0.45);

    if (!sim.off && sim.v > 6){
      // drag: vermell cap enrere (esquerra)
      arrow(cx - len*0.05, cy - 30, cx - len*0.05 - dragLen, cy - 30, "#ff3355", 7);
      ctx.fillStyle = "#ff8095"; ctx.font = "bold 13px 'JetBrains Mono', monospace"; ctx.textAlign="right";
      ctx.fillText("DRAG " + Math.round(fd) + " N", cx - len*0.05 - dragLen, cy - 40);
      // downforce: blau cap avall
      arrow(cx + len*0.06, cy - 36, cx + len*0.06, cy - 36 + downLen, "#2e7bff", 7);
      ctx.fillStyle = "#9cc2ff"; ctx.textAlign="left";
      ctx.fillText("DOWNFORCE " + Math.round(fl) + " N", cx + len*0.06 + 8, cy - 30);
      ctx.textAlign="left";
    }

    drawTrackMap();
  }

  // ====================================================
  //  GRÀFICS EN TEMPS REAL
  // ====================================================
  function makeChart(id, color, maxRef){
    var c = document.getElementById(id), cx = c.getContext("2d");
    var data = [], MAX = 120;
    function resize(){ var r=c.getBoundingClientRect(); var dpr=Math.min(window.devicePixelRatio||1,2); c.width=r.width*dpr; c.height=r.height*dpr; cx.setTransform(dpr,0,0,dpr,0,0); c._w=r.width; c._h=r.height; }
    resize(); window.addEventListener("resize", resize);
    return {
      push: function(v){ data.push(v); if (data.length>MAX) data.shift(); },
      draw: function(refMax){
        var w=c._w, h=c._h; cx.clearRect(0,0,w,h);
        // grid
        cx.strokeStyle="rgba(255,255,255,.06)"; cx.lineWidth=1;
        for (var gy=0;gy<=2;gy++){ var y=h*gy/2; cx.beginPath(); cx.moveTo(0,y); cx.lineTo(w,y); cx.stroke(); }
        if (data.length<2) return;
        var mx = refMax || Math.max.apply(null, data) || 1;
        cx.beginPath();
        for (var i=0;i<data.length;i++){
          var x = w * i/(MAX-1);
          var y = h - (data[i]/mx)*h*0.92 - 3;
          if (i===0) cx.moveTo(x,y); else cx.lineTo(x,y);
        }
        cx.strokeStyle=color; cx.lineWidth=2.2; cx.lineJoin="round"; cx.stroke();
        // àrea
        cx.lineTo(w*(data.length-1)/(MAX-1), h); cx.lineTo(0,h); cx.closePath();
        var grad = cx.createLinearGradient(0,0,0,h); grad.addColorStop(0,color.replace(")",",.28)").replace("rgb","rgba").replace("#",""));
        cx.fillStyle = hexA(color,0.22); cx.fill();
      }
    };
    function hexA(hex,a){ if(hex[0]!=="#")return hex; var n=parseInt(hex.slice(1),16); return "rgba("+((n>>16)&255)+","+((n>>8)&255)+","+(n&255)+","+a+")"; }
  }
  var chS = makeChart("chSpeed","#18e0ff"), chD = makeChart("chDrag","#ff3355"), chDn = makeChart("chDown","#2e7bff");

  // ====================================================
  //  HUD / READOUTS / ALERTES
  // ====================================================
  function updateReadouts(){
    var rho = derived.rho;
    var fd = dragForce(sim.v, rho), fl = downForce(sim.v, rho);
    $("#roDrag").textContent = Math.round(fd);
    $("#roDown").textContent = Math.round(fl);
    $("#roTop").textContent = Math.round(derived.vtop * KMH);
    $("#roDens").textContent = rho.toFixed(3);
    if (curMetrics){ $("#roTime").textContent = curMetrics.off ? "—" : curMetrics.time.toFixed(2); }
  }

  function updateCompare(){
    var pOff = currentParams(); pOff.drs = false;
    var pOn  = currentParams(); pOn.drs = true;
    var mOff = metricsFor(pOff), mOn = metricsFor(pOn);
    function t(m){ return m.off ? "fora de pista" : m.time.toFixed(2) + " s"; }
    $("#cmpTopOff").textContent = Math.round(mOff.vtop*KMH) + " km/h";
    $("#cmpTopOn").textContent  = Math.round(mOn.vtop*KMH) + " km/h";
    $("#cmpTimeOff").textContent = t(mOff);
    $("#cmpTimeOn").textContent  = t(mOn);
    $("#cmpDragOff").textContent = Math.round(mOff.dragAt300) + " N";
    $("#cmpDragOn").textContent  = Math.round(mOn.dragAt300) + " N";
    var delta = $("#cmpDelta");
    if (mOff.off || mOn.off){
      delta.innerHTML = mOn.off && !mOff.off
        ? "Amb DRS el cotxe <b style='color:#ff3355'>surt de pista</b> (massa velocitat a la frenada)"
        : "Compara la velocitat punta: el DRS sempre redueix el drag.";
    } else {
      var d = mOff.time - mOn.time; // positiu = DRS més ràpid
      var faster = d >= 0;
      delta.innerHTML = "Amb DRS, el tram és <b style='color:" + (faster?"#7CFFB0":"#ff3355") + "'>" +
        (faster?"−":"+") + Math.abs(d).toFixed(2) + " s</b> " + (faster?"més ràpid":"més lent") +
        " · +" + Math.round((mOn.vtop-mOff.vtop)*KMH) + " km/h de punta";
    }
  }

  function updateAlerts(){
    var box = $("#alerts"); box.innerHTML = "";
    var topKmh = derived.vtop * KMH, corKmh = derived.vcor * KMH;
    function add(cls, ico, html){ var d=document.createElement("div"); d.className="alert "+cls; d.innerHTML='<span class="ico">'+ico+'</span><span>'+html+'</span>'; box.appendChild(d); }

    if (derived.willGoOff){
      add("danger","⚠️","<b>Downforce insuficient.</b> El cotxe arriba massa ràpid i no pot girar: <b>se'n va de pista</b> a la xicana. Apuja la càrrega aero. (Cl), l'efecte terra o redueix la velocitat punta.");
    }
    if (topKmh < 230){
      add("warn","🐌","<b>Drag extrem.</b> La resistència limita la punta a només <b>"+Math.round(topKmh)+" km/h</b>. Redueix Cd, l'àrea frontal o l'aleró.");
    }
    if (state.drs){
      add("ok","🟡","<b>DRS obert:</b> Cd reduït un 15%. Més velocitat punta, però compte amb la frenada.");
    }
    if (!derived.willGoOff && topKmh >= 300){
      add("ok","✅","<b>Configuració equilibrada.</b> Punta de <b>"+Math.round(topKmh)+" km/h</b> i pas per xicana a "+Math.round(corKmh)+" km/h.");
    }
    if (state.altitude > 1500){
      add("warn","⛰️","<b>Gran altitud ("+state.altitude+" m).</b> L'aire poc dens redueix el drag però també la càrrega aerodinàmica.");
    }
  }

  // ====================================================
  //  LOOP PRINCIPAL
  // ====================================================
  var last = 0, hudT = 0, rafId = null, intId = null;

  function loopBody(t){
    if (!last) last = t;
    var dt = Math.min((t - last)/1000, 0.05); last = t;

    stepPhysics(dt);
    sim.accel = dt > 0 ? (sim.v - sim.lastV) / dt : 0; sim.lastV = sim.v;
    // desplaçament longitudinal del cotxe segons l'acceleració (sensació de g)
    var targetShift = Math.max(-1, Math.min(1, sim.accel * 0.7));
    sim.shift += (targetShift - sim.shift) * Math.min(1, dt * 6);
    scroll += sim.v * dt * 7; // píxels de desplaçament proporcional a la velocitat
    render(dt);

    // HUD ~ cada frame, charts ~ cada 60ms
    var kmh = Math.round(sim.v * KMH);
    $("#hudSpeed").textContent = kmh;
    var ph = $("#hudPhase"); ph.textContent = sim.off ? "FORA DE PISTA" : sim.phase;
    ph.style.color = sim.off ? "var(--red-soft)" : "var(--yellow)";

    hudT += dt;
    if (hudT > 0.06){
      hudT = 0;
      var rho = derived.rho;
      var fd = dragForce(sim.v, rho), fl = downForce(sim.v, rho);
      chS.push(kmh); chD.push(fd); chDn.push(fl);
      chS.draw(derived.vtop*KMH*1.05); chD.draw(dragForce(derived.vtop,rho)*1.05); chDn.draw(downForce(derived.vtop,rho)*1.05);
      $("#cSpeed").textContent = kmh + " km/h";
      $("#cDrag").textContent = Math.round(fd) + " N";
      $("#cDown").textContent = Math.round(fl) + " N";
      $("#roDrag").textContent = Math.round(fd);
      $("#roDown").textContent = Math.round(fl);
    }
  }

  // Driver del bucle: rAF quan la pestanya és visible (suau); setInterval quan
  // està amagada (el navegador pausa el rAF en pestanyes ocultes i el cotxe es
  // quedaria quiet). El visibilitychange reinicia el driver correcte.
  function frame(t){ loopBody(t); rafId = requestAnimationFrame(frame); }
  function stopLoop(){ if (rafId) cancelAnimationFrame(rafId); if (intId) clearInterval(intId); rafId = intId = null; }
  function startLoop(){
    stopLoop(); last = 0;
    if (typeof document !== "undefined" && document.hidden){
      intId = setInterval(function(){ loopBody(performance.now()); }, 40);
    } else {
      rafId = requestAnimationFrame(frame);
    }
  }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", startLoop);

  // ====================================================
  //  CONTROLS UI
  // ====================================================
  function fmt(key, val){
    var u = R[key] ? R[key].unit : "";
    if (key==="cd"||key==="cl") return Number(val).toFixed(2);
    if (key==="area") return Number(val).toFixed(2)+" "+u;
    return Math.round(val) + (u?(" "+u):"");
  }

  function buildSliders(){
    $$("[data-slider]").forEach(function(wrap){
      var key = wrap.getAttribute("data-slider");
      var rng = R[key], input = wrap.querySelector("input"), valEl = wrap.querySelector(".val");
      input.min = rng.min; input.max = rng.max; input.step = rng.step; input.value = state[key];
      function refresh(){
        valEl.textContent = fmt(key, input.value);
        var pct = (input.value - rng.min)/(rng.max - rng.min)*100;
        input.style.setProperty("--fill", pct + "%");
      }
      input.addEventListener("input", function(){
        state[key] = parseFloat(input.value);
        refresh(); recompute();
      });
      refresh();
    });
  }

  function buildWing(){
    var seg = $("#wingSeg");
    Object.keys(WINGS).forEach(function(k){
      var b = document.createElement("button");
      b.textContent = WINGS[k].label; b.setAttribute("data-wing", k);
      if (k === state.wing) b.classList.add("is-on");
      b.addEventListener("click", function(){
        state.wing = k; state.cd = WINGS[k].cd; state.cl = WINGS[k].cl;
        $$("#wingSeg button").forEach(function(x){ x.classList.remove("is-on"); });
        b.classList.add("is-on");
        syncSlider("cd"); syncSlider("cl"); recompute();
      });
      seg.appendChild(b);
    });
  }

  function buildDrs(){
    $$("#drsSeg button").forEach(function(b){
      b.addEventListener("click", function(){
        state.drs = b.getAttribute("data-drs") === "1";
        $$("#drsSeg button").forEach(function(x){ x.classList.remove("is-on"); });
        b.classList.add("is-on"); recompute();
      });
    });
  }

  function buildCircuits(){
    var box = $("#circuits");
    D.circuits.forEach(function(c){
      var b = document.createElement("button");
      b.className = "circuit-btn" + (c.id===state.circuit?" is-on":"");
      b.innerHTML = "<b>"+c.name+"</b><small>"+c.altitude+" m · "+c.country+"</small>";
      b.title = c.note;
      b.addEventListener("click", function(){
        state.circuit = c.id; state.altitude = c.altitude;
        state.wing = c.wing; state.cd = WINGS[c.wing].cd; state.cl = WINGS[c.wing].cl;
        $$("#circuits .circuit-btn").forEach(function(x){ x.classList.remove("is-on"); });
        b.classList.add("is-on");
        $$("#wingSeg button").forEach(function(x){ x.classList.toggle("is-on", x.getAttribute("data-wing")===c.wing); });
        syncSlider("altitude"); syncSlider("cd"); syncSlider("cl"); recompute();
      });
      box.appendChild(b);
    });
  }

  function syncSlider(key){
    var wrap = document.querySelector('[data-slider="'+key+'"]'); if (!wrap) return;
    var input = wrap.querySelector("input"), rng = R[key];
    input.value = state[key];
    wrap.querySelector(".val").textContent = fmt(key, input.value);
    input.style.setProperty("--fill", (input.value-rng.min)/(rng.max-rng.min)*100 + "%");
  }

  function buildToolbar(){
    var play = $("#playBtn"), reset = $("#resetBtn");
    play.addEventListener("click", function(){
      sim.running = !sim.running;
      play.textContent = sim.running ? "⏸ Pausa" : "▶ Reprèn";
    });
    reset.addEventListener("click", function(){ resetRun(); recompute(); });

    var saveBtn = $("#saveTestBtn");
    if (saveBtn) saveBtn.addEventListener("click", saveTest);
  }

  // ---- Desa proves (localStorage) per comparar-les a "Dades i proves" ----
  function loadTests(){ try { return JSON.parse(localStorage.getItem("rb19_tests") || "[]"); } catch(e){ return []; } }
  function saveTest(){
    var input = $("#testName");
    var arr = loadTests();
    var name = (input && input.value || "").trim() || ("Prova " + (arr.length + 1));
    var p = currentParams();
    var m = curMetrics || metricsFor(p);
    var circuitName = "";
    (D.circuits || []).forEach(function(c){ if (c.id === state.circuit) circuitName = c.name; });
    arr.push({
      name: name, circuit: circuitName,
      cd: p.cd, cl: p.cl, area: p.area, ge: p.groundEffect, alt: p.altitude, mass: p.mass, drs: p.drs, v0: p.v0,
      vtop: Math.round(m.vtop * KMH), vcor: Math.round(m.vcor * KMH),
      time: m.off ? null : +m.time.toFixed(2), off: m.off,
      dragAt300: Math.round(m.dragAt300), ts: Date.now()
    });
    try { localStorage.setItem("rb19_tests", JSON.stringify(arr)); } catch(e){}
    if (input) input.value = "";
    var b = $("#saveTestBtn"); if (b){ var old = b.innerHTML; b.innerHTML = "✓ Desada a Dades"; b.disabled = true; setTimeout(function(){ b.innerHTML = old; b.disabled = false; }, 1600); }
  }

  // ---------- init ----------
  function init(){
    resizeCanvas();
    window.addEventListener("resize", function(){ resizeCanvas(); });
    buildCircuits(); buildWing(); buildDrs(); buildSliders(); buildToolbar();
    resetRun(); recompute();
    buildCarSprite(); // carrega la imatge real del RB19 (lleugera)
    startLoop();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
