/** User-supplied BG_01 recipe. Parameters for other modes are retained verbatim. */
export const BG_01 = {
  mode: "stripes",
  colors: [
    { id: "c997_53717", hex: "#FFFFFF", pos: 18, name: "White" },
    { id: "c998_89478", hex: "#78B8F9", pos: 57, name: "Sky blue" },
    { id: "c999_25239", hex: "#5667FF", pos: 18, name: "Ultramarine" },
    { id: "c1000_61000", hex: "#4D2FF9", pos: 100, name: "Iris" },
  ],
  angle: 32,
  centerX: 50,
  centerY: 50,
  scale: 68,
  softness: 24,
  wave: 14,
  distortion: 28,
  grain: 42,
  vignette: 0,
  count: 6,
  fade: 40,
  envelope: "ramp",
  spread: -20,
  soften: 0,
  pixelCols: 16,
  pixelRows: 10,
  pixelAngle: 45,
  pixelDither: 50,
  pixelGap: 0,
  archBase: 70,
  archHeight: 50,
  archWidth: 100,
  archGlow: 55,
  archEdge: 30,
  animated: true,
  speed: 100,
  motionAmount: 0,
  motionReverse: false,
  seed: 174074637,
  backdrop: "#0B1220",
} as const;

function oklab(hex: string) {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
export function ribbonUniforms() {
  const colors = [...BG_01.colors].sort((a, b) => a.pos - b.pos);
  return {
    colors: colors.flatMap((c) => oklab(c.hex)),
    divisions: colors
      .slice(0, -1)
      .map((c, i) => (c.pos + colors[i + 1].pos) / 200),
    softness: BG_01.softness / 200,
    wave: (BG_01.wave / 100) * 0.35,
    angle: (BG_01.angle * Math.PI) / 180,
  };
}

/** Same Ribbon Field geometry/OKLab interpolation, evaluated by the GPU without per-frame pixel loops. */
export const ribbonFragment = `precision highp float;
uniform vec2 u_resolution;
uniform float u_time, u_angle, u_softness, u_wave;
uniform vec3 u_divisions;
uniform vec3 u_colors[4];
vec3 srgb(vec3 c) { return mix(12.92*c, 1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-.055, step(vec3(.0031308),c)); }
vec3 fromLab(vec3 c) {
  vec3 lms = vec3(c.x+.3963377774*c.y+.2158037573*c.z, c.x-.1055613458*c.y-.0638541728*c.z, c.x-.0894841775*c.y-1.291485548*c.z);
  lms = lms*lms*lms;
  return srgb(vec3(4.0767416621*lms.x-3.3077115913*lms.y+.2309699292*lms.z, -1.2684380046*lms.x+2.6097574011*lms.y-.3413193965*lms.z, -.0041960863*lms.x-.7034186147*lms.y+1.707614701*lms.z));
}
void main() {
  vec2 p = vec2(gl_FragCoord.x/u_resolution.x-.5, .5-gl_FragCoord.y/u_resolution.y);
  // motionAmount = 0: angle is unchanged; only the wave clock advances.
  float s = sin(u_angle), c = cos(u_angle);
  float crossAxis = -p.x*c + p.y*s;
  float along = .5+(p.x*s+p.y*c)/(abs(s)+abs(c)) + u_wave*sin(crossAxis*2.4*6.283185307179586+20.75+u_time*1.2);
  vec3 color = u_colors[0];
  color = mix(color,u_colors[1],smoothstep(u_divisions.x-u_softness,u_divisions.x+u_softness,along));
  color = mix(color,u_colors[2],smoothstep(u_divisions.y-u_softness,u_divisions.y+u_softness,along));
  color = mix(color,u_colors[3],smoothstep(u_divisions.z-u_softness,u_divisions.z+u_softness,along));
  gl_FragColor=vec4(clamp(fromLab(color),0.0,1.0),1.0);
}`;
