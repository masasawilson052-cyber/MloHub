import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { getMapTilerStyleUrl } from '../../config/maps';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { log } from '../../lib/log';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';
import { TrackingRouteCard } from './TrackingRouteCard';

export interface TrackingMapProps {
  restaurantLat?: number;
  restaurantLng?: number;
  customerLat?: number;
  customerLng?: number;
  restaurantName?: string;
  customerLabel?: string;
  height?: number;
}

function createPinEl(label: string, bg: string, border: string, color: string): HTMLElement {
  const el = document.createElement('div');
  el.style.width = '34px';
  el.style.height = '34px';
  el.style.borderRadius = '17px';
  el.style.backgroundColor = bg;
  el.style.border = `2.5px solid ${border}`;
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.fontWeight = '700';
  el.style.color = color;
  el.textContent = label;
  return el;
}

export const TrackingMap: React.FC<TrackingMapProps> = ({
  restaurantLat,
  restaurantLng,
  customerLat,
  customerLng,
  restaurantName = 'Restaurant',
  customerLabel,
  height = 280,
}) => {
  const { colors, isDark } = useTheme();
  const { t } = useLanguage();
  const { width } = useWindowDimensions();
  const isPhone = width < 768;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const warnedRef = useRef(false);

  const styleUrl = getMapTilerStyleUrl(isDark);
  const hasCoords =
    Number.isFinite(restaurantLat) &&
    Number.isFinite(restaurantLng) &&
    Number.isFinite(customerLat) &&
    Number.isFinite(customerLng);

  useEffect(() => {
    if (!styleUrl || !hasCoords || mapFailed) {
      if (!warnedRef.current && (!styleUrl || mapFailed)) {
        warnedRef.current = true;
        log.warn('MH-MAP-LOAD', { reason: !styleUrl ? 'missing_key' : 'map_error' });
      }
      return;
    }

    let cancelled = false;
    let mapInstance: any = null;

    const timer = setTimeout(async () => {
      try {
        const maplibreglModule = await import('maplibre-gl');
        await import('maplibre-gl/dist/maplibre-gl.css');
        if (cancelled || !containerRef.current) return;

        const maplibregl = (maplibreglModule as any).default ?? maplibreglModule;
        const rLng = restaurantLng as number;
        const rLat = restaurantLat as number;
        const cLng = customerLng as number;
        const cLat = customerLat as number;

        mapInstance = new maplibregl.Map({
          container: containerRef.current,
          style: styleUrl,
          center: [(rLng + cLng) / 2, (rLat + cLat) / 2],
          zoom: 13,
          cooperativeGestures: true,
          scrollZoom: false,
          attributionControl: false,
        });

        mapInstance.on('error', () => {
          if (!cancelled) {
            if (!warnedRef.current) {
              warnedRef.current = true;
              log.warn('MH-MAP-LOAD', { reason: 'maplibre_error' });
            }
            setMapFailed(true);
          }
        });

        mapInstance.on('load', () => {
          if (cancelled || !mapInstance) return;
          if (!isPhone && maplibregl.NavigationControl) {
            mapInstance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
          }

          mapInstance.addSource('mlohub-route', {
            type: 'geojson',
            data: {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [
                  [rLng, rLat],
                  [cLng, cLat],
                ],
              },
            },
          });

          mapInstance.addLayer({
            id: 'mlohub-route-line',
            type: 'line',
            source: 'mlohub-route',
            paint: {
              'line-color': colors.primary,
              'line-width': 4,
              'line-dasharray': [2, 1.5],
            },
          });

          const restPin = createPinEl(
            (restaurantName || 'M').slice(0, 1).toUpperCase(),
            colors.white,
            colors.primary,
            colors.primary
          );
          const custPin = createPinEl('⌂', colors.white, colors.success, colors.success);

          new maplibregl.Marker({ element: restPin }).setLngLat([rLng, rLat]).addTo(mapInstance);
          new maplibregl.Marker({ element: custPin }).setLngLat([cLng, cLat]).addTo(mapInstance);

          const minLng = Math.min(rLng, cLng);
          const maxLng = Math.max(rLng, cLng);
          const minLat = Math.min(rLat, cLat);
          const maxLat = Math.max(rLat, cLat);
          mapInstance.fitBounds(
            [
              [minLng, minLat],
              [maxLng, maxLat],
            ],
            { padding: 48, maxZoom: 15, duration: 0 }
          );
        });
      } catch (err) {
        if (!warnedRef.current) {
          warnedRef.current = true;
          log.warn('MH-MAP-LOAD', { reason: String((err as Error)?.message || err) });
        }
        if (!cancelled) setMapFailed(true);
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (mapInstance && typeof mapInstance.remove === 'function') {
        mapInstance.remove();
      }
    };
  }, [styleUrl, hasCoords, mapFailed, restaurantLat, restaurantLng, customerLat, customerLng, restaurantName, colors.primary, colors.success, isPhone]);

  if (!styleUrl || !hasCoords || mapFailed) {
    return (
      <TrackingRouteCard
        restaurantName={restaurantName}
        customerLabel={customerLabel}
        restaurantLat={restaurantLat}
        restaurantLng={restaurantLng}
        customerLat={customerLat}
        customerLng={customerLng}
        height={height}
      />
    );
  }

  return (
    <View
      style={[
        styles.wrap,
        { height, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
      ]}
    >
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100%' }}
        aria-label={`${restaurantName} delivery map`}
      />
      <View style={[styles.attribution, { backgroundColor: colors.card }]}>
        <Text style={[styles.attributionText, { color: colors.textSecondary }]}>{t('trackingMapAttribution')}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: Radii.lg,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  attribution: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
    opacity: 0.9,
  },
  attributionText: {
    ...Typography.caption,
  },
});
