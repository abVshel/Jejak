import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useAnimatedValue,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { withTimeout } from '@/lib/asyncTimeout';
import {
  calculateSequentialRouteDistanceKm,
  formatDistanceKm,
  hasValidCoordinates,
} from '@/lib/geo';
import { supabase } from '@/lib/supabase';
import { formatRelativeTime, useMinuteTick } from '@/lib/time';
import {
  formatCapsuleUnlockSchedule,
  getCleanSpotCaption,
  isMissingUnlockAtColumnError,
  isSpotLocked,
  resolveSpotUnlockAt,
} from '@/lib/timeCapsule';

interface MapSpotProfile {
  username: string | null;
  avatar_color: string | null;
}

interface MapSpotItem {
  id: string;
  party_id: string;
  user_id: string;
  place_name: string;
  caption: string | null;
  photo_url: string;
  category?: string | null;
  latitude: number;
  longitude: number;
  area_name: string | null;
  unlock_at?: string | null;
  created_at: string;
  profiles: MapSpotProfile | MapSpotProfile[] | null;
}

interface Coordinates {
  latitude: number;
  longitude: number;
}

interface InitialMapConfig extends Coordinates {
  zoom: number;
}

interface SpotCluster {
  id: string;
  latitude: number;
  longitude: number;
  spots: MapSpotItem[];
}

interface LeafletWebViewHandle {
  injectJavaScript: (script: string) => void;
  reload: () => void;
}

interface SerializedMapCluster {
  id: string;
  placeName: string;
  latitude: number;
  longitude: number;
  color: string;
  count: number;
}

type MapBridgeMessage =
  | { type: 'MAP_READY' }
  | { type: 'MAP_ERROR' }
  | { type: 'CLOSE_PREVIEW' }
  | { type: 'SELECT_SPOT'; spotId: string };

const DEFAULT_MALANG_CENTER: Coordinates = {
  latitude: -7.9666,
  longitude: 112.6326,
};

const INITIAL_SPOT_ZOOM = 15;
const DEFAULT_CITY_ZOOM = 13;
const FOCUSED_ZOOM = 16;
const CLUSTER_RADIUS_METERS = 35;
const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function getHaversineDistanceMeters(a: Coordinates, b: Coordinates): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);

  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Groups nearby spots within 35 meters using Haversine distance, anchored at
 * the newest spot's coordinates in each cluster.
 */
function groupSpotsIntoClusters(spots: MapSpotItem[]): SpotCluster[] {
  if (spots.length === 0) return [];

  const newestFirst = [...spots].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const clusters: SpotCluster[] = [];

  for (const spot of newestFirst) {
    const matchingCluster = clusters.find(
      (cluster) =>
        getHaversineDistanceMeters(cluster, spot) < CLUSTER_RADIUS_METERS
    );

    if (matchingCluster) {
      matchingCluster.spots.push(spot);
    } else {
      clusters.push({
        id: spot.id,
        latitude: spot.latitude,
        longitude: spot.longitude,
        spots: [spot],
      });
    }
  }

  return clusters;
}

function getSpotAuthor(spot: MapSpotItem): MapSpotProfile | null {
  if (!spot.profiles) return null;
  return Array.isArray(spot.profiles)
    ? (spot.profiles[0] ?? null)
    : spot.profiles;
}

