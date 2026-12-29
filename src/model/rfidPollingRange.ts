/**
 * The committed time cursor is exclusive. A following request starts at that
 * same instant, so records on the boundary are never lost.
 */
export interface RfidTimeRange {
  fromMs: number;
  untilMs: number;
}

export interface RfidSequenceRange {
  first: number;
  last: number;
}

export const getRfidPollingCutoff = (nowMs: number): number => {
  if (!Number.isSafeInteger(nowMs)) {
    throw new RangeError(
      "The current time must be a safe integer in milliseconds.",
    );
  }
  const cutoff: number = Math.floor(nowMs / 1000) * 1000 - 1000;
  if (!Number.isSafeInteger(cutoff)) {
    throw new RangeError("The polling cutoff is outside the supported range.");
  }
  return cutoff;
};

export const getRfidTimeRange = (
  fromMs: number,
  nowMs: number,
): RfidTimeRange | undefined => {
  if (!Number.isSafeInteger(fromMs)) {
    throw new RangeError(
      "The time cursor must be a safe integer in milliseconds.",
    );
  }
  const untilMs: number = getRfidPollingCutoff(nowMs);
  return untilMs > fromMs ? { fromMs, untilMs } : undefined;
};

export const getRfidSequenceRange = (
  first: number,
  last: number,
): RfidSequenceRange | undefined => {
  if (
    !Number.isSafeInteger(first) ||
    first < 1 ||
    !Number.isSafeInteger(last) ||
    last < 0
  ) {
    throw new RangeError(
      "Sequence bounds must be nonnegative safe integers and start at one.",
    );
  }
  return first <= last ? { first, last } : undefined;
};

export const isCompleteRfidSequenceRange = (
  range: RfidSequenceRange,
  sequenceIds: readonly number[],
): boolean => {
  const validated: RfidSequenceRange | undefined = getRfidSequenceRange(
    range.first,
    range.last,
  );
  if (!validated || sequenceIds.length === 0) {
    return false;
  }
  const unique: Set<number> = new Set<number>(sequenceIds);
  if (unique.size !== range.last - range.first + 1) {
    return false;
  }
  return [...unique].every(
    (id: number): boolean =>
      Number.isSafeInteger(id) && id >= range.first && id <= range.last,
  );
};
