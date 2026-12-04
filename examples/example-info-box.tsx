import './example-infobox.css';
import React, {CSSProperties, useEffect, useRef, useState} from 'react';
import {PanelContainer, type Panel, type PanelPlacement} from '@deck.gl-community/panels';
import {createRoot, type Root} from 'react-dom/client';
import {
  configurePanelHostElement,
  renderExamplePanel,
  type ExamplePanelAppearance
} from './example-panels';
import {applyExampleTheme, EXAMPLE_THEME_TOKENS} from './example-theme';
import {MOBILE_EXAMPLE_MEDIA_QUERY} from './example-support';

const GITHUB_TREE = 'https://github.com/visgl/luma.gl/tree/master';
const INFO_BOX_DEFAULT_WIDTH = 340;
const INFO_BOX_MIN_WIDTH = 280;
const INFO_BOX_MIN_HEIGHT = 160;
const INFO_BOX_VIEWPORT_RIGHT_MARGIN = 20;
const INFO_BOX_VIEWPORT_BOTTOM_MARGIN = 12;
const INFO_BOX_KEYBOARD_RESIZE_STEP = 10;
const INFO_BOX_LARGE_KEYBOARD_RESIZE_STEP = 30;
const INFO_BOX_BASE_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  width: INFO_BOX_DEFAULT_WIDTH,
  minWidth: 0,
  maxWidth: '100%',
  overflow: 'hidden',
  zIndex: 10
};

let isInfoBoxCollapsedByDefault = true;

export type ExampleInfoProps = {
  directory?: string;
  id?: string;
  sourceDirectory?: string;
  sourceFiles?: string[];
  sourcePath?: string;
  stackBlitz?: boolean;
  subtitle?: string;
  title?: string;
};

export type InfoBoxAppearance = Extract<ExamplePanelAppearance, 'cinematic' | 'light'>;

export type InfoBoxProps = React.PropsWithChildren<
  ExampleInfoProps & {
    html?: string;
    headerControlsHostId?: string;
    extraTabs?: {id: string; label: string; hostId?: string}[];
    /** Visual treatment shared by the InfoBox chrome and its panel content. */
    appearance?: InfoBoxAppearance;
    /** Override the initial desktop expansion state for examples with live controls. */
    initiallyCollapsed?: boolean;
    panel?: Panel;
    style?: CSSProperties;
  }
>;

export type InfoBoxViewProps = InfoBoxProps & {
  websiteBaseUrl: string;
  renderSource?: (source: string, language: string) => React.ReactNode;
};

type InfoBoxSize = {
  width: number;
  height: number;
};

type InfoBoxSizeBounds = {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
};

type InfoBoxResizeState = {
  pointerId: number;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
};

type ExampleSourceFile = {
  path: string;
  source: string;
};

/** Panel-framework mount for the website InfoBox chrome and panel content. */
export class InfoBoxPanelContainer extends PanelContainer {
  className = 'luma-info-box-panel-container';
  placement: PanelPlacement = 'top-left';
  private infoBoxProps: InfoBoxViewProps;
  private hostElement: HTMLElement | null = null;
  private reactRoot: Root | null = null;

  constructor(props: InfoBoxViewProps) {
    super({panel: props.panel, placement: 'top-left'});
    this.infoBoxProps = props;
  }

  setInfoBoxProps(props: InfoBoxViewProps): void {
    this.infoBoxProps = props;
    this.setProps({panel: props.panel});
  }

  renderReact(): React.ReactElement {
    return <InfoBoxView {...this.infoBoxProps} />;
  }

  override onRenderHTML(rootElement: HTMLElement): void {
    if (this.hostElement !== rootElement) {
      this.reactRoot?.unmount();
      this.hostElement = rootElement;
      this.reactRoot = createRoot(rootElement);
    }
    this.reactRoot?.render(this.renderReact());
  }

  override onRemove(): void {
    this.reactRoot?.unmount();
    this.reactRoot = null;
    this.hostElement = null;
  }
}

