import { analytics } from '../services/analytics';

let started = false;

export function initWebVitals(): void {
  if (started) return;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  started = true;

  void import('web-vitals')
    .then(({ onLCP, onINP, onCLS }) => {
      const send = (metric: { name: string; value: number; rating: string }) => {
        const val = metric.name === 'CLS' ? Number(metric.value.toFixed(4)) : Math.round(metric.value);
        analytics.track('web_vital', {
          name: metric.name,
          value: val,
          rating: metric.rating,
        });
      };
      onLCP(send);
      onINP(send);
      onCLS(send);
    })
    .catch(() => {});
}
