var gl, canvas, progLit, progFlat;
var posBuf, nrmBuf, dynBuf;
var mode = "draw";
var stage = 0;
var points = [];
var shapes = [];
var aspect = 760 / 560;

var STAGES = [
  { name: "머리", H: 0.7, depth: 0.7, origin: "center", color: [0.95, 0.8, 0.65] },
  { name: "몸통", H: 1.2, depth: 0.5, origin: "center", color: [0.2, 0.5, 0.9] },
  { name: "윗팔(한쪽)", H: 0.6, depth: 0.3, origin: "top", color: [0.3, 0.6, 0.95] },
  { name: "아래팔(한쪽)", H: 0.6, depth: 0.28, origin: "top", color: [0.95, 0.8, 0.65] },
  { name: "허벅지(한쪽)", H: 0.65, depth: 0.35, origin: "top", color: [0.25, 0.3, 0.65] },
  { name: "종아리(한쪽)", H: 0.65, depth: 0.32, origin: "top", color: [0.2, 0.24, 0.5] }
];

var allPos = [], allNrm = [];
var parts = [];
var floorPart = null;
var dim = {};

var camAz = 25, camEl = 20, camDist = 9;
var dragging = false, lastX = 0, lastY = 0;
var lightAz = 45;

var modeName = 0;
var TARGETS = [
  { legA: 0, armA: 0, eb: 0, knee: 0, freq: 0, bounce: 0, wave: 0 },
  { legA: 35, armA: 28, eb: 25, knee: 40, freq: 5, bounce: 0.04, wave: 0 },
  { legA: 60, armA: 65, eb: 80, knee: 90, freq: 9, bounce: 0.12, wave: 0 },
  { legA: 0, armA: 0, eb: 0, knee: 0, freq: 6, bounce: 0, wave: 1 }
];
var P = { legA: 0, armA: 0, eb: 0, knee: 0, freq: 0, bounce: 0, wave: 0 };
var phase = 0, lastNow = 0;

var modelViewMatrix, viewMatrix, projectionMatrix;
var stack = [];
var figure = [];
var shadowPass = false;
var ID = { torso: 0, head: 1, armL: 2, foreL: 3, armR: 4, foreR: 5, legL: 6, shinL: 7, legR: 8, shinR: 9 };
var theta = {};

var U = {};

