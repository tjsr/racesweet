import {
  getRfidPollingCutoff,
  getRfidSequenceRange,
  getRfidTimeRange,
  isCompleteRfidSequenceRange,
} from "./rfidPollingRange.js";

describe("RFID polling ranges", (): void => {
  it("uses the beginning of the previous second and keeps the boundary", (): void => {
    expect(getRfidPollingCutoff(10875)).toBe(9000);
    expect(getRfidTimeRange(0, 10875)).toEqual({ fromMs: 0, untilMs: 9000 });
    expect(getRfidTimeRange(9000, 15200)).toEqual({
      fromMs: 9000,
      untilMs: 14000,
    });
    expect(getRfidTimeRange(9000, 10875)).toBeUndefined();
    expect(getRfidTimeRange(10000, 10875)).toBeUndefined();
  });

  it("rejects malformed or overflowing times", (): void => {
    expect((): number => getRfidPollingCutoff(Number.NaN)).toThrow(RangeError);
    expect((): number => getRfidPollingCutoff(Number.MIN_SAFE_INTEGER)).toThrow(
      RangeError,
    );
    expect((): ReturnType<typeof getRfidTimeRange> =>
      getRfidTimeRange(0.5, 10000),
    ).toThrow(RangeError);
  });

  it("calculates an inclusive sequence range", (): void => {
    expect(getRfidSequenceRange(1, 3)).toEqual({ first: 1, last: 3 });
    expect(getRfidSequenceRange(1, 0)).toBeUndefined();
    expect((): ReturnType<typeof getRfidSequenceRange> =>
      getRfidSequenceRange(0, 1),
    ).toThrow(RangeError);
    expect((): ReturnType<typeof getRfidSequenceRange> =>
      getRfidSequenceRange(1, -1),
    ).toThrow(RangeError);
    expect((): ReturnType<typeof getRfidSequenceRange> =>
      getRfidSequenceRange(1.5, 2),
    ).toThrow(RangeError);
    expect((): ReturnType<typeof getRfidSequenceRange> =>
      getRfidSequenceRange(1, Number.NaN),
    ).toThrow(RangeError);
  });

  it("requires every requested sequence, ignoring duplicate deliveries", (): void => {
    const range: { first: number; last: number } = { first: 41, last: 43 };
    expect(isCompleteRfidSequenceRange(range, [43, 41, 42, 42])).toBe(true);
    expect(isCompleteRfidSequenceRange(range, [41, 43])).toBe(false);
    expect(isCompleteRfidSequenceRange(range, [41, 42, 44])).toBe(false);
    expect(isCompleteRfidSequenceRange(range, [])).toBe(false);
    expect(isCompleteRfidSequenceRange({ first: 1, last: 0 }, [1])).toBe(false);
    expect(isCompleteRfidSequenceRange(range, [41, 42, 42.5])).toBe(false);
  });
});
