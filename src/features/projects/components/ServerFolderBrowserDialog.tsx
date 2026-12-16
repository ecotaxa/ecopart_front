import React, { useState, useEffect, useRef } from "react";
import {
    Box, Button, Dialog, DialogTitle, DialogContent, DialogActions, List,
    ListItemButton, ListItemText, CircularProgress, Typography, Alert,
    Collapse, ListItemIcon
} from "@mui/material";

import FolderIcon from "@mui/icons-material/Folder";
import FolderOpenIcon from "@mui/icons-material/FolderOpen";
import ExpandLess from "@mui/icons-material/ExpandLess";
import ExpandMore from "@mui/icons-material/ExpandMore";

import { getImportFolders } from "../api/projects.api";

// The server answers with "/" separators ("\\" is tolerated); a path typed by hand may carry a
// leading or trailing separator, or spaces the API trims anyway.
const normalizePath = (folderPath: string): string =>
    folderPath.trim().split(/[/\\]/).filter(Boolean).join("/");

const isStrictAncestor = (ancestorPath: string, folderPath: string): boolean => {
    const ancestor = normalizePath(ancestorPath);
    return ancestor !== "" && normalizePath(folderPath).startsWith(`${ancestor}/`);
};

// --- RECURSIVE TREE COMPONENT ---
interface FolderTreeItemProps {
    nodePath: string;
    nodeName: string;
    selectedPath: string;
    onSelect: (path: string) => void;
}

