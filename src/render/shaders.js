// GLSL. All colours are premultiplied.
const HEAD = `#version 300 es
precision highp float; precision highp int;
`;
// uCam = world position of the screen centre, uScale = clip units per tile, uPx = device pixels per tile.
const CAM = `uniform vec2 uCam; uniform vec2 uScale; uniform float uPx;
vec4 toClip(vec2 w){ return vec4((w - uCam) * uScale, 0., 1.); }
// Scale of something placed t seconds ago: springs up from small, a little past full size, and settles.
float pop(float t){ if (t >= .3) return 1.; if (t <= 0.) return 0.; float u = t / .3 - 1.; return 1. + .55 * (2.9 * u * u * u + 1.9 * u * u); }
`;

export const groundVS = HEAD + `layout(location=0) in vec2 c; uniform vec2 uCam, uScale; out vec2 vW;
void main(){ vec2 p = c * 2. - 1.; vW = uCam + p / uScale; gl_Position = vec4(p, 0., 1.); }`;

export const groundFS = HEAD + `in vec2 vW; out vec4 o;
uniform sampler2D uNoise, uField, uOre, uOcc; uniform float uPx, uTime, uGrid, uFar; uniform vec2 uWorld; uniform vec3 uFocus;
void main(){
  vec2 w = vW;
  vec4 a = texture(uNoise, w / 41.), b = texture(uNoise, w.yx / 17.3 + .37);
  // broad dunes, stacked like paper: each tone has a clean edge and throws a soft shade on the one below it
  vec2 dq = vec2(dot(w, vec2(.94, .34)) / 260., dot(w, vec2(-.34, .94)) / 104.), aq = (a.rg - .5) * vec2(.012, .02); float d = texture(uNoise, dq + aq).r, dl = textureLod(uNoise, dq + aq - vec2(.0075, .0085), 1.).r, de = max(fwidth(d), .004);
  vec3 st = smoothstep(vec3(.36, .53, .70) - de, vec3(.36, .53, .70) + de, vec3(d)), sh = smoothstep(vec3(.345, .515, .685), vec3(.40, .57, .74), vec3(dl)) * (1. - st);
  vec3 col = mix(vec3(.737, .490, .392), vec3(.776, .525, .424), st.x); col = mix(col, vec3(.812, .568, .460), st.y); col = mix(col, vec3(.843, .612, .500), st.z);
  col *= 1. - .10 * max(sh.x, max(sh.y, sh.z)); col *= 1. + (a.r - .5) * .05;
  col += (b.b - .5) * .035 * (1. - uFar);
  float near = smoothstep(13., 34., uPx); vec4 n = vec4(.5); if (near > 0.) n = textureLod(uNoise, w / 3.1, 0.);
  if (near > 0.) { // close up: wind ripples in the hollows and grains of sand
    vec4 n2 = b.gbra;
    float rp = sin(dot(w, vec2(-.36, .93)) * 15. + n2.r * 9. + a.r * 14.), band = smoothstep(.49, .66, a.b * .4 + n2.g * .3 + a.r * .3);
    col *= 1. + near * (.026 * rp * band + .05 * (n.b - .5)); col = mix(col, col * .80, near * smoothstep(.74, .94, n.g * .5 + n2.b * .5) * .45); col = mix(col, col * 1.12, near * smoothstep(.75, .95, n.r * .45 + n2.b * .55) * .6);
  }
  vec2 warp = (b.rg - .5) * 1.2, q = (w + warp) / uWorld;
  vec4 f = texture(uField, q), up = texture(uField, q - vec2(.42, .5) / uWorld);

  // ore: soft tint under the nuggets, stronger when the nuggets are too small to see
  vec4 ore = texture(uOre, (w + warp * .8) / uWorld);
  if (ore.a > .02) {
    float oe = max(fwidth(ore.a), .02), dry = 1. - smoothstep(.2, .5, f.b); vec3 oc = ore.rgb / max(ore.a, .01);
    col = mix(col, mix(col * .93, oc, .26), smoothstep(.10, .66, ore.a) * dry * (1. - uFar));
    if (uFar > 0.) { // from afar: a clean patch, darker towards its rim, speckled with lumps
      float sp = smoothstep(.62, .68, textureLod(uNoise, w / 52. + .2, 0.).b);
      vec3 fc = mix(oc, col, .16) * (.86 + .14 * smoothstep(.45, .85, ore.a)); fc = mix(fc, mix(fc, vec3(1.), .22), sp * smoothstep(.5, .7, ore.a));
      col = mix(col, fc, smoothstep(.42 - oe, .42 + oe, ore.a) * dry * uFar);
    }
  }

  // oil seep
  float e = max(fwidth(f.b), .004);
  if (f.b > .1) {
    col = mix(col, col * .78, smoothstep(.16, .46, f.b));
    vec3 oilc = mix(vec3(.13, .095, .155), vec3(.30, .23, .38), smoothstep(.56, .6, textureLod(uNoise, w / 11. + uTime * .004, 0.).r) * .7);
    col = mix(col, oilc, smoothstep(.45 - e, .45 + e, f.b + (a.r - .5) * .22 * smoothstep(.1, .4, f.b)));
  }

  // soft contact shade below belts and pipes
  col *= 1. - .30 * smoothstep(.15, 1., texture(uOcc, (w - vec2(.10, .16)) / uWorld).r) * (1. - uFar * .6);

  // lakes
  e = max(fwidth(f.r), .003);
  col = mix(col, vec3(.902, .745, .620), smoothstep(.09, .33, f.r + (a.r - .5) * .10) * .85);
  col = mix(col, vec3(.733, .541, .455), smoothstep(.39, .41, f.r));
  float wet = smoothstep(.46 - e, .46 + e, f.r);
  if (wet > 0.) {
    vec3 wc = mix(vec3(.408, .784, .788), vec3(.184, .624, .690), smoothstep(.50, .72, f.r + (a.r - .5) * .1));
    wc = mix(wc, vec3(.137, .518, .608), smoothstep(.55, .62, f.a + (a.g - .5) * .25));
    wc = mix(wc, vec3(.106, .443, .549), smoothstep(.84, .92, f.a + (a.r - .5) * .25));
    wc *= 1. - .16 * (1. - smoothstep(.35, .55, up.r)); // bank shadow
    float g1 = textureLod(uNoise, w / vec2(19., 9.) + vec2(uTime * .012, uTime * .005), 0.).g, g2 = textureLod(uNoise, w / vec2(13., 7.) - vec2(uTime * .010, -uTime * .004), 0.).r;
    wc = mix(wc, vec3(.80, .95, .94), (1. - smoothstep(0., .055, abs(g1 - g2))) * smoothstep(.52, .62, (g1 + g2) * .5) * .34 * (1. - uFar * .5));
    float foam = f.r + .018 * sin(uTime * 1.1 + a.r * 24.);
    wc = mix(wc, vec3(.90, .98, .96), (1. - smoothstep(.010, .022, abs(foam - .505))) * .75);
    col = mix(col, wc, wet);
  }

  // rock outcrops: terraces lit from the top left
  e = max(fwidth(f.g), .003);
  col *= 1. - .30 * smoothstep(.40, .56, up.g);
  float rk = smoothstep(.45 - e, .45 + e, f.g);
  if (rk > 0.) {
    float lit = clamp((f.g - up.g) * 2.6, -1., 1.), hh = f.g + (a.r - .5) * .34;
    vec3 rc = mix(vec3(.475, .275, .235), vec3(.561, .333, .275), smoothstep(.50, .54, hh));
    rc = mix(rc, vec3(.639, .392, .322), smoothstep(.80, .83, hh));
    rc = mix(rc, vec3(.694, .447, .369), smoothstep(1., 1.03, hh + (b.g - .5) * .2));
    if (near > 0.) { // weathered beds and cracks
      float bed = fract(hh * 9. + (n.r - .5) * .5), ck = abs(n.g * .6 + b.r * .4 - .5);
      rc *= 1. + near * (.10 * (n.b - .5) + .06 * smoothstep(.0, .12, bed) * (1. - smoothstep(.12, .5, bed)) - .15 * (1. - smoothstep(.0, .022, ck)) * smoothstep(.5, .7, b.g));
    }
    col = mix(col, rc * (1. + .30 * lit) + (b.b - .5) * .03, rk);
  }
  if (uGrid > 0.) { vec2 g = abs(fract(w - .5) - .5) * uPx; col = mix(col, vec3(.227, .125, .165), (1. - smoothstep(.4, 1.3, min(g.x, g.y))) * uGrid * mix(.17, .10 + .22 * exp(-dot(w - uFocus.xy, w - uFocus.xy) / 90.), uFocus.z)); }
  vec2 m = max(-w, w - uWorld); float ed = max(m.x, m.y); // edge of the world
  col = mix(col, vec3(.165, .129, .188), smoothstep(-.5 / uPx, .5 / uPx, ed) * .82 + smoothstep(-7., 0., ed) * .14);
  o = vec4(col, 1.);
}`;

