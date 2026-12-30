import * as THREE from "three";

/**
 * The sky: a dome round the camera with a gradient that meets the fog at the
 * horizon, a sun (or moon), drifting clouds, a line of far hills and
 * stars at night. It's drawn after everything solid, at the far plane, so it
 * only costs the pixels where you can actually see sky.
 */
export class Sky {
  readonly mesh: THREE.Mesh;
  private u = {
    horizon: { value: new THREE.Color("#bfe3ff") },
    zenith: { value: new THREE.Color("#5aa9e6") },
    cloud: { value: new THREE.Color("#ffffff") },
    hill: { value: new THREE.Color("#7fb58a") },
    glow: { value: new THREE.Color("#fff3c4") },
    sunAt: { value: new THREE.Vector3(-0.4, 0.7, 0.5).normalize() },
    night: { value: 0 },
    time: { value: 0 },
  };

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
          // On the far plane, a hair inside it.
          gl_Position.z = gl_Position.w * 0.99999;
        }`,
      fragmentShader: `
        uniform vec3 horizon, zenith, cloud, hill, glow, sunAt;
        uniform float night, time;
        varying vec3 vDir;
        float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float noise( vec2 p ) {
          vec2 i = floor( p ), f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
        }
        float puffs( vec2 p ) { return noise( p ) * 0.6 + noise( p * 2.3 + 7.0 ) * 0.28 + noise( p * 5.1 + 3.0 ) * 0.12; }
        void main() {
          vec3 d = normalize( vDir );
          float up = max( d.y, 0.0 );
          vec3 c = mix( horizon, zenith, smoothstep( 0.0, 0.65, up ) );
          // Stars, twinkling, where it's dark.
          if ( night > 0.01 && d.y > 0.0 ) {
            vec2 sp = d.xz / ( d.y + 0.35 ) * 46.0;
            vec2 cell = floor( sp );
            float h = hash( cell );
            vec2 off = vec2( hash( cell + 3.1 ), hash( cell + 9.7 ) ) * 0.6 + 0.2;
            float star = step( 0.9, h ) * smoothstep( 0.11, 0.02, length( fract( sp ) - off ) );
            c += star * night * ( 0.65 + 0.35 * sin( time * 1.7 + h * 90.0 ) ) * smoothstep( 0.03, 0.25, up );
          }
          // The sun or the moon: a crisp disc in a soft glow.
          float s = dot( d, sunAt );
          c += glow * ( pow( max( s, 0.0 ), 90.0 ) * 0.35 + pow( max( s, 0.0 ), 8.0 ) * 0.08 );
          c = mix( c, glow, smoothstep( 0.9985, 0.9989, s ) );
          // Clouds: soft-edged, shaded underneath, thinning out toward the horizon.
          if ( d.y > 0.02 ) {
            vec2 cp = d.xz / ( d.y + 0.22 ) * 1.15 + vec2( time * 0.006, time * 0.002 );
            float n = puffs( cp );
            n += ( noise( cp * 11.0 ) - 0.5 ) * 0.05 + ( noise( cp * 23.0 ) - 0.5 ) * 0.025;
            float body = smoothstep( 0.5, 0.74, n );
            float lit = smoothstep( 0.45, 0.75, puffs( cp + sunAt.xz * 0.12 ) );
            vec3 cc = mix( cloud, mix( cloud, zenith, 0.22 ), 1.0 - lit * 0.75 );
            c = mix( c, cc, body * smoothstep( 0.03, 0.2, d.y ) * mix( 0.92, 0.35, night ) );
          }
          // Hills along the horizon, two ranges, hazier further off.
          float a = atan( d.z, d.x );
          float far = 0.05 + 0.022 * sin( a * 5.0 + 1.0 ) + 0.012 * sin( a * 13.0 );
          float close = 0.026 + 0.014 * sin( a * 7.0 + 4.0 ) + 0.007 * sin( a * 19.0 + 2.0 );
          c = mix( c, mix( horizon, hill, 0.3 ), smoothstep( far + 0.0015, far, d.y ) );
          c = mix( c, mix( horizon, hill, 0.5 ), smoothstep( close + 0.0015, close, d.y ) );
          c = mix( horizon, c, smoothstep( -0.005, 0.02, d.y ) );
          gl_FragColor = vec4( c, 1.0 );
          #include <colorspace_fragment>
        }`,
    });
    mat.userData.outlineParameters = { visible: false };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 20), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.userData.dynamic = true;
  }

  /** The hour changed: `horizon` is the fog's color; light 0 night … 1 day, warm at dawn and dusk. */
  setHour(hour: number, horizon: THREE.Color, light: number, warm: number): void {
    const u = this.u;
    u.horizon.value.copy(horizon);
    u.zenith.value.set("#0b1130").lerp(new THREE.Color("#5b93c9"), light).lerp(new THREE.Color("#7a6bb8"), warm * 0.45);
    u.cloud.value.set("#3a4675").lerp(new THREE.Color("#ffffff"), light).lerp(new THREE.Color("#ffd0b0"), warm * 0.5);
    u.hill.value.set("#141d3a").lerp(new THREE.Color("#6d8a72"), light);
    u.night.value = Math.max(0, 1 - light * 1.6);
    u.glow.value.set("#dfe8ff").lerp(new THREE.Color("#fff0b8"), Math.min(1, light * 2));
    // The sun crosses from east to west between 5 and 20; the moon takes the night.
    const day = hour >= 5 && hour < 20;
    const t = day ? (hour - 5) / 15 : ((hour + 24 - 20) % 24) / 9;
    const a = Math.PI * (0.06 + 0.88 * t);
    u.sunAt.value.set(Math.cos(a), Math.sin(a) * 0.8, 0.55).normalize();
  }

  update(now: number, eye: THREE.Vector3): void {
    this.u.time.value = (now / 1000) % 36000;
    this.mesh.position.copy(eye);
  }
}
