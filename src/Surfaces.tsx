import { TextureLoader, RepeatWrapping, SRGBColorSpace, Vector2 } from "three";
const loader = new TextureLoader();
function maps(name: string, s: number, strength: number) {
  const load = (suffix: string) => {
    const t = loader.load("/pbr/" + name + "_" + suffix + ".webp");
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.setScalar(s);
    t.anisotropy = 4;
    return t;
  };
  const map = load("Diffuse");
  map.colorSpace = SRGBColorSpace;
  return {
    map,
    normalMap: load("nor_gl"),
    roughnessMap: load("Rough"),
    normalScale: new Vector2(strength, strength),
  };
}
const finish = {
  oak: maps("laminate_floor_02", 0.49, 0.69),
  stone: maps("marble_01", 0.56, 0.68),
  plaster: maps("white_plaster_02", 1, 0.24),
  veneer: maps("oak_veneer_01", 1, 0.38),
};
function unpainted() {
  /* preserve the original texture */
}
function paintPlaster(shader: {
  fragmentShader: string;
  vertexShader: string;
}) {
  shader.vertexShader =
    "varying float elevation;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n elevation=(modelMatrix*vec4(position,1.)).y;",
    );
  shader.fragmentShader = "varying float elevation;\n" + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <map_fragment>",
    "#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb,vec3(0.88,0.81,0.76),0.84); diffuseColor.rgb *= 1.0 - .38*exp(-3.2*max(elevation,0.0));",
  );
}
export function Surface({
  type,
  tint,
}: {
  type: keyof typeof finish;
  tint?: string;
}) {
  return (
    <meshStandardMaterial
      {...finish[type]}
      polygonOffset={type === "plaster"}
      polygonOffsetFactor={1}
      polygonOffsetUnits={2}
      color={
        tint ??
        {
          oak: "#fff1df",
          stone: "#ebedff",
          plaster: "#fffaf1",
          veneer: "#fae7d0",
        }[type]
      }
      onBeforeCompile={type === "plaster" ? paintPlaster : unpainted}
      roughness={type === "plaster" ? 1 : 0.83}
      envMapIntensity={0.4}
    />
  );
}
