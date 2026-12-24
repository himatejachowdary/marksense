import { useEffect } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

// Smooth scrolling for the whole app (lenis.dev). Lists and dialogs that scroll by themselves keep doing so,
// and people who have asked their system for less motion get plain scrolling.
let lenis = null;
export function SmoothScroll() {
  useEffect(() => {
    lenis = new Lenis({ autoRaf: true, autoToggle: true, allowNestedScroll: true, stopInertiaOnNavigate: true });
    // Links within the page glide. The browser would jump first, so its own move is cancelled here.
    const onClick = (e) => {
      const a = e.target.closest?.('a[href^="#"]'),
        target = a && document.getElementById(a.hash.slice(1));
      if (!target || a.classList.contains('skip') || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      if (window.location.hash !== a.hash) window.history.pushState(window.history.state, '', a.hash);
      target.tabIndex = -1;
      target.focus({ preventScroll: true }); // so Tab continues from there
      lenis.scrollTo(target, { duration: 1.1 });
    };
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('click', onClick);
      lenis.destroy();
      lenis = null;
    };
  }, []);
  return null;
}
export const toTop = () => (lenis ? lenis.scrollTo(0, { immediate: true, force: true }) : window.scrollTo(0, 0));
