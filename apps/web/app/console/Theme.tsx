import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export function Theme() {
  const [light, set] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem('dawnproof.theme') === 'light')
        queueMicrotask(() => {
          document.documentElement.dataset.theme = 'light';
          set(true);
        });
    } catch {
      /* Storage is optional. */
    }
  }, []);
  function toggle() {
    const theme = light ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    set(!light);
    try {
      localStorage.setItem('dawnproof.theme', theme);
    } catch {
      /* Session only. */
    }
  }
  return (
    <button
      className="icon"
      title="Switch theme"
      aria-label={`Switch to ${light ? 'dark' : 'light'} theme`}
      onClick={toggle}
    >
      {light ? <Moon size={19} /> : <Sun size={19} />}
    </button>
  );
}
