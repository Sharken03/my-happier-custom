import * as React from 'react';
import { View } from 'react-native';
import { usePathname } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { SessionGettingStartedGuidance } from '@/components/sessions/guidance/SessionGettingStartedGuidance';
import { useSessionListStorageKind } from '@/components/sessions/model/useSessionListStorageKind';
import { MAX_START_DATA_PREWARMS, useSessionRoutePreloadAtStart, readLastOpenedSessionRoute } from '@/hooks/session/sessionRoutePreload';
import { resolveSessionPreloadTargets } from '@/hooks/session/resolveTopSessionPreloadTarget';
import { useIsDataReady, useSetting } from '@/sync/domains/state/storage';
import { SessionsListStorageChrome } from '@/components/sessions/shell/SessionsListStorageChrome';
import {
    useVisibleSessionListPaneState,
    type VisibleSessionListViewDataOptions,
} from '@/hooks/session/useVisibleSessionListViewData';
import { HiddenInactiveSessionsEmptyState } from '@/components/sessions/guidance/HiddenInactiveSessionsEmptyState';
import { SessionsListContent } from '@/components/sessions/shell/SessionsList';
import { ActivitySpinner, HERO_SPINNER_SIZE } from '@/components/ui/feedback/ActivitySpinner';
import { readSessionIdFromPathname } from '@/components/sessions/shell/readSessionIdFromPathname';
import {
    resolvePhoneRootSessionListSurfaceDataActive,
    resolveSessionListSurfaceOwnership,
    SESSION_LIST_SURFACE_OWNER_PHONE_ROOT,
} from '@/components/sessions/shell/surface/sessionListSurfaceOwnership';
import { useSurfaceAnchorPathname } from '@/components/sessions/shell/surface/sessionSurfaceAnchorPathname';
import {
    areRetainedSessionListPaneStatesEqual,
    readRetainedSessionListPaneSnapshot,
    retainSessionListPaneSnapshot,
    updateRetainedSessionListPaneActiveSessionId,
    useSessionListPaneSourceScopeKey,
} from '@/components/sessions/shell/surface/sessionListPaneRetention';
import { useNewSessionDraftProjections } from '@/components/sessions/shell/NewSessionDraftsSection';
import { normalizeSessionListVisibilityScope } from '@/sync/domains/session/listing/sessionListOrderingRules';
import { LeavingFoot } from '@/components/sessions/keepOrLetGo/LeavingFoot';
import { LeavingSessionsProvider } from '@/components/sessions/keepOrLetGo/leavingSessionsView';

const stylesheet = StyleSheet.create((theme) => ({
    container: {
        flex: 1,
    },
    loadingContainerWrapper: {
        flex: 1,
        flexBasis: 0,
        flexGrow: 1,
        backgroundColor: theme.colors.background.canvas,
    },
    loadingContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingBottom: 32,
    },
    emptyStateContainer: {
        flex: 1,
        flexBasis: 0,
        flexGrow: 1,
        flexDirection: 'column',
        backgroundColor: theme.colors.background.canvas,
    },
    emptyStateContentContainer: {
        flex: 1,
        flexBasis: 0,
        flexGrow: 1,
    },
}));

type SessionsListWrapperProps = Readonly<{
    pathname?: string;
    surfaceRoutePathname?: string;
}>;

type SessionsListPaneState = ReturnType<typeof useVisibleSessionListPaneState>;

const EMPTY_SESSIONS_LIST_PANE_STATE: SessionsListPaneState = Object.freeze({
    sessionListViewData: null,
    visibleSessionCount: 0,
    hasHiddenInactiveSessions: false,
});

export const SessionsListWrapper = React.memo((props: SessionsListWrapperProps) => {
    if (props.pathname !== undefined) {
        return (
            <RouteBoundSessionsListWrapperContent
                pathname={props.pathname}
                surfaceRoutePathname={props.surfaceRoutePathname}
            />
        );
    }
    return <RouteBoundSessionsListWrapperContent />;
});

const RouteBoundSessionsListWrapperContent = React.memo((props: SessionsListWrapperProps) => {
    const routePathname = usePathname();
    // The foreground surface route is the anchor, not the raw pathname: an overlay route such as
    // /new is shown *over* the current screen, so the list must keep the route it was showing.
    const anchorPathname = useSurfaceAnchorPathname(routePathname);
    return (
        <SessionsListWrapperContent
            pathname={props.pathname ?? routePathname}
            surfaceRoutePathname={props.surfaceRoutePathname ?? anchorPathname}
        />
    );
});

const ActiveSessionsListPaneStateSubscriber = React.memo((props: Readonly<{
    storageKind: Parameters<typeof useVisibleSessionListPaneState>[0];
    options: VisibleSessionListViewDataOptions;
    onPaneState: (paneState: SessionsListPaneState) => void;
}>) => {
    const paneState = useVisibleSessionListPaneState(props.storageKind, props.options);

    React.useLayoutEffect(() => {
        props.onPaneState(paneState);
    }, [paneState, props.onPaneState]);

    return null;
});