export function InfoBoxView(props: InfoBoxViewProps) {
  const appearance = props.appearance ?? 'cinematic';
  const theme = EXAMPLE_THEME_TOKENS[appearance];
  const sourceUrl = getExampleSourceUrl(props);
  const sourcePaths = React.useMemo(
    () => getExampleSourcePaths(props),
    [props.directory, props.id, props.sourceDirectory, props.sourceFiles, props.sourcePath]
  );
  const sourcePathsKey = sourcePaths.join('|');
  const title = getExampleTitle(props.id, props.title);
  const [isCollapsed, setIsCollapsed] = useState(
    () =>
      (props.initiallyCollapsed ?? isInfoBoxCollapsedByDefault) ||
      (typeof window !== 'undefined' && window.matchMedia(MOBILE_EXAMPLE_MEDIA_QUERY).matches)
  );
  const [activeTab, setActiveTab] = useState<string>(() => props.extraTabs?.[0]?.id || 'info');
  const [activeSourcePath, setActiveSourcePath] = useState('');
  const [infoBoxSize, setInfoBoxSize] = useState<InfoBoxSize | null>(null);
  const [infoBoxSizeBounds, setInfoBoxSizeBounds] = useState<InfoBoxSizeBounds | null>(null);
  const [sourceResult, setSourceResult] = useState<{
    key: string;
    files?: ExampleSourceFile[];
    error?: string;
  } | null>(null);
  const infoBoxRef = useRef<HTMLDivElement | null>(null);
  const infoContentRef = useRef<HTMLDivElement | null>(null);
  const [hasPanelSourceTab, setHasPanelSourceTab] = useState(false);
  const panelHostRef = useRef<HTMLDivElement | null>(null);
  const resizeStateRef = useRef<InfoBoxResizeState | null>(null);
  const contentId = React.useId();
  const setInfoBoxElement = React.useCallback(
    (element: HTMLDivElement | null) => {
      infoBoxRef.current = element;
      if (element) {
        applyExampleTheme(element, appearance);
      }
    },
    [appearance]
  );
  const toggleCollapsed = () => setIsCollapsed(value => !value);
  const currentSourceResult = sourceResult?.key === sourcePathsKey ? sourceResult : null;

  useEffect(() => {
    isInfoBoxCollapsedByDefault = isCollapsed;
  }, [isCollapsed]);

  useEffect(() => {
    if (activeTab !== 'source' || sourcePaths.length === 0 || currentSourceResult) {
      return;
    }

    const abortController = new AbortController();
    void fetchExampleSources(props.websiteBaseUrl, sourcePaths, abortController.signal)
      .then(files => {
        setSourceResult({key: sourcePathsKey, files});
        setActiveSourcePath(files[0]?.path || '');
      })
      .catch(error => {
        if (!abortController.signal.aborted) {
          setSourceResult({
            key: sourcePathsKey,
            error: error instanceof Error ? error.message : 'Unable to load source code.'
          });
        }
      });

    return () => abortController.abort();
  }, [activeTab, currentSourceResult, props.websiteBaseUrl, sourcePaths, sourcePathsKey]);

  useEffect(() => {
    const infoContentElement = infoContentRef.current;
    if (!infoContentElement) {
      setHasPanelSourceTab(false);
      return;
    }

    const updateHasPanelSourceTab = () => {
      setHasPanelSourceTab(
        Array.from(infoContentElement.querySelectorAll('[data-panel-tabs] button')).some(
          button => button.textContent?.trim() === 'Source'
        )
      );
    };

    updateHasPanelSourceTab();
    const observer = new MutationObserver(updateHasPanelSourceTab);
    observer.observe(infoContentElement, {childList: true, subtree: true});
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const panelHostElement = panelHostRef.current;
    if (!panelHostElement || !props.panel) {
      return;
    }

    configurePanelHostElement(panelHostElement, appearance);
    renderExamplePanel(panelHostElement, props.panel);
    return () => renderExamplePanel(panelHostElement, null);
  }, [appearance, props.panel]);

  useEffect(() => {
    const infoBoxElement = infoBoxRef.current;
    if (!infoBoxElement) {
      return;
    }

    const boundaryElement = getInfoBoxBoundaryElement(infoBoxElement);
    const updateSizeBounds = () => {
      const nextBounds = getInfoBoxSizeBounds(infoBoxElement);
      setInfoBoxSizeBounds(currentBounds =>
        areInfoBoxSizeBoundsEqual(currentBounds, nextBounds) ? currentBounds : nextBounds
      );
      setInfoBoxSize(currentSize =>
        currentSize ? clampInfoBoxSizeToBounds(currentSize, nextBounds) : currentSize
      );
    };

    updateSizeBounds();
    window.addEventListener('resize', updateSizeBounds);
    window.addEventListener('scroll', updateSizeBounds, {capture: true, passive: true});
    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateSizeBounds);
    if (boundaryElement) {
      resizeObserver?.observe(boundaryElement);
    }

    return () => {
      window.removeEventListener('resize', updateSizeBounds);
      window.removeEventListener('scroll', updateSizeBounds, true);
      resizeObserver?.disconnect();
    };
  }, [isCollapsed]);

  const handleResizePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    const infoBoxElement = infoBoxRef.current;
    if (!infoBoxElement) {
      return;
    }

    const rect = infoBoxElement.getBoundingClientRect();
    resizeStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect.width,
      startHeight: rect.height
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const handleResizePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const infoBoxElement = infoBoxRef.current;
    const resizeState = resizeStateRef.current;
    if (!infoBoxElement || !resizeState || resizeState.pointerId !== event.pointerId) {
      return;
    }

    setInfoBoxSize(
      clampInfoBoxSize(
        infoBoxElement,
        resizeState.startWidth + event.clientX - resizeState.startX,
        resizeState.startHeight + event.clientY - resizeState.startY
      )
    );
  };

  const finishResize = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (resizeStateRef.current?.pointerId !== event.pointerId) {
      return;
    }

    resizeStateRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleResizeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const infoBoxElement = infoBoxRef.current;
    if (!infoBoxElement) {
      return;
    }

    const resizeStep = event.shiftKey
      ? INFO_BOX_LARGE_KEYBOARD_RESIZE_STEP
      : INFO_BOX_KEYBOARD_RESIZE_STEP;
    const widthDelta =
      event.key === 'ArrowLeft' ? -resizeStep : event.key === 'ArrowRight' ? resizeStep : 0;
    const heightDelta =
      event.key === 'ArrowUp' ? -resizeStep : event.key === 'ArrowDown' ? resizeStep : 0;
    if (widthDelta === 0 && heightDelta === 0) {
      return;
    }

    const rect = infoBoxElement.getBoundingClientRect();
    setInfoBoxSize(currentSize =>
      clampInfoBoxSize(
        infoBoxElement,
        (currentSize?.width ?? rect.width) + widthDelta,
        (currentSize?.height ?? rect.height) + heightDelta
      )
    );
    event.preventDefault();
  };

  const activeSourceFile =
    currentSourceResult?.files?.find(file => file.path === activeSourcePath) ||
    currentSourceResult?.files?.[0];
  const sourceContent = !sourcePaths.length ? null : currentSourceResult?.error ? (
    <p
      role="alert"
      style={{
        margin: 0,
        padding: '12px 14px',
        color: appearance === 'cinematic' ? '#fda4af' : '#be123c',
        fontSize: 12,
        lineHeight: 1.5
      }}
    >
      {currentSourceResult.error}
    </p>
  ) : props.renderSource ? (
    props.renderSource(
      activeSourceFile?.source ?? '// Loading source…',
      getSourceLanguage(activeSourceFile?.path)
    )
  ) : (
    <pre>
      <code>{activeSourceFile?.source ?? '// Loading source…'}</code>
    </pre>
  );

  return (
    <div
      ref={setInfoBoxElement}
      className="luma-example-infobox"
      data-info-box-appearance={appearance}
      data-example-source-url={sourceUrl ?? undefined}
      data-luma-info-box-collapsed={isCollapsed ? 'true' : 'false'}
      style={{
        ...INFO_BOX_BASE_STYLE,
        ...props.style,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        width: infoBoxSize?.width ?? props.style?.width ?? INFO_BOX_DEFAULT_WIDTH,
        height: isCollapsed ? undefined : (infoBoxSize?.height ?? props.style?.height),
        maxWidth: infoBoxSizeBounds?.maxWidth ?? '100%',
        maxHeight: isCollapsed ? undefined : infoBoxSizeBounds?.maxHeight
      }}
    >
      <div
        data-luma-example-info-header=""
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: props.headerControlsHostId ? 'wrap' : undefined,
          gap: 12
        }}
      >
        <button
          data-luma-example-info-toggle=""
          type="button"
          aria-label={isCollapsed ? 'Expand info box' : 'Collapse info box'}
          aria-expanded={!isCollapsed}
          aria-controls={contentId}
          onClick={toggleCollapsed}
          style={{
            alignItems: 'center',
            display: 'flex',
            flex: '1 1 auto',
            gap: 8,
            justifyContent: 'space-between',
            minWidth: 0,
            padding: 0,
            border: 'none',
            background: 'transparent',
            textAlign: 'left',
            cursor: 'pointer',
            color: 'inherit'
          }}
        >
          <span style={{minWidth: 0}}>
            {title ? (
              <span
                data-luma-example-title=""
                style={{
                  display: 'block',
                  fontSize: 24,
                  fontWeight: 600,
                  letterSpacing: '-0.022em',
                  lineHeight: 1.3
                }}
              >
                {title}
              </span>
            ) : null}
            {props.subtitle ? (
              <span
                data-luma-example-subtitle=""
                style={{
                  display: 'block',
                  color: `var(--luma-example-text-muted, ${theme.textMuted})`,
                  fontSize: 13,
                  lineHeight: 1.4,
                  marginTop: 5
                }}
              >
                {props.subtitle}
              </span>
            ) : null}
          </span>
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              marginInline: 4,
              flexShrink: 0,
              borderRight: '1.5px solid currentColor',
              borderBottom: '1.5px solid currentColor',
              transform: isCollapsed
                ? 'translateY(-2px) rotate(45deg)'
                : 'translateY(2px) rotate(225deg)'
            }}
          />
        </button>
        {props.headerControlsHostId && (
          <div id={props.headerControlsHostId} style={{flexBasis: '100%', minWidth: 0}} />
        )}
      </div>
      <div
        id={contentId}
        hidden={isCollapsed}
        aria-hidden={isCollapsed}
        style={{
          marginTop: isCollapsed ? 0 : 12,
          minWidth: 0,
          minHeight: 0,
          flex: '1 1 auto',
          display: isCollapsed ? 'none' : 'flex',
          flexDirection: 'column',
          overflowY: 'auto'
        }}
      >
        {(sourcePaths.length > 0 || sourceUrl || props.extraTabs?.length) && !hasPanelSourceTab ? (
          <div
            role="tablist"
            aria-label="Example information"
            style={{
              display: 'flex',
              gap: 5,
              marginBottom: 12,
              paddingBottom: 11,
              borderBottom: `1px solid var(--luma-example-border, ${theme.border})`
            }}
          >
            {[
              ...(props.extraTabs || []),
              {id: 'info', label: 'Info'},
              ...(sourcePaths.length || sourceUrl ? [{id: 'source', label: 'Source'}] : [])
            ].map(tab => (
              <button
                data-luma-example-chrome-action=""
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  border:
                    activeTab === tab.id
                      ? `1px solid var(--luma-example-accent, ${theme.accent})`
                      : `1px solid var(--luma-example-border, ${theme.border})`,
                  borderRadius: 7,
                  padding: '5px 10px',
                  background:
                    activeTab === tab.id
                      ? `color-mix(in srgb, var(--luma-example-accent, ${theme.accent}) 15%, var(--luma-example-surface-raised, ${theme.surfaceRaised}))`
                      : `var(--luma-example-surface-raised, ${theme.surfaceRaised})`,
                  color:
                    activeTab === tab.id
                      ? `var(--luma-example-accent, ${theme.accent})`
                      : `var(--luma-example-text-muted, ${theme.textMuted})`,
                  cursor: 'pointer',
                  fontSize: 11,
                  fontWeight: activeTab === tab.id ? 700 : 500
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}
        {props.extraTabs?.map(tab => (
          <div
            key={tab.id}
            id={tab.hostId}
            data-luma-example-extra-tab={tab.id}
            hidden={activeTab !== tab.id}
            aria-hidden={activeTab !== tab.id}
            style={{minWidth: 0, minHeight: 0, flex: '1 1 auto', overflow: 'auto'}}
          />
        ))}
        <div
          ref={infoContentRef}
          data-luma-example-info-content=""
          hidden={!hasPanelSourceTab && activeTab !== 'info'}
          aria-hidden={!hasPanelSourceTab && activeTab !== 'info'}
          style={{minWidth: 0, minHeight: 0, flex: '1 1 auto', overflow: 'auto'}}
        >
          {props.html ? <div dangerouslySetInnerHTML={{__html: props.html}} /> : null}
          {props.children}
          {props.panel ? <div ref={panelHostRef} /> : null}
        </div>
        {(sourcePaths.length > 0 || sourceUrl) && !hasPanelSourceTab ? (
          <div
            data-luma-example-source=""
            hidden={activeTab !== 'source'}
            aria-hidden={activeTab !== 'source'}
            style={{
              border: `1px solid var(--luma-example-border, ${theme.border})`,
              borderRadius: 9,
              minWidth: 0,
              minHeight: 0,
              flex: '1 1 auto',
              maxWidth: '100%',
              overflow: 'auto',
              background: `var(--luma-example-surface, ${theme.surface})`,
              color: `var(--luma-example-text, ${theme.text})`,
              colorScheme: appearance === 'cinematic' ? 'dark' : 'light'
            }}
          >
            {sourceUrl ? (
              <a href={sourceUrl} target="_blank" rel="noreferrer" style={{padding: '8px 12px'}}>
                View on GitHub
              </a>
            ) : null}
            {currentSourceResult?.files && currentSourceResult.files.length > 0 ? (
              <div
                role="tablist"
                aria-label="Example source files"
                style={{
                  alignItems: 'center',
                  background: `var(--luma-example-surface-raised, ${theme.surfaceRaised})`,
                  borderBottom: `1px solid var(--luma-example-border, ${theme.border})`,
                  display: 'flex',
                  gap: 5,
                  overflowX: 'auto',
                  padding: '8px 9px'
                }}
              >
                {currentSourceResult.files.map(file => (
                  <button
                    data-luma-example-chrome-action=""
                    key={file.path}
                    type="button"
                    role="tab"
                    aria-selected={file.path === activeSourceFile?.path}
                    onClick={() => setActiveSourcePath(file.path)}
                    style={{
                      background:
                        file.path === activeSourceFile?.path
                          ? `var(--luma-example-surface, ${theme.surface})`
                          : 'transparent',
                      border:
                        file.path === activeSourceFile?.path
                          ? `1px solid var(--luma-example-accent, ${theme.accent})`
                          : `1px solid var(--luma-example-border, ${theme.border})`,
                      borderRadius: 6,
                      color:
                        file.path === activeSourceFile?.path
                          ? `var(--luma-example-text, ${theme.text})`
                          : `var(--luma-example-text-muted, ${theme.textMuted})`,
                      cursor: 'pointer',
                      fontSize: 11,
                      fontWeight: file.path === activeSourceFile?.path ? 700 : 500,
                      padding: '5px 8px',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {file.path.split('/').at(-1)}
                  </button>
                ))}
                {props.stackBlitz ? (
                  <button
                    data-luma-example-chrome-action=""
                    type="button"
                    onClick={() =>
                      void openExampleInStackBlitz(title, currentSourceResult.files || [])
                    }
                    style={{
                      background: `color-mix(in srgb, var(--luma-example-accent, ${theme.accent}) 18%, var(--luma-example-surface, ${theme.surface}))`,
                      border: `1px solid var(--luma-example-accent, ${theme.accent})`,
                      borderRadius: 6,
                      color: `var(--luma-example-accent, ${theme.accent})`,
                      cursor: 'pointer',
                      fontSize: 11,
                      fontWeight: 700,
                      marginLeft: 'auto',
                      padding: '5px 9px',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Edit in StackBlitz
                  </button>
                ) : null}
              </div>
            ) : null}
            {sourceContent}
          </div>
        ) : null}
      </div>
      {!isCollapsed ? (
        <button
          data-luma-example-chrome-action=""
          type="button"
          aria-label="Resize info box"
          title="Resize info box"
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={finishResize}
          onPointerCancel={finishResize}
          onKeyDown={handleResizeKeyDown}
          style={{
            position: 'absolute',
            right: 6,
            bottom: 6,
            zIndex: 100,
            display: 'grid',
            placeItems: 'center',
            width: 28,
            height: 28,
            padding: 0,
            border: `1px solid var(--luma-example-border, ${theme.border})`,
            borderRadius: 7,
            background: `var(--luma-example-surface-raised, ${theme.surfaceRaised})`,
            boxShadow: '0 4px 12px rgba(2, 6, 23, 0.18)',
            color: `var(--luma-example-text-muted, ${theme.textMuted})`,
            cursor: 'nwse-resize',
            fontSize: 19,
            lineHeight: 1,
            touchAction: 'none',
            userSelect: 'none'
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16">
            <path
              d="M4 14L14 4M9 14L14 9M13 14L14 13"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.75"
            />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

function getInfoBoxBoundaryElement(infoBoxElement: HTMLElement): HTMLElement | null {
  return infoBoxElement.closest<HTMLElement>('[data-luma-example-page]');
}

function getInfoBoxSizeBounds(infoBoxElement: HTMLElement): InfoBoxSizeBounds {
  const rect = infoBoxElement.getBoundingClientRect();
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const boundaryRect = getInfoBoxBoundaryElement(infoBoxElement)?.getBoundingClientRect();
  const boundaryRight = Math.min(viewportWidth, boundaryRect?.right ?? viewportWidth);
  const boundaryBottom = Math.min(viewportHeight, boundaryRect?.bottom ?? viewportHeight);
  const maxWidth = Math.max(1, boundaryRight - rect.left - INFO_BOX_VIEWPORT_RIGHT_MARGIN);
  const maxHeight = Math.max(1, boundaryBottom - rect.top - INFO_BOX_VIEWPORT_BOTTOM_MARGIN);

  return {
    minWidth: Math.min(INFO_BOX_MIN_WIDTH, maxWidth),
    minHeight: Math.min(INFO_BOX_MIN_HEIGHT, maxHeight),
    maxWidth,
    maxHeight
  };
}

function clampInfoBoxSize(infoBoxElement: HTMLElement, width: number, height: number): InfoBoxSize {
  return clampInfoBoxSizeToBounds({width, height}, getInfoBoxSizeBounds(infoBoxElement));
}

function clampInfoBoxSizeToBounds(size: InfoBoxSize, bounds: InfoBoxSizeBounds): InfoBoxSize {
  const {minWidth, minHeight, maxWidth, maxHeight} = bounds;
  return {
    width: Math.min(maxWidth, Math.max(minWidth, size.width)),
    height: Math.min(maxHeight, Math.max(minHeight, size.height))
  };
}

function areInfoBoxSizeBoundsEqual(
  first: InfoBoxSizeBounds | null,
  second: InfoBoxSizeBounds
): boolean {
  return (
    first !== null &&
    first.minWidth === second.minWidth &&
    first.minHeight === second.minHeight &&
    first.maxWidth === second.maxWidth &&
    first.maxHeight === second.maxHeight
  );
}

function getExampleSourceUrl(props: ExampleInfoProps): string | null {
  if (props.sourcePath) {
    return `${GITHUB_TREE}/${props.sourcePath}`;
  }
  if (props.id && (props.sourceDirectory || props.directory)) {
    const sourceDirectory = props.sourceDirectory || props.directory;
    return `${GITHUB_TREE}/examples/${sourceDirectory}/${props.id}`;
  }
  return null;
}

function getExampleSourcePaths(props: ExampleInfoProps): string[] {
  if (props.sourceFiles && props.sourceFiles.length > 0) {
    const sourceRoot = getExampleSourceRoot(props);
    return sourceRoot ? props.sourceFiles.map(file => `${sourceRoot}/${file}`) : props.sourceFiles;
  }

  if (props.sourcePath) {
    const sourcePath = props.sourcePath.replace(/^\/?examples\//, '').replace(/^\//, '');
    if (/\.(?:[cm]?[jt]sx?)$/.test(sourcePath)) {
      return [sourcePath];
    }
    return [
      `${sourcePath}/app.ts`,
      `${sourcePath}/app.tsx`,
      `${sourcePath}/index.html`,
      `${sourcePath}/package.json`
    ];
  }

  if (props.id && (props.sourceDirectory || props.directory)) {
    const sourceDirectory = props.sourceDirectory || props.directory;
    return [
      `${sourceDirectory}/${props.id}/app.ts`,
      `${sourceDirectory}/${props.id}/app.tsx`,
      `${sourceDirectory}/${props.id}/index.html`,
      `${sourceDirectory}/${props.id}/package.json`
    ];
  }

  return [];
}

function getExampleSourceRoot(props: ExampleInfoProps): string | null {
  if (props.sourcePath) {
    return props.sourcePath.replace(/^\/?examples\//, '').replace(/^\//, '');
  }
  if (props.id && (props.sourceDirectory || props.directory)) {
    return `${props.sourceDirectory || props.directory}/${props.id}`;
  }
  return null;
}

async function fetchExampleSources(
  websiteBaseUrl: string,
  sourcePaths: readonly string[],
  signal: AbortSignal
): Promise<ExampleSourceFile[]> {
  const sourceFiles: ExampleSourceFile[] = [];
  for (const sourcePath of sourcePaths) {
    const response = await fetch(`${websiteBaseUrl}example-assets/${sourcePath}`, {signal});
    if (response.ok) {
      sourceFiles.push({path: sourcePath, source: await response.text()});
    }
  }

  if (sourceFiles.length === 0) {
    throw new Error('Unable to load source code.');
  }
  return sourceFiles;
}

function getSourceLanguage(path?: string): string {
  if (path?.endsWith('.tsx')) return 'tsx';
  if (path?.endsWith('.html')) return 'html';
  if (path?.endsWith('.json')) return 'json';
  return 'typescript';
}

async function openExampleInStackBlitz(
  title: string,
  sourceFiles: ExampleSourceFile[]
): Promise<void> {
  const {default: sdk} = await import('@stackblitz/sdk');
  const files = Object.fromEntries(
    sourceFiles.map(file => [file.path.split('/').at(-1) || file.path, file.source])
  );
  await sdk.openProject(
    {
      title: `luma.gl: ${title}`,
      description: 'Runnable luma.gl example from the official documentation.',
      template: 'node',
      files
    },
    {
      newWindow: true,
      openFile: files['app.tsx'] ? 'app.tsx' : 'app.ts',
      startScript: 'start'
    }
  );
}

function getExampleTitle(id?: string, title?: string): string {
  if (title) {
    return title;
  }
  if (id) {
    return id.split('-').map(capitalizeFirstLetter).join(' ');
  }
  return '';
}

function capitalizeFirstLetter(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
