/**
 * After the last content growth the live tail may still sit above the real bottom, because the
 * growth write can land before the list has measured the new rows. One deferred re-confirm closes
 * that gap — but only while the reader still wants the live tail, so a manual scroll away is never
 * overridden.
 */
export const CONTENT_GROWTH_SETTLE_RECONFIRM_MS = 200;

export type ContentGrowthSettleReconfirmArm = Readonly<{
    delayMs: number;
}>;

export function planContentGrowthSettleReconfirmArm(params: Readonly<{
    wantsLiveTail: boolean;
}>): ContentGrowthSettleReconfirmArm | null {
    if (params.wantsLiveTail !== true) return null;
    return { delayMs: CONTENT_GROWTH_SETTLE_RECONFIRM_MS };
}
