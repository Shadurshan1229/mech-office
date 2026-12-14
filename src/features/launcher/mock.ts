import type { RecentFile } from "../../types/settings";

/** Phase 1 placeholder data. Recent files come from the settings store in Phase 2, stats in Phase 4. */
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

export const MOCK_RECENT: RecentFile[] = [
  { path: "D:\\Studio\\Finance\\Q4 invoice pack.pdf", name: "Q4 invoice pack.pdf", sizeBytes: 4_800_000, pageCount: 12, openedAt: ago(2 * HOUR) },
  { path: "D:\\Home\\Lease agreement - signed.pdf", name: "Lease agreement - signed.pdf", sizeBytes: 1_100_000, pageCount: 9, openedAt: ago(26 * HOUR) },
  { path: "D:\\Studio\\Clients\\Kangaroo proposal v3.pdf", name: "Kangaroo proposal v3.pdf", sizeBytes: 2_600_000, pageCount: 14, openedAt: ago(50 * HOUR) },
  { path: "D:\\Home\\Receipts scan.pdf", name: "Receipts scan.pdf", sizeBytes: 18_200_000, pageCount: 4, openedAt: ago(74 * HOUR) },
  { path: "D:\\Home\\NIC + passport.pdf", name: "NIC + passport.pdf", sizeBytes: 3_400_000, pageCount: 2, openedAt: ago(8 * 24 * HOUR) },
  { path: "D:\\Studio\\Echo\\Echo theme spec.pdf", name: "Echo theme spec.pdf", sizeBytes: 920_000, pageCount: 6, openedAt: ago(9 * 24 * HOUR) },
];

export const MOCK_WEEK = { savedBytes: 61_400_000, filesProcessed: 23, uploaded: 0, barFraction: 0.625 };

export const MOCK_SIGNATURES_SAVED = 2;
