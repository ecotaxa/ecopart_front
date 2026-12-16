import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { ServerFolderBrowserDialog } from './ServerFolderBrowserDialog';
import { server } from '@/test/msw/server';

// The import tree as the server lists it: every entry is the full path relative to the import root.
const TREE: Record<string, string[]> = {
    '': ['other', 'remote'],
    other: ['other/archive'],
    remote: ['remote/ftp_plankton', 'remote/zzz'],
    'remote/ftp_plankton': ['remote/ftp_plankton/uvp5_a', 'remote/ftp_plankton/uvp5_b'],
    'remote/ftp_plankton/uvp5_b': ['remote/ftp_plankton/uvp5_b/raw'],
};

let askedFolders: string[] = [];

const folderRow = (name: string) => screen.getByRole('button', { name });

function renderDialog(initialPath: string) {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ServerFolderBrowserDialog open initialPath={initialPath} onClose={onClose} onConfirm={onConfirm} />);
    return { onConfirm, onClose };
}

describe('ServerFolderBrowserDialog', () => {
    beforeEach(() => {
        askedFolders = [];
        server.use(
            http.get('*/file_system/import_folders', ({ request }) => {
                const folder = new URL(request.url).searchParams.get('folder_path') ?? '';
                askedFolders.push(folder);
                return HttpResponse.json(TREE[folder] ?? []);
            }),
        );
    });

    it('opens on the path already in the field, selected, with its parent folders unfolded', async () => {
        const user = userEvent.setup({ delay: null });
        const { onConfirm } = renderDialog('remote/ftp_plankton/uvp5_b');

        expect(await screen.findByRole('button', { name: 'uvp5_b' })).toHaveClass('Mui-selected');
        // Its siblings and the siblings of its parents stay reachable.
        expect(folderRow('uvp5_a')).not.toHaveClass('Mui-selected');
        expect(folderRow('zzz')).toBeInTheDocument();
        expect(folderRow('other')).toBeInTheDocument();
        // Only the folders above it are unfolded: neither the selected folder nor the other branches.
        expect(screen.queryByRole('button', { name: 'raw' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'archive' })).not.toBeInTheDocument();
        expect(askedFolders).toEqual(['', 'remote', 'remote/ftp_plankton']);

        await user.click(screen.getByRole('button', { name: 'SELECT' }));
        expect(onConfirm).toHaveBeenCalledWith('remote/ftp_plankton/uvp5_b');
    });

    it('finds the folder of a path typed with leading and trailing separators', async () => {
        renderDialog(' /remote/ftp_plankton/uvp5_b/ ');

        expect(await screen.findByRole('button', { name: 'uvp5_b' })).toHaveClass('Mui-selected');
    });

    it('stays at the import root when the field is empty', async () => {
        renderDialog('');

        expect(await screen.findByRole('button', { name: 'remote' })).not.toHaveClass('Mui-selected');
        expect(screen.queryByRole('button', { name: 'ftp_plankton' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'SELECT' })).toBeDisabled();
        expect(askedFolders).toEqual(['']);
    });

    it('unfolds as far as the folders still exist when the path is gone from the server', async () => {
        renderDialog('remote/ftp_plankton/deleted_cruise');

        expect(await screen.findByRole('button', { name: 'uvp5_b' })).not.toHaveClass('Mui-selected');
        expect(folderRow('uvp5_a')).not.toHaveClass('Mui-selected');
        // SELECT keeps the path of the field until another folder is picked.
        expect(screen.getByRole('button', { name: 'SELECT' })).toBeEnabled();
    });

    it('folds and unfolds a parent folder of the path on click, selecting it', async () => {
        const user = userEvent.setup({ delay: null });
        renderDialog('remote/ftp_plankton/uvp5_b');
        await screen.findByRole('button', { name: 'uvp5_b' });

        await user.click(folderRow('remote'));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'ftp_plankton' })).not.toBeInTheDocument());
        expect(folderRow('remote')).toHaveClass('Mui-selected');

        await user.click(folderRow('remote'));
        expect(await screen.findByRole('button', { name: 'ftp_plankton' })).toBeInTheDocument();
    });
});
