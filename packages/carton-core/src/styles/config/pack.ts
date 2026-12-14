/** proportions for the L2 standard style pack. Shop starting values, all overridable. */
export const packConfig = {
  sealEnd: {
    /** side-panel flap depth = W - clearance (folds in first) */
    clearance: 3,
    /** front/back flap = W - clearance - overlap (folds over, glued) */
    overlap: 4,
    chamfer: 6,
  },
  tray: {
    /** corner glue tab depth as a fraction of wall height, capped */
    tabFactor: 0.7,
    tabMax: 45,
    tabTaper: 6,
    /** wall-height fold allowance handled by caliper elsewhere */
  },
  sleeve: {
    /** optional thumb-notch depth on the open rims (0 = none) */
    notchDepth: 0,
  },
  fivePanel: {
    /** display header height as a fraction of D, capped */
    headerFactor: 0.45,
    headerMax: 70,
    headerMin: 30,
    /** euro hang hole */
    holeDia: 12,
    slot: { width: 6, depth: 12 },
    /** bottom close: tuck flap depth = 0.7 * W (reuse tuck feel) */
    tuckFactorW: 0.7,
  },
  gable: {
    /** roof panel height as a fraction of W, capped */
    roofFactor: 0.75,
    roofMin: 20,
    /** seal strip on the overlapping roof panel */
    sealStrip: 12,
    /** bottom seal flap = W - clearance */
    clearance: 3,
    chamfer: 6,
  },
  mailer: {
    /** front tuck flap depth = factor * W, capped */
    tuckFactorW: 0.55,
    tuckMax: 40,
    tuckRelief: 1.5,
    tuckChamfer: 4,
    /** dust-wing depth on the end walls = W - clearance */
    clearance: 3,
    wingChamfer: 6,
    /** thumb-notch on the base front edge (slot the tuck drops into) */
    slotWidthFactorL: 0.3,
    slotDepth: 10,
  },
  rett: {
    /** corner glue tab depth on the tray walls */
    tabFactor: 0.7,
    tabMax: 45,
    tabTaper: 6,
    /** lid tuck flap depth = factor * D, capped */
    tuckFactorD: 0.6,
    tuckMax: 35,
    tuckRelief: 2,
  },
  crashLock: {
    tabFactor: 0.9,
    tabMax: 60,
    tabTaper: 5,
  },
  pillow: {
    /** end-flap bulge depth as a fraction of W */
    bulgeFactor: 0.62,
    /** curved pinch crease radius as a fraction of the panel width */
    pinchFactor: 1.1,
    /** friction-lock slit on one end flap */
    slitWidthFactorL: 0.35,
    slitDepth: 8,
  },
  hingedMailer: {
    /** side-wall column width beyond D (clearance so the wall folds without binding) */
    wallClearance: 5,
    /** rounded-corner radius on the rollover lid, as a fraction of the wall width */
    lidRadiusFactor: 0.75,
  },
} as const;
