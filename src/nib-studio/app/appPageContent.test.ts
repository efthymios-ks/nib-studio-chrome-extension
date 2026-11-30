import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textOf } from '../../common/fs/testing/fakeFileSystem.js';
import { SANDBOX_CHANNEL } from '../../common/html/sandboxMessages.js';
import { createAppHarness, openHarnessWorkspaceAsync, tabElement, type AppHarness } from '../testing/appHarness.js';
import { drawSandboxPage } from '../testing/sandboxFrames.js';
import { settleAsync, toastTexts } from '../testing/testHelpers.js';
import { setFilesSurfaceView } from '../views/filesSurface.js';
import { showDialogAsync, type DialogResult } from './dialog.js';
import { isExternalPath, type OpenFile } from './store.js';

vi.mock('./dialog.js', () => ({
    showDialogAsync: vi.fn(),
}));

let harness: AppHarness;

function answerDialogs(...answers: DialogResult[]): void {
    for (const answer of answers) {
        vi.mocked(showDialogAsync).mockResolvedValueOnce(answer);
    }
}

function activeFile(): OpenFile {
    const state = harness.state();
    const file = state.openFiles.find((candidate) => candidate.path === state.activePath);

    if (file == null) {
        throw new Error('No file tab is active');
    }

    return file;
}

// Opens the page in Preview and has its window open content of its own during a click.
async function openFromPageAsync(bytes: Blob): Promise<OpenFile> {
    await harness.callAsync('openFileAsync', 'docs/report.html', { preview: false });
    await settleAsync();
    drawSandboxPage(harness.root).post({
        channel: SANDBOX_CHANNEL,
        type: 'window',
        isActive: true,
        content: { mimeType: bytes.type, size: bytes.size, bytes },
    });
    await settleAsync();

    return activeFile();
}

beforeEach(async () => {
    vi.mocked(showDialogAsync).mockReset();
    vi.mocked(showDialogAsync).mockResolvedValue({ outcome: 'cancel' });
    setFilesSurfaceView('preview');
    harness = createAppHarness({
        'docs/report.html': '<p>Hi</p>',
        'docs/report 1.csv': 'id\n1\n',
    });
    await openHarnessWorkspaceAsync(harness);
});

afterEach(() => {
    harness.app.dispose();
    document.body.replaceChildren(...document.querySelectorAll('.context-menu'));
});

describe('Content a previewed page opens in a window', () => {
    it('opens in an unsaved tab of its own, named after the page, in the view its type opens in', async () => {
        const file = await openFromPageAsync(new Blob(['<h1>Report</h1>'], { type: 'text/html' }));

        expect(isExternalPath(file.path)).toBe(true);
        expect(file).toMatchObject({ text: '<h1>Report</h1>', dirty: true, external: { handle: null, pasted: true, openedBy: 'report.html' } });
        expect(tabElement(file.path)?.querySelector('.tab-name')?.textContent).toBe('report 1.html');
        expect(document.querySelector<HTMLElement>('[data-view][data-active="true"]')?.dataset['view']).toBe('preview');
        expect(toastTexts()).toContain('Opened report 1.html from the page.');
    });

    it('saves into the folder selected in the Explorer, as a paste does, under a name no entry takes', async () => {
        const file = await openFromPageAsync(new Blob(['name,total\nAna,10\n'], { type: 'text/csv' }));
        await harness.callAsync('selectInTree', 'docs');
        answerDialogs({ outcome: 'input', value: 'report 2.csv' });

        expect(await harness.callAsync('saveAsync', file.path)).toBe(true);

        expect(vi.mocked(showDialogAsync).mock.calls[0]?.[0].kind).toMatchObject({ kind: 'input', initialValue: 'report 2.csv' });
        expect(textOf(harness.folder, 'docs/report 2.csv')).toBe('name,total\nAna,10\n');
        expect(activeFile()).toMatchObject({ path: 'docs/report 2.csv', dirty: false });
    });
});
