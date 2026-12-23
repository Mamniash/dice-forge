import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CustomBlending, DataTexture, LinearFilter, Mesh, MeshBasicMaterial, Object3D, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat, SrcAlphaFactor, Vector3 } from "three";
import type { PhysicalDie } from "./notation";

function shadowTexture() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
    const falloff = Math.max(0, 1 - radius * radius);
    pixels[(y * size + x) * 4 + 3] = Math.round(255 * falloff * falloff);
  }
  const texture = new DataTexture(pixels, size, size, RGBAFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Soft floor shadows follow each die continuously, including after physics settles. */
export function ArenaShadows({ dice, settled }: { dice: PhysicalDie[]; settled: boolean }) {
  const { scene } = useThree();
  const texture = useMemo(shadowTexture, []);
  const meshes = useRef(new Map<string, Mesh>());
  const objects = useRef(new Map<string, Object3D>());
  const position = useMemo(() => new Vector3(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => { objects.current.clear(); }, [settled]);

  useFrame(() => {
    const tracked = objects.current;
    if (tracked.size !== dice.length || [...tracked.values()].some(object => !object.parent)) {
      tracked.clear();
      scene.traverse(object => {
        const id = object.userData.dieId;
        if (typeof id === "string" && meshes.current.has(id)) tracked.set(id, object);
      });
    }
    for (const die of dice) {
      const shadow = meshes.current.get(die.id);
      if (!shadow) continue;
      const object = tracked.get(die.id);
      shadow.visible = Boolean(object);
      if (!object) continue;
      object.getWorldPosition(position);
      const height = Math.max(0, position.y - 0.10);
      const size = 0.36 + height * 0.30;
      shadow.position.set(position.x + 0.025 + height * 0.14, -0.015, position.z + 0.025 - height * 0.09);
      shadow.scale.set(size, size * 0.83, 1);
      (shadow.material as MeshBasicMaterial).opacity = 0.46 / (1 + height * 1.7);
    }
  });

  return <group>
    {dice.map(die => <mesh key={die.id} ref={mesh => { if (mesh) meshes.current.set(die.id, mesh); else meshes.current.delete(die.id); }}
      rotation={[-Math.PI / 2, 0, 0]} renderOrder={-100} visible={false}>
      <planeGeometry args={[1, 1]} />
      {/* Blend the shadow before drawing opaque and transmissive dice. */}
      <meshBasicMaterial map={texture} color="#000000" depthTest={false} depthWrite={false}
        blending={CustomBlending} blendSrc={SrcAlphaFactor} blendDst={OneMinusSrcAlphaFactor}
        blendSrcAlpha={OneFactor} blendDstAlpha={OneMinusSrcAlphaFactor} />
    </mesh>)}
  </group>;
}
