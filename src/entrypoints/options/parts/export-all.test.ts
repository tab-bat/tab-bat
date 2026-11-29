import { beforeEach, describe, expect, it, vi } from 'vitest';

const exportFromBackground = vi.fn();
const downloadJson = vi.fn();
vi.mock('@/lib/export', () => ({
  exportFromBackground: () => exportFromBackground(),
  leftOutOfExport: (backup: { leftOut?: number }) => backup.leftOut ?? 0,
}));
vi.mock('@/lib/download', () => ({
  downloadJson: (...args: unknown[]) => downloadJson(...args),
  fileTimestamp: () => 'stamp',
}));

const { exportAll, exportState } = await import('./export-all.svelte');

describe('export of all lists from the settings', () => {
  beforeEach(() => {
    downloadJson.mockClear();
    exportState.failed = false;
    exportState.leftOut = 0;
  });

  it('saves the file and notes the private lists it left out', async () => {
    exportFromBackground.mockResolvedValue({ createdAt: 1, leftOut: 2 });
    await exportAll();
    expect(downloadJson).toHaveBeenCalledWith({ createdAt: 1, leftOut: 2 }, 'tab-bat-stamp.json');
    expect(exportState).toEqual({ failed: false, leftOut: 2 });
  });

  it('saves no file without an answer from the background, and says so', async () => {
    exportFromBackground.mockResolvedValue(undefined);
    await exportAll();
    expect(downloadJson).not.toHaveBeenCalled();
    expect(exportState.failed).toBe(true);
  });
});
