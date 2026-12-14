import Ionicons from '@expo/vector-icons/Ionicons';
import {
  CameraView,
  useCameraPermissions,
  type CameraCapturedPicture,
  type CameraType,
  type FlashMode,
} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useAnimatedValue,
  View,
  type NativeTouchEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  FilteredSpotImage,
  PHOTO_FILTER_PRESETS,
  type SpotPhotoFilter,
} from '@/components/FilteredSpotImage';
import { PolaroidEjectTransition } from '@/components/PolaroidEjectTransition';
import { RetroAvatar } from '@/components/RetroAvatar';
import { RetroButton } from '@/components/RetroButton';
import { RetroCard } from '@/components/RetroCard';
import { RetroTimeScrollerModal } from '@/components/RetroTimeScrollerModal';
import { StorageCleanupModal } from '@/components/StorageCleanupModal';
import { COLORS, FONTS, RETRO_SHADOW_OFFSET } from '@/constants/theme';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { withTimeout } from '@/lib/asyncTimeout';
import {
  base64ToArrayBuffer,
  enqueueOfflineSpot,
  isNetworkOrOfflineError,
  publishSpotPayload,
} from '@/lib/offlineSpotQueue';
import {
  fetchGlobalSpotCount,
  GLOBAL_SPOT_LIMIT_THRESHOLD,
  GLOBAL_SPOT_WARNING_THRESHOLD,
} from '@/lib/spotStorage';
import {
  TIME_CAPSULE_OPTIONS,
  type TimeCapsulePresetId,
  computeCapsuleUnlockAt,
  formatCapsuleUnlockSchedule,
  formatCustomCapsuleButtonSummary,
} from '@/lib/timeCapsule';

interface Coordinates {
  latitude: number;
  longitude: number;
}

type LocationSnapshotResult =
  | {
      status: 'granted';
      coords: Coordinates;
      areaName: string;
    }
  | {
      status: 'denied';
      canAskAgain: boolean;
    }
  | {
      status: 'error';
    };

const SHUTTER_MUTE_STORAGE_KEY = 'jejak_camera_shutter_muted';

const ZOOM_PRESETS = [
  { label: '1x', value: 0 },
  { label: '2x', value: 0.25 },
  { label: '3x', value: 0.5 },
] as const;

function getTouchDistance(
  touches: readonly NativeTouchEvent[]
): number | null {
  if (touches.length < 2) return null;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.hypot(dx, dy);
}

/**
 * Mengelola gesture cubit dua jari (pinch-to-zoom) di luar hook render
 * agar kompatibel dengan aturan React Compiler.
 */
function createPinchZoomController(onZoomChange: (nextZoom: number) => void) {
  let activeZoom = 0;
  let startDistance: number | null = null;
  let startZoom = 0;

  const panResponder = PanResponder.create({
    onStartShouldSetPanResponder: (evt) =>
      evt.nativeEvent.touches.length === 2,
    onMoveShouldSetPanResponder: (evt) =>
      evt.nativeEvent.touches.length === 2,
    onPanResponderGrant: (evt) => {
      const distance = getTouchDistance(evt.nativeEvent.touches);
      if (distance !== null) {
        startDistance = distance;
        startZoom = activeZoom;
      }
    },
    onPanResponderMove: (evt) => {
      const touches = evt.nativeEvent.touches;
      if (touches.length < 2) {
        startDistance = null;
        return;
      }
      const currentDistance = getTouchDistance(touches);
      if (currentDistance === null) return;
      if (startDistance === null) {
        startDistance = currentDistance;
        startZoom = activeZoom;
        return;
      }
      const deltaRatio = (currentDistance - startDistance) / 280;
      const nextZoom = Math.min(
        0.75,
        Math.max(0, Number((startZoom + deltaRatio).toFixed(3)))
      );
      activeZoom = nextZoom;
      onZoomChange(nextZoom);
    },
    onPanResponderRelease: () => {
      startDistance = null;
    },
    onPanResponderTerminate: () => {
      startDistance = null;
    },
  });

  return {
    panHandlers: panResponder.panHandlers,
    syncZoom: (nextZoom: number) => {
      activeZoom = nextZoom;
      startDistance = null;
    },
  };
}

async function readShutterMutePreference(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(SHUTTER_MUTE_STORAGE_KEY) === 'true';
      }
      return false;
    }
    const stored = await SecureStore.getItemAsync(SHUTTER_MUTE_STORAGE_KEY);
    return stored === 'true';
  } catch {
    return false;
  }
}

async function writeShutterMutePreference(muted: boolean): Promise<void> {
  try {
    const value = muted ? 'true' : 'false';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(SHUTTER_MUTE_STORAGE_KEY, value);
      }
      return;
    }
    await SecureStore.setItemAsync(SHUTTER_MUTE_STORAGE_KEY, value);
  } catch {
    // Abaikan jika penyimpanan lokal tidak tersedia.
  }
}

function formatAreaName(addr: Location.LocationGeocodedAddress): string {
  const district = addr.district?.trim();
  const cityOrSubregion = (addr.city ?? addr.subregion ?? addr.region)?.trim();

  if (district && cityOrSubregion && district !== cityOrSubregion) {
    return `${district}, ${cityOrSubregion}`;
  }
  return district || cityOrSubregion || 'Lokasi Terdeteksi';
}

async function fetchLocationSnapshot(
  requestIfNeeded: boolean,
  onQuickUpdate?: (coords: Coordinates, areaName: string) => void
): Promise<LocationSnapshotResult> {
  try {
    const { status, canAskAgain } = requestIfNeeded
      ? await Location.requestForegroundPermissionsAsync()
      : await Location.getForegroundPermissionsAsync();

    if (status !== 'granted') {
      return { status: 'denied', canAskAgain };
    }

    const lastKnown = await Location.getLastKnownPositionAsync({
      maxAge: 120_000,
    });

    let quickCoordsSnapshot: Coordinates | null = null;
    let quickAreaSnapshot = 'Lokasi Terdeteksi';

    if (lastKnown) {
      quickCoordsSnapshot = {
        latitude: lastKnown.coords.latitude,
        longitude: lastKnown.coords.longitude,
      };
      try {
        const quickPlaces = await withTimeout(
          Location.reverseGeocodeAsync(quickCoordsSnapshot),
          4_000,
          'Reverse geocode timeout'
        );
        if (quickPlaces.length > 0) {
          quickAreaSnapshot = formatAreaName(quickPlaces[0]);
        }
      } catch {
        quickAreaSnapshot = 'Lokasi Terdeteksi';
      }
      if (onQuickUpdate) {
        onQuickUpdate(quickCoordsSnapshot, quickAreaSnapshot);
      }
    }

    let freshCoords: Coordinates | null = null;
    try {
      const current = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
        12_000,
        'GPS timeout'
      );
      freshCoords = {
        latitude: current.coords.latitude,
        longitude: current.coords.longitude,
      };
    } catch {
      if (quickCoordsSnapshot) {
        return {
          status: 'granted',
          coords: quickCoordsSnapshot,
          areaName: quickAreaSnapshot,
        };
      }
      return { status: 'error' };
    }

    let resolvedArea = 'Lokasi Terdeteksi';
    try {
      const places = await withTimeout(
        Location.reverseGeocodeAsync(freshCoords),
        5_000,
        'Reverse geocode timeout'
      );
      if (places.length > 0) {
        resolvedArea = formatAreaName(places[0]);
      }
    } catch {
      resolvedArea = 'Lokasi Terdeteksi';
    }

    return {
      status: 'granted',
      coords: freshCoords,
      areaName: resolvedArea,
    };
  } catch {
    return { status: 'error' };
  }
}

