// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import useBaseUrl from '@docusaurus/useBaseUrl';
import React, {useEffect, useRef, useState} from 'react';

/** Fits the same-origin reconstruction example to its content as controls and results change. */
export function SplatTrainingExample() {
  const source = useBaseUrl('/standalone-examples/splat-training/reconstruction/index.html');
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(480);
  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return undefined;
    let observer: ResizeObserver | undefined;
    const observeDocument = () => {
      observer?.disconnect();
      const document = iframe.contentDocument;
      if (!document?.body || document.URL === 'about:blank') return;
      const body = document.body;
      const resize = () => setHeight(Math.ceil(body.getBoundingClientRect().height));
      observer = new ResizeObserver(resize);
      observer.observe(body);
      resize();
    };
    iframe.addEventListener('load', observeDocument);
    observeDocument();
    return () => {
      iframe.removeEventListener('load', observeDocument);
      observer?.disconnect();
    };
  }, []);

  return (
    <iframe
      ref={frame}
      title="Train and inspect a Gaussian splat reconstruction"
      src={source}
      loading="lazy"
      style={{display: 'block', width: '100%', height, border: 0, colorScheme: 'inherit'}}
    />
  );
}
