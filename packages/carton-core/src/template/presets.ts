import type { TemplateSpec } from './types.ts';

/**
 * RTE expressed as a TemplateSpec — proves the template engine reproduces a
 * built-in style, and gives users a real starting point to clone and edit.
 */
export const rteTemplate: TemplateSpec = {
  name: 'Reverse tuck end (template)',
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
  notes: 'Clone this and edit panels / flaps to build your own layout.',
};

/** A simple open tray, to show a non-tuck shape. */
export const sleeveTemplate: TemplateSpec = {
  name: 'Sleeve (open both ends)',
  version: 1,
  units: 'mm',
  vars: ['L', 'W', 'D'],
  glueFlap: { on: 'left', width: 'clamp(0.5*W, 10, 18)' },
  panels: [
    { name: 'top', width: 'L', top: { kind: 'none' }, bottom: { kind: 'none' } },
    { name: 'side-r', width: 'W', top: { kind: 'none' }, bottom: { kind: 'none' } },
    { name: 'bottom', width: 'L', top: { kind: 'none' }, bottom: { kind: 'none' } },
    { name: 'side-l', width: 'W', top: { kind: 'none' }, bottom: { kind: 'none' } },
  ],
};

export const presetTemplates: TemplateSpec[] = [rteTemplate, sleeveTemplate];
