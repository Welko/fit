import { openSheet } from './dialog.js';

const shareNow = async data => {
  try {
    await navigator.share(data);
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  }
};

/**
 * iOS opens the share sheet only right after a tap. When a file took a while to
 * make, the tap has expired: show a button so the next tap shares it.
 */
function shareAfterTap(file, text) {
  return new Promise((resolve, reject) => {
    openSheet(file.name, '<button class="btn ink wide" data-share>Share</button>', {
      onClick(ev, close) {
        if (!ev.target.closest('[data-share]')) return;
        shareNow({ files: [file], ...(text ? { text } : {}) }).then(resolve, reject);
        close('shared');
      },
      onClose: value => { if (value === null) resolve(); },
    });
  });
}

/** The phone's share sheet (send, or save to Files), with an optional line of text; a download elsewhere. */
export async function shareFile(file, text) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await shareNow({ files: [file], ...(text ? { text } : {}) });
    } catch (error) {
      if (error.name !== 'NotAllowedError') throw error;
      await shareAfterTap(file, text);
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
