import { Linking, Platform } from 'react-native';

/**
 * Opens a PDF produced asynchronously (e.g. by the job-report-pdf edge function).
 * On web, popup blockers kill window.open() calls made after an `await`, so the
 * tab is opened synchronously on the tap and pointed at the URL when it is ready.
 */
export async function openPdfFrom(getUrl: () => Promise<string>): Promise<void> {
  const win = Platform.OS === 'web' ? window.open('', '_blank') : null;
  try {
    const url = await getUrl();
    if (win) win.location.href = url;
    else await Linking.openURL(url);
  } catch (e) {
    win?.close();
    throw e;
  }
}