// ---- sprites and signed-distance shapes, one instance format for everything
export const uberVS = HEAD + CAM + `layout(location=0) in vec2 c;
layout(location=1) in vec2 aPos; layout(location=2) in vec2 aHalf; layout(location=3) in vec4 aUV; layout(location=4) in vec4 aCol; layout(location=5) in vec3 aRM;
uniform sampler2D uPal; uniform float uNow;
out vec2 vP; out vec2 vT; flat out vec4 vU; flat out vec2 vH; flat out vec4 vC; flat out int vM;
void main(){
  int m = int(aRM.y + .5); float r = aRM.x; vec4 col = aCol; vec2 h = aHalf; vec2 k = c * 2. - 1.;
  if (m == 3 || m == 5) { int n = int(r + .5); col = texelFetch(uPal, ivec2(n & 63, (n >> 6) & 63), 0) * aCol.a; r = 0.; }
  vec2 q = h;
  if (m == 1 || m == 6) q += aUV.y + 1.5 / uPx;    // room for soft edges
  if (m == 4) q.y = abs(aUV.x) + aUV.y + 1.5 / uPx;
  float age = uNow - aRM.z, z = pop(age); col *= smoothstep(0., .07, age);
  vP = k * q; vT = m == 7 ? k : mix(aUV.xy, aUV.zw, c); vU = aUV; vH = h; vC = col; vM = m;
  vec2 p = vP; if (r != 0.) { float s = sin(r), g = cos(r); p = vec2(p.x * g - p.y * s, p.x * s + p.y * g); }
  gl_Position = toClip(aPos + p * z);
}`;
// modes: 0 sprite x tint. 1 rounded box: uv = (radius, softness, border, fill alpha). 2 sprite washed with tint.
// 3 sprite alpha x network colour. 4 hanging wire: uv = (sag, half width, -, -). 5 sprite shape in network colour.
// 6 corner brackets: uv = (radius, softness, border, arm length). 7 round glow, added to what is below: uv = (falloff, -, -, -)
export const uberFS = HEAD + `in vec2 vP; in vec2 vT; flat in vec4 vU; flat in vec2 vH; flat in vec4 vC; flat in int vM; out vec4 o;
uniform sampler2D uAtlas; uniform float uPx, uAlpha;
float box(vec2 p, vec2 h, float r){ vec2 d = abs(p) - h + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
void main(){
  vec4 t = texture(uAtlas, vT); // sampled unconditionally so derivatives stay defined
  float l = dot(t.rgb, vec3(.3, .55, .15));
  if (vM == 0) o = t * vC;
  else if (vM == 1 || vM == 6) {
    float d = box(vP, vH, min(vU.x, min(vH.x, vH.y))), s = max(vU.y, .55 / uPx), a = 1. - smoothstep(-s, s, d);
    if (vU.z > 0.) { float ring = a * smoothstep(-s, s, d + max(vU.z, 1.2 / uPx));
      if (vM == 6) { vec2 e = vH - abs(vP); a = ring * (1. - smoothstep(vU.w - .02, vU.w + .02, max(e.x, e.y))); } else a = max(ring, a * vU.w); }
    o = vC * a;
  }
  else if (vM == 7) { float d = max(0., 1. - dot(vT, vT)); o = vec4(vC.rgb * pow(d, vU.x), 0.); }
  else if (vM == 2) o = vec4(mix(t.rgb, vC.rgb / max(vC.a, .01) * (t.a * .42 + l * .68), vC.r > vC.b ? .68 : .44), t.a) * vC.a;
  else if (vM == 3) o = vC * t.a;
  else if (vM == 5) o = vec4(vC.rgb * (.35 + .8 * l), vC.a) * t.a;
  else { float x = vP.x / vH.x, y = vU.x * (1. - x * x), sl = 2. * vU.x * x / vH.x, w = max(vU.y, .5 / uPx), s = .6 / uPx;
    o = vC * (1. - smoothstep(-s, s, abs(vP.y - y) / sqrt(1. + sl * sl) - w)); }
  o *= uAlpha;
}`;

