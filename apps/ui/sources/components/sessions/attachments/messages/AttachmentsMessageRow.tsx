import * as React from 'react';
import { Platform, Pressable, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Text } from '@/components/ui/text/Text';
import * as FlashListCompat from '@/components/ui/lists/flashListCompat/FlashListCompat';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import { ActivitySpinner, iconMatchedSpinnerSize } from '@/components/ui/feedback/ActivitySpinner';
import { useWorkspaceFileTransfers } from '@/hooks/session/files/useWorkspaceFileTransfers';
import { Modal } from '@/modal';
import { t } from '@/text';

export type MessageAttachmentSummary = Readonly<{
    name: string;
    path: string;
    mimeType?: string;
    sizeBytes?: number;
}>;

const stylesheet = StyleSheet.create((theme) => ({
    container: {
        marginTop: 2,
        marginBottom: 7,
        gap: 8,
    },
    row: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    attachmentChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        backgroundColor: theme.colors.surface.elevated,
        maxWidth: 260,
    },
    attachmentText: {
        color: theme.colors.text.primary,
        fontSize: 12,
        fontWeight: '600',
        flexShrink: 1,
    },
    attachmentMeta: {
        color: theme.colors.text.secondary,
        fontSize: 11,
        flexShrink: 0,
    },
}));

const fallbackAttachmentsMappingHelper: FlashListCompat.FlashListMappingHelper = {
    getMappingKey: (itemKey: FlashListCompat.FlashListMappingKey) => itemKey,
};

function useAttachmentsMappingHelper(): FlashListCompat.FlashListMappingHelper {
    return typeof FlashListCompat.useMappingHelper === 'function'
        ? FlashListCompat.useMappingHelper()
        : fallbackAttachmentsMappingHelper;
}

function formatBytes(bytes: number): string {
    const value = Number.isFinite(bytes) ? bytes : 0;
    if (value < 1024) return `${Math.max(0, Math.floor(value))} B`;
    const kb = value / 1024;
    if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
    const mb = kb / 1024;
    if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
    const gb = mb / 1024;
    return `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`;
}

export function isPdfAttachment(attachment: Pick<MessageAttachmentSummary, 'name' | 'mimeType'>): boolean {
    if (attachment.mimeType?.toLowerCase() === 'application/pdf') return true;
    return attachment.name.toLowerCase().endsWith('.pdf');
}

function resolveAttachmentIconName(mimeType?: string): IconName {
    if (!mimeType) return 'file';
    if (mimeType.toLowerCase() === 'application/pdf') return 'file-text';
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('text/')) return 'file-text';
    return 'file';
}

/**
 * A PDF chip on Android. A tap hands the file to the system viewer, as the file screen's
 * "Open with" does, so the user does not pass through the file screen. Only PDF chips mount
 * the transfer hook. The spinner replaces the icon at the same size, so the chip keeps its height.
 */
const PdfAttachmentChip = React.memo(function PdfAttachmentChip(props: Readonly<{
    sessionId: string;
    attachment: MessageAttachmentSummary;
    style: StyleProp<ViewStyle>;
    textStyle: StyleProp<TextStyle>;
    metaStyle: StyleProp<TextStyle>;
}>) {
    const { theme } = useUnistyles();
    const transfers = useWorkspaceFileTransfers({ sessionId: props.sessionId });
    const busy = transfers.downloadState.status === 'downloading';
    const { startDownload } = transfers;
    const path = props.attachment.path;
    const onPress = React.useCallback(async () => {
        const result = await startDownload({ path, asZip: false, action: 'open' });
        if (!result.ok && !result.canceled) Modal.alert(t('common.error'), result.error);
    }, [path, startDownload]);

    return (
        <Pressable
            testID="message-attachment-pdf-chip"
            accessibilityRole="button"
            accessibilityLabel={t('files.repositoryTree.actions.openWith')}
            disabled={busy}
            onPress={() => { void onPress(); }}
            style={props.style}
        >
            {busy ? (
                <ActivitySpinner size={iconMatchedSpinnerSize(14)} color={theme.colors.text.secondary} />
            ) : (
                <Icon name="file-text" size={14} color={theme.colors.text.secondary} />
            )}
            <Text numberOfLines={1} style={props.textStyle}>{props.attachment.name}</Text>
            {props.attachment.sizeBytes === undefined ? null : <Text style={props.metaStyle}>{formatBytes(props.attachment.sizeBytes)}</Text>}
        </Pressable>
    );
});

export const AttachmentsMessageRow = React.memo(function AttachmentsMessageRow(props: Readonly<{
    attachments: readonly MessageAttachmentSummary[];
    onOpenPath?: (path: string) => void;
    /** With a session id, a PDF chip on Android opens the system viewer instead of the file screen. */
    sessionId?: string;
    canOpenPath?: (path: string) => boolean;
}>) {
    const { theme } = useUnistyles();
    const styles = stylesheet;
    const { getMappingKey } = useAttachmentsMappingHelper();

    if (props.attachments.length === 0) return null;

    return (
        <View testID="message-attachments-row" style={styles.container}>
            {/*
              A wrapping row, not a horizontal ScrollView. In a bubble that takes its width from its
              content, the ScrollView's default flexGrow/flexShrink made Yoga give the bubble's
              wrapper a taller height than the bubble on Android, which left a gap under the row.
            */}
            <View style={styles.row}>
                {props.attachments.map((a, index) => {
                    if (Platform.OS === 'android' && props.sessionId && props.onOpenPath && isPdfAttachment(a)) {
                        return (
                            <PdfAttachmentChip
                                key={getMappingKey(`${a.path}:${a.name}`, index)}
                                sessionId={props.sessionId}
                                attachment={a}
                                style={styles.attachmentChip}
                                textStyle={styles.attachmentText}
                                metaStyle={styles.attachmentMeta}
                            />
                        );
                    }
                    const content = (
                        <>
                        <Icon name={resolveAttachmentIconName(a.mimeType)} size={14} color={theme.colors.text.secondary} />
                        <Text numberOfLines={1} style={styles.attachmentText}>{a.name}</Text>
                        {a.sizeBytes === undefined ? null : <Text style={styles.attachmentMeta}>{formatBytes(a.sizeBytes)}</Text>}
                        </>
                    );
                    return props.onOpenPath && (props.canOpenPath?.(a.path) ?? true) ? (
                        <Pressable
                            key={getMappingKey(`${a.path}:${a.name}`, index)}
                            onPress={() => props.onOpenPath?.(a.path)}
                            accessibilityRole="button"
                            style={styles.attachmentChip}
                        >
                            {content}
                        </Pressable>
                    ) : (
                        <View key={getMappingKey(`${a.path}:${a.name}`, index)} style={styles.attachmentChip}>
                            {content}
                        </View>
                    );
                })}
            </View>
        </View>
    );
});
