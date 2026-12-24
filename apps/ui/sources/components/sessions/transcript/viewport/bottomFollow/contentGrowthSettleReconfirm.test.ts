import { describe, expect, it } from 'vitest';

import {
    CONTENT_GROWTH_SETTLE_RECONFIRM_MS,
    planContentGrowthSettleReconfirmArm,
} from './contentGrowthSettleReconfirm';

describe('planContentGrowthSettleReconfirmArm', () => {
    it('arms one deferred re-confirm while the reader wants the live tail', () => {
        expect(planContentGrowthSettleReconfirmArm({ wantsLiveTail: true })).toEqual({
            delayMs: CONTENT_GROWTH_SETTLE_RECONFIRM_MS,
        });
    });

    it('stays silent once the reader left the live tail', () => {
        expect(planContentGrowthSettleReconfirmArm({ wantsLiveTail: false })).toBeNull();
    });

    it('keeps the delay long enough for the list to measure the new rows', () => {
        expect(CONTENT_GROWTH_SETTLE_RECONFIRM_MS).toBeGreaterThanOrEqual(150);
        expect(CONTENT_GROWTH_SETTLE_RECONFIRM_MS).toBeLessThanOrEqual(400);
    });
});