// ---- belts: fully procedural so they are crisp at any zoom; chevrons move with uPhase
export const beltVS = HEAD + CAM + `layout(location=0) in vec2 c; layout(location=1) in vec4 aB; uniform float uNow;
flat out int vCode; flat out int vFlag; out vec2 vQ; out float vFlow; out float vNew;
void main(){
  int code = int(aB.z + .5); vCode = code; vFlag = int(aB.w + .5);
  int r = code & 3; vec2 D = r == 0 ? vec2(1, 0) : r == 1 ? vec2(0, 1) : r == 2 ? vec2(-1, 0) : vec2(0, -1);
  vec2 q = c - .5; vQ = vec2(dot(q, D), dot(q, vec2(-D.y, D.x)));
  vFlow = dot(aB.xy + c, D); vNew = 0.; float z = 1.;
  if (vFlag >= 16) { float t = uNow - aB.w / 30. + .5333; t -= 2000. * floor((t + 4.) / 2000.); z = pop(t); vNew = 1. - smoothstep(.05, .45, t); vFlag = 0; } // just placed
  gl_Position = toClip(aB.xy + .5 + q * z);
}`;
export const beltFS = HEAD + `flat in int vCode; flat in int vFlag; in vec2 vQ; in float vFlow; in float vNew; out vec4 o;
uniform float uPx, uDetail; uniform vec3 uPhase, uFlow; uniform vec3 uTint[3];
void main(){
  vec2 q = vQ; int bend = (vCode >> 2) & 3, tier = (vCode >> 4) & 3; float px = .6 / uPx;
  bool open = (q.y < 0. ? (vCode & 64) : (vCode & 128)) != 0;
  int rr = vCode & 3; vec2 D = rr == 0 ? vec2(1, 0) : rr == 1 ? vec2(0, 1) : rr == 2 ? vec2(-1, 0) : vec2(0, -1), N = vec2(-D.y, D.x) * sign(q.y); // N: outward side of the rail, in the world
  float lat = q.y, al = q.x + .5;
  if (bend == 2) q.y = -q.y;
  if (bend != 0) { vec2 v = q - vec2(.5, -.5); lat = length(v) - .5; al = atan(v.y, -v.x) / 1.5707963; if (bend == 2) v.y = -v.y; N = normalize(D * v.x + vec2(-D.y, D.x) * v.y) * sign(lat); }
  float m = abs(lat), W = .455, cover = 1. - smoothstep(W - px, W + px, m);
  vec3 bed = vec3(.227, .188, .259), col;
  if (tier == 3) { vec2 d = abs(q) - .38; col = bed * .92; cover = 1. - smoothstep(-px, px, length(max(d, 0.)) - .12); }
  else {
    vec3 tint = uTint[tier]; float ph = tier == 0 ? uPhase.x : tier == 1 ? uPhase.y : uPhase.z;
    if (bend == 0 && (((vCode & 256) != 0 && q.x < -.2) || ((vCode & 512) != 0 && q.x > .2))) { // rounded loose ends
      vec2 d = abs(q) - vec2(.47, W) + .17; float s = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .17; cover = 1. - smoothstep(-px, px, s); m = max(m, W + s); }
    if (bend != 0 && (vCode & 512) != 0) { float e = al - .97; cover *= 1. - smoothstep(-px, px, e * .78); m = max(m, W + e * .78); } // a curve that leads nowhere
    float gap = open && bend == 0 ? 1. - smoothstep(.36, .40, abs(q.x)) : 0.;
    cover = max(cover, gap);
    col = bed * (1.06 - .22 * smoothstep(.18, .40, m) * (1. - gap));
    float f = fract((al + m * .62) * 2. - ph), aw = 2.2 / uPx + .03;
    float ch = smoothstep(0., aw, f) * (1. - smoothstep(.30, .30 + aw, f)) * (1. - smoothstep(.25 - px, .25 + px, m));
    col = mix(col, tint, ch * .36 * uDetail);
    col = mix(col, tint * (.86 + .12 * dot(N, vec2(-.51, -.86))), smoothstep(.375 - px, .375 + px, m) * (1. - gap));
    if (uDetail < 1.) { // too small for chevrons: a belt becomes a coloured line with light running along it
      float g = abs(fract(vFlow * .25 - (tier == 0 ? uFlow.x : tier == 1 ? uFlow.y : uFlow.z)) - .5) * 2.;
      col = mix(mix(bed, tint, .40) + tint * .34 * smoothstep(.62, .98, g) * step(m, .4), col, uDetail); }
    col += vNew * .35;
  }
  o = vec4(col, 1.) * cover;
  if (vFlag == 1) o = vec4(mix(col, vec3(.36, .92, .86), .55), 1.) * cover * .78;
  else if (vFlag == 2) o = vec4(mix(col, vec3(1., .42, .32), .62), 1.) * cover * .78;
  else if (vFlag == 3) o = vec4(mix(col, vec3(.72, .88, .96), .6), 1.) * cover * .42;
}`;

