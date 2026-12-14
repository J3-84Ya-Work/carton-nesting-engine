import { buildAutoBottom } from './styles/autobottom.ts';
import { buildFivePanel } from './styles/fivepanel.ts';
import { buildGable } from './styles/gable.ts';
import { buildF0215 } from './styles/fefco/f0215.ts';
import { buildF0300 } from './styles/fefco/f0300.ts';
import { buildF0409 } from './styles/fefco/f0409.ts';
import { buildF0427 } from './styles/fefco/f0427.ts';
import { buildF0439 } from './styles/fefco/f0439.ts';
import { buildF0840 } from './styles/fefco/f0840.ts';
import { buildF0422 } from './styles/fefco/f0422.ts';
import { buildHingedMailer } from './styles/hingedmailer.ts';
import { buildMailer } from './styles/mailer.ts';
import { buildPillow } from './styles/pillow.ts';
import { buildRett } from './styles/rett.ts';
import { buildSealEnd } from './styles/sealend.ts';
import { buildSlotted } from './styles/slotted.ts';
import { buildSleeve } from './styles/sleeve.ts';
import { buildTray } from './styles/tray.ts';
import { buildTuck } from './styles/tuck.ts';
import { compensate, stampThickness } from './compensate.ts';
import type { BuildInput, Dieline } from './types.ts';

export * from './types.ts';
export { renderSvg, renderSegments, segmentPaths, SEG_COLOR } from './svg.ts';
export type { SvgOpts } from './svg.ts';
export { caliperFromGsm, gsmFromCaliper, FLUTE_CALIPER, FLUTE_PITCH } from './units.ts';
export { compensate, boxDims, outsideDims, isManufacture, REFERENCE_ONLY } from './compensate.ts';
export { boxDimsOverlay, DIM_COLOR } from './dims-overlay.ts';
export { evalFormula, formulaVars } from './template/formula.ts';
export { buildFromTemplate } from './template/build.ts';
export type {
  Formula,
  FlapKind,
  FlapSpec,
  PanelSpec,
  TemplateSpec,
  TemplateBuildInput,
} from './template/types.ts';
export { presetTemplates, rteTemplate } from './template/presets.ts';
export { BUILTIN_CATALOG, CATALOG_CATEGORIES, builtinBuildInput } from './catalog.ts';
export type { BuiltinEntry } from './catalog.ts';
export { pointInDieline, trueAreaMm2 } from './hit-test.ts';
export { bboxOf, scaleDieline } from './geometry.ts';
export { detectFlapDepths, setFlapDepth } from './flap.ts';
export { fitTemplate, segmentsFromDieline } from './import/fit.ts';
export { cluster1d, ratioFormula } from './import/cluster.ts';
export type { ImportSeg, FitOptions, FitResult } from './import/types.ts';
export { autoFoldModel } from './import/autofold.ts';
export { isApproximate } from './approximate.ts';
export { REFERENCE_TUCK } from './styles/config/tuck.ts';
export { REFERENCE_SLOTTED } from './styles/config/slotted.ts';
export type { AutoFoldResult } from './import/autofold.ts';

/**
 * Build a carton dieline from product dimensions + board + options.
 * Board thickness (corrugated, or any board with an explicit allowance) and outside-dim input
 * are resolved here once, so every style below draws from compensated panel dims.
 */
export function buildDieline(input: BuildInput): Dieline {
  const c = compensate(input);
  return stampThickness(buildStyle(c.input), c, input.board);
}

function buildStyle(input: BuildInput): Dieline {
  switch (input.style) {
    case 'RTE':
      return buildTuck(input, true);
    case 'STE':
      return buildTuck(input, false);
    case 'AUTOBOTTOM':
      return buildAutoBottom(input);
    case 'SEALEND':
      return buildSealEnd(input);
    case 'SLEEVE':
      return buildSleeve(input);
    case 'TRAY':
      return buildTray(input);
    case 'FIVEPANEL':
      return buildFivePanel(input);
    case 'GABLE':
      return buildGable(input);
    case 'MAILER':
      return buildMailer(input);
    case 'RETT':
      return buildRett(input);
    case 'CRASHLOCK':
      return buildTray(input, true);
    case 'PILLOW':
      return buildPillow(input);
    case 'HINGEDMAILER':
      return buildHingedMailer(input);
    case 'RSC':
    case 'HSC':
    case 'FOL':
    case 'OSC':
    case 'CSSC':
      return buildSlotted(input, input.style);
    case 'F0422':
      return buildF0422(input);
    case 'F0300':
      return buildF0300(input);
    case 'F0409':
      return buildF0409(input);
    case 'F0215':
      return buildF0215(input);
    case 'F0439':
      return buildF0439(input);
    case 'F0840':
      return buildF0840(input);
    case 'F0427':
      return buildF0427(input);
    case 'CUSTOM':
      throw new Error('CUSTOM style: call buildFromTemplate(spec, input) instead');
    default: {
      const never: never = input.style;
      throw new Error(`unknown style ${String(never)}`);
    }
  }
}