function cross2(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function convexHull(pts) {
  var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
  var u = [];
  for (var i = 0; i < p.length; i++) {
    if (i && p[i][0] == p[i - 1][0] && p[i][1] == p[i - 1][1]) continue;
    while (u.length >= 2 && cross2(u[u.length - 2], u[u.length - 1], p[i]) <= 0) u.pop();
    u.push(p[i]);
  }
  var lo = [];
  for (var j = p.length - 1; j >= 0; j--) {
    if (j < p.length - 1 && p[j][0] == p[j + 1][0] && p[j][1] == p[j + 1][1]) continue;
    while (lo.length >= 2 && cross2(lo[lo.length - 2], lo[lo.length - 1], p[j]) <= 0) lo.pop();
    lo.push(p[j]);
  }
  u.pop();
  lo.pop();
  return u.concat(lo);
}

function pushTri(a, b, c, n) {
  allPos.push(a, b, c);
  allNrm.push(n, n, n);
}

function buildPart(hull, st) {
  var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, i;
  for (i = 0; i < hull.length; i++) {
    minx = Math.min(minx, hull[i][0]); maxx = Math.max(maxx, hull[i][0]);
    miny = Math.min(miny, hull[i][1]); maxy = Math.max(maxy, hull[i][1]);
  }
  var s = st.H / (maxy - miny);
  var ox = (minx + maxx) / 2;
  var oy = st.origin == "center" ? (miny + maxy) / 2 : maxy;
  var p = hull.map(function (q) { return [(q[0] - ox) * s, (q[1] - oy) * s]; });
  var cx = 0, cy = 0;
  for (i = 0; i < p.length; i++) { cx += p[i][0]; cy += p[i][1]; }
  cx /= p.length; cy /= p.length;
  var hz = st.depth / 2;
  var first = allPos.length;
  var nF = vec3(0, 0, 1), nB = vec3(0, 0, -1);
  for (i = 0; i < p.length; i++) {
    var a = p[i], b = p[(i + 1) % p.length];
    pushTri(vec3(cx, cy, hz), vec3(a[0], a[1], hz), vec3(b[0], b[1], hz), nF);
    pushTri(vec3(cx, cy, -hz), vec3(b[0], b[1], -hz), vec3(a[0], a[1], -hz), nB);
    var ex = b[0] - a[0], ey = b[1] - a[1];
    var n = normalize(vec3(ey, -ex, 0));
    var A = vec3(a[0], a[1], hz), B = vec3(b[0], b[1], hz);
    var C = vec3(b[0], b[1], -hz), D = vec3(a[0], a[1], -hz);
    pushTri(A, D, C, n);
    pushTri(C, B, A, n);
  }
  return { first: first, count: allPos.length - first, w: (maxx - minx) * s, h: st.H, color: st.color };
}

function buildRobot() {
  allPos = []; allNrm = []; parts = [];
  for (var i = 0; i < 6; i++) parts.push(buildPart(shapes[i], STAGES[i]));
  var f = allPos.length, n = vec3(0, 1, 0), S = 7;
  pushTri(vec3(-S, 0, -S), vec3(-S, 0, S), vec3(S, 0, S), n);
  pushTri(vec3(S, 0, S), vec3(S, 0, -S), vec3(-S, 0, -S), n);
  floorPart = { first: f, count: 6 };
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, flatten(allPos), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
  gl.bufferData(gl.ARRAY_BUFFER, flatten(allNrm), gl.STATIC_DRAW);
  dim = {
    hh: parts[0].h, tw: parts[1].w, th: parts[1].h,
    uaw: parts[2].w, ual: parts[2].h, fal: parts[3].h,
    tgw: parts[4].w, tgl: parts[4].h, shl: parts[5].h
  };
}

function createNode(transform, render, sibling, child) {
  return { transform: transform, render: render, sibling: sibling, child: child };
}

function initNodes() {
  var d = dim;
  var hipY = -d.th / 2;
  var sx = d.tw / 2 + d.uaw / 2;
  var lx = d.tgw / 2 + 0.02;
  function rx(a) { return rotate(a, 1, 0, 0); }
  function rz(a) { return rotate(a, 0, 0, 1); }
  function draw(i, m) { return function () { drawPart(parts[i], m); }; }
  figure[ID.torso] = createNode(translate(0, d.tgl + d.shl + d.th / 2 + theta.lift, 0), draw(1, false), null, ID.head);
  figure[ID.head] = createNode(translate(0, d.th / 2 + d.hh / 2, 0), draw(0, false), ID.armL, null);
  figure[ID.armL] = createNode(mult(translate(-sx, d.th / 2 - 0.02, 0), mult(rz(theta.armLz), rx(theta.armL))), draw(2, false), ID.armR, ID.foreL);
  figure[ID.foreL] = createNode(mult(translate(0, -d.ual, 0), mult(rz(theta.foreLz), rx(theta.elbowL))), draw(3, false), null, null);
  figure[ID.armR] = createNode(mult(translate(sx, d.th / 2 - 0.02, 0), mult(rz(theta.armRz), rx(theta.armR))), draw(2, true), ID.legL, ID.foreR);
  figure[ID.foreR] = createNode(mult(translate(0, -d.ual, 0), mult(rz(theta.foreRz), rx(theta.elbowR))), draw(3, true), null, null);
  figure[ID.legL] = createNode(mult(translate(-lx, hipY, 0), rx(theta.legL)), draw(4, false), ID.legR, ID.shinL);
  figure[ID.shinL] = createNode(mult(translate(0, -d.tgl, 0), rx(theta.kneeL)), draw(5, false), null, null);
  figure[ID.legR] = createNode(mult(translate(lx, hipY, 0), rx(theta.legR)), draw(4, true), null, ID.shinR);
  figure[ID.shinR] = createNode(mult(translate(0, -d.tgl, 0), rx(theta.kneeR)), draw(5, true), null, null);
}

function drawPart(part, mirror) {
  var m = mirror ? mult(modelViewMatrix, scalem(-1, 1, 1)) : modelViewMatrix;
  if (shadowPass) {
    gl.uniformMatrix4fv(U.fMVP, false, flatten(mult(projectionMatrix, m)));
  } else {
    gl.uniformMatrix4fv(U.mv, false, flatten(m));
    gl.uniformMatrix3fv(U.nm, false, flatten(normalMatrix(m, true)));
    gl.uniform3fv(U.color, flatten(vec3(part.color[0], part.color[1], part.color[2])));
  }
  gl.drawArrays(gl.TRIANGLES, part.first, part.count);
}

function traverse(Id) {
  if (Id == null) return;
  stack.push(modelViewMatrix);
  modelViewMatrix = mult(modelViewMatrix, figure[Id].transform);
  figure[Id].render();
  if (figure[Id].child != null) traverse(figure[Id].child);
  modelViewMatrix = stack.pop();
  if (figure[Id].sibling != null) traverse(figure[Id].sibling);
}

function updateMotion(dt) {
  var T = TARGETS[modeName], k = Math.min(1, dt * 6);
  for (var key in T) P[key] += (T[key] - P[key]) * k;
  phase += P.freq * dt;
  var s = Math.sin(phase), c = Math.cos(phase);
  theta.legL = P.legA * s;
  theta.legR = -P.legA * s;
  theta.kneeL = P.knee * Math.max(0, -c);
  theta.kneeR = P.knee * Math.max(0, c);
  theta.armL = -P.armA * s * (1 - P.wave);
  theta.armR = P.armA * s * (1 - P.wave);
  theta.elbowL = -P.eb * (0.5 + 0.5 * s);
  theta.elbowR = -P.eb * (0.5 - 0.5 * s);
  theta.armLz = 0;
  theta.armRz = P.wave * (150 + 10 * s);
  theta.foreLz = 0;
  theta.foreRz = P.wave * 35 * s;
  theta.lift = P.bounce * Math.abs(s);
}

function useFlat(buf) {
  gl.useProgram(progFlat);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.vertexAttribPointer(U.fPos, 3, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(U.fPos);
}

function useLit() {
  gl.useProgram(progLit);
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.vertexAttribPointer(U.pos, 3, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(U.pos);
  gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
  gl.vertexAttribPointer(U.nrm, 3, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(U.nrm);
}

function flat2D(pts, glMode, color, size) {
  var arr = [];
  for (var i = 0; i < pts.length; i++) arr.push(vec3(pts[i][0], pts[i][1], 0));
  useFlat(dynBuf);
  gl.bufferData(gl.ARRAY_BUFFER, flatten(arr), gl.DYNAMIC_DRAW);
  gl.uniformMatrix4fv(U.fMVP, false, flatten(ortho(-aspect, aspect, -1, 1, -1, 1)));
  gl.uniform4fv(U.fColor, flatten(vec4(color[0], color[1], color[2], color[3])));
  gl.uniform1f(U.fSize, size || 1);
  gl.drawArrays(glMode, 0, arr.length);
}

function renderDraw() {
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0.15, 0.16, 0.19, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  var g = [], x;
  for (x = -1.5; x <= 1.5; x += 0.25) { g.push([x, -1]); g.push([x, 1]); }
  for (var y = -1; y <= 1; y += 0.25) { g.push([-aspect, y]); g.push([aspect, y]); }
  flat2D(g, gl.LINES, [1, 1, 1, 0.08]);
  flat2D([[-aspect, 0], [aspect, 0], [0, -1], [0, 1]], gl.LINES, [1, 1, 1, 0.25]);
  if (points.length >= 3) {
    var h = convexHull(points);
    if (h.length >= 3) {
      var c = STAGES[stage].color;
      var cx = 0, cy = 0;
      for (var i = 0; i < h.length; i++) { cx += h[i][0]; cy += h[i][1]; }
      var fan = [[cx / h.length, cy / h.length]].concat(h, [h[0]]);
      flat2D(fan, gl.TRIANGLE_FAN, [c[0], c[1], c[2], 0.55]);
      flat2D(h, gl.LINE_LOOP, [1, 1, 1, 0.9]);
    }
  }
  if (points.length) flat2D(points, gl.POINTS, [1, 0.85, 0.2, 1], 9);
  gl.disable(gl.BLEND);
}

function renderView() {
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.13, 0.14, 0.17, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  var az = radians(camAz), el = radians(camEl);
  var eye = vec3(camDist * Math.cos(el) * Math.sin(az), 1.4 + camDist * Math.sin(el), camDist * Math.cos(el) * Math.cos(az));
  viewMatrix = lookAt(eye, vec3(0, 1.4, 0), vec3(0, 1, 0));
  projectionMatrix = perspective(45, canvas.width / canvas.height, 0.1, 60);

  var la = radians(lightAz);
  var L = vec3(4 * Math.cos(la), 6, 4 * Math.sin(la));

  useLit();
  gl.uniformMatrix4fv(U.proj, false, flatten(projectionMatrix));
  var ld = mult(viewMatrix, vec4(L[0], L[1], L[2], 0));
  gl.uniform3fv(U.ld, flatten(vec3(ld[0], ld[1], ld[2])));
  gl.uniformMatrix4fv(U.mv, false, flatten(viewMatrix));
  gl.uniformMatrix3fv(U.nm, false, flatten(normalMatrix(viewMatrix, true)));
  gl.uniform3fv(U.color, flatten(vec3(0.3, 0.33, 0.37)));
  gl.drawArrays(gl.TRIANGLES, floorPart.first, floorPart.count);

  initNodes();
  var sm = mat4();
  sm[3][3] = 0;
  sm[3][1] = -1 / L[1];
  var shadowM = mult(translate(L[0], L[1], L[2]), mult(sm, translate(-L[0], -L[1], -L[2])));

  useFlat(posBuf);
  gl.uniform4fv(U.fColor, flatten(vec4(0.1, 0.11, 0.14, 1)));
  gl.uniform1f(U.fSize, 1);
  shadowPass = true;
  modelViewMatrix = mult(viewMatrix, mult(translate(0, 0.02, 0), shadowM));
  stack = [];
  traverse(ID.torso);

  useLit();
  shadowPass = false;
  modelViewMatrix = viewMatrix;
  stack = [];
  traverse(ID.torso);
}

function render(now) {
  var dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
  lastNow = now;
  if (mode == "draw") {
    renderDraw();
  } else {
    updateMotion(dt);
    renderView();
  }
  requestAnimFrame(render);
}

function setMsg() {
  var el = document.getElementById("msg");
  if (mode == "draw") {
    el.textContent = (stage + 1) + "/6  " + "부위 그리기 → " + STAGES[stage].name;
    document.getElementById("next").textContent = stage == 5 ? "완성" : "다음 부위";
  } else {
    el.textContent = "동작을 선택하세요.";
  }
}

function finishStage() {
  var h = points.length >= 3 ? convexHull(points) : [];
  var ok = h.length >= 3;
  if (ok) {
    var miny = 1e9, maxy = -1e9, minx = 1e9, maxx = -1e9;
    for (var i = 0; i < h.length; i++) {
      miny = Math.min(miny, h[i][1]); maxy = Math.max(maxy, h[i][1]);
      minx = Math.min(minx, h[i][0]); maxx = Math.max(maxx, h[i][0]);
    }
    ok = (maxy - miny) > 0.08 && (maxx - minx) > 0.05;
  }
  if (!ok) {
    document.getElementById("msg").textContent = "점을 3개 이상 찍어 주세요";
    return;
  }
  shapes[stage] = h;
  points = [];
  stage++;
  if (stage >= 6) startView(); else setMsg();
}

function startView() {
  buildRobot();
  mode = "view";
  document.getElementById("drawUI").style.display = "none";
  document.getElementById("viewUI").style.display = "";
  canvas.style.cursor = "grab";
  setMsg();
}

function startDraw() {
  mode = "draw";
  stage = 0;
  points = [];
  shapes = [];
  document.getElementById("drawUI").style.display = "";
  document.getElementById("viewUI").style.display = "none";
  canvas.style.cursor = "crosshair";
  setMsg();
}

function canvasXY(e) {
  var r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width * 2 - 1) * aspect, 1 - (e.clientY - r.top) / r.height * 2];
}

function setupUI() {
  canvas.addEventListener("mousedown", function (e) {
    if (mode == "draw") {
      points.push(canvasXY(e));
    } else {
      dragging = true; lastX = e.clientX; lastY = e.clientY;
      canvas.style.cursor = "grabbing";
    }
  });
  window.addEventListener("mouseup", function () {
    dragging = false;
    if (mode == "view") canvas.style.cursor = "grab";
  });
  window.addEventListener("mousemove", function (e) {
    if (!dragging) return;
    camAz -= (e.clientX - lastX) * 0.5;
    camEl = Math.max(3, Math.min(85, camEl + (e.clientY - lastY) * 0.4));
    lastX = e.clientX; lastY = e.clientY;
  });
  canvas.addEventListener("wheel", function (e) {
    if (mode != "view") return;
    e.preventDefault();
    camDist = Math.max(4, Math.min(20, camDist * (e.deltaY > 0 ? 1.08 : 0.92)));
  }, { passive: false });

  document.getElementById("undo").onclick = function () { points.pop(); };
  document.getElementById("clear").onclick = function () { points = []; };
  document.getElementById("next").onclick = finishStage;
  document.getElementById("redraw").onclick = startDraw;
  for (var k = 0; k < 4; k++) {
    (function (k) {
      document.getElementById("m" + k).onclick = function () {
        modeName = k;
        for (var j = 0; j < 4; j++) document.getElementById("m" + j).className = j == k ? "on" : "";
      };
    })(k);
  }
  document.getElementById("light").oninput = function () {
    lightAz = +this.value;
    document.getElementById("lv").textContent = Math.round(lightAz) + "°";
  };
  document.getElementById("lv").textContent = lightAz + "°";
}

window.onload = function () {
  canvas = document.getElementById("gl-canvas");
  gl = WebGLUtils.setupWebGL(canvas);
  if (!gl) { alert("WebGL isn't available"); return; }
  gl.viewport(0, 0, canvas.width, canvas.height);

  progLit = initShaders(gl, "vertex-shader", "fragment-shader");
  progFlat = initShaders(gl, "flat-vertex-shader", "flat-fragment-shader");
  U.pos = gl.getAttribLocation(progLit, "aPosition");
  U.nrm = gl.getAttribLocation(progLit, "aNormal");
  U.mv = gl.getUniformLocation(progLit, "uModelView");
  U.proj = gl.getUniformLocation(progLit, "uProjection");
  U.nm = gl.getUniformLocation(progLit, "uNormalMatrix");
  U.color = gl.getUniformLocation(progLit, "uColor");
  U.ld = gl.getUniformLocation(progLit, "uLightDir");
  U.fPos = gl.getAttribLocation(progFlat, "aPosition");
  U.fMVP = gl.getUniformLocation(progFlat, "uMVP");
  U.fColor = gl.getUniformLocation(progFlat, "uFlatColor");
  U.fSize = gl.getUniformLocation(progFlat, "uPointSize");

  posBuf = gl.createBuffer();
  nrmBuf = gl.createBuffer();
  dynBuf = gl.createBuffer();

  theta = { legL: 0, legR: 0, kneeL: 0, kneeR: 0, armL: 0, armR: 0, elbowL: 0, elbowR: 0, armLz: 0, armRz: 0, foreLz: 0, foreRz: 0, lift: 0 };
  setupUI();
  setMsg();
  render(0);
};
