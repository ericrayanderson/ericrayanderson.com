(() => {
  "use strict";
  const canvas = document.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const start = document.querySelector("#start");
  const buttons = [...document.querySelectorAll("[data-key]")];
  const keys = new Set(), pointers = new Map();
  const lap = 1200, finish = lap * 3;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const colors = ["#22caff","#ffae22","#c9d6e4","#9973ff","#9fe133"];
  let state, distance, lateral, speed, steer, elapsed, rivals, countdown, rank, best;
  try { best = Number(localStorage.getItem("summit-gt")); } catch {}
  function reset() {
    distance = speed = steer = elapsed = 0;
    lateral = -1.8;
    countdown = 3;
    rank = 6;
    rivals = colors.map((color,i) => ({
      color, d: 7 + i*7, x: i%2 ? -1.8 : 1.8, speed: 0
    }));
    state = "ready";
    start.textContent = "Race";
    document.querySelector("#best").textContent = "Best race " + (best ? best.toFixed(2)+" s" : "—");
  }
  function toggle() {
    if (state === "done") reset();
    state = state === "running" ? "paused" : "running";
    start.textContent = state === "paused" ? "Resume" : "Pause";
  }
  const pad = { gas:false, brake:false, turn:0, pause:false };
  function pollController() {
    let controller;
    try {
      controller = Array.from(navigator.getGamepads?.() || []).find(g => g?.connected);
    } catch {
      // Safari may restrict access. Keep touch and keyboard available.
    }
    const down = i => !!controller?.buttons[i]?.pressed;
    const axis = controller?.axes[0] || 0;
    const stick = Math.sign(axis)*clamp((Math.abs(axis)-.15)/.85,0,1);
    const turn = Number(down(15))-Number(down(14)) || stick;
    // Standard mapping uses physical positions. Lite 2 has A on the right.
    const gas = down(1) || down(7);
    const brake = down(0) || down(6);
    const pause = down(9);
    if (!controller && document.body.classList.contains("using-pad")) {
      document.body.classList.remove("using-pad");
      if (state === "running") toggle();
    } else if (gas || brake || turn || pause) {
      document.body.classList.add("using-pad");
    }
    if (pause && !pad.pause) toggle();
    else if (gas && !pad.gas) press("gas");
    Object.assign(pad,{gas,brake,turn,pause});
  }
  function held(key) {
    return pad[key] || keys.has(key) || [...pointers.values()].includes(key);
  }
  function press(key) {
    if (key === "gas" && state !== "running") toggle();
  }
  const controls = {ArrowUp:"gas",ArrowDown:"brake",ArrowLeft:"left",ArrowRight:"right",
    KeyW:"gas",KeyS:"brake",KeyA:"left",KeyD:"right"};
  window.onkeydown = e => {
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) toggle();
    }
    const key = controls[e.code];
    if (!key) return;
    e.preventDefault();
    keys.add(key);
    if (!e.repeat) press(key);
  };
  window.onkeyup = e => keys.delete(controls[e.code]);
  for (const b of buttons) {
    b.onpointerdown = e => {
      b.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,b.dataset.key);
      press(b.dataset.key);
    };
    b.onlostpointercapture = e => pointers.delete(e.pointerId);
    b.oncontextmenu = e => e.preventDefault();
  }
  window.onblur = () => {
    keys.clear();
    pointers.clear();
    if (state === "running") toggle();
  };
  start.onclick = canvas.onclick = toggle;
  document.querySelector("#reset").onclick = reset;

  // Smooth periodic bends shared by the road projection and tire forces.
  function bend(d) {
    const a = d * 2*Math.PI/lap;
    return .006*Math.sin(2*a) + .005*Math.sin(5*a) - .003*Math.sin(3*a);
  }
  function tick(dt) {
    if (state !== "running") return;
    if (countdown > 0) { countdown -= dt; return; }
    elapsed += dt;
    const grass = Math.abs(lateral)>5.4;
    const accel = held("brake") ? -24 : held("gas") ? 13 : -4;
    speed = clamp(speed + (accel - .0036*speed*speed - (grass ? .85*speed : 0))*dt,0,60);
    const turn = Number(held("right"))-Number(held("left")) || pad.turn;
    steer += (turn-steer)*dt*9;
    lateral += (steer*Math.min(10,speed*.55) - bend(distance)*speed*speed*.34)*dt;
    lateral = clamp(lateral,-7,7);
    distance += speed*dt;
    for (const [i,r] of rivals.entries()) {
      const target = 41 + i*2 - Math.abs(bend(r.d+30))*1000;
      r.speed += clamp(target-r.speed,-16*dt,(9+i*.55)*dt);
      r.d += r.speed*dt;
      const lane = (i%2 ? -2 : 2) + Math.sin(r.d*.018+i)*1.2;
      r.x += (lane-r.x)*dt*2;
      if (Math.abs(r.d-distance)<4 && Math.abs(r.x-lateral)<2 && r.d<finish) {
        if (r.d>distance && speed>r.speed && Math.abs(r.x-lateral)<1.6) {
          speed = r.speed*.86;
          distance = r.d-4;
        } else lateral = r.x + (lateral<r.x ? -2 : 2);
      }
    }
    rank = 1+rivals.filter(r=>r.d>distance).length;
    if (distance>=finish) {
      state = "done";
      start.textContent = "Again";
      if (!best || elapsed<best) {
        best = elapsed;
        document.querySelector("#best").textContent = "Best race "+best.toFixed(2)+" s";
        try { localStorage.setItem("summit-gt",best); } catch {}
      }
    }
  }

  function rect(color,x,y,w,h) {
    ctx.fillStyle=color;
    ctx.fillRect(x,y,w,h);
  }
  function poly(color,...points) {
    ctx.fillStyle=color;
    ctx.beginPath();
    for(let i=0;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1]);
    ctx.closePath();
    ctx.fill();
  }
  function label(str,x,y,size,align="center") {
    ctx.textAlign=align;
    ctx.font="bold italic "+size+"px system-ui";
    ctx.fillStyle="white";
    ctx.fillText(str,x,y);
  }
  function car(x,y,scale,color,angle,braking) {
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(scale,scale);
    ctx.rotate(angle);
    ctx.fillStyle="#11132388";
    ctx.beginPath(); ctx.ellipse(0,-3,105,13,0,0,7); ctx.fill();
    const dark="#121724";
    rect(dark,-91,-46,30,46);
    rect(dark,61,-46,30,46);
    poly(color,-95,-49,-77,-73,-53,-101,53,-101,77,-73,95,-49,89,-17,-89,-17);
    poly("#ffffff75",-76,-73,-52,-101,52,-101,76,-73,51,-95,-51,-95);
    poly("#20374c",-69,-70,-49,-95,49,-95,69,-70);
    poly("#819caf",-48,-94,48,-94,-30,-86,-60,-76);
    for(const s of [-1,1]) {
      rect(color,86*s-10,-79,20,8);
      rect(dark,56*s-4,-74,8,19);
    }
    rect(dark,-92,-76,184,6);
    poly("#fff6",-93,-50,-77,-68,77,-68,93,-50,68,-59,-68,-59);
    rect("#0004",-90,-40,180,23);
    poly(dark,-94,-55,94,-55,80,-35,-80,-35);
    rect("#ff243d",-86,-50,172,3);
    for(const s of [-1,1]) {
      rect(braking?"#fffbd6":"#ff4047",61*s-22,-50,44,9);
      rect("#ffb997",61*s-19,-49,38,2);
    }
    poly(dark,-89,-25,-53,-25,-46,-31,46,-31,53,-25,89,-25,78,-10,-78,-10);
    rect("#eee8d6",-21,-37,42,14);
    rect("#333747",-14,-32,28,4);
    for(const s of [-1,1]) {
      rect("#aeb3bf",63*s-11,-22,22,9);
      rect("#13131b",63*s-9,-21,18,6);
    }
    ctx.restore();
  }
  const sky=ctx.createLinearGradient(0,0,0,193);
  sky.addColorStop(0,"#5388c2");
  sky.addColorStop(.65,"#ffc199");
  sky.addColorStop(1,"#ffe7b0");
  function landscape() {
    rect(sky,0,0,960,540);
    const shift = 100*Math.sin(distance*2*Math.PI/lap);
    ctx.fillStyle="#fff2bf";
    ctx.beginPath(); ctx.arc(696-shift,118,42,0,7); ctx.fill();
    ["#ad8193","#745e80","#394969"].forEach((color,i)=>{
      const ridge = [-20,210];
      for(let x=-20;x<=1000;x+=10) {
        const a=x+shift*(i+1)+250*i;
        ridge.push(x,125+27*i+27*Math.sin(a*.012)+13*Math.cos(a*.032)+5*Math.sin(a*.104));
      }
      poly(color,...ridge,1000,210);
    });
    rect("#789452",0,203,960,337);
  }
  function track() {
    // Integrate curvature ahead of the camera, then project each cross section.
    const road=[];
    let offset=0, heading=0;
    for(let z=6;z<=200;z++) {
      const k=780/z, d=distance+z-9;
      road.push({x:480+(offset-lateral)*k,y:190+2430/z,k,d});
      if(z>=9) heading+=bend(d);
      offset+=heading;
    }
    for(let j=road.length-2;j>=0;j--) {
      const a=road[j], b=road[j+1];
      const stripe=Math.floor(a.d/4)%2===0;
      const band=(l,r,c)=>poly(c,a.x+l*a.k,a.y+1,a.x+r*a.k,a.y+1,b.x+r*b.k,b.y,b.x+l*b.k,b.y);
      rect(stripe?"#83a355":"#779b50",0,b.y,960,a.y-b.y+1);
      band(-6.6,6.6,stripe?"#fff6de":"#de443c");
      band(-6,6,stripe?"#464855":"#444653");
      for(const s of [-1,1]) {
        band(s*5.78,s*5.92,"#fff6e4");
        if(Math.floor(a.d/6)%2===0) band(s*1.95,s*2.05,"#ece9db");
      }
      if(a.d>=0 && a.d%lap<2) {
        for(let n=-12;n<12;n++) band(n/2,(n+1)/2,(Math.floor(a.d)+n)%2?"white":"#191b26");
      }
    }
    for(let j=road.length-2;j>=0;j--) {
      const {x,y,k,d}=road[j];
      const m=Math.floor(d);
      for(const s of [-1,1]) {
        if((m+s*3)%11===0) {
          const u=x+s*k*(10+2*Math.sin(m));
          const h=k*(6+2*Math.cos(m));
          rect("#523946",u-.24*k,y-h*.65,.48*k,h*.65);
          for(let t=0;t<3;t++) {
            const w=h*(.32-.055*t), v=y-h*(.14+t*.2);
            poly(["#153d3e","#225552","#316859"][t],u-w,v,u+w,v,u,v-h*.53);
          }
        }
        if(m%8===0) {
          const u=x+s*7.3*k;
          rect("#fff3dd",u,y-k,.15*k,k);
          rect("#ef5739",u,y-.9*k,.15*k,.3*k);
        }
      }
      for(const r of rivals) {
        if(r.d<d || r.d>=d+1 || r.d<distance-1) continue;
        const f=r.d-d, b=road[j+1], scale=k+(b.k-k)*f;
        car(x+(b.x-x)*f+r.x*scale,y+(b.y-y)*f,scale/90,r.color,0,false);
      }
    }
    car(480,464,1,"#ff432e",steer*.045,held("brake"));
  }
  function draw() {
    landscape();
    track();
    rect("#101a31cf",18,16,244,52);
    label("P"+rank+" / 6",34,51,27,"left");
    label("LAP "+Math.min(3,1+Math.floor(distance/lap))+" / 3",246,50,22,"right");
    rect("#101a31cf",770,16,172,52);
    label(elapsed.toFixed(2)+" s",856,51,26);
    rect("#101a31cf",754,471,188,52);
    label(Math.round(speed*3.6)+" km/h",848,507,29);
    rect("#ffffff66",287,36,386,7);
    rect("#ffcb44",287,36,386*Math.min(1,distance/finish),7);
    let message="";
    if(state==="ready") message="HOLD GAS TO RACE";
    else if(state==="paused") message="PAUSED";
    else if(state==="done") message=(rank===1?"VICTORY":"FINISHED P"+rank)+"   "+elapsed.toFixed(2)+" s";
    else if(countdown>0) message=String(Math.ceil(countdown));
    else if(elapsed<.7) message="GO!";
    if(message) {
      const width=Math.max(86,message.length*21+54);
      rect("#101a31df",480-width/2,106,width,66);
      label(message,480,151,33);
    }
  }
  let last=0, pending=0, previousState;
  function frame(now) {
    pollController();
    pending+=Math.min(.1,(now-last)/1000);
    last=now;
    while(pending>=1/120) {
      tick(1/120);
      pending-=1/120;
    }
    for(const b of buttons) b.classList.toggle("active",held(b.dataset.key));
    if (state === "running" || state !== previousState) draw();
    previousState = state;
    requestAnimationFrame(frame);
  }
  reset();
  requestAnimationFrame(frame);
})();
