import React, {CSSProperties, FC, useEffect, useRef, useState} from 'react'; // eslint-disable-line
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import {Device, luma, type DeviceLimits} from '@luma.gl/core/api';
import {
  AnimationLoopTemplate,
  makeAnimationLoop,
  setPathPrefix,
  type AnimationProps,
  type TemplateAnimationLoop
} from '@luma.gl/engine/api';
import {DeviceTabs, type DeviceTabSelection} from './device-tabs';
import {ExampleStats} from './example-stats';
import {InfoBox, type ExampleInfoProps, type InfoBoxAppearance} from './info-box';
import {
  clearActiveCpuHotspotProfilerDevice,
  setActiveCpuHotspotProfilerDevice
} from '../debug/luma-cpu-hotspot-profiler';
import {getErrorMessage, logError} from '../utils/error-utils';
import {
  HDRCanvasCaptureController,
  type HDRScreenshotCapture
} from '../utils/hdr-screenshot-capture';
import {getMobileExamplePixelRatio} from '../utils/mobile-example-pixel-ratio';
import {
  EXAMPLE_NAVIGATION_END_EVENT,
  EXAMPLE_NAVIGATION_START_EVENT,
  startExclusiveExample
} from '../utils/example-lifecycle';
import {
  getExampleMobileLabel,
  getExampleMobileQuality,
  getExampleMobileUnsupportedReason,
  getExampleRuntimeEnvironment,
  type ExampleMobileMode,
  type ExampleMobileQualityProfile,
  type ExampleRuntimeEnvironment,
  type ExampleSupportDefinition
} from '../../../../examples/example-support';
import {getExampleSupportDefinition} from '../../../../examples/example-support-registry';
import {useExampleSupportDefinition} from '../example-support-context';
// import {VRDisplay} from '@luma.gl/graph/gpu-simulation';
import {
  createRequestedDevice,
  createPresentationDevice,
  getCanvasContainer,
  getDeviceRequest,
  getPreferredAvailableDeviceType,
  type CanvasContextProfile,
  type CompatibilityFeatureLevel,
  type DeviceType,
  useStore
} from '../store/device-store';

export type {HDRScreenshotCapture} from '../utils/hdr-screenshot-capture';

type HDRScreenshotCapturable = AnimationLoopTemplate & {
  captureHDRScreenshot: () => Promise<HDRScreenshotCapture>;
};

export type HDRScreenshotCaptureFunction = (() => Promise<HDRScreenshotCapture>) & {
  deviceType: DeviceType;
};

declare global {
  interface Window {
    lumaCaptureHDRScreenshot?: HDRScreenshotCaptureFunction;
  }
}

// WORKAROUND FOR luma.gl VRDisplay
// if (!globalThis.navigator) {// eslint-disable-line
//   globalThis.navigator = {};// eslint-disable-line
// }

if (typeof window !== 'undefined') {
  // @ts-ignore
  window.website = true;
}

export type ExampleDisplayProps = {
  className?: string;
  embedded?: boolean;
  embeddedHeight?: CSSProperties['height'];
  exampleId?: string;
  mobileMode?: ExampleMobileMode;
  mobileProfile?: ExampleMobileQualityProfile;
  mobileUnsupportedReason?: string;
  runtimeState?: ExampleRuntimeState;
  loadingVisualDrawn?: boolean;
  style?: CSSProperties;
};

export type ExampleRuntimeState = 'loading' | 'running' | 'unsupported' | 'failed';

type WebsiteAnimationLoopTemplate = AnimationLoopTemplate & {
  /** Embedded examples can keep the first-frame indicator active while their content loads. */
  readonly firstFrameStatus?: 'loading' | 'ready' | Error;
  /** A submitted in-canvas loading visual can take over from the CSS overlay. */
  readonly loadingVisualDrawn?: boolean;
};

export type LumaExampleTemplate = new (animationProps: AnimationProps) => WebsiteAnimationLoopTemplate;
export type LumaExampleTemplateModule = {default: LumaExampleTemplate};
export type LumaExampleTemplateLoader = () => Promise<LumaExampleTemplateModule>;

export type LumaExampleProps = React.PropsWithChildren<
  ExampleDisplayProps & {
    id?: string;
    title?: string;
    subtitle?: string;
    /** Preloaded templates remain supported by existing embedded examples. */
    template?: LumaExampleTemplate;
    /** Lazily imports the example without changing shared-device ownership. */
    loadTemplate?: LumaExampleTemplateLoader;
    config: unknown;
    directory?: string;
    sourceDirectory?: string;
    sourceFiles?: string[];
    sourcePath?: string;
    stackBlitz?: boolean;
    infoBoxAppearance?: InfoBoxAppearance;
    infoBoxExtraTabs?: {id: string; label: string; hostId?: string}[];
    container?: string;
    panel?: boolean;
    showHeader?: boolean;
    showStats?: boolean;
    devices?: DeviceTabSelection[];
    requiredDeviceLimits?: Partial<
      Pick<DeviceLimits, 'maxColorAttachments' | 'maxColorAttachmentBytesPerSample'>
    >;
    canvasContextProfile?: CanvasContextProfile;
    xrCompatible?: boolean;
    compatibilityFeatureLevel?: CompatibilityFeatureLevel;
    templateInfoPlacement?: 'header' | 'page';
    headerControls?: React.ReactNode;
  }
