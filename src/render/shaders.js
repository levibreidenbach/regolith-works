// GLSL. All colours are premultiplied.
const HEAD = `#version 300 es
precision highp float; precision highp int;
`;
// uCam = world position of the screen centre, uScale = clip units per tile, uPx = device pixels per tile.
const CAM = `uniform vec2 uCam; uniform vec2 uScale; uniform float uPx;
vec4 toClip(vec2 w){ return vec4((w - uCam) * uScale, 0., 1.); }
`;

export const groundVS = HEAD + `layout(location=0) in vec2 c; uniform vec2 uCam, uScale; out vec2 vW;
void main(){ vec2 p = c * 2. - 1.; vW = uCam + p / uScale; gl_Position = vec4(p, 0., 1.); }`;

export const groundFS = HEAD + `in vec2 vW; out vec4 o;
uniform sampler2D uNoise, uField, uOre, uOcc; uniform float uPx, uTime, uGrid, uFar; uniform vec2 uWorld;
void main(){
  vec2 w = vW;
  vec4 a = texture(uNoise, w / 41.), b = texture(uNoise, w.yx / 17.3 + .37);
  float d = texture(uNoise, vec2(dot(w, vec2(.94, .34)) / 210., dot(w, vec2(-.34, .94)) / 88.)).r * .72 + a.g * .28;
  // flat dune tones with soft edges
  vec3 col = mix(vec3(.722, .478, .376), vec3(.769, .518, .416), smoothstep(.42, .455, d));
  col = mix(col, vec3(.808, .565, .455), smoothstep(.555, .59, d));
  col = mix(col, vec3(.835, .604, .490), smoothstep(.665, .695, d) * .8);
  col += (b.b - .5) * .035 * (1. - uFar);
  vec2 warp = (b.rg - .5) * 1.2, q = (w + warp) / uWorld;
  vec4 f = texture(uField, q), up = texture(uField, q - vec2(.42, .5) / uWorld);

  // ore: soft tint under the nuggets, stronger when the nuggets are too small to see
  vec4 ore = texture(uOre, (w + warp * .8) / uWorld);
  float oa = smoothstep(.12, .62, ore.a); vec3 oc = ore.rgb / max(ore.a, .01);
  col = mix(col, mix(col * .92, oc, .30 + .62 * uFar), oa * (1. - smoothstep(.2, .5, f.b)));

  // oil seep
  float e = max(fwidth(f.b), .004);
  col = mix(col, col * .78, smoothstep(.16, .46, f.b));
  vec3 oilc = mix(vec3(.13, .095, .155), vec3(.30, .23, .38), smoothstep(.56, .6, texture(uNoise, w / 11. + uTime * .004).r) * .7);
  col = mix(col, oilc, smoothstep(.45 - e, .45 + e, f.b + (a.r - .5) * .22 * smoothstep(.1, .4, f.b)));

  // soft contact shade below belts and pipes
  col *= 1. - .30 * smoothstep(.15, 1., texture(uOcc, (w - vec2(.10, .16)) / uWorld).r) * (1. - uFar * .6);

  // lakes
  e = max(fwidth(f.r), .003);
  col = mix(col, vec3(.902, .745, .620), smoothstep(.20, .30, f.r) * .85);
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
    col = mix(col, rc * (1. + .30 * lit) + (b.b - .5) * .03, rk);
  }
  if (uGrid > 0.) { vec2 g = abs(fract(w - .5) - .5) * uPx; col = mix(col, vec3(.227, .125, .165), (1. - smoothstep(.4, 1.3, min(g.x, g.y))) * .20 * uGrid); }
  vec2 m = max(-w, w - uWorld); float ed = max(m.x, m.y); // edge of the world
  col = mix(col, vec3(.165, .129, .188), smoothstep(-.5 / uPx, .5 / uPx, ed) * .82 + smoothstep(-7., 0., ed) * .14);
  o = vec4(col, 1.);
}`;