function buildLeafletMapHtml(config: InitialMapConfig): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background-color: ${COLORS.background};
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
    }
    .leaflet-container {
      background: ${COLORS.background};
      outline: none;
    }
    .leaflet-tile-pane {
      filter: sepia(0.22) saturate(0.85) brightness(0.98);
    }
    .jejak-marker-wrapper {
      background: transparent;
      border: none;
      width: 0 !important;
      height: 0 !important;
      overflow: visible !important;
    }
    .jejak-marker-anchor {
      position: absolute;
      left: 0;
      bottom: 0;
      transform: translate(-50%, 0);
      display: flex;
      flex-direction: column;
      align-items: center;
      pointer-events: auto;
    }
    .jejak-pin {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 8px;
      border: 2px solid ${COLORS.ink};
      border-radius: 9px;
      box-shadow: 2px 2px 0 ${COLORS.ink};
      max-width: 168px;
      transition: transform 0.14s ease;
    }
    .jejak-pin--selected {
      transform: scale(1.08);
      border-width: 2.5px;
    }
    .jejak-pin-dot {
      width: 8px;
      height: 8px;
      min-width: 8px;
      border-radius: 999px;
      background: ${COLORS.surface};
      border: 1.5px solid ${COLORS.ink};
    }
    .jejak-pin--selected .jejak-pin-dot {
      background: ${COLORS.gold};
    }
    .jejak-pin-label {
      flex-shrink: 1;
      min-width: 0;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.3px;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      text-transform: uppercase;
    }
    .jejak-pin-badge {
      flex-shrink: 0;
      background: #E9B84A;
      color: ${COLORS.ink};
      border: 1.5px solid ${COLORS.ink};
      border-radius: 5px;
      padding: 1px 4px;
      font-size: 9.5px;
      font-weight: 900;
      line-height: 1.1;
    }
    .jejak-pin-stem {
      width: 9px;
      height: 9px;
      margin-top: -5px;
      border-right: 2px solid ${COLORS.ink};
      border-bottom: 2px solid ${COLORS.ink};
      transform: rotate(45deg);
    }
    .jejak-user-marker {
      background: transparent;
      border: none;
    }
    .jejak-user-outer {
      width: 24px;
      height: 24px;
      border-radius: 999px;
      background: rgba(107, 144, 128, 0.28);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .jejak-user-inner {
      width: 12px;
      height: 12px;
      border-radius: 999px;
      background: ${COLORS.secondary};
      border: 2px solid ${COLORS.ink};
      box-shadow: 1.5px 1.5px 0 ${COLORS.ink};
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    (function () {
      function sendToApp(payload) {
        if (
          window.ReactNativeWebView &&
          typeof window.ReactNativeWebView.postMessage === 'function'
        ) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      }

      if (typeof L === 'undefined') {
        sendToApp({ type: 'MAP_ERROR' });
        return;
      }

      function escapeHtml(text) {
        return String(text || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function safeColor(color) {
        var c = String(color || '').trim();
        return /^#[0-9A-Fa-f]{6}$/.test(c) ? c : '${COLORS.primary}';
      }

      function textColorForBg(bg) {
        return bg.toUpperCase() === '${COLORS.gold.toUpperCase()}'
          ? '${COLORS.ink}'
          : '${COLORS.surface}';
      }

      var map = L.map('map', {
        center: [${config.latitude}, ${config.longitude}],
        zoom: ${config.zoom},
        zoomControl: false,
        attributionControl: false
      });

      var OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
      var ARCGIS_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
      var hasSwitchedTileFallback = false;

      var activeTileLayer = L.tileLayer(OSM_TILE_URL, {
        maxZoom: 19
      });

      activeTileLayer.on('tileerror', function () {
        if (hasSwitchedTileFallback) return;
        hasSwitchedTileFallback = true;
        activeTileLayer.off('tileerror');
        map.removeLayer(activeTileLayer);
        activeTileLayer = L.tileLayer(ARCGIS_TILE_URL, {
          maxZoom: 19
        }).addTo(map);
      });

      activeTileLayer.addTo(map);

      var spotsLayer = L.layerGroup().addTo(map);
      var routeLayer = L.layerGroup().addTo(map);
      var markersById = {};
      var currentSpots = [];
      var selectedId = null;
      var userMarker = null;

      function applySelectedState(nextId) {
        selectedId = nextId || null;
        var ids = Object.keys(markersById);
        for (var i = 0; i < ids.length; i++) {
          var id = ids[i];
          var marker = markersById[id];
          var active = id === selectedId;
          marker.setZIndexOffset(active ? 1000 : 100);
          var el = marker.getElement();
          if (el) {
            var pinEl = el.querySelector('.jejak-pin');
            if (pinEl) {
              pinEl.classList.toggle('jejak-pin--selected', active);
            }
          }
        }
      }

      function renderSpots() {
        spotsLayer.clearLayers();
        markersById = {};

        for (var i = 0; i < currentSpots.length; i++) {
          (function (spot) {
            if (typeof spot.latitude !== 'number' || typeof spot.longitude !== 'number') {
              return;
            }
            var bg = safeColor(spot.color);
            var fg = textColorForBg(bg);
            var isSelected = spot.id === selectedId;
            var count = typeof spot.count === 'number' && spot.count > 1 ? spot.count : 1;
            var countBadgeHtml = count > 1
              ? '<span class="jejak-pin-badge">\u00D7' + count + '</span>'
              : '';

            var iconHtml =
              '<div class="jejak-marker-anchor">' +
                '<div class="jejak-pin' + (isSelected ? ' jejak-pin--selected' : '') + '" style="background:' + bg + ';color:' + fg + ';">' +
                  '<span class="jejak-pin-dot"></span>' +
                  '<span class="jejak-pin-label">' + escapeHtml(spot.placeName) + '</span>' +
                  countBadgeHtml +
                '</div>' +
                '<div class="jejak-pin-stem" style="background:' + bg + ';"></div>' +
              '</div>';

            var icon = L.divIcon({
              className: 'jejak-marker-wrapper',
              html: iconHtml,
              iconSize: [0, 0],
              iconAnchor: [0, 0]
            });

            var marker = L.marker([spot.latitude, spot.longitude], {
              icon: icon,
              zIndexOffset: isSelected ? 1000 : 100
            });

            marker.on('click', function (e) {
              if (e && e.originalEvent) {
                L.DomEvent.stop(e.originalEvent);
              }
              applySelectedState(spot.id);
              sendToApp({ type: 'SELECT_SPOT', spotId: spot.id });
            });

            markersById[spot.id] = marker;
            marker.addTo(spotsLayer);
          })(currentSpots[i]);
        }
      }

      map.on('click', function () {
        if (selectedId !== null) {
          applySelectedState(null);
        }
        sendToApp({ type: 'CLOSE_PREVIEW' });
      });

      window.__jejakMap = {
        setSpots: function (spots) {
          currentSpots = Array.isArray(spots) ? spots : [];
          if (selectedId !== null) {
            var stillExists = currentSpots.some(function (item) {
              return item.id === selectedId;
            });
            if (!stillExists) {
              selectedId = null;
            }
          }
          renderSpots();
        },
        setRoute: function (coords, shouldFit) {
          routeLayer.clearLayers();
          if (!Array.isArray(coords) || coords.length < 2) {
            return;
          }
          L.polyline(coords, {
            color: '#2C2520',
            weight: 6,
            opacity: 0.28,
            dashArray: '8, 6',
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          }).addTo(routeLayer);
          L.polyline(coords, {
            color: '#C85A48',
            weight: 3.5,
            opacity: 0.95,
            dashArray: '8, 6',
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          }).addTo(routeLayer);
          for (var i = 0; i < coords.length; i++) {
            var isEndpoint = i === 0 || i === coords.length - 1;
            L.circleMarker(coords[i], {
              radius: isEndpoint ? 5 : 3.5,
              color: '#2C2520',
              weight: 2,
              fillColor: i === 0 ? '#5B8A72' : '#E8B84B',
              fillOpacity: 1,
              interactive: false
            }).addTo(routeLayer);
          }
          if (shouldFit) {
            map.fitBounds(L.latLngBounds(coords), {
              padding: [64, 64],
              maxZoom: 15,
              animate: true
            });
          }
        },
        setSelectedSpot: function (nextSelectedId) {
          applySelectedState(nextSelectedId);
        },
        flyTo: function (lat, lng, nextZoom) {
          if (typeof lat !== 'number' || typeof lng !== 'number') return;
          map.flyTo(
            [lat, lng],
            typeof nextZoom === 'number' ? nextZoom : ${FOCUSED_ZOOM},
            { duration: 0.55 }
          );
        },
        setUserLocation: function (lat, lng) {
          if (typeof lat !== 'number' || typeof lng !== 'number') return;
          if (!userMarker) {
            var userIcon = L.divIcon({
              className: 'jejak-user-marker',
              html: '<div class="jejak-user-outer"><div class="jejak-user-inner"></div></div>',
              iconSize: [24, 24],
              iconAnchor: [12, 12]
            });
            userMarker = L.marker([lat, lng], {
              icon: userIcon,
              interactive: false,
              zIndexOffset: 500
            }).addTo(map);
          } else {
            userMarker.setLatLng([lat, lng]);
          }
        }
      };

      sendToApp({ type: 'MAP_READY' });
    })();
  </script>
</body>
</html>`;
}

const STATIC_LEAFLET_HTML = buildLeafletMapHtml({
  latitude: DEFAULT_MALANG_CENTER.latitude,
  longitude: DEFAULT_MALANG_CENTER.longitude,
  zoom: DEFAULT_CITY_ZOOM,
});

const MAP_SPOTS_SELECT_WITH_CAPSULE =
  'id, party_id, user_id, place_name, caption, photo_url, category, latitude, longitude, area_name, unlock_at, created_at, profiles(username, avatar_color)';

const MAP_SPOTS_SELECT_LEGACY =
  'id, party_id, user_id, place_name, caption, photo_url, category, latitude, longitude, area_name, created_at, profiles(username, avatar_color)';

async function fetchPartyMapSpots(partyId: string): Promise<{
  spots: MapSpotItem[];
  hasError: boolean;
}> {
  let { data, error } = await supabase
    .from('spots')
    .select(MAP_SPOTS_SELECT_WITH_CAPSULE)
    .eq('party_id', partyId)
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .order('created_at', { ascending: false });

  if (error && isMissingUnlockAtColumnError(error)) {
    const fallback = await supabase
      .from('spots')
      .select(MAP_SPOTS_SELECT_LEGACY)
      .eq('party_id', partyId)
      .not('latitude', 'is', null)
      .not('longitude', 'is', null)
      .order('created_at', { ascending: false });
    data = (fallback.data ?? []).map((row) => ({
      ...row,
      unlock_at: null,
    })) as unknown as typeof data;
    error = fallback.error;
  }

  if (error || !data) {
    return { spots: [], hasError: Boolean(error) };
  }

  const validSpots = (data as Partial<MapSpotItem>[]).filter(
    (item): item is MapSpotItem =>
      typeof item.id === 'string' &&
      typeof item.latitude === 'number' &&
      Number.isFinite(item.latitude) &&
      typeof item.longitude === 'number' &&
      Number.isFinite(item.longitude)
  );

  return { spots: validSpots, hasError: false };
}

async function fetchUserCoordinates(
  requestPermission: boolean
): Promise<Coordinates | null> {
  try {
    const perm = requestPermission
      ? await Location.requestForegroundPermissionsAsync()
      : await Location.getForegroundPermissionsAsync();

    if (perm.status !== 'granted') {
      return null;
    }

    const lastKnown = await Location.getLastKnownPositionAsync({
      maxAge: 180_000,
    });
    if (lastKnown) {
      return {
        latitude: lastKnown.coords.latitude,
        longitude: lastKnown.coords.longitude,
      };
    }

    const current = await withTimeout(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }),
      10_000,
      'GPS timeout'
    );

    return {
      latitude: current.coords.latitude,
      longitude: current.coords.longitude,
    };
  } catch {
    return null;
  }
}

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const router = useRouter();
  const { showAlert } = useAlert();
  const { party } = useAuth();
  const partyId = party?.id ?? null;
  const nowMs = useMinuteTick();

  const webViewRef = useRef<LeafletWebViewHandle | null>(null);
  const carouselRef = useRef<FlatList<MapSpotItem> | null>(null);
  const loadedPartyIdRef = useRef<string | null>(null);
  const lastLatestSpotIdRef = useRef<string | null>(null);
  const hasInitialFlyRef = useRef(false);
  const latestBridgeStateRef = useRef<{
    clusters: SerializedMapCluster[];
    routeCoords: [number, number][];
    selectedKey: string | null;
    userCoords: Coordinates | null;
    initialCenter: InitialMapConfig | null;
  }>({
    clusters: [],
    routeCoords: [],
    selectedKey: null,
    userCoords: null,
    initialCenter: null,
  });

  const [spots, setSpots] = useState<MapSpotItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [routeEnabled, setRouteEnabled] = useState(false);
  const [isMapReady, setIsMapReady] = useState(false);
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(
    null
  );
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [measuredCarouselWidth, setMeasuredCarouselWidth] = useState<
    number | null
  >(null);
  const [userCoords, setUserCoords] = useState<Coordinates | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);
  const [mapNotice, setMapNotice] = useState<string | null>(null);

  const cardTranslateY = useAnimatedValue(240);
  const cardOpacity = useAnimatedValue(0);

  const customCategories = useMemo(
    () => party?.custom_categories ?? [],
    [party?.custom_categories]
  );

  const activeSelectedCategory = useMemo(
    () =>
      selectedCategory &&
      customCategories.some((item) => item.id === selectedCategory)
        ? selectedCategory
        : null,
    [selectedCategory, customCategories]
  );

  const filteredSpots = useMemo(() => {
    if (!activeSelectedCategory) return spots;
    return spots.filter((spot) => spot.category === activeSelectedCategory);
  }, [spots, activeSelectedCategory]);

  const spotClusters = useMemo(
    () => groupSpotsIntoClusters(filteredSpots),
    [filteredSpots]
  );

  const chronologicalRouteSpots = useMemo(() => {
    return filteredSpots
      .filter(
        (spot) =>
          !isSpotLocked(resolveSpotUnlockAt(spot), nowMs) &&
          hasValidCoordinates(spot.latitude, spot.longitude)
      )
      .sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
  }, [filteredSpots, nowMs]);

  const hasRouteData = chronologicalRouteSpots.length >= 2;
  const routeCoordinates = useMemo<[number, number][]>(
    () =>
      routeEnabled && hasRouteData
        ? chronologicalRouteSpots.map((spot) => [spot.latitude, spot.longitude])
        : [],
    [routeEnabled, hasRouteData, chronologicalRouteSpots]
  );
  const routeDistanceKm = useMemo(
    () =>
      hasRouteData
        ? calculateSequentialRouteDistanceKm(chronologicalRouteSpots)
        : 0,
    [hasRouteData, chronologicalRouteSpots]
  );
  const serializedClusters = useMemo<SerializedMapCluster[]>(
    () =>
      spotClusters.map((cluster) => {
        const leadSpot = cluster.spots[0];
        const author = getSpotAuthor(leadSpot);
        const leadLocked = isSpotLocked(resolveSpotUnlockAt(leadSpot), nowMs);
        return {
          id: cluster.id,
          placeName: leadLocked ? 'Kapsul Waktu Rahasia' : leadSpot.place_name,
          latitude: cluster.latitude,
          longitude: cluster.longitude,
          color: leadLocked
            ? '#E8B84B'
            : author?.avatar_color || COLORS.primary,
          count: cluster.spots.length,
        };
      }),
    [spotClusters, nowMs]
  );
  const selectedCluster = useMemo(
    () =>
      spotClusters.find((cluster) => cluster.id === selectedClusterId) ?? null,
    [spotClusters, selectedClusterId]
  );

  const carouselWidth =
    measuredCarouselWidth ?? Math.max(240, windowWidth - 60);
  const selectedClusterKey = selectedCluster?.id ?? null;
  const clusterSpots = selectedCluster?.spots ?? [];
  const safeSlideIndex =
    clusterSpots.length > 0
      ? Math.min(activeSlideIndex, clusterSpots.length - 1)
      : 0;
  const activeSpot = clusterSpots[safeSlideIndex] ?? null;
  const activeSpotUnlockAt = activeSpot ? resolveSpotUnlockAt(activeSpot) : null;
  const isActiveSpotLocked = activeSpot
    ? isSpotLocked(activeSpotUnlockAt, nowMs)
    : false;

  const runMapScript = useCallback((scriptBody: string) => {
    webViewRef.current?.injectJavaScript(`(function(){${scriptBody}})();true;`);
  }, []);

  const pushLatestStateToWebView = useCallback(
    (flyToInitialIfNeeded: boolean) => {
      const state = latestBridgeStateRef.current;
      const parts = [
        'if(window.__jejakMap){',
        `window.__jejakMap.setSpots(${JSON.stringify(state.clusters)});`,
        `window.__jejakMap.setRoute(${JSON.stringify(state.routeCoords)},false);`,
        `window.__jejakMap.setSelectedSpot(${JSON.stringify(state.selectedKey)});`,
      ];

      if (state.userCoords) {
        parts.push(
          `window.__jejakMap.setUserLocation(${state.userCoords.latitude},${state.userCoords.longitude});`
        );
      }

      if (flyToInitialIfNeeded && state.initialCenter) {
        hasInitialFlyRef.current = true;
        parts.push(
          `window.__jejakMap.flyTo(${state.initialCenter.latitude},${state.initialCenter.longitude},${state.initialCenter.zoom});`
        );
      }

      parts.push('}');
      runMapScript(parts.join(''));
    },
    [runMapScript]
  );

  useFocusEffect(
    useCallback(() => {
      if (!partyId) {
        loadedPartyIdRef.current = null;
        lastLatestSpotIdRef.current = null;
        hasInitialFlyRef.current = false;
        setSpots([]);
        setSelectedClusterId(null);
        setSelectedCategory(null);
        setActiveSlideIndex(0);
        return;
      }

      let cancelled = false;
      const isPartyChange = loadedPartyIdRef.current !== partyId;
      if (isPartyChange) {
        loadedPartyIdRef.current = partyId;
        lastLatestSpotIdRef.current = null;
        hasInitialFlyRef.current = false;
        setSpots([]);
        setSelectedClusterId(null);
        setSelectedCategory(null);
        setActiveSlideIndex(0);
      }

      void (async () => {
        const [{ spots: nextSpots, hasError }, nextUserCoords] =
          await Promise.all([
            fetchPartyMapSpots(partyId),
            fetchUserCoordinates(true),
          ]);

        if (cancelled) return;

        if (nextUserCoords) {
          setUserCoords(nextUserCoords);
        }

        if (hasError) {
          setMapNotice(
            'Gagal memuat pin peta. Coba pindah tab lalu buka lagi.'
          );
        } else {
          setMapNotice(null);
          setSpots(nextSpots);
        }

        const latestSpot = nextSpots[0] ?? null;
        if (latestSpot) {
          latestBridgeStateRef.current.initialCenter = {
            latitude: latestSpot.latitude,
            longitude: latestSpot.longitude,
            zoom: INITIAL_SPOT_ZOOM,
          };
        } else if (nextUserCoords) {
          latestBridgeStateRef.current.initialCenter = {
            latitude: nextUserCoords.latitude,
            longitude: nextUserCoords.longitude,
            zoom: INITIAL_SPOT_ZOOM,
          };
        } else {
          latestBridgeStateRef.current.initialCenter = {
            latitude: DEFAULT_MALANG_CENTER.latitude,
            longitude: DEFAULT_MALANG_CENTER.longitude,
            zoom: DEFAULT_CITY_ZOOM,
          };
        }

        if (
          latestSpot &&
          latestSpot.id !== lastLatestSpotIdRef.current
        ) {
          lastLatestSpotIdRef.current = latestSpot.id;
          hasInitialFlyRef.current = true;
          runMapScript(
            `window.__jejakMap&&window.__jejakMap.flyTo(${latestSpot.latitude},${latestSpot.longitude},${INITIAL_SPOT_ZOOM});`
          );
        } else if (
          !hasInitialFlyRef.current &&
          latestBridgeStateRef.current.initialCenter
        ) {
          const target = latestBridgeStateRef.current.initialCenter;
          hasInitialFlyRef.current = true;
          runMapScript(
            `window.__jejakMap&&window.__jejakMap.flyTo(${target.latitude},${target.longitude},${target.zoom});`
          );
        }

        setSelectedClusterId((currentId) => {
          if (!currentId) return null;
          const nextClusters = groupSpotsIntoClusters(nextSpots);
          const matching = nextClusters.find(
            (cluster) =>
              cluster.id === currentId ||
              cluster.spots.some((item) => item.id === currentId)
          );
          return matching?.id ?? null;
        });
      })();

      return () => {
        cancelled = true;
      };
    }, [partyId, runMapScript])
  );

  useEffect(() => {
    latestBridgeStateRef.current.clusters = serializedClusters;
    if (!isMapReady) return;
    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setSpots(${JSON.stringify(serializedClusters)});`
    );
  }, [isMapReady, serializedClusters, runMapScript]);

  useEffect(() => {
    latestBridgeStateRef.current.routeCoords = routeCoordinates;
    if (!isMapReady) return;
    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setRoute(${JSON.stringify(routeCoordinates)},false);`
    );
  }, [isMapReady, routeCoordinates, runMapScript]);

  useEffect(() => {
    latestBridgeStateRef.current.selectedKey = selectedClusterKey;
    if (!isMapReady) return;
    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setSelectedSpot(${JSON.stringify(selectedClusterKey)});`
    );
  }, [isMapReady, selectedClusterKey, runMapScript]);

  useEffect(() => {
    latestBridgeStateRef.current.userCoords = userCoords;
    if (!isMapReady || !userCoords) return;
    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setUserLocation(${userCoords.latitude},${userCoords.longitude});`
    );
  }, [isMapReady, userCoords, runMapScript]);

  useEffect(() => {
    if (!selectedClusterKey) return;

    cardTranslateY.setValue(240);
    cardOpacity.setValue(0);

    const cardAnimation = Animated.parallel([
      Animated.spring(cardTranslateY, {
        toValue: 0,
        useNativeDriver: Platform.OS !== 'web',
        speed: 22,
        bounciness: 8,
      }),
      Animated.timing(cardOpacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]);

    cardAnimation.start();
    return () => {
      cardAnimation.stop();
    };
  }, [selectedClusterKey, cardTranslateY, cardOpacity]);

  const handleSelectCategory = useCallback(
    (nextCategory: string | null) => {
      if (activeSelectedCategory === nextCategory) return;
      void Haptics.selectionAsync().catch(() => {});
      setSelectedCategory(nextCategory);
      setSelectedClusterId(null);
      setActiveSlideIndex(0);
    },
    [activeSelectedCategory]
  );

  const handleToggleRoute = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    setRouteEnabled((prev) => {
      const next = !prev;
      if (next && chronologicalRouteSpots.length >= 2 && isMapReady) {
        const nextCoords = chronologicalRouteSpots.map((spot) => [
          spot.latitude,
          spot.longitude,
        ]);
        runMapScript(
          `window.__jejakMap&&window.__jejakMap.setRoute(${JSON.stringify(nextCoords)},true);`
        );
      }
      return next;
    });
  }, [chronologicalRouteSpots, isMapReady, runMapScript]);

  const handleClosePreview = () => {
    if (!selectedClusterId) return;
    setSelectedClusterId(null);
    setActiveSlideIndex(0);
  };

  const handleStepSlide = useCallback(
    (nextIndex: number) => {
      if (clusterSpots.length <= 1) return;
      const clamped = Math.max(
        0,
        Math.min(clusterSpots.length - 1, nextIndex)
      );
      if (clamped === safeSlideIndex) return;

      void Haptics.selectionAsync().catch(() => {});
      setActiveSlideIndex(clamped);
      carouselRef.current?.scrollToIndex({
        index: clamped,
        animated: true,
      });
    },
    [clusterSpots.length, safeSlideIndex]
  );

  const handleCarouselMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (carouselWidth <= 0 || clusterSpots.length <= 1) return;
      const rawIndex = Math.round(
        event.nativeEvent.contentOffset.x / carouselWidth
      );
      const clamped = Math.max(
        0,
        Math.min(clusterSpots.length - 1, rawIndex)
      );
      if (clamped !== safeSlideIndex) {
        void Haptics.selectionAsync().catch(() => {});
        setActiveSlideIndex(clamped);
      }
    },
    [carouselWidth, clusterSpots.length, safeSlideIndex]
  );

  const handleOpenInMaps = useCallback(async () => {
    if (!activeSpot || isActiveSpotLocked) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${activeSpot.latitude},${activeSpot.longitude}`;
    try {
      await Linking.openURL(mapsUrl);
    } catch {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Gagal Membuka Peta',
        message: 'Aplikasi peta tidak bisa dibuka di perangkat ini.',
      });
    }
  }, [activeSpot, isActiveSpotLocked, showAlert]);

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as MapBridgeMessage;

      if (message.type === 'MAP_READY') {
        setIsMapReady(true);
        pushLatestStateToWebView(!hasInitialFlyRef.current);
        return;
      }

      if (message.type === 'MAP_ERROR') {
        setMapNotice('Peta belum bisa dimuat. Periksa koneksi internetmu ya.');
        return;
      }

      if (message.type === 'CLOSE_PREVIEW') {
        handleClosePreview();
        return;
      }

      if (message.type === 'SELECT_SPOT' && typeof message.spotId === 'string') {
        const targetCluster = spotClusters.find(
          (cluster) =>
            cluster.id === message.spotId ||
            cluster.spots.some((item) => item.id === message.spotId)
        );
        if (!targetCluster) return;

        void Haptics.selectionAsync().catch(() => {});
        setMapNotice(null);
        setActiveSlideIndex(0);
        setSelectedClusterId(targetCluster.id);

        runMapScript(
          `window.__jejakMap&&window.__jejakMap.flyTo(${targetCluster.latitude},${targetCluster.longitude},${FOCUSED_ZOOM});`
        );
      }
    } catch {
      // Abaikan pesan yang bukan JSON bridge peta.
    }
  };

  const handleCenterOnUser = async () => {
    if (locatingUser) return;

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setLocatingUser(true);
    setMapNotice(null);

    try {
      const { status, canAskAgain } =
        await Location.requestForegroundPermissionsAsync();

      if (status !== 'granted') {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning
        ).catch(() => {});

        if (!canAskAgain) {
          showAlert({
            title: 'Izin Lokasi Dimatikan',
            message:
              'Nyalakan izin lokasi di pengaturan HP supaya peta bisa menuju posisimu.',
            buttons: [
              { text: 'Nanti', style: 'cancel' },
              {
                text: 'Buka Pengaturan',
                onPress: () => {
                  void Linking.openSettings();
                },
              },
            ],
          });
          setMapNotice(
            'Nyalakan izin lokasi di Pengaturan HP untuk melihat posisimu.'
          );
        } else {
          setMapNotice(
            'Izin lokasi dibutuhkan untuk menampilkan posisimu saat ini.'
          );
        }
        return;
      }

      const current = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
        10_000,
        'GPS timeout'
      );

      const nextCoords: Coordinates = {
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      };

      setUserCoords(nextCoords);
      runMapScript(
        `if(window.__jejakMap){window.__jejakMap.setUserLocation(${nextCoords.latitude},${nextCoords.longitude});window.__jejakMap.flyTo(${nextCoords.latitude},${nextCoords.longitude},${FOCUSED_ZOOM});}`
      );
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      setMapNotice('Posisimu belum terbaca. Pastikan GPS aktif ya.');
    } finally {
      setLocatingUser(false);
    }
  };

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.container, styles.webFallbackContainer]}>
        <RetroCard style={styles.emptyCard}>
          <View style={styles.emptyBody}>
            <Text style={styles.emptyTitle}>PETA JEJAK</Text>
            <Text style={styles.emptyText}>
              Peta interaktif paling nyaman dibuka lewat aplikasi HP Android atau
              iOS.
            </Text>
          </View>
        </RetroCard>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef as unknown as Ref<never>}
        style={styles.map}
        originWhitelist={['*']}
        source={{ html: STATIC_LEAFLET_HTML }}
        applicationNameForUserAgent="Jejak/1.0"
        javaScriptEnabled
        domStorageEnabled
        mixedContentMode="compatibility"
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        onLoadEnd={() => {
          setIsMapReady(true);
          pushLatestStateToWebView(!hasInitialFlyRef.current);
        }}
        onRenderProcessGone={() => {
          setIsMapReady(false);
          hasInitialFlyRef.current = false;
          webViewRef.current?.reload();
        }}
        onContentProcessDidTerminate={() => {
          setIsMapReady(false);
          hasInitialFlyRef.current = false;
          webViewRef.current?.reload();
        }}
        onMessage={handleWebViewMessage}
        onError={() =>
          setMapNotice('Peta belum bisa dimuat. Periksa koneksi internetmu ya.')
        }
      />

      <View
        pointerEvents="box-none"
        style={[styles.topControlsStack, { top: insets.top + 12 }]}
      >
        <View pointerEvents="box-none" style={styles.topOverlay}>
          <View style={styles.titlePillWrapper}>
            <View pointerEvents="none" style={styles.pillShadow} />
            <View style={styles.titlePill}>
              <Text style={styles.titlePillText}>PETA JEJAK</Text>
              <View style={styles.spotCountChip}>
                <Text style={styles.spotCountText}>
                  {filteredSpots.length} SPOT
                </Text>
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => void handleCenterOnUser()}
            disabled={locatingUser}
            accessibilityRole="button"
            accessibilityLabel="Pusatkan ke lokasiku"
            style={styles.locateButtonWrapper}
          >
            {({ pressed }) => (
              <>
                <View pointerEvents="none" style={styles.pillShadow} />
                <View
                  style={[
                    styles.locateButtonFace,
                    pressed && styles.locateButtonPressed,
                  ]}
                >
                  {locatingUser ? (
                    <ActivityIndicator size="small" color={COLORS.ink} />
                  ) : null}
                  <Text style={styles.locateButtonText}>📍 Lokasiku</Text>
                </View>
              </>
            )}
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryFilterRow}
        >
          <Pressable
            onPress={handleToggleRoute}
            accessibilityRole="button"
            accessibilityLabel={
              routeEnabled
                ? 'Matikan garis rute antar-spot'
                : 'Aktifkan garis rute antar-spot'
            }
            style={({ pressed }) => [
              styles.routeToggleChip,
              routeEnabled && styles.routeToggleChipActive,
              pressed && styles.closeButtonPressed,
            ]}
          >
            <Ionicons
              name="trail-sign-outline"
              size={13}
              color={routeEnabled ? '#FFFDF8' : COLORS.ink}
            />
            <Text
              style={[
                styles.routeToggleText,
                routeEnabled && styles.routeToggleTextActive,
              ]}
            >
              {routeEnabled ? 'RUTE: ON' : 'RUTE: OFF'}
            </Text>
          </Pressable>

          {customCategories.length > 0 ? (
            <>
              <Pressable
                onPress={() => handleSelectCategory(null)}
                accessibilityRole="button"
                accessibilityLabel="Tampilkan semua kategori"
                style={({ pressed }) => [
                  styles.categoryFilterChip,
                  activeSelectedCategory === null &&
                    styles.categoryFilterChipActive,
                  pressed && styles.closeButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.categoryFilterText,
                    activeSelectedCategory === null &&
                      styles.categoryFilterTextActive,
                  ]}
                >
                  SEMUA
                </Text>
              </Pressable>

              {customCategories.map((category) => {
                const isActive = activeSelectedCategory === category.id;
                return (
                  <Pressable
                    key={category.id}
                    onPress={() => handleSelectCategory(category.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Filter kategori ${category.label}`}
                    style={({ pressed }) => [
                      styles.categoryFilterChip,
                      isActive && styles.categoryFilterChipActive,
                      pressed && styles.closeButtonPressed,
                    ]}
                  >
                    <Text style={styles.categoryFilterEmoji}>
                      {category.emoji}
                    </Text>
                    <Text
                      style={[
                        styles.categoryFilterText,
                        isActive && styles.categoryFilterTextActive,
                      ]}
                    >
                      {category.label}
                    </Text>
                  </Pressable>
                );
              })}
            </>
          ) : null}
        </ScrollView>

        {routeEnabled ? (
          <View pointerEvents="none" style={styles.routeSummaryRow}>
            <View style={styles.routeSummaryWrapper}>
              <View pointerEvents="none" style={styles.pillShadow} />
              <View style={styles.routeSummaryPill}>
                <Ionicons name="navigate" size={12} color="#C85A48" />
                <Text style={styles.routeSummaryText} numberOfLines={1}>
                  {hasRouteData
                    ? `Jejak Rute: ${formatDistanceKm(routeDistanceKm)} • ${chronologicalRouteSpots.length} Titik`
                    : 'Minimal 2 spot terbuka untuk menampilkan rute'}
                </Text>
              </View>
            </View>
          </View>
        ) : null}
      </View>

      {mapNotice ? (
        <View
          pointerEvents="none"
          style={[
            styles.noticeContainer,
            { top: insets.top + (routeEnabled ? 148 : 108) },
          ]}
        >
          <View style={styles.noticePill}>
            <Text style={styles.noticeText}>{mapNotice}</Text>
          </View>
        </View>
      ) : null}

      {selectedCluster && activeSpot ? (
        <Animated.View
          style={[
            styles.bottomSheetContainer,
            {
              opacity: cardOpacity,
              transform: [{ translateY: cardTranslateY }],
            },
          ]}
        >
          <RetroCard style={styles.previewCard}>
            <View style={styles.previewTopBar}>
              {clusterSpots.length > 1 ? (
                <View style={styles.carouselStepper}>
                  <Pressable
                    onPress={() => handleStepSlide(safeSlideIndex - 1)}
                    disabled={safeSlideIndex === 0}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Spot sebelumnya"
                    style={({ pressed }) => [
                      styles.stepButton,
                      safeSlideIndex === 0 && styles.stepButtonDisabled,
                      pressed && safeSlideIndex > 0 && styles.closeButtonPressed,
                    ]}
                  >
                    <Text style={styles.stepButtonText}>{'<'}</Text>
                  </Pressable>

                  <Text style={styles.stepCounterText}>
                    {safeSlideIndex + 1} / {clusterSpots.length}
                  </Text>

                  <Pressable
                    onPress={() => handleStepSlide(safeSlideIndex + 1)}
                    disabled={safeSlideIndex >= clusterSpots.length - 1}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Spot berikutnya"
                    style={({ pressed }) => [
                      styles.stepButton,
                      safeSlideIndex >= clusterSpots.length - 1 &&
                        styles.stepButtonDisabled,
                      pressed &&
                        safeSlideIndex < clusterSpots.length - 1 &&
                        styles.closeButtonPressed,
                    ]}
                  >
                    <Text style={styles.stepButtonText}>{'>'}</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.singleSpotTag}>
                  <Text style={styles.singleSpotTagText}>DETAIL SPOT</Text>
                </View>
              )}

              <Pressable
                onPress={handleClosePreview}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Tutup pratinjau"
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && styles.closeButtonPressed,
                ]}
              >
                <Text style={styles.closeButtonText}>✕</Text>
              </Pressable>
            </View>

            <View
              style={styles.carouselViewport}
              onLayout={(event) => {
                const measured = Math.round(event.nativeEvent.layout.width);
                if (measured > 0 && measured !== measuredCarouselWidth) {
                  setMeasuredCarouselWidth(measured);
                }
              }}
            >
              <FlatList
                key={selectedCluster.id}
                ref={carouselRef}
                data={clusterSpots}
                extraData={nowMs}
                keyExtractor={(item) => item.id}
                horizontal
                pagingEnabled
                decelerationRate="fast"
                bounces={false}
                showsHorizontalScrollIndicator={false}
                getItemLayout={(_, index) => ({
                  length: carouselWidth,
                  offset: carouselWidth * index,
                  index,
                })}
                onMomentumScrollEnd={handleCarouselMomentumEnd}
                renderItem={({ item }) => {
                  const slideAuthor = getSpotAuthor(item);
                  const slideAuthorName =
                    slideAuthor?.username?.trim() || 'Penjelajah';
                  const slideAvatarColor =
                    slideAuthor?.avatar_color || COLORS.primary;
                  const slideUnlockAt = resolveSpotUnlockAt(item);
                  const slideLocked = isSpotLocked(slideUnlockAt, nowMs);
                  const slideCaption = slideLocked
                    ? slideUnlockAt
                      ? formatCapsuleUnlockSchedule(slideUnlockAt, nowMs)
                      : 'Terkunci'
                    : getCleanSpotCaption(item.caption);

                  return (
                    <View
                      style={[styles.previewSlide, { width: carouselWidth }]}
                    >
                      <View style={styles.previewRow}>
                        {slideLocked ? (
                          <View style={styles.previewLockedThumb}>
                            <View style={styles.previewLockedInner}>
                              <Text style={styles.previewLockedIcon}>⏳</Text>
                              <Text style={styles.previewLockedBadge}>
                                KAPSUL
                              </Text>
                            </View>
                          </View>
                        ) : (
                          <FilteredSpotImage
                            uri={item.photo_url}
                            style={styles.previewThumb}
                            contentFit="cover"
                            transition={180}
                          />
                        )}

                        <View style={styles.previewInfo}>
                          <Text style={styles.previewTitle} numberOfLines={1}>
                            {slideLocked
                              ? 'Kapsul Waktu Rahasia'
                              : item.place_name}
                          </Text>

                          {slideLocked ? (
                            <Text style={styles.previewLockedArea} numberOfLines={1}>
                              🔒 Foto & lokasi masih disegel
                            </Text>
                          ) : item.area_name ? (
                            <Text style={styles.previewArea} numberOfLines={1}>
                              📍 {item.area_name}
                            </Text>
                          ) : null}

                          {slideCaption.length > 0 ? (
                            <Text
                              style={styles.previewCaption}
                              numberOfLines={2}
                            >
                              {slideCaption}
                            </Text>
                          ) : null}

                          <View style={styles.previewMetaRow}>
                            <View
                              style={[
                                styles.previewAuthorDot,
                                {
                                  backgroundColor: slideLocked
                                    ? '#E8B84B'
                                    : slideAvatarColor,
                                },
                              ]}
                            />
                            <Text
                              style={styles.previewMetaText}
                              numberOfLines={1}
                            >
                              {slideAuthorName} •{' '}
                              {slideLocked
                                ? 'Kapsul Waktu'
                                : formatRelativeTime(item.created_at, nowMs)}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>
                  );
                }}
              />
            </View>

            {clusterSpots.length > 1 ? (
              <View style={styles.dotIndicatorRow}>
                {clusterSpots.map((spotItem, index) => {
                  const isActiveDot = index === safeSlideIndex;
                  return (
                    <Pressable
                      key={spotItem.id}
                      onPress={() => handleStepSlide(index)}
                      hitSlop={4}
                      accessibilityRole="button"
                      accessibilityLabel={`Lihat spot ke ${index + 1}`}
                      style={[
                        styles.carouselDot,
                        isActiveDot && styles.carouselDotActive,
                      ]}
                    />
                  );
                })}
              </View>
            ) : null}

            {isActiveSpotLocked ? (
              <View style={styles.lockedMapsNotice}>
                <Text
                  style={styles.lockedMapsNoticeText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                >
                  ⏳ TERKUNCI • DIBUKA SAAT WAKTUNYA TIBA
                </Text>
              </View>
            ) : (
              <Pressable
                onPress={() => void handleOpenInMaps()}
                accessibilityRole="button"
                accessibilityLabel={`Buka lokasi ${activeSpot.place_name} di Maps`}
                style={({ pressed }) => [
                  styles.openMapsButton,
                  pressed && styles.openMapsButtonPressed,
                ]}
              >
                <SymbolView
                  name={{
                    ios: 'location.fill',
                    android: 'directions',
                    web: 'directions',
                  }}
                  size={15}
                  tintColor={COLORS.ink}
                />
                <Text style={styles.openMapsButtonText}>BUKA DI MAPS</Text>
              </Pressable>
            )}
          </RetroCard>
        </Animated.View>
      ) : filteredSpots.length === 0 ? (
        <View style={styles.bottomSheetContainer}>
          <RetroCard style={styles.emptyCard}>
            <View style={styles.emptyBody}>
              <Text style={styles.emptyText}>
                {activeSelectedCategory
                  ? 'Belum ada spot untuk kategori ini.'
                  : 'Peta masih kosong. Jepret tempat nongkrong pertamamu untuk membuka wilayah baru!'}
              </Text>
              <RetroButton
                title={activeSelectedCategory ? 'LIHAT SEMUA' : 'JEPRET SEKARANG'}
                onPress={() => {
                  if (activeSelectedCategory) {
                    handleSelectCategory(null);
                  } else {
                    router.navigate('/capture');
                  }
                }}
                variant={activeSelectedCategory ? 'gold' : 'primary'}
                size="sm"
                style={styles.emptyButton}
              />
            </View>
          </RetroCard>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  webFallbackContainer: {
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  map: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  topControlsStack: {
    position: 'absolute',
    left: 14,
    right: 14,
    gap: 8,
  },
  topOverlay: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  categoryFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 1,
  },
  categoryFilterChip: {
    flexDirection: 'row',
    gap: 5,
    backgroundColor: 'rgba(255, 253, 249, 0.95)',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryFilterChipActive: {
    backgroundColor: '#E9B84A',
  },
  categoryFilterText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  categoryFilterTextActive: {
    color: COLORS.ink,
  },
  categoryFilterEmoji: {
    fontSize: 14,
    lineHeight: 17,
  },
  routeToggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 253, 249, 0.96)',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  routeToggleChipActive: {
    backgroundColor: '#C85A48',
  },
  routeToggleText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  routeToggleTextActive: {
    color: '#FFFDF8',
  },
  routeSummaryRow: {
    alignItems: 'flex-start',
  },
  routeSummaryWrapper: {
    position: 'relative',
    paddingRight: 3,
    paddingBottom: 3,
    maxWidth: '100%',
  },
  routeSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FAF6EE',
    borderWidth: 2,
    borderColor: '#2C2520',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  routeSummaryText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: '#2C2520',
    flexShrink: 1,
  },
  titlePillWrapper: {
    flexShrink: 1,
    position: 'relative',
    paddingRight: 3,
    paddingBottom: 3,
  },
  pillShadow: {
    position: 'absolute',
    top: 3,
    left: 3,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 10,
  },
  titlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  titlePillText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 12,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  spotCountChip: {
    backgroundColor: COLORS.secondary,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  spotCountText: {
    fontFamily: FONTS.monoBold,
    fontSize: 10,
    color: COLORS.surface,
  },
  locateButtonWrapper: {
    flexShrink: 0,
    position: 'relative',
    paddingRight: 3,
    paddingBottom: 3,
  },
  locateButtonFace: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.gold,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  locateButtonPressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  locateButtonText: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  noticeContainer: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
  },
  noticePill: {
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.ink,
    textAlign: 'center',
  },
  bottomSheetContainer: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
  },
  previewCard: {
    width: '100%',
    padding: 12,
    gap: 9,
  },
  previewTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  singleSpotTag: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  singleSpotTagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  carouselStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepButton: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonDisabled: {
    backgroundColor: COLORS.surfaceMuted,
    opacity: 0.45,
  },
  stepButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 12,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  stepCounterText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    minWidth: 42,
    textAlign: 'center',
    includeFontPadding: false,
  },
  carouselViewport: {
    width: '100%',
    overflow: 'hidden',
  },
  previewSlide: {
    justifyContent: 'center',
  },
  previewRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'stretch',
  },
  previewThumb: {
    width: 92,
    height: 92,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surfaceMuted,
  },
  previewLockedThumb: {
    width: 92,
    height: 92,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#2C2520',
    backgroundColor: '#2C2520',
    padding: 4,
  },
  previewLockedInner: {
    flex: 1,
    borderRadius: 5,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: 'rgba(232, 184, 75, 0.55)',
    backgroundColor: '#1E1815',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  previewLockedIcon: {
    fontSize: 22,
  },
  previewLockedBadge: {
    fontFamily: FONTS.pixelBold,
    fontSize: 7.5,
    color: '#E8B84B',
    includeFontPadding: false,
  },
  previewLockedArea: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  previewInfo: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  previewTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  dotIndicatorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  carouselDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  carouselDotActive: {
    width: 18,
    backgroundColor: '#E9B84A',
  },
  closeButton: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonPressed: {
    opacity: 0.7,
  },
  closeButtonText: {
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  previewArea: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.secondary,
  },
  previewCaption: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.ink,
  },
  previewMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  previewAuthorDot: {
    width: 9,
    height: 9,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  previewMetaText: {
    flex: 1,
    fontFamily: FONTS.mono,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  openMapsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#E9B84A',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  openMapsButtonPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },
  openMapsButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  lockedMapsNotice: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2C2520',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  lockedMapsNoticeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 9,
    color: '#E8B84B',
    includeFontPadding: false,
  },
  emptyCard: {
    width: '100%',
    padding: 14,
  },
  emptyBody: {
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 15,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  emptyText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.ink,
    textAlign: 'center',
  },
  emptyButton: {
    minWidth: 180,
    marginTop: 2,
  },
});
