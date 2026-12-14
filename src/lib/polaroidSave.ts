import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { type RefObject } from 'react';
import { Linking, Platform, Share } from 'react-native';
import {
  captureRef,
  releaseCapture,
  type ViewShotRef,
} from 'react-native-view-shot';

import { type AlertContextValue } from '@/context/AlertContext';

async function openNativeImageShare(
  uri: string,
  placeName: string
): Promise<boolean> {
  try {
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(uri, {
        mimeType: 'image/jpeg',
        dialogTitle: `Bagikan Polaroid: ${placeName}`,
      });
      return true;
    }
  } catch {
    // Lanjut ke fallback Share bawaan react-native.
  }

  try {
    await Share.share({
      title: `Jejak • ${placeName}`,
      message: `Kenangan Jejak di ${placeName} • JEJAK • JURNAL PETUALANGAN`,
      url: uri,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Captures the Polaroid `ViewShot` container into a temporary image file using
 * `captureRef` and opens the system Share sheet (IG Story, WhatsApp, etc.).
 */
export async function shareViewShotPolaroid(
  shotRef: RefObject<ViewShotRef | null>,
  placeName: string,
  showAlert: AlertContextValue['showAlert']
): Promise<boolean> {
  if (Platform.OS === 'web') {
    showAlert({
      title: 'Khusus Aplikasi HP',
      message:
        'Fitur bagikan kartu Polaroid tersedia di aplikasi Android dan iOS.',
    });
    return false;
  }

  let capturedUri: string | null = null;
  let shared = false;

  try {
    if (!shotRef.current) {
      throw new Error('Kartu Polaroid belum siap.');
    }

    capturedUri = await captureRef(shotRef, {
      format: 'jpg',
      quality: 0.94,
      result: 'tmpfile',
    });

    shared = await openNativeImageShare(capturedUri, placeName);
    if (!shared) {
      throw new Error('Dialog share sistem tidak tersedia di perangkat ini.');
    }

    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success
    ).catch(() => {});
    return true;
  } catch {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => {}
    );
    showAlert({
      title: 'Gagal Membagikan',
      message: 'Kartu Polaroid belum bisa dibagikan sekarang. Coba lagi ya.',
    });
    return false;
  } finally {
    if (capturedUri && !shared) {
      try {
        releaseCapture(capturedUri);
      } catch {
        // Abaikan kegagalan pembersihan berkas sementara.
      }
    }
  }
}

/**
 * Captures the Polaroid `ViewShot` container with `captureRef` and saves it
 * into the device gallery, automatically falling back to the native share
 * sheet if saving to the library is rejected by Expo Go or Android sandbox rules.
 */
export async function saveViewShotToGallery(
  shotRef: RefObject<ViewShotRef | null>,
  placeName: string,
  showAlert: AlertContextValue['showAlert']
): Promise<void> {
  if (Platform.OS === 'web') {
    showAlert({
      title: 'Khusus Aplikasi HP',
      message:
        'Simpan kartu Polaroid ke galeri tersedia di aplikasi Android dan iOS.',
    });
    return;
  }

  let capturedUri: string | null = null;
  let sharedViaSheet = false;

  try {
    let permissionResult: MediaLibrary.PermissionResponse | null = null;
    try {
      permissionResult = await MediaLibrary.requestPermissionsAsync(true);
    } catch {
      // Di beberapa lingkungan Expo Go / Android, permintaan izin MediaLibrary dapat ditolak sandbox.
      permissionResult = null;
    }

    if (permissionResult && permissionResult.status !== 'granted') {
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});

      if (!permissionResult.canAskAgain) {
        showAlert({
          title: 'Izin Galeri Dimatikan',
          message:
            'Nyalakan izin foto/galeri di pengaturan HP supaya kartu Polaroid bisa disimpan.',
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
      } else {
        showAlert({
          title: 'Izin Galeri Dibutuhkan',
          message:
            'Izinkan akses galeri agar kartu Polaroid ini bisa disimpan ke HP-mu.',
        });
      }
      return;
    }

    if (!shotRef.current) {
      throw new Error('Polaroid frame belum siap.');
    }

    capturedUri = await captureRef(shotRef, {
      format: 'jpg',
      quality: 0.92,
      result: 'tmpfile',
    });

    if (permissionResult?.status === 'granted') {
      try {
        await MediaLibrary.saveToLibraryAsync(capturedUri);
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        ).catch(() => {});
        showAlert({
          title: 'Tersimpan di Galeri!',
          message: `Kartu Polaroid "${placeName}" berhasil disimpan ke galeri HP-mu.`,
        });
        return;
      } catch {
        // Fallback otomatis ke dialog share native jika saveToLibraryAsync ditolak sandbox.
      }
    }

    sharedViaSheet = await openNativeImageShare(capturedUri, placeName);
    if (!sharedViaSheet) {
      throw new Error('Sharing tidak tersedia di perangkat ini.');
    }
  } catch {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
      () => {}
    );
    showAlert({
      title: 'Gagal Menyimpan',
      message:
        'Kartu Polaroid belum berhasil disimpan ke galeri. Coba lagi ya.',
    });
  } finally {
    if (capturedUri && !sharedViaSheet) {
      try {
        releaseCapture(capturedUri);
      } catch {
        // Abaikan kegagalan pembersihan berkas sementara.
      }
    }
  }
}
