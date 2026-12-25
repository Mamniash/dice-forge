import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { D20Collider } from "./D20Collider";
import type { DiceTransform } from "../types/DiceTransform";

export const ARENA_ZOOM = 1.12;

// Use a very large wall size and thickness to avoid the possibility
// of the dice teleporting through the dice tray
const WALL_THICKNESS = 50;
const WALL_SIZE = 100;
const FLOOR_Y = -WALL_THICKNESS + 0.005; // Push the floor up a little for better contact shadows
const ROOF_Y = WALL_THICKNESS + 1.5;
const WALL_X = WALL_THICKNESS + 0.46; // Move the wall in a bit to account for the wood thickness
const WALL_Z = WALL_THICKNESS + 0.96;

export function TrayColliders({ arena = false, settledChecks, ...props }: JSX.IntrinsicElements["group"] & {
  arena?: boolean;
  settledChecks?: Record<string, DiceTransform>;
}) {
  const wallX = arena ? WALL_THICKNESS + 2.15 / ARENA_ZOOM : WALL_X;
  const wallZ = arena ? WALL_THICKNESS + 1.15 / ARENA_ZOOM : WALL_Z;
  return (
    <group {...props}>
      {settledChecks && Object.entries(settledChecks).map(([id, { position, rotation }]) => (
        <RigidBody key={id} type="fixed" userData={{ material: "DICE" }}
          position={[position.x, position.y, position.z]}
          quaternion={[rotation.x, rotation.y, rotation.z, rotation.w]}>
          <D20Collider />
        </RigidBody>
      ))}
      {/* Floor of the tray */}
      {/* Use a large friction and restitution to simulate a bouncy material */}
      <RigidBody
        type="fixed"
        friction={10}
        restitution={0.5}
        userData={{ material: "LEATHER" }}
      >
        <CuboidCollider
          args={[WALL_SIZE, WALL_THICKNESS, WALL_SIZE]}
          position={[0, FLOOR_Y, 0]}
        />
      </RigidBody>
      {/* Walls of the tray */}
      {/* Use a small friction to simulate a wooden material */}
      {/* Use a high restitution to reduce the change that the dice will rest up against the wall */}
      <RigidBody
        type="fixed"
        friction={1}
        restitution={0.9}
        userData={{ material: "WOOD" }}
      >
        {/* Bottom wall */}
        <CuboidCollider
          args={[WALL_SIZE, WALL_THICKNESS, WALL_SIZE]}
          position={[0, FLOOR_Y, wallZ]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        {/* Top wall */}
        <CuboidCollider
          args={[WALL_SIZE, WALL_THICKNESS, WALL_SIZE]}
          position={[0, FLOOR_Y, -wallZ]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        {/* Right wall */}
        <CuboidCollider
          args={[WALL_SIZE, WALL_THICKNESS, WALL_SIZE]}
          position={[wallX, FLOOR_Y, 0]}
          rotation={[0, 0, Math.PI / 2]}
        />
        {/* Left wall */}
        <CuboidCollider
          args={[WALL_SIZE, WALL_THICKNESS, WALL_SIZE]}
          position={[-wallX, FLOOR_Y, 0]}
          rotation={[0, 0, Math.PI / 2]}
        />
        {/* Roof */}
        <CuboidCollider
          args={[WALL_SIZE, WALL_THICKNESS, WALL_SIZE]}
          position={[0, ROOF_Y, 0]}
        />
      </RigidBody>
    </group>
  );
}