// ---- items on belts: 12 bytes each
export const itemVS = HEAD + CAM + `layout(location=0) in vec2 c; layout(location=1) in vec3 aI;
uniform vec4 uUV[ITEMN]; uniform vec3 uCol[ITEMN]; uniform float uSize; out vec2 vT; out vec2 vP; flat out vec3 vC;
void main(){ int i = int(aI.z + .5); vT = mix(uUV[i].xy, uUV[i].zw, c); vP = c * 2. - 1.; vC = uCol[i]; gl_Position = toClip(aI.xy + (c - .5) * uSize); }`;
export const itemFS = HEAD + `in vec2 vT; in vec2 vP; flat in vec3 vC; out vec4 o; uniform sampler2D uAtlas; uniform float uDot, uAlpha;
void main(){ vec4 t = texture(uAtlas, vT); float d = 1. - smoothstep(.55, .75, length(vP)); o = mix(t, vec4(vC, 1.) * d, uDot) * uAlpha; }`;

// ---- power coverage
export const coverFS = HEAD + `in vec2 vW; out vec4 o; uniform sampler2D uTex; uniform vec2 uWorld; uniform float uAlpha;
void main(){ vec4 t = texture(uTex, vW / uWorld); float e = max(fwidth(t.a), .001), a = smoothstep(.5 - e, .5 + e, t.a), l = (1. - smoothstep(1.2, 2.2, abs(t.a - .5) / e)) * step(.02, t.a);
  o = vec4(t.rgb / max(t.a, .01), 1.) * (a * .16 + l * .7) * uAlpha; }`;