>;

const defaultProps = {
  name: 'luma-example'
};

const EXAMPLE_CONTAINER_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  position: 'relative',
  width: '100%',
  height: 'calc(100vh - var(--ifm-navbar-height))',
  minHeight: 'calc(100vh - var(--ifm-navbar-height))',
  overflow: 'hidden'
};

const EXAMPLE_CANVAS_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  height: '100%'
};

const EXAMPLE_STARTUP_ERROR_STYLE: CSSProperties = {
  alignItems: 'center',
  background: 'rgba(2, 6, 23, 0.92)',
  color: '#e2e8f0',
  display: 'flex',
  inset: 0,
  justifyContent: 'center',
  padding: 24,
  position: 'absolute',
  textAlign: 'center',
  zIndex: 15
};

const EXAMPLE_MOBILE_BADGE_STYLE: CSSProperties = {
  border: '1px solid rgba(125, 211, 252, 0.34)',
  borderRadius: 999,
  color: '#bae6fd',
  display: 'inline-flex',
  fontSize: 11,
  fontWeight: 700,
  marginTop: 10,
  padding: '4px 8px'
};

const EXAMPLE_HEADER_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: 20,
  padding: '12px 20px',
  position: 'absolute',
  top: 0,
  right: 0,
  left: 0,
  zIndex: 20,
  pointerEvents: 'none'
};

export type ExamplePageProps = React.PropsWithChildren<ExampleDisplayProps>;

export type ExampleStageProps = React.PropsWithChildren<{
  className?: string;
  style?: CSSProperties;
}>;

type ExampleHeaderProps = React.PropsWithChildren<
  ExampleInfoProps & {
    headerControlsHostId?: string;
    infoBoxAppearance?: InfoBoxAppearance;
    infoBoxExtraTabs?: {id: string; label: string; hostId?: string}[];
    devices?: DeviceTabSelection[];
    style?: CSSProperties;
  }
>;

type ReactExampleProps<P> = {
  component: React.ComponentType<P>;
  componentProps: P;
  showStats?: boolean;
} & ExampleDisplayProps;

/** Bounds an explicitly composed example header and render surface as one visual stage. */
export const ExampleStage: FC<ExampleStageProps> = (props: ExampleStageProps) => (
  <div
    data-luma-example-page=""
    className={props.className}
    style={{position: 'relative', width: '100%', height: '100%', overflow: 'hidden', ...props.style}}
  >
    {props.children}
  </div>
);

function getExampleFocusableElements(root: ParentNode): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, iframe, [tabindex]'
    )
  )
    .filter(
      element =>
        element.tabIndex >= 0 &&
        !element.matches(':disabled') &&
        element.getClientRects().length > 0 &&
        element.ownerDocument.defaultView?.getComputedStyle(element).visibility === 'visible'
    )
    .sort(
      (firstElement, secondElement) =>
        (firstElement.tabIndex || Number.MAX_SAFE_INTEGER) -
        (secondElement.tabIndex || Number.MAX_SAFE_INTEGER)
    );
}

function focusExampleElement(element: HTMLElement | undefined, backward = false): void {
  if (element instanceof HTMLIFrameElement && element.contentDocument) {
    const controls = getExampleFocusableElements(element.contentDocument);
    const target = backward ? controls[controls.length - 1] : controls[0];
    if (target) {
      target.focus();
      return;
    }
  }
  element?.focus();
}

