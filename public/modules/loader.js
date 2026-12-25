// @ts-check
import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Shared GLTFLoader with meshopt + Draco decoders for compressed GLB support.
 * Draco decoder files are vendored under public/vendor/draco/ to avoid
 * third-party CDN round-trips (see CLAUDE.md instant-load rules).
 */
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/vendor/draco/');
// Kick off the WASM fetch at module-load time so it overlaps with other
// startup work (registry fetch, scene setup) instead of blocking the first
// GLB decode. Cheap if no draco-compressed asset is ever loaded.
dracoLoader.preload();

/**
 * Models with a `.light.glb` twin: same meshes, rig and texture sizes, packed 3–8× smaller with meshopt
 * and WebP. The originals stay for other sites that link to them and can't decode those. To rebuild one:
 * `npx @gltf-transform/cli optimize x.glb x.light.glb --compress meshopt --texture-compress webp
 *  --simplify false --join false --flatten false --palette false --instance false --resample false`
 * Then compare it with the original by eye. A source that is already quantized (all but the Explorer) must go
 * through `dequantize --pattern "*"` first, or its geometry collapses.
 */
const HAS_LIGHT_TWIN = /(assets\/models\/(?:metaverse-explorer|animated_humanoid_robot|hare_animated|eiffel_tower|sol-head))\.glb$/;
const manager = new LoadingManager();
manager.setURLModifier((url) => url.replace(HAS_LIGHT_TWIN, '$1.light.glb'));

export const gltfLoader = new GLTFLoader(manager);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
gltfLoader.setDRACOLoader(dracoLoader);
