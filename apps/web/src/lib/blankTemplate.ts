import type { FlapKind, TemplateSpec } from 'carton-core';

export const FLAP_KINDS: FlapKind[] = ['none', 'tuck', 'dust', 'glue', 'lock'];

export function blankTemplate(): TemplateSpec {
  return {
    name: 'Untitled layout',
    version: 1,
    units: 'mm',
    vars: ['L', 'W', 'D'],
    glueFlap: { on: 'left', width: 'clamp(0.5*W, 10, 18)' },
    panels: [
      { name: 'back', width: 'L', top: { kind: 'tuck', depth: 'W', tongue: 'min(0.7*W, W-3)' }, bottom: { kind: 'none' } },
      { name: 'side-r', width: 'W', top: { kind: 'dust', depth: 'W-3' }, bottom: { kind: 'dust', depth: 'W-3' } },
      { name: 'front', width: 'L', top: { kind: 'none' }, bottom: { kind: 'tuck', depth: 'W', tongue: 'min(0.7*W, W-3)' } },
      { name: 'side-l', width: 'W', top: { kind: 'dust', depth: 'W-3' }, bottom: { kind: 'dust', depth: 'W-3' } },
    ],
  };
}

export const emptyPanel = () => ({
  name: 'panel',
  width: 'W' as const,
  top: { kind: 'none' as FlapKind },
  bottom: { kind: 'none' as FlapKind },
});
