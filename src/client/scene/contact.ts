import * as THREE from "three";
import type { Collider } from "./office.js";

/**
 * Contact shadows: a soft dark patch on the floor round everything that
 * stands on it, so furniture sits on the ground instead of hovering over it.
 * They're drawn from the same boxes you bump into — one instanced quad each,
 * all of a floor in a single draw call — so they cost next to nothing and
 * still work at the Fast quality, which has no real shadows.
 */
let material: THREE.ShaderMaterial | null = null;
/** How far a patch reaches past the thing it's under. */
const SOFT = 0.42;

function contactMaterial(): THREE.ShaderMaterial {
  if (material) return material;
  material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec2 halfSize;
      varying vec2 vAt;
      varying vec2 vHalf;
      void main() {
        vHalf = halfSize;
        vAt = position.xz * ( halfSize + ${SOFT.toFixed(2)} );
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( vAt.x, 0.0, vAt.y, 1.0 );
      }`,
    fragmentShader: `
      varying vec2 vAt;
      varying vec2 vHalf;
      void main() {
        // The distance to a box a little inside the footprint, with round corners.
        vec2 q = abs( vAt ) - max( vHalf - 0.16, vec2( 0.0 ) );
        float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 );
        float a = 1.0 - smoothstep( 0.0, ${(SOFT + 0.16).toFixed(2)}, d );
        gl_FragColor = vec4( 0.13, 0.09, 0.16, a * a * 0.42 );
      }`,
  });
  material.userData.outlineParameters = { visible: false };
  return material;
}

/** The patches under these boxes (walls left out), as one mesh. */
export function contactShadows(boxes: readonly Collider[], y = 0.03): THREE.InstancedMesh {
  const list = boxes.filter((b) => !b.tall);
  const quad = new THREE.BufferGeometry();
  quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
  quad.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const half = new Float32Array(list.length * 2);
  const im = new THREE.InstancedMesh(quad, contactMaterial(), list.length);
  const m = new THREE.Matrix4();
  list.forEach((b, i) => {
    half.set([(b.maxX - b.minX) / 2, (b.maxZ - b.minZ) / 2], i * 2);
    im.setMatrixAt(i, m.makeTranslation((b.minX + b.maxX) / 2, y, (b.minZ + b.maxZ) / 2));
  });
  quad.setAttribute("halfSize", new THREE.InstancedBufferAttribute(half, 2));
  // Its patches are spread over a whole floor: never cull it by one of them.
  im.frustumCulled = false;
  return im;
}