// ---- sprites and signed-distance shapes, one instance format for everything
export const uberVS = HEAD + CAM + `layout(location=0) in vec2 c;
layout(location=1) in vec2 aPos; layout(location=2) in vec2 aHalf; layout(location=3) in vec4 aUV; layout(location=4) in vec4 aCol; layout(location=5) in vec2 aRM;
uniform sampler2D uPal;
out vec2 vP; out vec2 vT; flat out vec4 vU; flat out vec2 vH; flat out vec4 vC; flat out int vM;
void main(){
  int m = int(aRM.y + .5); float r = aRM.x; vec4 col = aCol; vec2 h = aHalf; vec2 k = c * 2. - 1.;
  if (m == 3 || m == 5) { int n = int(r + .5); col = texelFetch(uPal, ivec2(n & 63, (n >> 6) & 63), 0) * aCol.a; r = 0.; }
  vec2 q = h;
  if (m == 1 || m == 6) q += aUV.y + 1.5 / uPx;    // room for soft edges
  if (m == 4) q.y = abs(aUV.x) + aUV.y + 1.5 / uPx;
  vP = k * q; vT = mix(aUV.xy, aUV.zw, c); vU = aUV; vH = h; vC = col; vM = m;
  vec2 p = vP; if (r != 0.) { float s = sin(r), g = cos(r); p = vec2(p.x * g - p.y * s, p.x * s + p.y * g); }
  gl_Position = toClip(aPos + p);
}`;
// modes: 0 sprite x tint. 1 rounded box: uv = (radius, softness, border, fill alpha). 2 sprite washed with tint.
// 3 sprite alpha x network colour. 4 hanging wire: uv = (sag, half width, -, -). 5 sprite shape in network colour.
// 6 corner brackets: uv = (radius, softness, border, arm length)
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
  else if (vM == 2) o = vec4(mix(t.rgb, vC.rgb / max(vC.a, .01) * (t.a * .45 + l * .65), .62), t.a) * vC.a;
  else if (vM == 3) o = vC * t.a;
  else if (vM == 5) o = vec4(vC.rgb * (.35 + .8 * l), vC.a) * t.a;
  else { float x = vP.x / vH.x, y = vU.x * (1. - x * x), sl = 2. * vU.x * x / vH.x, w = max(vU.y, .5 / uPx), s = .6 / uPx;
    o = vC * (1. - smoothstep(-s, s, abs(vP.y - y) / sqrt(1. + sl * sl) - w)); }
  o *= uAlpha;
}`;

// ---- belts: fully procedural so they are crisp at any zoom; chevrons move with uPhase
export const beltVS = HEAD + CAM + `layout(location=0) in vec2 c; layout(location=1) in vec4 aB;
flat out int vCode; flat out int vFlag; out vec2 vQ;
void main(){
  int code = int(aB.z + .5); vCode = code; vFlag = int(aB.w + .5);
  int r = code & 3; vec2 D = r == 0 ? vec2(1, 0) : r == 1 ? vec2(0, 1) : r == 2 ? vec2(-1, 0) : vec2(0, -1);
  vec2 q = c - .5; vQ = vec2(dot(q, D), dot(q, vec2(-D.y, D.x)));
  gl_Position = toClip(aB.xy + c);
}`;
export const beltFS = HEAD + `flat in int vCode; flat in int vFlag; in vec2 vQ; out vec4 o;
uniform float uPx, uDetail; uniform vec3 uPhase; uniform vec3 uTint[3];
void main(){
  vec2 q = vQ; int bend = (vCode >> 2) & 3, tier = (vCode >> 4) & 3; float px = .6 / uPx;
  bool open = (q.y < 0. ? (vCode & 64) : (vCode & 128)) != 0;
  float lat = q.y, al = q.x + .5;
  if (bend == 2) q.y = -q.y;
  if (bend != 0) { vec2 v = q - vec2(.5, -.5); lat = length(v) - .5; al = atan(v.y, -v.x) / 1.5707963; }
  float m = abs(lat), W = .455, cover = 1. - smoothstep(W - px, W + px, m);
  vec3 bed = vec3(.227, .188, .259), col;
  if (tier == 3) { vec2 d = abs(q) - .38; col = bed * .92; cover = 1. - smoothstep(-px, px, length(max(d, 0.)) - .12); }
  else {
    vec3 tint = uTint[tier]; float ph = tier == 0 ? uPhase.x : tier == 1 ? uPhase.y : uPhase.z;
    if (bend == 0 && (((vCode & 256) != 0 && q.x < -.2) || ((vCode & 512) != 0 && q.x > .2))) { // rounded loose ends
      vec2 d = abs(q) - vec2(.47, W) + .17; float s = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .17; cover = 1. - smoothstep(-px, px, s); m = max(m, W + s); }
    float gap = open && bend == 0 ? 1. - smoothstep(.36, .40, abs(q.x)) : 0.;
    cover = max(cover, gap);
    col = bed * (1.06 - .22 * smoothstep(.18, .40, m) * (1. - gap));
    float f = fract((al + m * .62) * 2. - ph), aw = 2.2 / uPx + .03;
    float ch = smoothstep(0., aw, f) * (1. - smoothstep(.30, .30 + aw, f)) * (1. - smoothstep(.25 - px, .25 + px, m));
    col = mix(col, tint, ch * .36 * uDetail);
    col = mix(col, tint * (.80 + .16 * step(lat, 0.)), smoothstep(.375 - px, .375 + px, m) * (1. - gap));
    col = mix(mix(bed, tint, .42), col, uDetail);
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
export const coverFS = HEAD + `in vec2 vW; out vec4 o; uniform sampler2D uTex; uniform vec2 uWorld;
void main(){ vec4 t = texture(uTex, vW / uWorld); float e = max(fwidth(t.a), .001), a = smoothstep(.5 - e, .5 + e, t.a), l = (1. - smoothstep(1.2, 2.2, abs(t.a - .5) / e)) * step(.02, t.a);
  o = vec4(t.rgb / max(t.a, .01), 1.) * (a * .22 + l * .6); }`;