// ---- particles: see particles.js. aS = (birth, life, size at birth, size at death), aK = (kind + 8 x clock + seed, drag)
export const partVS = HEAD + CAM + `layout(location=0) in vec2 c; layout(location=1) in vec4 aP; layout(location=2) in vec4 aS; layout(location=3) in vec4 aC; layout(location=4) in vec2 aK;
uniform vec2 uClock, uWind; uniform vec3 uFade; out vec2 vP; out vec4 vC; flat out int vK; flat out float vS;
void main(){
  int k = int(aK.x); float seed = fract(aK.x), t = (k >= 8 ? uClock.y : uClock.x) - aS.x, u = t / aS.y; k &= 7; vK = k; vS = seed; vP = c * 2. - 1.; vC = vec4(0.); gl_Position = vec4(2., 2., 0., 1.);
  float vis = k == 0 || k == 4 ? uFade.x : k == 1 ? uFade.y : uFade.z;
  if (u < 0. || u >= 1. || vis <= 0.) return;
  float g = aK.y; vec2 p = aP.xy + aP.zw * (1. - exp(-g * t)) / g; float size = mix(aS.z, aS.w, 1. - (1. - u) * (1. - u));
  if (k == 0 || k == 4) { p += uWind * t * smoothstep(0., .7, u + .25) + vec2(sin(t * 1.7 + seed * 40.), cos(t * 1.3 + seed * 70.)) * .08 * t; vC = aC * smoothstep(0., .14, u) * (1. - smoothstep(.35, 1., u)); if (k == 4) vC.rgb = mix(vC.rgb, vec3(.89, .80, .77) * vC.a, smoothstep(.05, .4, u)); }
  else if (k == 1) { // spark: a short streak along its flight
    vec2 v = aP.zw * exp(-g * t) + vec2(0., 5. * t); p.y += 2.5 * t * t; vec2 d = normalize(v + 1e-4); float w = max(size, 1. / uPx), l = w + length(v) * .035;
    vC = aC * (1. - u * u); gl_Position = toClip(p + d * vP.x * l + vec2(-d.y, d.x) * vP.y * w); return; }
  else if (k == 2) { p += uWind * t * .25; vC = aC * (1. - smoothstep(.1, 1., u)); }
  else vC = aC * (1. - u) * (1. - u);
  vC *= vis; gl_Position = toClip(p + vP * size);
}`;
export const partFS = HEAD + `in vec2 vP; in vec4 vC; flat in int vK; flat in float vS; out vec4 o;
void main(){
  float d = length(vP);
  if (vK == 1) { o = vC * (1. - smoothstep(.3, 1., d)); return; }
  if (vK == 3) { o = vC * smoothstep(.72, .9, d) * (1. - smoothstep(.92, 1., d)); return; }
  float an = atan(vP.y, vP.x), r = d * (1. + .07 * sin(an * 3. + vS * 50.) + .05 * sin(an * 5. + vS * 90.)); // slightly lumpy
  float a = 1. - smoothstep(vK != 2 ? .42 : .25, .94, r);
  o = vec4(vC.rgb * (1. - .2 * dot(vP, vec2(.45, .85)) - .05 * d), vC.a) * a;
}`;

// ---- drifting cloud shadows and thin dust, over everything
export const airFS = HEAD + `in vec2 vW; out vec4 o; uniform sampler2D uNoise; uniform vec2 uDrift; uniform vec2 uAir;
void main(){
  vec2 w = vW - uDrift; vec3 t = textureLod(uNoise, vec2(dot(w, vec2(.95, -.31)), dot(w, vec2(.55, .95))) / 260., 2.4).rgb; float n = t.r;
  float s = smoothstep(.53, .69, n) * uAir.x;
  float h = smoothstep(.56, .86, t.g) * uAir.y;
  o = vec4(vec3(.20, .07, .13) * s * (1. - h) + vec3(.93, .74, .62) * h, s * (1. - h) + h);
}`;
