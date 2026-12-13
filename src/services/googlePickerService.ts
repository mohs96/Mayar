import { firebaseConfig } from '../firebase/config';
import { DriveFileItem } from './googleWorkspaceService';
import { initializeGapiForDrive, syncGapiAccessToken } from './googleGapiService';

export async function openGoogleDrivePickerWidget(options: {
  accessToken: string;
  mode: 'single' | 'multiple';
  mimeTypes?: string;
}): Promise<DriveFileItem[] | null> {
  const { pickerReady } = await initializeGapiForDrive();
  if (!pickerReady || !window.google?.picker) {
    throw new Error('تعذر تشغيل Google Picker بعد تهيئة مكتبة gapi.');
  }

  syncGapiAccessToken(options.accessToken);
  const pickerLib = window.google.picker;

  const pickerOrigin =
    window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
      ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
      : window.location.origin;

  const mimeTypes = options.mimeTypes || 'application/pdf';

  return new Promise<DriveFileItem[] | null>((resolve, reject) => {
    try {
      const myDriveView = new pickerLib.DocsView(pickerLib.ViewId.DOCS)
        .setIncludeFolders(true)
        .setMimeTypes(mimeTypes);

      const sharedView = new pickerLib.DocsView(pickerLib.ViewId.DOCS)
        .setIncludeFolders(true)
        .setOwnedByMe(false)
        .setMimeTypes(mimeTypes);

      const builder = new pickerLib.PickerBuilder()
        .addView(myDriveView)
        .addView(sharedView)
        .setOAuthToken(options.accessToken)
        .setOrigin(pickerOrigin)
        .setLocale('ar')
        .setTitle('اختر ملفات PDF من Google Drive')
        .setCallback((data: any) => {
          if (!data) return;
          if (data.action === pickerLib.Action.PICKED) {
            const docs: any[] = Array.isArray(data.docs) ? data.docs : [];
            const mapped: DriveFileItem[] = docs
              .filter((d) => d && d.id)
              .map((d) => ({
                id: String(d.id),
                name: String(d.name || `document_${d.id}.pdf`),
                mimeType: String(d.mimeType || 'application/pdf'),
                size: typeof d.sizeBytes === 'number' ? String(d.sizeBytes) : undefined,
                modifiedTime: d.lastEditedUtc
                  ? new Date(d.lastEditedUtc).toISOString()
                  : undefined,
                webViewLink: d.url ? String(d.url) : undefined,
                iconLink: d.iconUrl ? String(d.iconUrl) : undefined,
              }));
            resolve(mapped);
          } else if (data.action === pickerLib.Action.CANCEL) {
            resolve(null);
          }
        });

      const appIdNum = String(firebaseConfig.messagingSenderId || '').trim();
      if (appIdNum && /^\d+$/.test(appIdNum)) {
        builder.setAppId(appIdNum);
      }

      if (options.mode === 'multiple') {
        builder.enableFeature(pickerLib.Feature.MULTISELECT_ENABLED);
      }

      const picker = builder.build();
      picker.setVisible(true);
    } catch (err: any) {
      reject(
        new Error(
          err?.message ||
            'تعذر فتح منتقي Google Drive. تأكد من تفعيل Google Picker API في Google Cloud.'
        )
      );
    }
  });
}
