(function () {
  "use strict";

  var MODEL_URL = "assets/model/rb19.glb";

  function hasWebGL(){
    try { var c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl") || c.getContext("experimental-webgl"))); }
    catch (e) { return false; }
  }

  function init(){
    var canvas = document.getElementById("viewerCanvas");
    var loading = document.getElementById("viewerLoading");
    if (!canvas || !window.THREE) { return; }
    if (!hasWebGL()){
      if (loading) loading.style.display = "none";
      var fb = document.getElementById("fallbackNote"); if (fb) fb.style.display = "block";
      canvas.style.display = "none";
      return;
    }

    var THREE = window.THREE;
    var wrap = canvas.parentElement;
    var isMobile = window.innerWidth < 900 || /Mobi|Android/i.test(navigator.userAgent);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(42, 16/10, 0.1, 500);
    var camTarget = new THREE.Vector3(0, 0.6, 0);
    var camDist = 11, curDist = 11;

    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1 : 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = false;

    // ---- Lights ----
    scene.add(new THREE.AmbientLight(0x6072a8, 0.7));
    scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x1a2038, 0.95));
    var key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(6, 11, 7); scene.add(key);
    var rim = new THREE.DirectionalLight(0xe2002a, 0.9); rim.position.set(-8, 4, -7); scene.add(rim);
    var fill = new THREE.DirectionalLight(0x2e7bff, 0.6); fill.position.set(2, 3, -10); scene.add(fill);

    var car = new THREE.Group(); scene.add(car);

    var ring = new THREE.Mesh(new THREE.RingGeometry(4.4, 4.55, 80),
      new THREE.MeshBasicMaterial({ color: 0x2e7bff, transparent:true, opacity:0.22, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI/2; ring.position.y = 0; scene.add(ring);

    var forceFrames = 0;
    function invalidate(n){ forceFrames = Math.max(forceFrames, n || 2); }

    // ---- col·loca centrat i escalat ----
    function fitObject(obj, targetSize){
      var box = new THREE.Box3().setFromObject(obj);
      var size = box.getSize(new THREE.Vector3());
      var center = box.getCenter(new THREE.Vector3());
      var maxDim = Math.max(size.x, size.y, size.z) || 1;
      var s = targetSize / maxDim;
      obj.scale.setScalar(s);
      obj.position.x -= center.x * s;
      obj.position.z -= center.z * s;
      obj.position.y -= box.min.y * s;
      camTarget.set(0, (size.y * s) / 2, 0);
      invalidate(3);
    }

    function clearCar(){
      for (var i = car.children.length - 1; i >= 0; i--){
        var ch = car.children[i];
        ch.traverse && ch.traverse(function(o){
          if (o.geometry) o.geometry.dispose();
          if (o.material){ (Array.isArray(o.material)?o.material:[o.material]).forEach(function(m){ if(m.map)m.map.dispose(); m.dispose && m.dispose(); }); }
        });
        car.remove(ch);
      }
    }

    // ---- model esquemàtic (per defecte, lleuger, funciona arreu) ----
    function buildProcedural(){
      clearCar();
      var matBody = new THREE.MeshStandardMaterial({ color: 0x16204f, metalness: 0.6, roughness: 0.35 });
      var matDark = new THREE.MeshStandardMaterial({ color: 0x0c1234, metalness: 0.5, roughness: 0.4 });
      var matRed = new THREE.MeshStandardMaterial({ color: 0xe2002a, metalness: 0.4, roughness: 0.4 });
      var matYellow = new THREE.MeshStandardMaterial({ color: 0xffd400, metalness: 0.4, roughness: 0.4 });
      var matTire = new THREE.MeshStandardMaterial({ color: 0x101216, metalness: 0.1, roughness: 0.85 });
      var matCarbon = new THREE.MeshStandardMaterial({ color: 0x1a1d28, metalness: 0.3, roughness: 0.6 });
      var matRim = new THREE.MeshStandardMaterial({ color: 0x2a3050, metalness: 0.8, roughness: 0.3 });
      var g = new THREE.Group();
      function box(w,h,d,mat,x,y,z){ var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat); m.position.set(x,y,z); g.add(m); return m; }
      box(1.7,0.12,6.2,matCarbon,0,-0.15,0);
      box(0.95,0.5,3.4,matBody,0,0.18,0.1);
      box(0.5,0.34,2.0,matBody,0,0.12,2.45); box(0.3,0.22,0.5,matRed,0,0.1,3.4);
      box(0.7,0.55,2.3,matBody,0,0.28,-1.4); box(0.34,0.34,0.5,matDark,0,0.62,-0.55);
      box(0.55,0.42,1.7,matDark,0.78,0.05,-0.4); box(0.55,0.42,1.7,matDark,-0.78,0.05,-0.4);
      box(0.04,0.3,1.4,matRed,1.06,0.08,-0.4); box(0.04,0.3,1.4,matRed,-1.06,0.08,-0.4);
      var halo=new THREE.Mesh(new THREE.TorusGeometry(0.4,0.05,12,28,Math.PI),matCarbon); halo.rotation.x=Math.PI/2; halo.rotation.z=Math.PI; halo.position.set(0,0.5,0.6); g.add(halo);
      box(1.9,0.06,0.5,matBody,0,-0.18,3.2); box(1.9,0.04,0.34,matRed,0,-0.10,3.35); box(1.9,0.03,0.2,matYellow,0,-0.04,3.45);
      box(0.05,0.32,0.6,matDark,0.95,0,3.2); box(0.05,0.32,0.6,matDark,-0.95,0,3.2);
      box(1.5,0.05,0.55,matBody,0,0.95,-2.9); box(1.5,0.04,0.4,matRed,0,0.88,-2.95);
      box(0.06,0.85,0.5,matDark,0.7,0.5,-2.85); box(0.06,0.85,0.5,matDark,-0.7,0.5,-2.85);
      function wheel(x,z){ var w=new THREE.Group(); var t=new THREE.Mesh(new THREE.CylinderGeometry(0.55,0.55,0.42,26),matTire); t.rotation.z=Math.PI/2; var r=new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.3,0.44,18),matRim); r.rotation.z=Math.PI/2; w.add(t); w.add(r); w.position.set(x,-0.05,z); g.add(w); }
      wheel(0.98,2.0); wheel(-0.98,2.0); wheel(1.02,-2.0); wheel(-1.02,-2.0);
      car.add(g);
      fitObject(g, 7);
      mode = "proc";
      auto = false; setAutoBtn();
      if (loading) loading.classList.add("is-out");
    }

    // ---- model real GLB (sota demanda) ----
    var realLoaded = false, glbCache = null;
    function showRealModel(){
      if (!THREE.GLTFLoader){ return; }
      if (glbCache){ clearCar(); car.add(glbCache); fitObject(glbCache, 7.2); mode = "real"; auto=false; setAutoBtn(); return; }
      if (loading){ loading.classList.remove("is-out"); loading.textContent = "Carregant model real… 0%"; }
      if (loadBtn){ loadBtn.disabled = true; loadBtn.textContent = "Carregant…"; }
      var loader = new THREE.GLTFLoader();
      loader.load(MODEL_URL, function(gltf){
        glbCache = gltf.scene;
        glbCache.traverse(function(o){ if (o.isMesh && o.material){ o.material.side = THREE.FrontSide; } });
        clearCar(); car.add(glbCache); fitObject(glbCache, 7.2);
        mode = "real"; realLoaded = true; auto = false; setAutoBtn();
        if (loading) loading.classList.add("is-out");
        if (loadBtn){ loadBtn.disabled = false; loadBtn.textContent = "Veure model esquemàtic"; }
      }, function(xhr){
        if (loading && xhr.total){ loading.textContent = "Carregant model real… " + Math.round(xhr.loaded/xhr.total*100) + "%"; }
      }, function(err){
        console.warn("[viewer3d] error carregant GLB, usant model esquemàtic:", err);
        if (loadBtn){ loadBtn.disabled = false; loadBtn.textContent = "Veure model real (HD · 54 MB)"; }
        buildProcedural(); // pla B perquè sempre es vegi un cotxe (p.ex. obert amb file://)
      });
    }

    // ---- Toggle button ----
    var loadBtn = document.getElementById("loadRealBtn");
    var mode = "proc";
    function toggleModel(){
      if (mode === "proc") showRealModel();
      else { buildProcedural(); if (loadBtn) loadBtn.textContent = "Veure model real (HD · 54 MB)"; }
    }
    if (loadBtn) loadBtn.addEventListener("click", toggleModel);

    // ---- Interacció ----
    var rotY = -0.6, rotX = 0.12, targetRotY = rotY, targetRotX = rotX;
    var auto = false, dragging = false, lastX = 0, lastY = 0;
    var hint = document.getElementById("viewerHint");
    var autoBtn = document.getElementById("vAuto");
    function setAutoBtn(){ if (autoBtn) autoBtn.classList.toggle("is-on", auto); }

    function onDown(x,y){ dragging = true; lastX = x; lastY = y; auto = false; setAutoBtn(); if (hint) hint.style.opacity = "0"; }
    function onMove(x,y){ if(!dragging) return; targetRotY += (x-lastX)*0.01; targetRotX += (y-lastY)*0.01; targetRotX = Math.max(-0.5, Math.min(0.9, targetRotX)); lastX=x; lastY=y; }
    function onUp(){ dragging = false; }

    canvas.addEventListener("mousedown", function(e){ onDown(e.clientX, e.clientY); });
    window.addEventListener("mousemove", function(e){ onMove(e.clientX, e.clientY); });
    window.addEventListener("mouseup", onUp);
    canvas.addEventListener("touchstart", function(e){ var t=e.touches[0]; onDown(t.clientX,t.clientY); }, {passive:true});
    canvas.addEventListener("touchmove", function(e){ var t=e.touches[0]; onMove(t.clientX,t.clientY); }, {passive:true});
    canvas.addEventListener("touchend", onUp);
    canvas.addEventListener("wheel", function(e){ e.preventDefault(); camDist = Math.max(5, Math.min(24, camDist + (e.deltaY>0?0.7:-0.7))); }, {passive:false});

    if (autoBtn) autoBtn.addEventListener("click", function(){ auto = !auto; setAutoBtn(); });
    var bi=document.getElementById("vZoomIn"); if(bi) bi.addEventListener("click", function(){ camDist = Math.max(5, camDist-1.2); });
    var bo=document.getElementById("vZoomOut"); if(bo) bo.addEventListener("click", function(){ camDist = Math.min(24, camDist+1.2); });
    var br=document.getElementById("vReset"); if(br) br.addEventListener("click", function(){ targetRotY=-0.6; targetRotX=0.12; camDist=11; invalidate(2); });

    // ---- Resize ----
    function resize(){
      var r = wrap.getBoundingClientRect();
      renderer.setSize(r.width, r.height, false);
      camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
      invalidate(2);
    }
    window.addEventListener("resize", resize); resize();

    // ---- Loop (render sota demanda) ----
    function animate(){
      requestAnimationFrame(animate);
      if (auto) targetRotY += 0.0045;
      var dY = targetRotY - rotY, dX = targetRotX - rotX, dD = camDist - curDist;
      var moving = auto || dragging || forceFrames > 0 || Math.abs(dY) > 0.0003 || Math.abs(dX) > 0.0003 || Math.abs(dD) > 0.002;
      if (!moving) return;
      if (forceFrames > 0) forceFrames--;
      rotY += dY * 0.1; rotX += dX * 0.1; curDist += dD * 0.12;
      car.rotation.y = rotY; car.rotation.x = rotX;
      camera.position.set(0, camTarget.y + 2.4, curDist);
      camera.lookAt(camTarget);
      renderer.render(scene, camera);
    }
    animate();

    // model REAL per defecte (l'usuari el vol com a cotxe principal);
    // si falla la càrrega, showRealModel fa servir el model esquemàtic com a pla B.
    showRealModel();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
