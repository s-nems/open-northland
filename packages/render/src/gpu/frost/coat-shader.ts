/**
 * Rime over a body by its packed frost (`packedFrost`): a cold cast that deepens with the amount, and
 * pale patches that spread from the body's lit parts until they close over it. Patches sit in
 * layer-local UVs, as the blood coat's do, and share its noise. An authored look, with no texture taps.
 */
export const FROST_COAT_GLSL = /* glsl */ `
vec3 coatFrost(vec3 colour, vec2 uv, float frostData) {
  float amount = mod(frostData, 256.0) / 255.0;
  float seed = floor(frostData / 256.0);
  vec2 p = uv * vec2(3.2, 4.4) + vec2(seed * 1.7, seed * 0.37);
  float field = bloodNoise(p) * 0.65 + bloodNoise(p * 2.3 + 11.0) * 0.35;
  float light = dot(colour, vec3(0.25, 0.6, 0.15));
  // The cold drains the body's own colour towards a blue grey before any rime shows.
  vec3 chilled = mix(colour, vec3(light) * vec3(0.72, 0.88, 1.08) + vec3(0.0, 0.02, 0.06), amount * 0.6);
  // Rime takes the lit parts first. Its threshold falls evenly with the amount, so a quarter of a frost
  // dusts the body, half covers about half of it and a full one lies under every fragment.
  float reach = field - (0.97 - 1.1 * amount) + light * 0.15;
  float rime = smoothstep(0.0, 0.12, reach);
  // Ice keeps the body's shading, so a frozen figure still reads as one.
  vec3 ice = mix(vec3(0.4, 0.6, 0.85), vec3(0.93, 0.97, 1.0), smoothstep(0.05, 0.7, light));
  float edge = rime * (1.0 - smoothstep(0.12, 0.3, reach));
  float glint = step(0.975, bloodHash(floor(uv * vec2(46.0, 62.0) + seed))) * rime;
  return mix(chilled, ice, rime * 0.78) + vec3(0.07, 0.09, 0.1) * edge + vec3(0.22) * glint;
}
`;
