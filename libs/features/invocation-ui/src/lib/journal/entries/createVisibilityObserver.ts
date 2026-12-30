type VisibilityListener = (isVisible: boolean) => void;

export function createVisibilityObserver(options?: IntersectionObserverInit) {
  const listeners = new Map<Element, VisibilityListener>();
  let observer: IntersectionObserver | undefined;

  return (element: Element, listener: VisibilityListener) => {
    observer ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        listeners.get(entry.target)?.(entry.isIntersecting);
      }
    }, options);
    listeners.set(element, listener);
    observer.observe(element);
    return () => {
      listeners.delete(element);
      observer?.unobserve(element);
    };
  };
}