export const ExamplePage: FC<ExamplePageProps> = (props: ExamplePageProps) => {
  const [isImmersive, setIsImmersive] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [isNavigationPending, setIsNavigationPending] = useState(false);
  const supportDefinition = useResolvedExampleSupportDefinition(props);
  const runtimeEnvironment = useExampleRuntimeEnvironment();
  const mobileUnsupportedReason = getExampleMobileUnsupportedReason(
    supportDefinition,
    runtimeEnvironment
  );
  const runtimeState = mobileUnsupportedReason
    ? 'unsupported'
    : isNavigationPending
      ? 'loading'
      : props.runtimeState || 'running';
  const embeddedHeight = props.embeddedHeight ?? 420;
  const embeddedStyle: CSSProperties | undefined = props.embedded
    ? {
        height: embeddedHeight,
        minHeight: embeddedHeight === 'auto' ? 0 : embeddedHeight
      }
    : undefined;

  useEffect(() => {
    const handleNavigationStart = () => setIsNavigationPending(true);
    const handleNavigationEnd = () => setIsNavigationPending(false);
    window.addEventListener(EXAMPLE_NAVIGATION_START_EVENT, handleNavigationStart);
    window.addEventListener(EXAMPLE_NAVIGATION_END_EVENT, handleNavigationEnd);
    return () => {
      window.removeEventListener(EXAMPLE_NAVIGATION_START_EVENT, handleNavigationStart);
      window.removeEventListener(EXAMPLE_NAVIGATION_END_EVENT, handleNavigationEnd);
    };
  }, []);

  useEffect(() => {
    if (!isImmersive) return;
    const container = containerRef.current;
    if (!container) return;
    const previousFocus = document.activeElement;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setIsImmersive(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      handleEscape(event);
      if (event.key !== 'Tab') return;
      const controls = getExampleFocusableElements(container);
      const firstControl = controls[0];
      const lastControl = controls[controls.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === firstControl || !container.contains(document.activeElement))
      ) {
        event.preventDefault();
        focusExampleElement(lastControl, true);
      } else if (
        !event.shiftKey &&
        (document.activeElement === lastControl || !container.contains(document.activeElement))
      ) {
        event.preventDefault();
        focusExampleElement(firstControl);
      }
    };
    const frameCleanups = Array.from(container.querySelectorAll('iframe')).map(frame => {
      let frameDocument: Document | null = null;
      // Keyboard events do not bubble across document boundaries.
      const handleFrameKeyDown = (event: KeyboardEvent) => {
        if (event.defaultPrevented) return;
        handleEscape(event);
        if (event.key !== 'Tab' || !frameDocument) return;
        const controls = getExampleFocusableElements(frameDocument);
        const activeElement = frameDocument.activeElement;
        const activeIndex = controls.indexOf(activeElement as HTMLElement);
        const nextControl =
          activeIndex < 0
            ? controls[event.shiftKey ? controls.length - 1 : 0]
            : controls[activeIndex + (event.shiftKey ? -1 : 1)];
        // Safari may omit buttons and links from its native Tab order.
        if (nextControl) {
          event.preventDefault();
          nextControl.focus();
        } else {
          event.preventDefault();
          const parentControls = getExampleFocusableElements(container);
          const frameIndex = parentControls.indexOf(frame);
          let nextIndex = frameIndex + (event.shiftKey ? -1 : 1);
          if (frameIndex < 0) nextIndex = event.shiftKey ? parentControls.length - 1 : 0;
          else nextIndex = (nextIndex + parentControls.length) % parentControls.length;
          focusExampleElement(parentControls[nextIndex], event.shiftKey);
        }
      };
      const attachFrame = () => {
        frameDocument?.removeEventListener('keydown', handleFrameKeyDown);
        frameDocument = frame.contentDocument;
        frameDocument?.addEventListener('keydown', handleFrameKeyDown);
      };
      frame.addEventListener('load', attachFrame);
      attachFrame();
      return () => {
        frame.removeEventListener('load', attachFrame);
        frameDocument?.removeEventListener('keydown', handleFrameKeyDown);
      };
    });
    document.addEventListener('keydown', handleKeyDown);
    container
      .querySelector<HTMLElement>('[data-luma-example-fullscreen-toggle]')
      ?.focus({preventScroll: true});
    return () => {
      document.documentElement.style.overflow = previousRootOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      frameCleanups.forEach(cleanup => cleanup());
      if (previousFocus instanceof HTMLElement) previousFocus.focus({preventScroll: true});
    };
  }, [isImmersive]);

  return (
    <div
      ref={containerRef}
      role={isImmersive ? 'dialog' : undefined}
      aria-modal={isImmersive ? true : undefined}
      aria-label={isImmersive ? 'Expanded example' : undefined}
      data-luma-example-page=""
      data-luma-example-content-sized={embeddedHeight === 'auto' ? '' : undefined}
      data-luma-embedded-example={props.embedded ? '' : undefined}
      data-luma-example-immersive={String(isImmersive)}
      data-luma-example-id={supportDefinition.id || undefined}
      data-luma-example-mobile-mode={supportDefinition.mobileMode}
      data-luma-example-quality-profile={supportDefinition.mobileProfile}
      data-luma-example-state={runtimeState}
      className={
        props.className || (props.embedded ? 'docs-embedded-example' : 'luma-example-page')
      }
      onWheelCapture={
        props.embedded
          ? event => {
              if (!event.ctrlKey && !event.metaKey) {
                event.stopPropagation();
              }
            }
          : undefined
      }
      style={{...EXAMPLE_CONTAINER_STYLE, ...embeddedStyle, ...props.style}}
    >
      {mobileUnsupportedReason ? (
        <ExampleStatusMessage
          embedded={props.embedded}
          message={mobileUnsupportedReason}
          state="unsupported"
        />
      ) : isNavigationPending ? null : (
        props.children
      )}
      {runtimeState === 'loading' && !isNavigationPending ? (
        <ExampleLoadingIndicator embedded={props.embedded} visualDrawn={props.loadingVisualDrawn} />
      ) : null}
      {(
        <button
          data-luma-example-fullscreen-toggle=""
          type="button"
          aria-label={isImmersive ? 'Exit fullscreen example' : 'Enter fullscreen example'}
          aria-pressed={isImmersive}
          data-tooltip={isImmersive ? 'Exit Full Screen' : 'Full Screen'}
          onClick={() => setIsImmersive(previousValue => !previousValue)}
        >
          <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.75"
          >
            <path
              d={
                isImmersive
                  ? 'M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5'
                  : 'M8 3H3v5m13-5h5v5M8 21H3v-5m13 5h5v-5'
              }
            />
          </svg>
        </button>
      )}
      {props.embedded ? (
        <div className="docs-embedded-example-interaction-hint" aria-hidden="true">
          Scroll page · Ctrl/⌘ + scroll to interact
        </div>
      ) : null}
      {runtimeEnvironment.handheld ? (
        <span
          data-luma-example-mobile-badge=""
          aria-label={`Mobile support: ${getExampleMobileLabel(supportDefinition.mobileMode)}`}
          style={{
            ...EXAMPLE_MOBILE_BADGE_STYLE,
            bottom: `calc(8px + env(safe-area-inset-bottom, 0px))`,
            left: `calc(8px + env(safe-area-inset-left, 0px))`,
            margin: 0,
            pointerEvents: 'none',
            position: 'absolute',
            zIndex: 24
          }}
        >
          {getExampleMobileLabel(supportDefinition.mobileMode)}
        </span>
      ) : null}
    </div>
  );
};