export default function CaptureScreen() {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { user, profile, party, partyMembers } = useAuth();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const cameraRef = useRef<CameraView | null>(null);

  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<Extract<FlashMode, 'off' | 'on' | 'auto'>>(
    'off'
  );
  const [zoomLevel, setZoomLevel] = useState(0);
  const [flipCount, setFlipCount] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const [capturedPhoto, setCapturedPhoto] =
    useState<CameraCapturedPicture | null>(null);
  const [showEjectTransition, setShowEjectTransition] = useState(false);
  const [selectedFilter, setSelectedFilter] =
    useState<SpotPhotoFilter>('original');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedTimeCapsule, setSelectedTimeCapsule] =
    useState<TimeCapsulePresetId>('now');
  const [customCapsuleUnlockAt, setCustomCapsuleUnlockAt] = useState<
    string | null
  >(null);
  const [timeScrollerVisible, setTimeScrollerVisible] = useState(false);
  const [taggedUserIds, setTaggedUserIds] = useState<string[]>([]);
  const [saveToGalleryShelf, setSaveToGalleryShelf] = useState(false);
  const [placeName, setPlaceName] = useState('');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [coords, setCoords] = useState<Coordinates | null>(null);
  const [areaName, setAreaName] = useState<string>('Mencari lokasi...');
  const [loadingLocation, setLoadingLocation] = useState(false);

  const [globalSpotCount, setGlobalSpotCount] = useState<number | null>(null);
  const [cleanupModalVisible, setCleanupModalVisible] = useState(false);
  const alertedQuotaTierRef = useRef<'none' | 'warning' | 'full'>('none');

  const isLeader = Boolean(party && user && party.created_by === user.id);
  const partyCategories = useMemo(
    () => party?.custom_categories ?? [],
    [party?.custom_categories]
  );
  const activeSelectedCategory = useMemo(
    () =>
      selectedCategory &&
      partyCategories.some((item) => item.id === selectedCategory)
        ? selectedCategory
        : null,
    [selectedCategory, partyCategories]
  );
  const isStorageWarning =
    globalSpotCount !== null &&
    globalSpotCount >= GLOBAL_SPOT_WARNING_THRESHOLD;
  const isStorageFull =
    globalSpotCount !== null &&
    globalSpotCount >= GLOBAL_SPOT_LIMIT_THRESHOLD;

  const recOpacity = useAnimatedValue(1);
  const flipValue = useAnimatedValue(0);
  const polaroidScale = useAnimatedValue(0.92);
  const polaroidTranslateY = useAnimatedValue(18);

  const flipRotate = flipValue.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  const [pinchController] = useState(() =>
    createPinchZoomController(setZoomLevel)
  );

  const handleSelectZoom = (nextZoom: number) => {
    if (capturing) return;
    void Haptics.selectionAsync().catch(() => {});
    pinchController.syncZoom(nextZoom);
    setZoomLevel(nextZoom);
  };

  useEffect(() => {
    let mounted = true;
    void readShutterMutePreference().then((savedMute) => {
      if (mounted) {
        setIsMuted(savedMute);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleToggleMute = () => {
    void Haptics.selectionAsync().catch(() => {});
    setIsMuted((prev) => {
      const next = !prev;
      void writeShutterMutePreference(next);
      return next;
    });
  };

  const presentQuotaAlert = useCallback(
    (tier: 'warning' | 'full') => {
      const title =
        tier === 'full' ? 'Penyimpanan Penuh' : 'Penyimpanan Hampir Penuh';

      if (isLeader) {
        const leaderMessage =
          tier === 'full'
            ? 'Penyimpanan penuh! Hapus beberapa foto lama agar bisa lanjut berbagi momen.'
            : 'Penyimpanan hampir penuh! Hapus beberapa foto lama agar bisa lanjut berbagi momen.';

        showAlert({
          title,
          message: leaderMessage,
          buttons: [
            { text: 'NANTI', style: 'cancel' },
            {
              text: 'KELOLA FOTO',
              onPress: () => {
                setTimeout(() => setCleanupModalVisible(true), 80);
              },
            },
          ],
        });
        return;
      }

      const memberMessage =
        tier === 'full'
          ? 'Penyimpanan penuh. Minta ketua party membersihkan foto lama agar ruang tetap lega.'
          : 'Penyimpanan hampir penuh. Minta ketua party membersihkan foto lama agar ruang tetap lega.';

      showAlert({
        title,
        message: memberMessage,
      });
    },
    [isLeader, showAlert]
  );

  const refreshStorageQuota = useCallback(
    async (showAlertOnThreshold: boolean): Promise<number | null> => {
      const count = await fetchGlobalSpotCount();
      setGlobalSpotCount(count);

      if (count === null) {
        return null;
      }

      const tier: 'none' | 'warning' | 'full' =
        count >= GLOBAL_SPOT_LIMIT_THRESHOLD
          ? 'full'
          : count >= GLOBAL_SPOT_WARNING_THRESHOLD
            ? 'warning'
            : 'none';

      if (tier === 'none') {
        alertedQuotaTierRef.current = 'none';
        return count;
      }

      if (
        showAlertOnThreshold &&
        alertedQuotaTierRef.current !== tier
      ) {
        alertedQuotaTierRef.current = tier;
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning
        ).catch(() => {});
        presentQuotaAlert(tier);
      }

      return count;
    },
    [presentQuotaAlert]
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setIsScreenFocused(true);
      setCameraError(null);

      void fetchGlobalSpotCount().then((count) => {
        if (!active) return;
        setGlobalSpotCount(count);
        if (count === null) return;

        const tier: 'none' | 'warning' | 'full' =
          count >= GLOBAL_SPOT_LIMIT_THRESHOLD
            ? 'full'
            : count >= GLOBAL_SPOT_WARNING_THRESHOLD
              ? 'warning'
              : 'none';

        if (tier === 'none') {
          alertedQuotaTierRef.current = 'none';
          return;
        }

        if (alertedQuotaTierRef.current !== tier) {
          alertedQuotaTierRef.current = tier;
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          ).catch(() => {});
          presentQuotaAlert(tier);
        }
      });

      return () => {
        active = false;
        setIsScreenFocused(false);
        setCameraReady(false);
        setShowEjectTransition(false);
      };
    }, [presentQuotaAlert])
  );

  const requestLocationUpdate = useCallback(
    async (options?: {
      playSuccessHaptic?: boolean;
      showAlertOnSoftDeny?: boolean;
    }): Promise<LocationSnapshotResult> => {
      setLoadingLocation(true);
      try {
        const result = await fetchLocationSnapshot(
          true,
          (quickCoords, quickArea) => {
            setCoords(quickCoords);
            setAreaName(quickArea);
          }
        );

        if (result.status === 'granted') {
          setCoords(result.coords);
          setAreaName(result.areaName);
          setFormError(null);
          if (options?.playSuccessHaptic) {
            void Haptics.notificationAsync(
              Haptics.NotificationFeedbackType.Success
            ).catch(() => {});
          }
          return result;
        }

        setAreaName((prev) =>
          prev === 'Mencari lokasi...' ? 'Lokasi belum aktif' : prev
        );

        if (result.status === 'denied') {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          ).catch(() => {});

          if (!result.canAskAgain) {
            showAlert({
              title: 'Izin Lokasi Dimatikan',
              message:
                'Nyalakan izin lokasi di pengaturan HP supaya posisi spot bisa tercatat otomatis.',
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
          } else if (options?.showAlertOnSoftDeny) {
            showAlert({
              title: 'Izin Lokasi Dibutuhkan',
              message:
                'Izin lokasi dibutuhkan untuk menampilkan dan menandai posisimu saat ini.',
            });
          }
        } else if (options?.showAlertOnSoftDeny) {
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          ).catch(() => {});
          showAlert({
            title: 'Lokasi Belum Terbaca',
            message:
              'Posisimu belum terbaca. Pastikan GPS aktif lalu coba ketuk lagi ya.',
          });
        }

        return result;
      } finally {
        setLoadingLocation(false);
      }
    },
    [showAlert]
  );

  const handleRefreshLocation = useCallback(async () => {
    await requestLocationUpdate({
      playSuccessHaptic: true,
      showAlertOnSoftDeny: true,
    });
  }, [requestLocationUpdate]);

  useEffect(() => {
    if (!isScreenFocused) return;
    let cancelled = false;

    void fetchLocationSnapshot(true, (quickCoords, quickArea) => {
      if (cancelled) return;
      setCoords(quickCoords);
      setAreaName(quickArea);
    }).then((result) => {
      if (cancelled) return;
      if (result.status === 'granted') {
        setCoords(result.coords);
        setAreaName(result.areaName);
      } else {
        setAreaName((prev) =>
          prev === 'Mencari lokasi...' ? 'Lokasi belum aktif' : prev
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isScreenFocused]);

  useEffect(() => {
    if (!isScreenFocused || !cameraPermission?.granted || capturedPhoto) {
      recOpacity.setValue(1);
      return;
    }

    const blinkLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(recOpacity, {
          toValue: 0.2,
          duration: 550,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(recOpacity, {
          toValue: 1,
          duration: 550,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );

    blinkLoop.start();
    return () => {
      blinkLoop.stop();
      recOpacity.setValue(1);
    };
  }, [isScreenFocused, cameraPermission?.granted, capturedPhoto, recOpacity]);

  useEffect(() => {
    if (!capturedPhoto || showEjectTransition) return;

    polaroidScale.setValue(0.92);
    polaroidTranslateY.setValue(18);

    const entranceAnim = Animated.parallel([
      Animated.spring(polaroidScale, {
        toValue: 1,
        useNativeDriver: Platform.OS !== 'web',
        speed: 22,
        bounciness: 10,
      }),
      Animated.spring(polaroidTranslateY, {
        toValue: 0,
        useNativeDriver: Platform.OS !== 'web',
        speed: 22,
        bounciness: 10,
      }),
    ]);

    entranceAnim.start();
    return () => {
      entranceAnim.stop();
    };
  }, [capturedPhoto, showEjectTransition, polaroidScale, polaroidTranslateY]);

  const handleFinishEjectTransition = useCallback(() => {
    setShowEjectTransition(false);
  }, []);

  const handleRequestCamera = async () => {
    if (cameraPermission && !cameraPermission.canAskAgain) {
      await Linking.openSettings();
      return;
    }
    await requestCameraPermission();
  };

  const handleToggleFacing = () => {
    if (capturing) return;

    const nextCount = flipCount + 1;
    setFlipCount(nextCount);
    setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
    pinchController.syncZoom(0);
    setZoomLevel(0);

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    Animated.spring(flipValue, {
      toValue: nextCount,
      useNativeDriver: Platform.OS !== 'web',
      speed: 24,
      bounciness: 6,
    }).start();
  };

  const handleToggleFlash = () => {
    if (capturing || facing !== 'back') return;
    void Haptics.selectionAsync().catch(() => {});
    setFlash((prev) => {
      if (prev === 'off') return 'on';
      if (prev === 'on') return 'auto';
      return 'off';
    });
  };

  const handleTakePicture = async () => {
    if (!cameraRef.current || !cameraReady || capturing) return;

    setCapturing(true);
    setCameraError(null);
    setFormError(null);

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});

    try {
      const photo = await withTimeout(
        cameraRef.current.takePictureAsync({
          quality: 0.9,
          base64: true,
          shutterSound: false,
        }),
        12_000,
        'Kamera terlalu lama merespons. Coba jepret lagi ya.'
      );

      if (photo) {
        setSelectedFilter('original');
        setSelectedTimeCapsule('now');
        setCustomCapsuleUnlockAt(null);
        setTimeScrollerVisible(false);
        setTaggedUserIds([]);
        setSaveToGalleryShelf(false);
        setShowEjectTransition(true);
        setCapturedPhoto(photo);
      } else {
        setCameraError('Foto gagal diambil. Coba jepret sekali lagi ya.');
      }
    } catch {
      setCameraError('Kamera belum siap memotret. Coba sebentar lagi ya.');
    } finally {
      setCapturing(false);
    }
  };

  const handleRetake = () => {
    if (uploading) return;
    setShowEjectTransition(false);
    setCapturedPhoto(null);
    setSelectedFilter('original');
    setSelectedCategory(null);
    setSelectedTimeCapsule('now');
    setCustomCapsuleUnlockAt(null);
    setTimeScrollerVisible(false);
    setTaggedUserIds([]);
    setSaveToGalleryShelf(false);
    setPlaceName('');
    setCaption('');
    setFormError(null);
    setCameraReady(false);
  };

  const handleSaveSpot = async () => {
    if (uploading || !capturedPhoto) return;

    const trimmedPlace = placeName.trim();
    const trimmedCaption = caption.trim();
    setFormError(null);

    if (!trimmedPlace) {
      setFormError('Tulis dulu nama tempat singgahnya ya.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {}
      );
      return;
    }

    if (!user || !party) {
      setFormError('Data party tidak ditemukan. Coba muat ulang sebentar ya.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
        () => {}
      );
      return;
    }

    setUploading(true);

    try {
      let latestGlobalCount: number | null = null;
      try {
        latestGlobalCount = await withTimeout(
          refreshStorageQuota(false),
          5_000,
          'QUOTA_TIMEOUT'
        );
      } catch {
        latestGlobalCount = null;
      }

      if (
        latestGlobalCount !== null &&
        latestGlobalCount >= GLOBAL_SPOT_LIMIT_THRESHOLD
      ) {
        const fullMessage = isLeader
          ? 'Penyimpanan penuh! Hapus beberapa foto lama agar bisa lanjut berbagi momen.'
          : 'Penyimpanan penuh. Minta ketua party membersihkan foto lama agar ruang tetap lega.';

        setFormError(fullMessage);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        presentQuotaAlert('full');
        return;
      }

      let activeCoords = coords;
      let activeArea = areaName;

      if (!activeCoords) {
        const locationResult = await requestLocationUpdate({
          playSuccessHaptic: false,
          showAlertOnSoftDeny: false,
        });

        if (locationResult.status === 'granted') {
          activeCoords = locationResult.coords;
          activeArea = locationResult.areaName;
        } else {
          setFormError(
            locationResult.status === 'denied'
              ? !locationResult.canAskAgain
                ? 'Izin lokasi masih mati di Pengaturan HP. Aktifkan dulu untuk menandai spot ini.'
                : 'Izin lokasi dibutuhkan untuk menampilkan dan menandai posisimu saat ini.'
              : 'Posisimu belum terbaca. Pastikan GPS aktif lalu coba lagi ya.'
          );
          if (locationResult.status !== 'denied') {
            void Haptics.notificationAsync(
              Haptics.NotificationFeedbackType.Warning
            ).catch(() => {});
          }
          return;
        }
      }

      let compressedUri = capturedPhoto.uri;
      let rawBase64 = '';

      try {
        const context = ImageManipulator.manipulate(capturedPhoto.uri);
        if (!capturedPhoto.width || capturedPhoto.width > 1080) {
          context.resize({ width: 1080 });
        }
        const compressed = await withTimeout(
          (async () => {
            const rendered = await context.renderAsync();
            return rendered.saveAsync({
              compress: 0.8,
              format: SaveFormat.JPEG,
              base64: true,
            });
          })(),
          15_000,
          'COMPRESS_TIMEOUT'
        );
        compressedUri = compressed.uri ?? capturedPhoto.uri;
        rawBase64 = compressed.base64 ?? '';
      } catch {
        rawBase64 =
          capturedPhoto.base64 ||
          (capturedPhoto.uri.startsWith('data:') ? capturedPhoto.uri : '');
      }

      if (!rawBase64) {
        setFormError('Data foto belum terbaca. Coba jepret ulang ya.');
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        return;
      }

      const normalizedCategory =
        typeof activeSelectedCategory === 'string' &&
        activeSelectedCategory.trim().length > 0
          ? activeSelectedCategory.trim()
          : null;
      const unlockAtIso = computeCapsuleUnlockAt(
        selectedTimeCapsule,
        Date.now(),
        customCapsuleUnlockAt
      );
      const baseCaption = trimmedCaption.length > 0 ? trimmedCaption : null;
      const taggableIds = new Set(
        partyMembers
          .filter((member) => member.user_id !== user.id)
          .map((member) => member.user_id)
      );
      const selectedTagsSnapshot = taggedUserIds.filter((id) =>
        taggableIds.has(id)
      );
      const uploaderName = profile?.username?.trim() || 'Teman party';
      const photoBuffer = base64ToArrayBuffer(rawBase64);

      const resetCaptureForm = () => {
        setCapturedPhoto(null);
        setSelectedFilter('original');
        setSelectedCategory(null);
        setSelectedTimeCapsule('now');
        setCustomCapsuleUnlockAt(null);
        setTimeScrollerVisible(false);
        setTaggedUserIds([]);
        setSaveToGalleryShelf(false);
        setPlaceName('');
        setCaption('');
        setFormError(null);
      };

      try {
        await publishSpotPayload({
          partyId: party.id,
          partyName: party.name,
          userId: user.id,
          uploaderName,
          placeName: trimmedPlace,
          caption: baseCaption,
          filter: selectedFilter,
          category: normalizedCategory,
          latitude: activeCoords.latitude,
          longitude: activeCoords.longitude,
          areaName: activeArea,
          unlockAtIso,
          taggedUserIds: selectedTagsSnapshot,
          saveToGallery: saveToGalleryShelf,
          photoBuffer,
        });

        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
        resetCaptureForm();
        router.replace('/');
      } catch (publishError) {
        if (isNetworkOrOfflineError(publishError)) {
          await enqueueOfflineSpot({
            userId: user.id,
            partyId: party.id,
            partyName: party.name,
            uploaderName,
            sourcePhotoUri: compressedUri,
            photoBase64: rawBase64,
            placeName: trimmedPlace,
            caption: baseCaption,
            filter: selectedFilter,
            category: normalizedCategory,
            latitude: activeCoords.latitude,
            longitude: activeCoords.longitude,
            areaName: activeArea,
            unlockAtIso,
            taggedUserIds: selectedTagsSnapshot,
            saveToGallery: saveToGalleryShelf,
          });

          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Warning
          ).catch(() => {});
          resetCaptureForm();
          router.replace('/');
          showAlert({
            title: 'Tersimpan di Antrean Offline',
            message:
              'Tersimpan di Antrean Offline • Akan otomatis diunggah saat sinyal kembali',
          });
          return;
        }

        const failureMessage =
          publishError instanceof Error && publishError.message
            ? publishError.message
            : 'Gagal menyimpan jejak spot ini. Coba lagi sebentar ya.';
        setFormError(failureMessage);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error
        ).catch(() => {});
        showAlert({
          title: 'Gagal Menyimpan Spot',
          message: failureMessage,
        });
      }
    } catch {
      const failureMessage =
        'Terjadi gangguan saat memproses foto. Coba lagi sebentar ya.';
      setFormError(failureMessage);
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
      showAlert({
        title: 'Gagal Menyimpan Spot',
        message: failureMessage,
      });
    } finally {
      setUploading(false);
    }
  };

  if (!cameraPermission) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </SafeAreaView>
    );
  }

  if (!cameraPermission.granted) {
    const permanentlyDenied = cameraPermission.canAskAgain === false;

    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <View style={styles.permissionContainer}>
          <RetroCard style={styles.permissionCard}>
            <View style={styles.permissionBody}>
              <View style={styles.permissionBadge}>
                <SymbolView
                  name={{
                    ios: 'camera.fill',
                    android: 'photo_camera',
                    web: 'photo_camera',
                  }}
                  size={28}
                  tintColor={COLORS.ink}
                />
              </View>

              <Text style={styles.permissionTitle}>AKSES KAMERA</Text>
              <Text style={styles.permissionText}>
                {permanentlyDenied
                  ? 'Izin kamera masih dimatikan di pengaturan. Aktifkan dulu biar kamu bisa jepret momen bareng gengmu.'
                  : 'Beri izin kamera supaya kamu bisa langsung mengabadikan tempat singgah bareng gengmu.'}
              </Text>

              <RetroButton
                title={permanentlyDenied ? 'BUKA PENGATURAN' : 'IZINKAN KAMERA'}
                onPress={handleRequestCamera}
                variant="primary"
                style={styles.permissionButton}
              />
            </View>
          </RetroCard>
        </View>
      </SafeAreaView>
    );
  }

  const quotaMessage = isStorageFull
    ? isLeader
      ? 'Penyimpanan penuh! Hapus beberapa foto lama agar bisa lanjut berbagi momen.'
      : 'Penyimpanan penuh. Minta ketua party membersihkan foto lama agar ruang tetap lega.'
    : isLeader
      ? 'Penyimpanan hampir penuh! Hapus beberapa foto lama agar bisa lanjut berbagi momen.'
      : 'Penyimpanan hampir penuh. Minta ketua party membersihkan foto lama agar ruang tetap lega.';

  const quotaBanner = isStorageWarning ? (
    <View
      style={[
        styles.quotaBanner,
        isStorageFull && styles.quotaBannerFull,
      ]}
    >
      <View style={styles.quotaBannerTop}>
        <Text style={styles.quotaBannerTitle}>
          {isStorageFull ? 'PENYIMPANAN PENUH' : 'PENYIMPANAN HAMPIR PENUH'}
        </Text>
        <Text style={styles.quotaBannerCount}>
          {globalSpotCount}/{GLOBAL_SPOT_LIMIT_THRESHOLD}
        </Text>
      </View>

      <Text style={styles.quotaBannerText}>{quotaMessage}</Text>

      {isLeader ? (
        <Pressable
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            setCleanupModalVisible(true);
          }}
          disabled={uploading}
          accessibilityRole="button"
          accessibilityLabel="Kelola foto party"
          style={({ pressed }) => [
            styles.quotaManageButton,
            pressed && !uploading && styles.quotaManageButtonPressed,
          ]}
        >
          <Text style={styles.quotaManageButtonText}>KELOLA FOTO</Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const cleanupModal = (
    <StorageCleanupModal
      visible={cleanupModalVisible}
      partyId={party?.id ?? null}
      partyName={party?.name}
      onClose={() => setCleanupModalVisible(false)}
      onCleanupSuccess={async () => {
        alertedQuotaTierRef.current = 'none';
        setFormError(null);
        await refreshStorageQuota(false);
      }}
    />
  );

  if (capturedPhoto) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.keyboardView}
          behavior="padding"
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
        >
          <ScrollView
            contentContainerStyle={styles.previewScrollContent}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.previewHeader}>
              <Text style={styles.eyebrow}>CEK HASIL JEPRETAN</Text>
              <Text style={styles.screenTitle}>SIMPAN KE JEJAK</Text>
            </View>

            <Animated.View
              style={{
                transform: [
                  { scale: polaroidScale },
                  { translateY: polaroidTranslateY },
                ],
              }}
            >
              <RetroCard style={styles.polaroidCard}>
                <View style={styles.polaroidPhotoFrame}>
                  <FilteredSpotImage
                    uri={capturedPhoto.uri}
                    filter={selectedFilter}
                    style={styles.polaroidImage}
                    contentFit="cover"
                  />
                </View>

                <View style={styles.polaroidFooter}>
                  <Pressable
                    onPress={() => void handleRefreshLocation()}
                    style={styles.polaroidLocationPill}
                  >
                    <SymbolView
                      name={{
                        ios: 'mappin.and.ellipse',
                        android: 'location_on',
                        web: 'location_on',
                      }}
                      size={14}
                      tintColor={COLORS.primary}
                    />
                    <Text style={styles.polaroidLocationText} numberOfLines={1}>
                      {loadingLocation && !coords
                        ? 'Mencari lokasi...'
                        : areaName}
                    </Text>
                  </Pressable>
                  <Text style={styles.polaroidStamp}>BARU SAJA</Text>
                </View>
              </RetroCard>
            </Animated.View>

            <View style={styles.filterSection}>
              <View style={styles.filterSectionHeader}>
                <Text style={styles.filterSectionLabel}>ROLL FILM ANALOG</Text>
                <Text style={styles.filterActiveLabel}>
                  {PHOTO_FILTER_PRESETS.find((p) => p.id === selectedFilter)
                    ?.label ?? 'Original'}
                </Text>
              </View>

              <View style={styles.filterGrid}>
                {[
                  PHOTO_FILTER_PRESETS.slice(0, 2),
                  PHOTO_FILTER_PRESETS.slice(2, 4),
                ].map((rowPresets, rowIndex) => (
                  <View key={`filter-row-${rowIndex}`} style={styles.filterRow}>
                    {rowPresets.map((preset) => {
                      const isSelected = selectedFilter === preset.id;
                      return (
                        <Pressable
                          key={preset.id}
                          onPress={() => {
                            if (uploading || selectedFilter === preset.id) {
                              return;
                            }
                            void Haptics.selectionAsync().catch(() => {});
                            setSelectedFilter(preset.id);
                          }}
                          disabled={uploading}
                          accessibilityRole="button"
                          accessibilityLabel={`Roll film ${preset.label}`}
                          style={styles.filterPresetWrapper}
                        >
                          {({ pressed }) => (
                            <>
                              <View
                                pointerEvents="none"
                                style={styles.filterPresetShadow}
                              />
                              <View
                                style={[
                                  styles.filterPresetFace,
                                  isSelected && styles.filterPresetFaceActive,
                                  pressed &&
                                    !uploading &&
                                    styles.filterPresetFacePressed,
                                ]}
                              >
                                <View
                                  style={[
                                    styles.filterSwatchDot,
                                    { backgroundColor: preset.swatchColor },
                                  ]}
                                />
                                <Text
                                  style={[
                                    styles.filterPresetText,
                                    isSelected && styles.filterPresetTextActive,
                                  ]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.82}
                                >
                                  {preset.label}
                                </Text>
                              </View>
                            </>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </View>
            </View>

            <RetroCard style={styles.formCard}>
              <View style={styles.formBody}>
                <View style={styles.fieldGroup}>
                  <Text style={styles.inputLabel}>NAMA TEMPAT *</Text>
                  <TextInput
                    value={placeName}
                    onChangeText={setPlaceName}
                    placeholder="Misal: Kopi Klotok"
                    placeholderTextColor={COLORS.inkMuted}
                    maxLength={60}
                    editable={!uploading}
                    style={styles.input}
                  />
                </View>

                {partyCategories.length > 0 ? (
                  <View style={styles.categoryRow}>
                    {partyCategories.map((category) => {
                      const isActive = activeSelectedCategory === category.id;
                      return (
                        <Pressable
                          key={category.id}
                          onPress={() => {
                            if (uploading) return;
                            void Haptics.selectionAsync().catch(() => {});
                            setSelectedCategory((prev) =>
                              prev === category.id ? null : category.id
                            );
                          }}
                          disabled={uploading}
                          accessibilityRole="button"
                          accessibilityLabel={`Kategori ${category.label}`}
                          style={({ pressed }) => [
                            styles.categoryPill,
                            isActive && {
                              backgroundColor: '#E9B84A',
                            },
                            pressed && !uploading && styles.categoryPillPressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.categoryPillText,
                              isActive && styles.categoryPillTextActive,
                            ]}
                          >
                            {category.emoji} {category.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}

                <View style={styles.fieldGroup}>
                  <Text style={styles.inputLabel}>CATATAN SINGKAT (OPSIONAL)</Text>
                  <TextInput
                    value={caption}
                    onChangeText={setCaption}
                    placeholder="Misal: Es kopinya mantap buat nugas"
                    placeholderTextColor={COLORS.inkMuted}
                    multiline
                    numberOfLines={3}
                    maxLength={160}
                    editable={!uploading}
                    style={[styles.input, styles.captionInput]}
                  />
                </View>

                <View style={styles.capsuleSection}>
                  <View style={styles.capsuleLabelRow}>
                    <Text style={styles.inputLabel}>KAPSUL WAKTU</Text>
                    {selectedTimeCapsule !== 'now' ? (
                      <View style={styles.capsuleActiveTag}>
                        <Text style={styles.capsuleActiveTagText}>TERSEGEL</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.capsuleRows}>
                    {[
                      TIME_CAPSULE_OPTIONS.slice(0, 2),
                      TIME_CAPSULE_OPTIONS.slice(2, 4),
                    ].map((rowOptions, rowIndex) => (
                      <View
                        key={`capsule-row-${rowIndex}`}
                        style={styles.capsuleRow}
                      >
                        {rowOptions.map((option) => {
                          const isActive = selectedTimeCapsule === option.id;
                          const customSummary =
                            option.id === 'custom' && customCapsuleUnlockAt
                              ? formatCustomCapsuleButtonSummary(
                                  customCapsuleUnlockAt
                                )
                              : '';

                          return (
                            <Pressable
                              key={option.id}
                              onPress={() => {
                                void Haptics.selectionAsync().catch(() => {});
                                if (option.id === 'custom') {
                                  setTimeScrollerVisible(true);
                                  return;
                                }
                                setSelectedTimeCapsule(option.id);
                              }}
                              disabled={uploading}
                              accessibilityRole="button"
                              accessibilityLabel={
                                customSummary
                                  ? `Kapsul waktu ${option.label} (${customSummary})`
                                  : `Kapsul waktu ${option.label}`
                              }
                              style={({ pressed }) => [
                                styles.capsulePill,
                                isActive && styles.capsulePillActive,
                                pressed &&
                                  !uploading &&
                                  styles.categoryPillPressed,
                              ]}
                            >
                              <View style={styles.capsulePillTextGroup}>
                                <Text
                                  style={[
                                    styles.capsulePillText,
                                    isActive && styles.capsulePillTextActive,
                                  ]}
                                  numberOfLines={1}
                                  adjustsFontSizeToFit
                                  minimumFontScale={0.78}
                                >
                                  {option.label}
                                </Text>
                                {customSummary ? (
                                  <Text
                                    style={[
                                      styles.capsuleCustomSubText,
                                      isActive &&
                                        styles.capsuleCustomSubTextActive,
                                    ]}
                                    numberOfLines={1}
                                  >
                                    • {customSummary}
                                  </Text>
                                ) : null}
                              </View>
                            </Pressable>
                          );
                        })}
                      </View>
                    ))}
                  </View>

                  {selectedTimeCapsule !== 'now' ? (
                    <View style={styles.capsuleHintBox}>
                      <Text style={styles.capsuleHintText}>
                        ⏳ Ruang Gelap Aktif: foto, nama tempat &amp; catatan
                        tersembunyi dari semua anggota party
                        {selectedTimeCapsule === 'custom' &&
                        customCapsuleUnlockAt
                          ? ` (${formatCapsuleUnlockSchedule(customCapsuleUnlockAt)}).`
                          : ' sampai waktunya terbuka.'}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.capsuleSection}>
                  <View style={styles.capsuleLabelRow}>
                    <Text style={styles.inputLabel}>
                      TAG TEMAN DI FOTO INI
                    </Text>
                    {taggedUserIds.length > 0 ? (
                      <View style={styles.tagCountBadge}>
                        <Text style={styles.tagCountBadgeText}>
                          {taggedUserIds.length} DITANDAI
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {partyMembers.filter((m) => m.user_id !== user?.id).length >
                  0 ? (
                    <View style={styles.tagMembersWrap}>
                      {partyMembers
                        .filter((m) => m.user_id !== user?.id)
                        .map((member) => {
                          const isTagged = taggedUserIds.includes(
                            member.user_id
                          );
                          const memberName =
                            member.profile?.username?.trim() || 'Teman party';
                          const avatarColor =
                            member.profile?.avatar_color || COLORS.primary;
                          return (
                            <Pressable
                              key={member.user_id}
                              onPress={() => {
                                if (uploading) return;
                                void Haptics.selectionAsync().catch(() => {});
                                setTaggedUserIds((prev) =>
                                  prev.includes(member.user_id)
                                    ? prev.filter(
                                        (id) => id !== member.user_id
                                      )
                                    : [...prev, member.user_id]
                                );
                              }}
                              disabled={uploading}
                              accessibilityRole="button"
                              accessibilityLabel={`${isTagged ? 'Batalkan tag' : 'Tag'} ${memberName}`}
                              style={({ pressed }) => [
                                styles.tagMemberChip,
                                isTagged && styles.tagMemberChipActive,
                                pressed &&
                                  !uploading &&
                                  styles.categoryPillPressed,
                              ]}
                            >
                              <RetroAvatar
                                avatarId={member.profile?.avatar_url}
                                username={memberName}
                                fallbackColor={avatarColor}
                                size={20}
                                rounded={6}
                              />
                              <Text
                                style={[
                                  styles.tagMemberName,
                                  isTagged && styles.tagMemberNameActive,
                                ]}
                                numberOfLines={1}
                              >
                                {memberName}
                              </Text>
                              {isTagged ? (
                                <Text style={styles.tagMemberCheck}>✓</Text>
                              ) : null}
                            </Pressable>
                          );
                        })}
                    </View>
                  ) : (
                    <Text style={styles.tagEmptyHint}>
                      Undang teman ke party ini supaya bisa menandai mereka di
                      fotomu.
                    </Text>
                  )}

                  {taggedUserIds.length > 0 ? (
                    <Text style={styles.tagAutoShelfNote}>
                      📸 Foto ini otomatis masuk ke Galeri teman yang ditandai.
                    </Text>
                  ) : null}
                </View>

                <Pressable
                  onPress={() => {
                    if (uploading) return;
                    void Haptics.selectionAsync().catch(() => {});
                    setSaveToGalleryShelf((prev) => !prev);
                  }}
                  disabled={uploading}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: saveToGalleryShelf }}
                  accessibilityLabel="Simpan ke Galeri"
                  style={({ pressed }) => [
                    styles.galleryShelfToggleRow,
                    saveToGalleryShelf && styles.galleryShelfToggleRowActive,
                    pressed && !uploading && styles.categoryPillPressed,
                  ]}
                >
                  <Ionicons
                    name={saveToGalleryShelf ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={COLORS.ink}
                  />
                  <View style={styles.galleryShelfToggleMeta}>
                    <Text style={styles.galleryShelfToggleTitle}>
                      SIMPAN KE GALERI
                    </Text>
                    <Text style={styles.galleryShelfToggleSub}>
                      Pajang dan simpan otomatis ke galeri pribadimu
                    </Text>
                  </View>
                </Pressable>

                {quotaBanner}

                {formError ? (
                  <View style={styles.errorBox}>
                    <Text style={styles.errorText}>{formError}</Text>
                  </View>
                ) : null}

                <View style={styles.previewActions}>
                  <RetroButton
                    title="ULANGI"
                    onPress={handleRetake}
                    variant="surface"
                    disabled={uploading}
                    style={styles.retakeButton}
                  />
                  <RetroButton
                    title={isStorageFull ? 'PENUH' : 'SIMPAN'}
                    onPress={handleSaveSpot}
                    variant="secondary"
                    loading={uploading}
                    disabled={uploading || isStorageFull}
                    style={styles.saveButton}
                  />
                </View>
              </View>
            </RetroCard>
          </ScrollView>
        </KeyboardAvoidingView>
        {cleanupModal}
        <RetroTimeScrollerModal
          visible={timeScrollerVisible}
          initialUnlockAt={customCapsuleUnlockAt}
          onCancel={() => setTimeScrollerVisible(false)}
          onApply={(nextUnlockAtIso) => {
            setCustomCapsuleUnlockAt(nextUnlockAtIso);
            setSelectedTimeCapsule('custom');
            setTimeScrollerVisible(false);
          }}
        />
        <PolaroidEjectTransition
          visible={showEjectTransition}
          photoUri={capturedPhoto.uri}
          filter={selectedFilter}
          muted={isMuted}
          onComplete={handleFinishEjectTransition}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <View style={styles.cameraScreenContainer}>
        <View style={styles.cameraTopBar}>
          <Text style={styles.eyebrow}>KAMERA INSTAN</Text>
          <Text style={styles.screenTitle}>JEPRET SPOT</Text>
        </View>

        {quotaBanner}

        <View style={styles.viewfinderWrapper}>
          <View pointerEvents="none" style={styles.viewfinderShadow} />
          <View
            style={styles.viewfinderFrame}
            {...pinchController.panHandlers}
          >
            {isScreenFocused ? (
              <CameraView
                ref={cameraRef}
                facing={facing}
                flash={facing === 'back' ? flash : 'off'}
                zoom={zoomLevel}
                mirror={facing === 'front'}
                animateShutter={false}
                onCameraReady={() => setCameraReady(true)}
                onMountError={() =>
                  setCameraError('Kamera tidak bisa dibuka di perangkat ini.')
                }
                style={styles.camera}
              />
            ) : null}

            <View pointerEvents="none" style={[styles.corner, styles.cornerTL]} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerTR]} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerBL]} />
            <View pointerEvents="none" style={[styles.corner, styles.cornerBR]} />

            <View style={styles.hudOverlay}>
              <View style={styles.recPill}>
                <Animated.View
                  style={[styles.recDot, { opacity: recOpacity }]}
                />
                <Text style={styles.recText}>REC</Text>
              </View>

              <View style={styles.hudRightGroup}>
                <Pressable
                  onPress={() => void handleRefreshLocation()}
                  style={styles.locationPill}
                >
                  <Text style={styles.locationText} numberOfLines={1}>
                    {loadingLocation && !coords
                      ? '📍 Mencari lokasi...'
                      : `📍 ${areaName}`}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleToggleMute}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isMuted ? 'Nyalakan suara shutter' : 'Bisukan suara shutter'
                  }
                  style={({ pressed }) => [
                    styles.muteButton,
                    isMuted && styles.muteButtonMuted,
                    pressed && styles.muteButtonPressed,
                  ]}
                >
                  <Text style={styles.muteButtonIcon}>
                    {isMuted ? '🔇' : '🔊'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {cameraError ? (
              <View style={styles.cameraErrorBanner}>
                <Text style={styles.cameraErrorText}>{cameraError}</Text>
              </View>
            ) : (
              <View style={styles.zoomBarContainer}>
                <View style={styles.zoomBar}>
                  {ZOOM_PRESETS.map((preset) => {
                    const isActive = Math.abs(zoomLevel - preset.value) < 0.03;
                    return (
                      <Pressable
                        key={preset.label}
                        onPress={() => handleSelectZoom(preset.value)}
                        disabled={capturing}
                        accessibilityRole="button"
                        accessibilityLabel={`Zoom ${preset.label}`}
                        style={({ pressed }) => [
                          styles.zoomPill,
                          isActive && styles.zoomPillActive,
                          pressed && !capturing && styles.zoomPillPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.zoomPillText,
                            isActive && styles.zoomPillTextActive,
                          ]}
                        >
                          {preset.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
          </View>
        </View>

        <View style={styles.controlsRow}>
          <Pressable
            onPress={handleToggleFacing}
            disabled={capturing}
            accessibilityRole="button"
            accessibilityLabel="Ganti Kamera"
            style={styles.flipButtonWrapper}
          >
            {({ pressed }) => (
              <>
                <View pointerEvents="none" style={styles.flipShadow} />
                <View
                  style={[
                    styles.flipFace,
                    pressed && !capturing && styles.flipFacePressed,
                  ]}
                >
                  <Animated.View style={{ transform: [{ rotate: flipRotate }] }}>
                    <SymbolView
                      name={{
                        ios: 'arrow.triangle.2.circlepath.camera.fill',
                        android: 'flip_camera_android',
                        web: 'flip_camera_android',
                      }}
                      size={24}
                      tintColor={COLORS.ink}
                    />
                  </Animated.View>
                </View>
              </>
            )}
          </Pressable>

          <RetroButton
            title={capturing ? 'MEMOTRET...' : 'JEPRET'}
            onPress={handleTakePicture}
            variant="primary"
            disabled={!cameraReady || capturing || Boolean(cameraError)}
            style={styles.shutterButton}
          />

          {facing === 'back' ? (
            <Pressable
              onPress={handleToggleFlash}
              disabled={capturing}
              accessibilityRole="button"
              accessibilityLabel={`Mode flash ${flash}`}
              style={styles.flashButtonWrapper}
            >
              {({ pressed }) => (
                <>
                  <View pointerEvents="none" style={styles.flipShadow} />
                  <View
                    style={[
                      styles.flashFace,
                      flash !== 'off' && styles.flashFaceActive,
                      pressed && !capturing && styles.flipFacePressed,
                    ]}
                  >
                    <Text style={styles.flashText} numberOfLines={1}>
                      {flash === 'off'
                        ? '⚡ OFF'
                        : flash === 'on'
                          ? '⚡ ON'
                          : '⚡ AUTO'}
                    </Text>
                  </View>
                </>
              )}
            </Pressable>
          ) : null}
        </View>
      </View>
      {cleanupModal}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  permissionCard: {
    width: '100%',
  },
  permissionBody: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  permissionBadge: {
    width: 60,
    height: 60,
    borderRadius: 14,
    backgroundColor: COLORS.gold,
    borderWidth: 2,
    borderColor: COLORS.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 18,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  permissionText: {
    fontFamily: FONTS.mono,
    fontSize: 13,
    lineHeight: 20,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  permissionButton: {
    width: '100%',
    marginTop: 6,
  },
  cameraScreenContainer: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 16,
    gap: 14,
  },
  cameraTopBar: {
    gap: 2,
  },
  eyebrow: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    color: COLORS.primary,
    letterSpacing: 1.4,
    includeFontPadding: false,
  },
  screenTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 22,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  viewfinderWrapper: {
    flex: 1,
    position: 'relative',
    paddingRight: RETRO_SHADOW_OFFSET,
    paddingBottom: RETRO_SHADOW_OFFSET,
  },
  viewfinderShadow: {
    position: 'absolute',
    top: RETRO_SHADOW_OFFSET,
    left: RETRO_SHADOW_OFFSET,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 16,
  },
  viewfinderFrame: {
    flex: 1,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: COLORS.ink,
    position: 'relative',
  },
  camera: {
    flex: 1,
  },
  corner: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderColor: 'rgba(255, 253, 249, 0.72)',
  },
  cornerTL: {
    top: 52,
    left: 14,
    borderTopWidth: 2,
    borderLeftWidth: 2,
  },
  cornerTR: {
    top: 52,
    right: 14,
    borderTopWidth: 2,
    borderRightWidth: 2,
  },
  cornerBL: {
    bottom: 14,
    left: 14,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
  },
  cornerBR: {
    bottom: 14,
    right: 14,
    borderBottomWidth: 2,
    borderRightWidth: 2,
  },
  hudOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  hudRightGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  recPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(45, 42, 46, 0.84)',
    borderWidth: 1.5,
    borderColor: COLORS.surface,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  recDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.danger,
  },
  recText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.surface,
    includeFontPadding: false,
  },
  locationPill: {
    flexShrink: 1,
    backgroundColor: 'rgba(255, 253, 249, 0.92)',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  locationText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  muteButton: {
    backgroundColor: COLORS.gold,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  muteButtonMuted: {
    backgroundColor: COLORS.surfaceMuted,
  },
  muteButtonPressed: {
    opacity: 0.78,
  },
  muteButtonIcon: {
    fontSize: 13,
    lineHeight: 16,
  },
  zoomBarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 14,
    alignItems: 'center',
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 253, 249, 0.92)',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    padding: 4,
  },
  zoomPill: {
    minWidth: 42,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomPillActive: {
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
  },
  zoomPillPressed: {
    opacity: 0.78,
  },
  zoomPillText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  zoomPillTextActive: {
    color: COLORS.ink,
  },
  cameraErrorBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.danger,
    borderRadius: 10,
    padding: 10,
  },
  cameraErrorText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    color: COLORS.danger,
    textAlign: 'center',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flipButtonWrapper: {
    width: 56,
    height: 54,
    position: 'relative',
    paddingBottom: RETRO_SHADOW_OFFSET,
  },
  flipFacePressed: {
    transform: [{ translateY: RETRO_SHADOW_OFFSET }],
  },
  flipShadow: {
    position: 'absolute',
    top: RETRO_SHADOW_OFFSET,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 12,
  },
  flipFace: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flashButtonWrapper: {
    minWidth: 78,
    height: 54,
    position: 'relative',
    paddingBottom: RETRO_SHADOW_OFFSET,
  },
  flashFace: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flashFaceActive: {
    backgroundColor: '#E9B84A',
  },
  flashText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  shutterButton: {
    flex: 1,
  },
  filterSection: {
    gap: 8,
  },
  filterSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  filterSectionLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  filterActiveLabel: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.ink,
  },
  filterGrid: {
    gap: 8,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterPresetWrapper: {
    flex: 1,
    position: 'relative',
    paddingRight: 2,
    paddingBottom: 3,
  },
  filterPresetShadow: {
    position: 'absolute',
    top: 3,
    left: 2,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.ink,
    borderRadius: 10,
  },
  filterPresetFace: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterSwatchDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    flexShrink: 0,
  },
  filterPresetFaceActive: {
    backgroundColor: '#E8B84B',
  },
  filterPresetFacePressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  filterPresetText: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  filterPresetTextActive: {
    color: COLORS.ink,
  },
  keyboardView: {
    flex: 1,
  },
  previewScrollContent: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 44,
    gap: 16,
  },
  previewHeader: {
    gap: 2,
  },
  polaroidCard: {
    width: '100%',
    padding: 12,
  },
  polaroidPhotoFrame: {
    width: '100%',
    aspectRatio: 4 / 4.2,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
  },
  polaroidImage: {
    width: '100%',
    height: '100%',
  },
  polaroidFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: 2,
  },
  polaroidLocationPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  polaroidLocationText: {
    flex: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 12,
    color: COLORS.ink,
  },
  polaroidStamp: {
    fontFamily: FONTS.pixel,
    fontSize: 10,
    color: COLORS.inkMuted,
    includeFontPadding: false,
  },
  formCard: {
    width: '100%',
  },
  formBody: {
    gap: 14,
  },
  fieldGroup: {
    gap: 6,
  },
  inputLabel: {
    fontFamily: FONTS.pixelBold,
    fontSize: 11,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  input: {
    borderWidth: 2,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: FONTS.mono,
    fontSize: 14,
    color: COLORS.ink,
  },
  captionInput: {
    minHeight: 76,
    textAlignVertical: 'top',
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  categoryPill: {
    backgroundColor: COLORS.background,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  categoryPillPressed: {
    opacity: 0.78,
  },
  categoryPillText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  categoryPillTextActive: {
    color: COLORS.ink,
  },
  capsuleSection: {
    gap: 8,
  },
  capsuleLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  capsuleActiveTag: {
    backgroundColor: '#2C2520',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  capsuleActiveTagText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: '#E8B84B',
    includeFontPadding: false,
  },
  capsuleRows: {
    gap: 8,
  },
  capsuleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  capsulePill: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  capsulePillActive: {
    backgroundColor: '#E8B84B',
  },
  capsulePillTextGroup: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsulePillText: {
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  capsulePillTextActive: {
    color: COLORS.ink,
  },
  capsuleCustomSubText: {
    fontFamily: FONTS.monoBold,
    fontSize: 9.5,
    color: COLORS.primary,
    textAlign: 'center',
  },
  capsuleCustomSubTextActive: {
    color: '#2C2520',
  },
  capsuleHintBox: {
    backgroundColor: '#2C2520',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  capsuleHintText: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: '#FAF6EE',
  },
  tagCountBadge: {
    backgroundColor: '#E8B84B',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  tagCountBadgeText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 8,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  tagMembersWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 8,
  },
  tagMemberChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 999,
    paddingLeft: 5,
    paddingRight: 10,
    paddingVertical: 5,
    maxWidth: '100%',
  },
  tagMemberChipActive: {
    backgroundColor: '#E8B84B',
  },
  tagMemberName: {
    flexShrink: 1,
    fontFamily: FONTS.monoBold,
    fontSize: 11.5,
    color: COLORS.inkMuted,
  },
  tagMemberNameActive: {
    color: COLORS.ink,
  },
  tagMemberCheck: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  tagEmptyHint: {
    fontFamily: FONTS.mono,
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.inkMuted,
  },
  tagAutoShelfNote: {
    fontFamily: FONTS.monoBold,
    fontSize: 10.5,
    lineHeight: 15,
    color: COLORS.secondary,
  },
  galleryShelfToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.background,
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  galleryShelfToggleRowActive: {
    backgroundColor: '#FAF0C8',
  },
  galleryShelfToggleMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  galleryShelfToggleTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10.5,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  galleryShelfToggleSub: {
    fontFamily: FONTS.mono,
    fontSize: 10.5,
    color: COLORS.inkMuted,
  },
  errorBox: {
    backgroundColor: '#FBE8EA',
    borderWidth: 2,
    borderColor: COLORS.danger,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    fontFamily: FONTS.mono,
    fontSize: 12,
    lineHeight: 18,
    color: COLORS.danger,
  },
  previewActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  retakeButton: {
    flex: 1,
  },
  saveButton: {
    flex: 1.4,
  },
  quotaBanner: {
    backgroundColor: '#FAF0C8',
    borderWidth: 2,
    borderColor: COLORS.ink,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  quotaBannerFull: {
    backgroundColor: '#FBE8EA',
    borderColor: COLORS.danger,
  },
  quotaBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  quotaBannerTitle: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10.5,
    color: COLORS.ink,
    includeFontPadding: false,
  },
  quotaBannerCount: {
    fontFamily: FONTS.monoBold,
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  quotaBannerText: {
    fontFamily: FONTS.mono,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.ink,
  },
  quotaManageButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#E9B84A',
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  quotaManageButtonPressed: {
    opacity: 0.78,
  },
  quotaManageButtonText: {
    fontFamily: FONTS.pixelBold,
    fontSize: 10,
    color: COLORS.ink,
    includeFontPadding: false,
  },
});