const FolderTreeItem: React.FC<FolderTreeItemProps> = ({ nodePath, nodeName, selectedPath, onSelect }) => {
    // A folder above the selected one mounts unfolded: the dialog opens on the path already in the
    // field, one level loaded after the other, instead of at the import root.
    const [open, setOpen] = useState(() => isStrictAncestor(nodePath, selectedPath));
    const [children, setChildren] = useState<string[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [revealedAtMount] = useState(() => normalizePath(nodePath) === normalizePath(selectedPath));
    const rowRef = useRef<HTMLDivElement>(null);

    const isSelected = normalizePath(selectedPath) === normalizePath(nodePath);
    const loadingChildren = open && children === null && error === null;

    useEffect(() => {
        if (!loadingChildren) return;
        // Folded or unmounted before the answer: the answer is dropped and asked again on reopening.
        let cancelled = false;
        getImportFolders(nodePath)
            .then((data) => { if (!cancelled) setChildren(data || []); })
            .catch((err) => {
                if (cancelled) return;
                console.error("Failed to load subfolders for", nodePath, err);
                setError("Failed to load contents");
            });
        return () => { cancelled = true; };
    }, [loadingChildren, nodePath]);

    useEffect(() => {
        if (revealedAtMount) rowRef.current?.scrollIntoView({ block: "center" });
    }, [revealedAtMount]);

    const handleToggleAndSelect = () => {
        onSelect(nodePath);
        // Reopening a folder whose content failed to load asks the server again.
        if (!open) setError(null);
        setOpen(!open);
    };

    return (
        <>
            <ListItemButton
                ref={rowRef}
                onClick={handleToggleAndSelect}
                selected={isSelected}
                sx={{
                    pl: 2, borderRadius: 1, mb: 0.5,
                    '&.Mui-selected': {
                        backgroundColor: 'primary.light',
                        color: 'primary.contrastText',
                        '&:hover': { backgroundColor: 'primary.main' }
                    },
                    '&.Mui-selected .MuiListItemIcon-root': {
                        color: 'primary.contrastText',
                    }
                }}
            >
                <ListItemIcon sx={{ minWidth: 36 }}>
                    {open || isSelected ? <FolderOpenIcon color={isSelected ? "inherit" : "primary"} /> : <FolderIcon color="primary" />}
                </ListItemIcon>
                <ListItemText
                    primary={nodeName}
                    primaryTypographyProps={{ fontWeight: isSelected ? 'bold' : 'normal', noWrap: true }}
                />
                {/* color="inherit": the row is selected (teal, darker on hover) while its children load,
                    so a primary spinner would be invisible; inheriting follows the row text like the chevrons. */}
                {loadingChildren ? <CircularProgress size={16} color="inherit" sx={{ ml: 1 }} /> : open ? <ExpandLess /> : <ExpandMore />}
            </ListItemButton>

            <Collapse in={open} timeout="auto" unmountOnExit>
                <List component="div" disablePadding sx={{ pl: 3, borderLeft: '1px dashed #e0e0e0', ml: 2 }}>
                    {error && <Typography variant="caption" color="error" sx={{ pl: 2 }}>{error}</Typography>}
                    {children !== null && children.length === 0 && !error && (
                        <Typography variant="caption" color="text.secondary" sx={{ pl: 2 }}>(Empty folder)</Typography>
                    )}
                    {(children ?? []).map((childPath) => {
                        const isFullPath = childPath.includes('/') || childPath.includes('\\');
                        const separator = nodePath.includes('\\') ? '\\' : '/';
                        const childFullPath = isFullPath ? childPath : `${nodePath}${separator}${childPath}`;
                        const childDisplayName = childPath.split(/[/\\]/).pop() || childPath;

                        return (
                            <FolderTreeItem
                                key={childFullPath}
                                nodePath={childFullPath}
                                nodeName={childDisplayName}
                                selectedPath={selectedPath}
                                onSelect={onSelect}
                            />
                        );
                    })}
                </List>
            </Collapse>
        </>
    );
};

// --- MAIN DIALOG COMPONENT ---
interface ServerFolderBrowserDialogProps {
    open: boolean;
    initialPath: string;
    onClose: () => void;
    onConfirm: (selectedPath: string) => void;
}

type FolderBrowserContentProps = Omit<ServerFolderBrowserDialogProps, "open">;

// Mounted at each opening (the Dialog unmounts its content once closed), so the selection starts
// from the path in the field and the tree unfolds down to it from a fresh root listing.
const FolderBrowserContent: React.FC<FolderBrowserContentProps> = ({ initialPath, onClose, onConfirm }) => {
    const [rootFolders, setRootFolders] = useState<string[] | null>(null);
    const [apiError, setApiError] = useState<string | null>(null);
    const [selectedPath, setSelectedPath] = useState<string>(initialPath);

    const loadingRoots = rootFolders === null && apiError === null;

    useEffect(() => {
        let cancelled = false;
        getImportFolders()
            .then((data) => { if (!cancelled) setRootFolders(data || []); })
            .catch((err) => {
                if (cancelled) return;
                console.error(err);
                setApiError("Failed to fetch folder list from server.");
            });
        return () => { cancelled = true; };
    }, []);

    const handleConfirm = () => {
        onConfirm(selectedPath);
        onClose();
    };

    return (
        <>
            <DialogTitle id="server-folder-dialog-title">
                Select Server Import Folder
            </DialogTitle>

            <DialogContent sx={{ minWidth: 520, minHeight: 320 }}>
                {apiError && <Alert severity="error" sx={{ mb: 2 }}>{apiError}</Alert>}
                {loadingRoots ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
                        <CircularProgress />
                    </Box>
                ) : rootFolders?.length === 0 ? (
                    <Typography color="text.secondary" sx={{ p: 2, textAlign: 'center' }}>
                        No folders found on the server.
                    </Typography>
                ) : (
                    <List sx={{ pt: 0 }}>
                        {(rootFolders ?? []).map((folderPath) => {
                            const folderName = folderPath.split(/[/\\]/).pop() || folderPath;
                            return (
                                <FolderTreeItem
                                    key={folderPath} nodePath={folderPath} nodeName={folderName}
                                    selectedPath={selectedPath} onSelect={setSelectedPath}
                                />
                            );
                        })}
                    </List>
                )}
            </DialogContent>
            <DialogActions sx={{ p: 2 }}>
                <Button onClick={onClose} color="inherit">CANCEL</Button>
                <Button onClick={handleConfirm} variant="contained" disabled={!selectedPath}>
                    SELECT
                </Button>
            </DialogActions>
        </>
    );
};

export const ServerFolderBrowserDialog: React.FC<ServerFolderBrowserDialogProps> = ({
    open,
    initialPath,
    onClose,
    onConfirm
}) => (
    <Dialog
        open={open}
        onClose={onClose}
        aria-labelledby="server-folder-dialog-title"
        fullWidth
        maxWidth="md"
    >
        <FolderBrowserContent initialPath={initialPath} onClose={onClose} onConfirm={onConfirm} />
    </Dialog>
);
