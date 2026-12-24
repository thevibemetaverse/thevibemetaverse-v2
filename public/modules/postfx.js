// @ts-check
import { state } from './state.js';
export function initPostFx() {}
/** Render the frame. @param {number} _delta */
export function renderFrame(_delta) { state.renderer.render(state.scene, state.camera); }
