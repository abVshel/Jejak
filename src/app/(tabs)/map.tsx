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
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useAnimatedValue,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { FilteredSpotImage } from '@/components/FilteredSpotImage';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { COLORS, FONTS } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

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
  latitude: number;
  longitude: number;
  area_name: string | null;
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

interface LeafletWebViewHandle {
  injectJavaScript: (script: string) => void;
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

function getSpotAuthor(spot: MapSpotItem): MapSpotProfile | null {
  if (!spot.profiles) return null;
  return Array.isArray(spot.profiles)
    ? (spot.profiles[0] ?? null)
    : spot.profiles;
}

function formatRelativeTime(isoDate: string): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) {
    return 'Baru saja';
  }

  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) {
    return 'Baru saja';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} mnt lalu`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} jam lalu`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays} hr lalu`;
  }

  return new Date(isoDate).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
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
      max-width: 138px;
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
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.3px;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      text-transform: uppercase;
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

            var iconHtml =
              '<div class="jejak-marker-anchor">' +
                '<div class="jejak-pin' + (isSelected ? ' jejak-pin--selected' : '') + '" style="background:' + bg + ';color:' + fg + ';">' +
                  '<span class="jejak-pin-dot"></span>' +
                  '<span class="jejak-pin-label">' + escapeHtml(spot.placeName) + '</span>' +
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

async function fetchPartyMapSpots(partyId: string): Promise<{
  spots: MapSpotItem[];
  hasError: boolean;
}> {
  const { data, error } = await supabase
    .from('spots')
    .select(
      'id, party_id, user_id, place_name, caption, photo_url, latitude, longitude, area_name, created_at, profiles(username, avatar_color)'
    )
    .eq('party_id', partyId)
    .not('latitude', 'is', null)
    .not('longitude', 'is', null)
    .order('created_at', { ascending: false });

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

    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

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
  const router = useRouter();
  const { showAlert } = useAlert();
  const { party } = useAuth();
  const partyId = party?.id ?? null;

  const webViewRef = useRef<LeafletWebViewHandle | null>(null);
  const lastLatestSpotIdRef = useRef<string | null>(null);

  const [spots, setSpots] = useState<MapSpotItem[]>([]);
  const [initialMapConfig, setInitialMapConfig] =
    useState<InitialMapConfig | null>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [selectedSpot, setSelectedSpot] = useState<MapSpotItem | null>(null);
  const [userCoords, setUserCoords] = useState<Coordinates | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);
  const [mapNotice, setMapNotice] = useState<string | null>(null);

  const cardTranslateY = useAnimatedValue(240);
  const cardOpacity = useAnimatedValue(0);

  const selectedSpotId = selectedSpot?.id ?? null;

  const leafletHtml = useMemo(() => {
    if (!initialMapConfig) return null;
    return buildLeafletMapHtml(initialMapConfig);
  }, [initialMapConfig]);

  const runMapScript = useCallback((scriptBody: string) => {
    webViewRef.current?.injectJavaScript(`(function(){${scriptBody}})();true;`);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!partyId) return;
      let cancelled = false;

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

        setInitialMapConfig((prev) => {
          if (prev) return prev;
          if (latestSpot) {
            lastLatestSpotIdRef.current = latestSpot.id;
            return {
              latitude: latestSpot.latitude,
              longitude: latestSpot.longitude,
              zoom: INITIAL_SPOT_ZOOM,
            };
          }
          if (nextUserCoords) {
            return {
              latitude: nextUserCoords.latitude,
              longitude: nextUserCoords.longitude,
              zoom: INITIAL_SPOT_ZOOM,
            };
          }
          return {
            latitude: DEFAULT_MALANG_CENTER.latitude,
            longitude: DEFAULT_MALANG_CENTER.longitude,
            zoom: DEFAULT_CITY_ZOOM,
          };
        });

        if (
          latestSpot &&
          lastLatestSpotIdRef.current !== null &&
          latestSpot.id !== lastLatestSpotIdRef.current
        ) {
          lastLatestSpotIdRef.current = latestSpot.id;
          runMapScript(
            `window.__jejakMap&&window.__jejakMap.flyTo(${latestSpot.latitude},${latestSpot.longitude},${INITIAL_SPOT_ZOOM});`
          );
        } else if (latestSpot && lastLatestSpotIdRef.current === null) {
          lastLatestSpotIdRef.current = latestSpot.id;
          runMapScript(
            `window.__jejakMap&&window.__jejakMap.flyTo(${latestSpot.latitude},${latestSpot.longitude},${INITIAL_SPOT_ZOOM});`
          );
        }

        setSelectedSpot((current) => {
          if (!current) return null;
          return nextSpots.find((item) => item.id === current.id) ?? null;
        });
      })();

      return () => {
        cancelled = true;
      };
    }, [partyId, runMapScript])
  );

  useEffect(() => {
    if (!isMapReady) return;
    const serializedSpots = spots.map((spot) => {
      const author = getSpotAuthor(spot);
      return {
        id: spot.id,
        placeName: spot.place_name,
        latitude: spot.latitude,
        longitude: spot.longitude,
        color: author?.avatar_color || COLORS.primary,
      };
    });

    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setSpots(${JSON.stringify(serializedSpots)});`
    );
  }, [isMapReady, spots, runMapScript]);

  useEffect(() => {
    if (!isMapReady) return;
    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setSelectedSpot(${JSON.stringify(selectedSpotId)});`
    );
  }, [isMapReady, selectedSpotId, runMapScript]);

  useEffect(() => {
    if (!isMapReady || !userCoords) return;
    runMapScript(
      `window.__jejakMap&&window.__jejakMap.setUserLocation(${userCoords.latitude},${userCoords.longitude});`
    );
  }, [isMapReady, userCoords, runMapScript]);

  useEffect(() => {
    if (!selectedSpot) return;

    cardTranslateY.setValue(240);
    cardOpacity.setValue(0);

    Animated.parallel([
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
    ]).start();
  }, [selectedSpot, cardTranslateY, cardOpacity]);

  const handleClosePreview = () => {
    if (!selectedSpot) return;
    setSelectedSpot(null);
  };

  const handleOpenInMaps = useCallback(async () => {
    if (!selectedSpot) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${selectedSpot.latitude},${selectedSpot.longitude}`;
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
  }, [selectedSpot, showAlert]);

  const handleWebViewMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as MapBridgeMessage;

      if (message.type === 'MAP_READY') {
        setIsMapReady(true);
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
        const targetSpot = spots.find((item) => item.id === message.spotId);
        if (!targetSpot) return;

        void Haptics.selectionAsync().catch(() => {});
        setMapNotice(null);
        setSelectedSpot(targetSpot);

        runMapScript(
          `window.__jejakMap&&window.__jejakMap.flyTo(${targetSpot.latitude},${targetSpot.longitude},${FOCUSED_ZOOM});`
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

      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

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

  if (!leafletHtml) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Membuka peta tongkrongan...</Text>
      </View>
    );
  }

  const selectedAuthor = selectedSpot ? getSpotAuthor(selectedSpot) : null;
  const selectedAuthorName =
    selectedAuthor?.username?.trim() || 'Penjelajah';
  const selectedAvatarColor =
    selectedAuthor?.avatar_color || COLORS.primary;
  const selectedCaption = selectedSpot?.caption?.trim() ?? '';

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef as unknown as Ref<never>}
        style={styles.map}
        originWhitelist={['*']}
        source={{ html: leafletHtml }}
        applicationNameForUserAgent="Jejak/1.0"
        javaScriptEnabled
        domStorageEnabled
        mixedContentMode="compatibility"
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        onMessage={handleWebViewMessage}
        onError={() =>
          setMapNotice('Peta belum bisa dimuat. Periksa koneksi internetmu ya.')
        }
      />

      <View
        pointerEvents="box-none"
        style={[styles.topOverlay, { top: insets.top + 12 }]}
      >
        <View style={styles.titlePillWrapper}>
          <View pointerEvents="none" style={styles.pillShadow} />
          <View style={styles.titlePill}>
            <Text style={styles.titlePillText}>PETA JEJAK</Text>
            <View style={styles.spotCountChip}>
              <Text style={styles.spotCountText}>{spots.length} SPOT</Text>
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

      {mapNotice ? (
        <View
          pointerEvents="none"
          style={[styles.noticeContainer, { top: insets.top + 68 }]}
        >
          <View style={styles.noticePill}>
            <Text style={styles.noticeText}>{mapNotice}</Text>
          </View>
        </View>
      ) : null}

      {selectedSpot ? (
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
            <View style={styles.previewRow}>
              <FilteredSpotImage
                uri={selectedSpot.photo_url}
                style={styles.previewThumb}
                contentFit="cover"
                transition={180}
              />

              <View style={styles.previewInfo}>
                <View style={styles.previewHeaderRow}>
                  <Text style={styles.previewTitle} numberOfLines={1}>
                    {selectedSpot.place_name}
                  </Text>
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

                {selectedSpot.area_name ? (
                  <Text style={styles.previewArea} numberOfLines={1}>
                    📍 {selectedSpot.area_name}
                  </Text>
                ) : null}

                {selectedCaption.length > 0 ? (
                  <Text style={styles.previewCaption} numberOfLines={2}>
                    {selectedCaption}
                  </Text>
                ) : null}

                <View style={styles.previewMetaRow}>
                  <View
                    style={[
                      styles.previewAuthorDot,
                      { backgroundColor: selectedAvatarColor },
                    ]}
                  />
                  <Text style={styles.previewMetaText} numberOfLines={1}>
                    {selectedAuthorName} •{' '}
                    {formatRelativeTime(selectedSpot.created_at)}
                  </Text>
                </View>
              </View>
            </View>

            <Pressable
              onPress={() => void handleOpenInMaps()}
              accessibilityRole="button"
              accessibilityLabel={`Buka lokasi ${selectedSpot.place_name} di Maps`}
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
          </RetroCard>
        </Animated.View>
      ) : spots.length === 0 ? (
        <View style={styles.bottomSheetContainer}>
          <RetroCard style={styles.emptyCard}>
            <View style={styles.emptyBody}>
              <Text style={styles.emptyText}>
                Peta masih kosong. Jepret tempat nongkrong pertamamu untuk
                membuka wilayah baru!
              </Text>
              <RetroButton
                title="JEPRET SEKARANG"
                onPress={() => router.navigate('/capture')}
                variant="primary"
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
  topOverlay: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titlePillWrapper: {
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
    gap: 10,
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
  previewInfo: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  previewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  previewTitle: {
    flex: 1,
    fontFamily: FONTS.pixelBold,
    fontSize: 14,
    color: COLORS.ink,
    includeFontPadding: false,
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