const SessionsListWrapperContent = React.memo((props: { pathname: string; surfaceRoutePathname: string }) => {
    const { theme } = useUnistyles();
    const isFocused = useIsFocused();
    const { directSessionsEnabled, storageKind: activeTab, storageFilter: storageKind, setStorageKind } = useSessionListStorageKind();
    const newSessionDrafts = useNewSessionDraftProjections();
    const pathname = props.pathname;
    const surfaceRoutePathname = props.surfaceRoutePathname;
    const sourceScopeKey = useSessionListPaneSourceScopeKey();
    // The live route, NOT `props.pathname`: the phone tab renders this wrapper with a hard-coded
    // `/` so it always represents the root list, and the surface route is the anchor BEHIND any
    // overlay — so neither prop ever names the overlay that is actually open. Used only to answer
    // "is an overlay up", which is what keeps a blurred-but-visible list data-active.
    const liveRoutePathname = usePathname();
    const surfaceOwnership = React.useMemo(
        () => resolveSessionListSurfaceOwnership({
            ownerKey: SESSION_LIST_SURFACE_OWNER_PHONE_ROOT,
            interactiveOwnerKey: SESSION_LIST_SURFACE_OWNER_PHONE_ROOT,
            visible: true,
            dataActive: resolvePhoneRootSessionListSurfaceDataActive({
                surfaceRoutePathname,
                routePathname: liveRoutePathname,
                isFocused,
            }),
        }),
        [isFocused, liveRoutePathname, surfaceRoutePathname],
    );
    const routeActiveSessionId = React.useMemo(() => readSessionIdFromPathname(pathname), [pathname]);
    const foregroundRouteSessionId = React.useMemo(
        () => readSessionIdFromPathname(surfaceRoutePathname),
        [surfaceRoutePathname],
    );
    const paneStateStorageKindRef = React.useRef<typeof storageKind | null>(null);
    const paneStateSourceScopeKeyRef = React.useRef<string | null>(null);
    const [paneState, setPaneState] = React.useState<SessionsListPaneState>(EMPTY_SESSIONS_LIST_PANE_STATE);
    const handlePaneState = React.useCallback((nextPaneState: SessionsListPaneState) => {
        paneStateStorageKindRef.current = storageKind;
        paneStateSourceScopeKeyRef.current = sourceScopeKey;
        retainSessionListPaneSnapshot({
            activeSessionId: routeActiveSessionId,
            paneState: nextPaneState,
            pathname,
            sourceScopeKey,
            storageKind,
        });
        setPaneState((currentPaneState) => (
            areRetainedSessionListPaneStatesEqual(currentPaneState, nextPaneState)
                ? currentPaneState
                : nextPaneState
        ));
    }, [pathname, routeActiveSessionId, sourceScopeKey, storageKind]);
    React.useEffect(() => {
        if (surfaceOwnership.dataActive) return;
        if (
            paneStateStorageKindRef.current === storageKind
            && paneStateSourceScopeKeyRef.current === sourceScopeKey
        ) {
            retainSessionListPaneSnapshot({
                activeSessionId: foregroundRouteSessionId,
                paneState,
                pathname,
                sourceScopeKey,
                storageKind,
            });
        }
        updateRetainedSessionListPaneActiveSessionId({ pathname, sourceScopeKey, storageKind }, foregroundRouteSessionId);
    }, [foregroundRouteSessionId, paneState, pathname, sourceScopeKey, storageKind, surfaceOwnership.dataActive]);
    const retainedPaneStateForActivationCandidate = surfaceOwnership.dataActive
        ? readRetainedSessionListPaneSnapshot({ pathname, sourceScopeKey, storageKind })
        : null;
    const retainedPaneStateForActivation = retainedPaneStateForActivationCandidate;
    const paneStateMatchesSource = paneStateSourceScopeKeyRef.current === null
        || paneStateSourceScopeKeyRef.current === sourceScopeKey;
    const paneStateMatchesStorageKind = paneStateStorageKindRef.current === null
        || paneStateStorageKindRef.current === storageKind;
    const previousSurfaceDataActiveRef = React.useRef(surfaceOwnership.dataActive);
    const isReactivatingRetainedSurface = surfaceOwnership.dataActive
        && previousSurfaceDataActiveRef.current === false;
    React.useLayoutEffect(() => {
        previousSurfaceDataActiveRef.current = surfaceOwnership.dataActive;
    }, [surfaceOwnership.dataActive]);
    const shouldSeedRetainedSessionListViewData = retainedPaneStateForActivation !== null
        && (
            !paneStateMatchesStorageKind
            || !paneStateMatchesSource
            || paneState.sessionListViewData === null
            || (isReactivatingRetainedSurface && paneStateMatchesStorageKind && paneStateMatchesSource)
        );
    const paneStateOptions = React.useMemo<VisibleSessionListViewDataOptions>(() => {
        const retainedSessionListViewData = shouldSeedRetainedSessionListViewData
            ? retainedPaneStateForActivation?.paneState.sessionListViewData ?? null
            : null;
        return {
            activeSessionId: routeActiveSessionId ?? retainedPaneStateForActivation?.activeSessionId ?? null,
            ...(retainedSessionListViewData
                ? { retainedSessionListViewData }
                : {}),
            sessionListSurfaceDataActive: true,
        };
    }, [retainedPaneStateForActivation, routeActiveSessionId, shouldSeedRetainedSessionListViewData]);
    const retainedDisplayPaneState = !surfaceOwnership.dataActive
        ? readRetainedSessionListPaneSnapshot({ pathname, sourceScopeKey, storageKind })?.paneState ?? null
        : null;
    const displayPaneState = retainedDisplayPaneState
        ?? (paneStateMatchesStorageKind && paneStateMatchesSource ? paneState : EMPTY_SESSIONS_LIST_PANE_STATE);
    const { sessionListViewData, visibleSessionCount, hasHiddenInactiveSessions } = displayPaneState;
    // Setting sessionOpenPreloadV1: preload the chat at the top of the drawn list (pinned and
    // attention bands included, because this is the data the list renders), as soon as the list has
    // one. It fires at once instead of after a 2 s wait: measured on the 8T, a tap inside that
    // window cancelled the wait and paid the full ~1.5 s open anyway. Dropping the wait also moved
    // the one-per-app-start call here, from the route, where it targeted only the chat last opened.
    const preloadEnabled = useSetting('sessionOpenPreloadV1') === true;
    // The top row is preloaded as a hidden route; the next MAX_START_DATA_PREWARMS rows get only
    // their data (session and transcript), so a tap on them skips both loading spinners.
    const sessionPreloadTargets = React.useMemo(
        () => resolveSessionPreloadTargets(sessionListViewData, 1 + MAX_START_DATA_PREWARMS),
        [sessionListViewData],
    );
    // Read once, lazily: a useRef initializer argument would re-read persisted state on every render.
    const [lastOpenedTarget] = React.useState(() => readLastOpenedSessionRoute());
    // The list can show before the sync bootstrap has its credentials and a fresh session list
    // (isDataReady). A prewarm that starts then gets a retryable result and gives up, and the hidden
    // route freezes before its session loads. Measured on a phone: the top chat and the next rows
    // still opened as slowly as unwarmed chats, also 25 s after start. So the start preload waits.
    const syncDataReady = useIsDataReady();
    // An open chat keeps this wrapper mounted behind it; isFocused plus the route's session id says
    // whether the list is the surface the reader is on.
    useSessionRoutePreloadAtStart({
        target: sessionPreloadTargets[0] ?? lastOpenedTarget,
        dataPrewarmTargets: sessionPreloadTargets.slice(1),
        ready: preloadEnabled
            && syncDataReady
            && sessionListViewData !== null
            && isFocused
            && !routeActiveSessionId,
    });
    const styles = stylesheet;
    // An empty Archived scope still renders the list, so its header keeps the visibility menu.
    const sessionListVisibilityScope = normalizeSessionListVisibilityScope(useSetting('sessionListVisibilityScope'));
    const storageChrome = (
        <SessionsListStorageChrome
            directSessionsEnabled={directSessionsEnabled}
            storageKind={activeTab}
            onSelectStorageKind={setStorageKind}
        />
    );
    const sessionListContent = React.useMemo(
        () => (
            <SessionsListContent
                storageKind={storageKind}
                data={sessionListViewData}
                pathname={pathname}
                surfaceOwnership={surfaceOwnership}
            />
        ),
        [pathname, sessionListViewData, storageKind, surfaceOwnership],
    );

    if (!surfaceOwnership.visible) {
        return <View style={styles.container} />;
    }

    let content: React.ReactNode;
    if (sessionListViewData === null) {
        content = (
            <View style={styles.container}>
                {storageChrome}
                <View style={styles.loadingContainerWrapper}>
                    <View style={styles.loadingContainer}>
                        <ActivitySpinner size={HERO_SPINNER_SIZE} color={theme.colors.text.secondary} />
                    </View>
                </View>
            </View>
        );
    } else if (
        visibleSessionCount === 0
        && newSessionDrafts.length === 0
        && sessionListVisibilityScope === 'active'
    ) {
        content = (
            <View style={styles.container}>
                {storageChrome}
                <View style={styles.emptyStateContainer}>
                    <View style={styles.emptyStateContentContainer}>
                        {hasHiddenInactiveSessions ? (
                            <HiddenInactiveSessionsEmptyState />
                        ) : (
                            <SessionGettingStartedGuidance variant="phone" />
                        )}
                    </View>
                </View>
                <LeavingFoot />
            </View>
        );
    } else {
        content = (
            <View style={styles.container}>
                {storageChrome}
                {sessionListContent}
                <LeavingFoot />
            </View>
        );
    }

    // The leaving foot sits below the list, never inside it, so it stays put while the list scrolls
    // and its arrival never shifts a row. Only the Happier (cloud) tab has sessions that leave.
    return (
        <LeavingSessionsProvider enabled={activeTab === 'persisted'}>
            {surfaceOwnership.dataActive ? (
                <ActiveSessionsListPaneStateSubscriber
                    storageKind={storageKind}
                    options={paneStateOptions}
                    onPaneState={handlePaneState}
                />
            ) : null}
            {content}
        </LeavingSessionsProvider>
    );
});
