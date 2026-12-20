function segmentAssetId(idx) {
  if (!Number.isInteger(idx) || idx < 0) {
    throw new RangeError("Segment index must be a non-negative integer");
  }
  return `S-${String(idx + 1).padStart(4, "0")}`;
}

exports.segmentAssetId = segmentAssetId;