export const ExampleHeader: FC<ExampleHeaderProps> = (props: ExampleHeaderProps) => {
  return (
    <div data-luma-example-header="" style={{...EXAMPLE_HEADER_STYLE, ...props.style}}>
      <InfoBox
        id={props.id}
        title={props.title}
        subtitle={props.subtitle}
        directory={props.directory}
        sourceDirectory={props.sourceDirectory}
        sourceFiles={props.sourceFiles}
        sourcePath={props.sourcePath}
        stackBlitz={props.stackBlitz}
        appearance={props.infoBoxAppearance}
        headerControlsHostId={props.headerControlsHostId}
        extraTabs={props.infoBoxExtraTabs}
        style={{pointerEvents: 'auto'}}
      >
        {props.children}
      </InfoBox>
      <DeviceTabs
        appearance={props.infoBoxAppearance}
        devices={props.devices}
        style={{
          flexShrink: 1,
          maxWidth: '100%',
          overflowX: 'auto',
          pointerEvents: 'auto'
        }}
      />
    </div>
  );
};

export function ReactExample<P>(props: ReactExampleProps<P>) {
  const Component = props.component;

  return (
    <ExamplePage
      className={props.className}
      embedded={props.embedded}
      embeddedHeight={props.embeddedHeight}
      exampleId={props.exampleId}
      mobileMode={props.mobileMode}
      mobileProfile={props.mobileProfile}
      mobileUnsupportedReason={props.mobileUnsupportedReason}
      runtimeState={props.runtimeState}
      style={props.style}
    >
      {props.showStats !== false ? <ExampleStats /> : null}
      <Component {...props.componentProps} />
    </ExamplePage>
  );
}

