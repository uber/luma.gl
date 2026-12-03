import React, {Suspense, useEffect, useRef, useState} from 'react';

const LazyFP64Example = React.lazy(async () => {
  const {FP64Example} = await import('../../examples');
  return {default: FP64Example};
});

/** Loads the shared Mandelbrot renderer when the reader reaches it in the guide. */
export function DeferredFP64Example() {
  const container = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const loading = <p role="status">Loading Mandelbrot…</p>;
  return (
    <div ref={container}>
      {isVisible ? (
        <Suspense fallback={loading}>
          <LazyFP64Example embedded embeddedHeight="auto" />
        </Suspense>
      ) : loading}
    </div>
  );
}
