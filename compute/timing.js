// compute/timing.js — performance.now() wrapper + timing badge renderer.
// Usage:
//   import { time, renderBadge } from '../compute/timing.js';
//   const ms = await time(() => renderEffect());
//   renderBadge(container, ms);

export async function time(fn) {
  const t0 = performance.now();
  const result = await fn();
  const ms = performance.now() - t0;
  return { ms, result };
}

export function timeSync(fn) {
  const t0 = performance.now();
  const result = fn();
  const ms = performance.now() - t0;
  return { ms, result };
}

export function renderBadge(container, ms, label = '') {
  let badge = container.querySelector('.timing-badge');
  if (!badge) {
    badge = document.createElement('div');
    badge.className = 'timing-badge';
    badge.setAttribute('aria-live', 'polite');
    Object.assign(badge.style, {
      position: 'absolute',
      top: '0.5rem',
      right: '0.5rem',
      padding: '0.25rem 0.5rem',
      fontSize: '0.8rem',
      fontFamily: 'monospace',
      background: 'var(--ui-surface, rgba(0,0,0,0.7))',
      color: 'var(--ui-text, #fff)',
      borderRadius: '4px',
      pointerEvents: 'none',
      zIndex: '10',
    });
    container.style.position = container.style.position || 'relative';
    container.appendChild(badge);
  }
  const prefix = label ? `${label}: ` : '';
  badge.textContent = ms < 1
    ? `${prefix}${ms.toFixed(2)} ms`
    : `${prefix}${ms.toFixed(1)} ms`;
}