export const LumaExample: FC<LumaExampleProps> = (props: LumaExampleProps) => {
  const showStats = props.showStats !== false && props.panel !== false;
  const showHeader = props.showHeader !== false && props.panel !== false;
  const {siteConfig} = useDocusaurusContext();
  const websiteBaseUrl = siteConfig.baseUrl.endsWith('/')
    ? siteConfig.baseUrl
    : `${siteConfig.baseUrl}/`;
  const supportDefinition = useResolvedExampleSupportDefinition({
    exampleId: [props.directory, props.id].filter(Boolean).join('/'),
    mobileMode: props.mobileMode,
    mobileProfile: props.mobileProfile,
    mobileUnsupportedReason: props.mobileUnsupportedReason
  });
  const runtimeEnvironment = useExampleRuntimeEnvironment();
  const mobileUnsupportedReason = getExampleMobileUnsupportedReason(
    supportDefinition,
    runtimeEnvironment
  );

  /** Each example maintains an animation loop */
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);

  /** Type type of the device (WebGL, WebGPU, ...) */
  const deviceType = useStore(store => store.deviceType);
  const device = useStore(store => store.device);
  const [effectiveDeviceType, setEffectiveDeviceType] = useState<DeviceType | undefined>();
  const [effectiveDevice, setEffectiveDevice] = useState<Device | undefined>();
  const [startupErrorMessage, setStartupErrorMessage] = useState<string | null>(null);
  const [capabilityUnsupportedMessage, setCapabilityUnsupportedMessage] = useState<string | null>(
    null
  );
  const [templateLoadErrorMessage, setTemplateLoadErrorMessage] = useState<string | null>(null);
  const [loadingVisualDrawn, setLoadingVisualDrawn] = useState(false);
  const [hasRendered, setHasRendered] = useState(false);
  const [deferredTemplate, setDeferredTemplate] = useState<{
    loader: LumaExampleTemplateLoader;
    template: LumaExampleTemplate;
  } | null>(null);
  const animationTemplate =
    props.template ||
    (deferredTemplate?.loader === props.loadTemplate ? deferredTemplate.template : undefined);
  const declaredDevices =
    props.devices ||
    (supportDefinition.requirements?.backends
      ? [...supportDefinition.requirements.backends]
      : undefined);
  const requestedDeviceTypesKey = getRequestedDeviceTypes(declaredDevices)?.join('|') || '';

  useEffect(() => {
    const loadTemplate = props.loadTemplate;
    if (mobileUnsupportedReason || props.template || !loadTemplate || !effectiveDevice) {
      setTemplateLoadErrorMessage(null);
      return;
    }

    let isCancelled = false;
    setTemplateLoadErrorMessage(null);
    void loadTemplate()
      .then(module => {
        if (!isCancelled) {
          setDeferredTemplate({loader: loadTemplate, template: module.default});
        }
      })
      .catch(error => {
        if (!isCancelled) {
          setTemplateLoadErrorMessage(getErrorMessage(error));
          logError(`Failed to load ${props.id || 'GPU'} example`, error);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [effectiveDevice, mobileUnsupportedReason, props.id, props.loadTemplate, props.template]);

  useEffect(() => {
    let isCancelled = false;
    const requestedDeviceTypes = getRequestedDeviceTypes(declaredDevices);

    const createExampleDevice = async (tab: DeviceType): Promise<Device> => {
      const request = {
        ...getDeviceRequest(tab, props.compatibilityFeatureLevel),
        canvasContextProfile: props.canvasContextProfile
      };
      if (request.type === 'webgpu' && props.xrCompatible === true) {
        try {
          return await createRequestedDevice({...request, xrCompatible: true});
        } catch (error) {
          logError('XR-compatible WebGPU unavailable; continuing with desktop preview', error);
        }
      }
      return await createRequestedDevice(request);
    };

    const selectEffectiveDevice = async () => {
      if (mobileUnsupportedReason) {
        return;
      }
      if (!deviceType || !device) {
        if (!isCancelled) {
          setEffectiveDeviceType(undefined);
          setEffectiveDevice(undefined);
        }
        return;
      }

      if (!requestedDeviceTypes || requestedDeviceTypes.includes(deviceType)) {
        const exampleDevice = await createExampleDevice(deviceType);
        assertExampleDeviceLimits(exampleDevice, props.requiredDeviceLimits);
        if (!isCancelled) {
          setEffectiveDeviceType(deviceType);
          setEffectiveDevice(exampleDevice);
        }
        return;
      }

      const fallbackDeviceType = await getPreferredAvailableDeviceType(requestedDeviceTypes);
      if (!fallbackDeviceType) {
        throw new Error(
          `This example requires ${formatRequestedDeviceTypes(requestedDeviceTypes)}, but no compatible graphics backend is available in this browser.`
        );
      }

      const fallbackDevice = await createExampleDevice(fallbackDeviceType);
      assertExampleDeviceLimits(fallbackDevice, props.requiredDeviceLimits);
      await createPresentationDevice(fallbackDeviceType);
      if (!isCancelled) {
        setEffectiveDeviceType(fallbackDeviceType);
        setEffectiveDevice(fallbackDevice);
      }
    };

    setCapabilityUnsupportedMessage(null);
    void selectEffectiveDevice().catch(error => {
      if (!isCancelled) {
        setEffectiveDeviceType(undefined);
        setEffectiveDevice(undefined);
        setCapabilityUnsupportedMessage(getErrorMessage(error));
        logError('Example device selection failed', error);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [
    deviceType,
    device,
    props.canvasContextProfile,
    props.xrCompatible,
    props.compatibilityFeatureLevel,
    props.requiredDeviceLimits?.maxColorAttachments,
    props.requiredDeviceLimits?.maxColorAttachmentBytesPerSample,
    requestedDeviceTypesKey,
    mobileUnsupportedReason
  ]);

  useEffect(() => {
    if (
      !canvasContainerRef.current ||
      !effectiveDeviceType ||
      !effectiveDevice ||
      !animationTemplate
    ) {
      return;
    }

    const canvasContainer = canvasContainerRef.current;
    let isCancelled = false;
    let animationLoop: TemplateAnimationLoop | null = null;
    let browserCaptureFunction: Window['lumaCaptureHDRScreenshot'];
    const defaultCanvasContext = effectiveDevice.getDefaultCanvasContext();
    const deviceCanvas = defaultCanvasContext.canvas;
    const previousUseDevicePixels = defaultCanvasContext.props.useDevicePixels;
    const exampleId = [props.directory, props.id].filter(Boolean).join('/');
    const captureController =
      props.canvasContextProfile === 'high-dynamic-range'
        ? new HDRCanvasCaptureController(exampleId, effectiveDevice, defaultCanvasContext)
        : null;
    setStartupErrorMessage(null);
    setHasRendered(false);
    setLoadingVisualDrawn(false);

    const updateMobileDrawingBufferResolution = () => {
      const mobilePixelRatio = getMobileExamplePixelRatio({
        devicePixelRatio: window.devicePixelRatio || 1,
        height: canvasContainer.clientHeight || window.innerHeight,
        mobile: getExampleRuntimeEnvironment(window, navigator).handheld,
        width: canvasContainer.clientWidth || window.innerWidth
      });
      defaultCanvasContext.setProps({useDevicePixels: mobilePixelRatio});
      if (deviceCanvas instanceof HTMLCanvasElement) {
        deviceCanvas.dataset.lumaExamplePixelRatio =
          typeof mobilePixelRatio === 'number' ? mobilePixelRatio.toFixed(2) : 'native';
      }
    };

    const removeBrowserCaptureFunction = () => {
      if (window.lumaCaptureHDRScreenshot === browserCaptureFunction) {
        delete window.lumaCaptureHDRScreenshot;
      }
      browserCaptureFunction = undefined;
    };

    void effectiveDevice.lost.then(loss => {
      if (!isCancelled && loss.reason !== 'destroyed') {
        setStartupErrorMessage(
          loss.message || 'The graphics device was lost while this example was running.'
        );
        setHasRendered(false);
      }
    });

    const asyncCreateLoop = async () => {
      // Ensure the example can find its locally served assets before example construction starts.
      if (props.directory) {
        setPathPrefix(`${websiteBaseUrl}example-assets/${props.directory}/${props.id}/`);
      } else {
        setPathPrefix(`${websiteBaseUrl}images/`);
      }

      if (!(deviceCanvas instanceof HTMLCanvasElement)) {
        throw new Error(
          'Website examples require the shared device canvas to be an HTMLCanvasElement'
        );
      }

      deviceCanvas.style.display = 'block';
      deviceCanvas.style.width = '100%';
      deviceCanvas.style.height = '100%';
      canvasContainer.replaceChildren(deviceCanvas);
      window.addEventListener('resize', updateMobileDrawingBufferResolution);
      updateMobileDrawingBufferResolution();
      setActiveCpuHotspotProfilerDevice(effectiveDevice);

      animationLoop = makeAnimationLoop(
        animationTemplate as unknown as typeof AnimationLoopTemplate,
        {
          stats: luma.stats.get('GPU Time and Memory'),
          device: effectiveDevice,
          mobileQuality: getExampleMobileQuality(
            supportDefinition,
            getExampleRuntimeEnvironment(window, navigator)
          ),
          autoResizeViewport: true,
          autoResizeDrawingBuffer: true,
          onAfterRender: (animationProps, template: WebsiteAnimationLoopTemplate | null) => {
            if (!isCancelled && props.embedded && template?.loadingVisualDrawn !== undefined) {
              setLoadingVisualDrawn(template.loadingVisualDrawn);
            }
            if (!isCancelled && props.embedded && template?.firstFrameStatus instanceof Error) {
              throw template.firstFrameStatus;
            }
            if (!isCancelled && (!props.embedded || template?.firstFrameStatus !== 'loading')) {
              setHasRendered(true);
            }
            return captureController?.onAfterRender(animationProps);
          },
          onError: error => {
            if (!isCancelled) {
              setStartupErrorMessage(getErrorMessage(error));
              setHasRendered(false);
            }
            logError(`Example render failed for ${effectiveDeviceType}`, error);
          }
        }
      );
      animationLoop.frameRate.setSampleSize(1);

      if (animationLoop) {
        await animationLoop.start();
      }

      const animationLoopTemplate = animationLoop?.getAnimationLoopTemplate() || null;
      if (
        !isCancelled &&
        animationLoop &&
        (isHDRScreenshotCapturable(animationLoopTemplate) || captureController)
      ) {
        const activeAnimationLoop = animationLoop;
        browserCaptureFunction = Object.assign(
          isHDRScreenshotCapturable(animationLoopTemplate)
            ? () => animationLoopTemplate.captureHDRScreenshot()
            : () => captureController!.capture(activeAnimationLoop),
          {deviceType: effectiveDeviceType}
        );
        window.lumaCaptureHDRScreenshot = browserCaptureFunction;
      }
    };

    const stopExclusiveExample = startExclusiveExample({
      start: asyncCreateLoop,
      stop: () => {
        isCancelled = true;
        captureController?.finalize();
        removeBrowserCaptureFunction();
        window.removeEventListener('resize', updateMobileDrawingBufferResolution);
        // Never leave the shared canvas showing the outgoing example while teardown is queued.
        canvasContainer.replaceChildren();

        if (animationLoop) {
          // destroy() synchronously finalizes the template after start() has settled.
          if (!effectiveDevice.isLost) {
            effectiveDevice.submit();
          }
          animationLoop.destroy();
          animationLoop = null;
        }

        clearActiveCpuHotspotProfilerDevice(effectiveDevice);
        defaultCanvasContext.setProps({useDevicePixels: previousUseDevicePixels});
        if (deviceCanvas instanceof HTMLCanvasElement) {
          delete deviceCanvas.dataset.lumaExamplePixelRatio;
        }
        getCanvasContainer().appendChild(deviceCanvas as HTMLCanvasElement);
      },
      onError: error => {
        if (!isCancelled) {
          setStartupErrorMessage(getErrorMessage(error));
          setHasRendered(false);
          logError(`Example startup failed for ${effectiveDeviceType}`, error);
        }
      }
    });

    let hasRequestedStop = false;
    const stopExample = () => {
      if (hasRequestedStop) {
        return;
      }
      hasRequestedStop = true;
      isCancelled = true;
      canvasContainer.replaceChildren();
      window.removeEventListener(EXAMPLE_NAVIGATION_START_EVENT, stopExample);
      stopExclusiveExample();
    };
    window.addEventListener(EXAMPLE_NAVIGATION_START_EVENT, stopExample);

    return () => {
      window.removeEventListener(EXAMPLE_NAVIGATION_START_EVENT, stopExample);
      stopExample();
    };
  }, [
    effectiveDeviceType,
    effectiveDevice,
    animationTemplate,
    props.directory,
    props.id,
    props.canvasContextProfile,
    props.embedded,
    websiteBaseUrl,
    requestedDeviceTypesKey
  ]);

  // @ts-expect-error Intentionally accessing undeclared field info
  const info = animationTemplate?.info;
  const exampleErrorMessage = startupErrorMessage || templateLoadErrorMessage;
  const runtimeState: ExampleRuntimeState = mobileUnsupportedReason
    ? 'unsupported'
    : capabilityUnsupportedMessage
      ? 'unsupported'
      : exampleErrorMessage
        ? 'failed'
        : hasRendered
          ? 'running'
          : 'loading';

  return (
    <ExamplePage
      className={props.className}
      embedded={props.embedded}
      embeddedHeight={props.embeddedHeight}
      exampleId={supportDefinition.id}
      mobileMode={supportDefinition.mobileMode}
      mobileProfile={supportDefinition.mobileProfile}
      mobileUnsupportedReason={supportDefinition.unsupportedReason}
      runtimeState={runtimeState}
      loadingVisualDrawn={loadingVisualDrawn}
      style={{
        overflow: 'hidden',
        ...props.style
      }}
    >
      {showHeader ? (
        <ExampleHeader
          id={props.id}
          title={props.title}
          subtitle={props.subtitle}
          directory={props.directory}
          sourceDirectory={props.sourceDirectory}
          sourceFiles={props.sourceFiles}
          sourcePath={props.sourcePath}
          stackBlitz={props.stackBlitz}
          infoBoxAppearance={props.infoBoxAppearance}
          infoBoxExtraTabs={props.infoBoxExtraTabs}
          devices={declaredDevices}
        >
          {props.children}
          {info && props.templateInfoPlacement !== 'page' ? (
            <div dangerouslySetInnerHTML={{__html: info}} />
          ) : null}
          {props.headerControls}
          <span data-luma-example-mobile-badge="" style={EXAMPLE_MOBILE_BADGE_STYLE}>
            {getExampleMobileLabel(supportDefinition.mobileMode)}
          </span>
        </ExampleHeader>
      ) : null}
      {info && props.templateInfoPlacement === 'page' ? (
        <div
          style={{
            height: '100%',
            minHeight: 0,
            position: 'relative',
            zIndex: 1
          }}
          dangerouslySetInnerHTML={{__html: info}}
        />
      ) : null}
      <div style={{minHeight: 0, position: 'absolute', inset: 0}}>
        {showStats ? (
          <ExampleStats
            appearance={props.infoBoxAppearance}
            device={effectiveDevice}
            trackSwapChainTextureMemory
          />
        ) : null}
        <div
          key={effectiveDeviceType || deviceType}
          ref={canvasContainerRef}
          style={{
            ...EXAMPLE_CANVAS_STYLE,
            pointerEvents: props.templateInfoPlacement === 'page' ? 'none' : undefined
          }}
        />
      </div>
      {exampleErrorMessage ? (
        <ExampleStatusMessage
          embedded={props.embedded}
          message={exampleErrorMessage}
          state="failed"
        />
      ) : null}
      {capabilityUnsupportedMessage ? (
        <ExampleStatusMessage
          embedded={props.embedded}
          message={capabilityUnsupportedMessage}
          state="unsupported"
        />
      ) : null}
    </ExamplePage>
  );
};

function isHDRScreenshotCapturable(
  animationLoopTemplate: AnimationLoopTemplate | null
): animationLoopTemplate is HDRScreenshotCapturable {
  return (
    animationLoopTemplate !== null &&
    'captureHDRScreenshot' in animationLoopTemplate &&
    typeof animationLoopTemplate.captureHDRScreenshot === 'function'
  );
}

function getRequestedDeviceTypes(devices?: DeviceTabSelection[]): DeviceType[] | undefined {
  if (!devices) {
    return undefined;
  }

  const requestedDeviceTypes: DeviceType[] = [];
  for (const device of devices) {
    const mappedDeviceTypes =
      device === 'webgpu'
        ? (['webgpu-core-max', 'webgpu-core', 'webgpu-compatibility'] as const)
        : device === 'webgl2'
          ? (['webgl'] as const)
          : ([device] as const);

    for (const deviceType of mappedDeviceTypes) {
      if (!requestedDeviceTypes.includes(deviceType)) {
        requestedDeviceTypes.push(deviceType);
      }
    }
  }

  return requestedDeviceTypes;
}

function assertExampleDeviceLimits(
  device: Device,
  requiredLimits: LumaExampleProps['requiredDeviceLimits']
): void {
  const requiredColorAttachments = requiredLimits?.maxColorAttachments;
  if (
    requiredColorAttachments !== undefined &&
    device.limits.maxColorAttachments < requiredColorAttachments
  ) {
    throw new Error(
      `This example requires ${requiredColorAttachments} color attachments, but the selected GPU supports ${device.limits.maxColorAttachments}.`
    );
  }

  const requiredAttachmentBytes = requiredLimits?.maxColorAttachmentBytesPerSample;
  if (
    requiredAttachmentBytes !== undefined &&
    device.limits.maxColorAttachmentBytesPerSample < requiredAttachmentBytes
  ) {
    throw new Error(
      `This example requires ${requiredAttachmentBytes} color-attachment bytes per sample, but the selected GPU supports ${device.limits.maxColorAttachmentBytesPerSample}.`
    );
  }
}

function formatRequestedDeviceTypes(deviceTypes: DeviceType[]): string {
  const backends = new Set(deviceTypes.map(type => (type === 'webgl' ? 'WebGL2' : 'WebGPU')));
  return [...backends].join(' or ');
}

function useResolvedExampleSupportDefinition(
  props: Pick<
    ExampleDisplayProps,
    'exampleId' | 'mobileMode' | 'mobileProfile' | 'mobileUnsupportedReason'
  >
): ExampleSupportDefinition {
  const pageDefinition = useExampleSupportDefinition();
  const registryDefinition = getExampleSupportDefinition(props.exampleId || pageDefinition?.id || '');
  const baseDefinition = pageDefinition || registryDefinition;
  return {
    id: props.exampleId || baseDefinition?.id || '',
    mobileMode: props.mobileMode || baseDefinition?.mobileMode || 'reduced',
    mobileProfile: props.mobileProfile || baseDefinition?.mobileProfile || 'standard',
    unsupportedReason: props.mobileUnsupportedReason || baseDefinition?.unsupportedReason,
    requirements: baseDefinition?.requirements
  };
}

function useExampleRuntimeEnvironment(): ExampleRuntimeEnvironment {
  const getEnvironment = () =>
    typeof window === 'undefined'
      ? {
          compactViewport: false,
          handheld: false,
          coarsePointer: false,
          maxTouchPoints: 0,
          viewportWidth: 1,
          viewportHeight: 1,
          devicePixelRatio: 1
        }
      : getExampleRuntimeEnvironment(window, navigator);
  const [environment, setEnvironment] = useState<ExampleRuntimeEnvironment>({
    compactViewport: false,
    handheld: false,
    coarsePointer: false,
    maxTouchPoints: 0,
    viewportWidth: 1,
    viewportHeight: 1,
    devicePixelRatio: 1
  });

  useEffect(() => {
    const updateEnvironment = () => setEnvironment(getEnvironment());
    window.addEventListener('resize', updateEnvironment);
    updateEnvironment();
    return () => window.removeEventListener('resize', updateEnvironment);
  }, []);

  return environment;
}

function ExampleStatusMessage({
  embedded,
  message,
  state
}: {
  embedded?: boolean;
  message: string;
  state: 'failed' | 'unsupported';
}): React.JSX.Element {
  return (
    <div
      data-luma-example-status={state}
      role="alert"
      style={
        embedded
          ? {
              background: 'var(--ifm-background-surface-color, #0f172a)',
              border: '1px solid var(--ifm-color-emphasis-300, #334155)',
              borderRadius: 10,
              color: 'var(--ifm-font-color-base, #e2e8f0)',
              margin: 16,
              padding: 20
            }
          : EXAMPLE_STARTUP_ERROR_STYLE
      }
    >
      <div style={{maxWidth: 620}}>
        <strong style={{display: 'block', fontSize: 18, marginBottom: 8}}>
          {state === 'unsupported'
            ? 'This example does not support this mobile device.'
            : 'This example could not start on the selected GPU.'}
        </strong>
        <span>{message}</span>
      </div>
    </div>
  );
}

export function ExampleLoadingIndicator({embedded, visualDrawn}: {embedded?: boolean; visualDrawn?: boolean}): React.JSX.Element {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => setElapsedSeconds(Math.floor((performance.now() - start) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div
      className={`luma-example-loading${embedded ? ' luma-example-loading--embedded' : ''}`}
      data-luma-example-status="loading"
      data-loading-visual-drawn={visualDrawn || undefined}
      role="status"
      aria-label={visualDrawn ? 'Loading model' : 'Loading example'}
      aria-live="off"
    >
      {visualDrawn ? (
        <strong>Loading model…</strong>
      ) : (
        <>
          <span className="luma-example-loading-spinner" aria-hidden="true" />
          <span>{elapsedSeconds}s</span>
        </>
      )}
    </div>
  );
}
