import {
  batchPaymentStaysHeldUntilUpload,
  liveTimeoutApplies,
  requeryApplies,
} from './biller-execution.policy';

const liveBillers = ['ELECTROCO', 'AQUACO', 'TOPUPNET'];
const unresolvedPhases = ['PENDING', 'INDETERMINATE'] as const;

describe('biller execution policy', () => {
  describe('liveTimeoutApplies', () => {
    it.each(liveBillers)('applies to live biller %s', (billerCode) => {
      expect(liveTimeoutApplies(billerCode)).toBe(true);
    });

    it('does not apply to NetCo', () => {
      expect(liveTimeoutApplies('NETCO')).toBe(false);
      expect(liveTimeoutApplies('netco')).toBe(false);
    });
  });

  describe('requeryApplies', () => {
    it.each(unresolvedPhases)(
      'is true for live adapters on %s',
      (phase) => {
        expect(requeryApplies('ELECTROCO', phase)).toBe(true);
      },
    );

    it.each(unresolvedPhases)('is false for NetCo on %s', (phase) => {
      expect(requeryApplies('NETCO', phase)).toBe(false);
    });

    it('is false for a live adapter once the outcome is terminal', () => {
      expect(requeryApplies('AQUACO', 'COMPLETED')).toBe(false);
    });
  });

  describe('batchPaymentStaysHeldUntilUpload', () => {
    it('is true for NetCo while pending', () => {
      expect(batchPaymentStaysHeldUntilUpload('NETCO', 'PENDING')).toBe(true);
    });

    it.each(liveBillers)('is false for live adapter %s', (billerCode) => {
      expect(batchPaymentStaysHeldUntilUpload(billerCode, 'PENDING')).toBe(
        false,
      );
    });

    it('is false for NetCo once the outcome is terminal', () => {
      expect(batchPaymentStaysHeldUntilUpload('NETCO', 'COMPLETED')).toBe(false);
    });
  });
});
