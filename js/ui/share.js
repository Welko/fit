/** The phone's share sheet (send, or save to Files); a download elsewhere. */
export async function shareFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Shares text through the share sheet, or copies it where there is none. Returns 'copied' then. */
export async function shareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    }
    return 'shared';
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
