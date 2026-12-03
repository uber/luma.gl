// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: Copyright (c) vis.gl contributors

import useBaseUrl from '@docusaurus/useBaseUrl';
import React, {useEffect, useRef, useState} from 'react';

/** Fits the same-origin reconstruction example to its content as controls and results change. */
export function SplatTrainingExample() {
  const source = useBaseUrl('/standalone-examples/splat-training/reconstruction/index.html');
  const frame = useRef<HTMLIFrameElement>(null);
  const [documentBody, setDocumentBody] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState(480);
  useEffect(() => {
    if (!documentBody) return undefined;
    const resize = () => setHeight(Math.ceil(documentBody.getBoundingClientRect().height));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(documentBody);
    return () => observer.disconnect();
  }, [documentBody]);

  return (
    <iframe
      ref={frame}
      title="Train and inspect a Gaussian splat reconstruction"
      src={source}
      loading="lazy"
      onLoad={() => setDocumentBody(frame.current?.contentDocument?.body ?? null)}
      style={{display: 'block', width: '100%', height, border: 0, colorScheme: 'inherit'}}
    />
  );
}
