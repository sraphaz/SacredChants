/**
 * Visual bug reporter: the report is written here and finished in the GitHub
 * issue form, which opens pre-filled. No server is involved; since a URL cannot
 * carry an image, the screenshot goes to the clipboard (or to a download).
 */
(function () {
  var cfg = window.__SC_BUG_REPORT__ || { issueUrl: '', basePath: '/' };
  /** GitHub rejects longer addresses, and non-Latin text grows a lot when encoded. */
  var MAX_ISSUE_URL = 7500;
  var openBtn = document.getElementById('sc-bug-report-open');
  var dialog = document.getElementById('sc-bug-report-dialog');
  var titleInput = document.getElementById('sc-bug-report-title');
  var descInput = document.getElementById('sc-bug-report-description');
  var selectBtn = document.getElementById('sc-bug-report-select');
  var fileInput = document.getElementById('sc-bug-report-file');
  var uploadBtn = document.getElementById('sc-bug-report-upload');
  var clearBtn = document.getElementById('sc-bug-report-clear-image');
  var submitBtn = document.getElementById('sc-bug-report-submit');
  var closeBtn = document.getElementById('sc-bug-report-close');
  var cancelBtn = document.getElementById('sc-bug-report-cancel');
  var statusEl = document.getElementById('sc-bug-report-status');
  var previewWrap = document.getElementById('sc-bug-report-preview-wrap');
  var previewImg = document.getElementById('sc-bug-report-preview');
  var cropHint = document.getElementById('sc-bug-report-crop-hint');
  var cropOverlay = document.getElementById('sc-bug-report-crop-overlay');
  var cropBox = document.getElementById('sc-bug-report-crop-box');
  var i18nEl = document.getElementById('sc-bug-report-i18n');

  if (!openBtn || !dialog) return;

  var labels = {};
  try {
    labels = JSON.parse(i18nEl && i18nEl.textContent ? i18nEl.textContent : '{}');
  } catch (e) {
    labels = {};
  }

  var imageDataUrl = null;
  var selection = null;
  var cropState = null;
  var pickingFile = false;
  var suppressCloseReset = false;
  var blockSubmitUntil = 0;
  var draft = { title: '', description: '' };

  function uiLocale() {
    return (
      (document.documentElement.dataset && document.documentElement.dataset.locale) || 'en'
    );
  }

  function t(key) {
    var loc = uiLocale();
    var pack = labels[loc] || labels.en || {};
    return pack[key] || (labels.en && labels.en[key]) || key;
  }

  function setStatus(msg, isError) {
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.classList.toggle('sc-bug-report-status--error', !!isError);
  }

  function syncDraftFromInputs() {
    draft.title = titleInput ? titleInput.value : '';
    draft.description = descInput ? descInput.value : '';
  }

  function applyDraftToInputs() {
    if (titleInput) titleInput.value = draft.title;
    if (descInput) descInput.value = draft.description;
  }

  function setPreview(dataUrl, alt) {
    if (!previewWrap || !previewImg) return;
    if (!dataUrl) {
      previewWrap.hidden = true;
      previewImg.removeAttribute('src');
      if (clearBtn) clearBtn.hidden = true;
      return;
    }
    previewImg.src = dataUrl;
    previewImg.alt = alt || t('previewAlt');
    previewWrap.hidden = false;
    if (clearBtn) clearBtn.hidden = false;
  }

  function clearImage() {
    imageDataUrl = null;
    selection = null;
    if (fileInput) fileInput.value = '';
    setPreview(null);
  }

  function resetReport() {
    draft = { title: '', description: '' };
    clearImage();
    applyDraftToInputs();
    setStatus('');
  }

  function blockAccidentalSubmit(ms) {
    blockSubmitUntil = Date.now() + (ms || 1000);
    if (submitBtn) {
      submitBtn.disabled = true;
      setTimeout(function () {
        if (Date.now() >= blockSubmitUntil && submitBtn && !pickingFile) {
          submitBtn.disabled = false;
        }
      }, (ms || 1000) + 20);
    }
  }

  function isSubmitBlocked() {
    return pickingFile || Date.now() < blockSubmitUntil;
  }

  function isDiscardBlocked() {
    return pickingFile || Date.now() < blockSubmitUntil;
  }

  function ensureDialogOpen() {
    if (dialog.open) return;
    suppressCloseReset = true;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    applyDraftToInputs();
    if (imageDataUrl) setPreview(imageDataUrl, t('previewAlt'));
    setTimeout(function () {
      suppressCloseReset = false;
    }, 0);
  }

  function openDialog(opts) {
    var fresh = opts && opts.fresh;
    if (fresh) resetReport();
    else applyDraftToInputs();
    if (imageDataUrl) setPreview(imageDataUrl, t('previewAlt'));
    else if (fresh) setPreview(null);
    setStatus('');
    ensureDialogOpen();
  }

  function closeDialog(opts) {
    if (isDiscardBlocked() && (!opts || opts.discard !== false)) {
      // Ignore accidental cancel/close right after file pick / crop.
      return;
    }
    var discard = !opts || opts.discard !== false;
    pickingFile = false;
    suppressCloseReset = true;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    endCrop();
    if (discard) {
      resetReport();
    }
    setTimeout(function () {
      suppressCloseReset = false;
    }, 0);
  }

  function captureScriptUrl() {
    var base = cfg.basePath || '/';
    if (base.charAt(base.length - 1) !== '/') base += '/';
    return base + 'scripts/modern-screenshot.min.js';
  }

  function isBugReportUiNode(node) {
    if (!node || node.nodeType !== 1) return false;
    var id = node.id || '';
    if (
      id === 'sc-bug-report-crop-overlay' ||
      id === 'sc-bug-report-dialog' ||
      id === 'sc-bug-report-open' ||
      id === 'sc-bug-report-file' ||
      id === 'sc-bug-report-i18n'
    ) {
      return true;
    }
    var cls = node.classList;
    return !!(
      cls &&
      (cls.contains('sc-bug-report-crop') ||
        cls.contains('sc-bug-report-fab') ||
        cls.contains('sc-bug-report-dialog'))
    );
  }

  /**
   * Capture page pixels. Prefer modern-screenshot (handles color-mix / color()).
   * html2canvas 1.4.x throws on CSS color() and is not used.
   * Tests may stub window.modernScreenshot.domToCanvas.
   */
  function loadCaptureLib() {
    if (window.modernScreenshot && typeof window.modernScreenshot.domToCanvas === 'function') {
      return Promise.resolve(window.modernScreenshot);
    }
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-sc-bug-capture="1"]');
      if (existing) {
        existing.addEventListener('load', function () {
          if (window.modernScreenshot && window.modernScreenshot.domToCanvas) {
            resolve(window.modernScreenshot);
          } else {
            reject(new Error('modern-screenshot missing'));
          }
        });
        existing.addEventListener('error', reject);
        return;
      }
      var s = document.createElement('script');
      s.src = captureScriptUrl();
      s.async = true;
      s.setAttribute('data-sc-bug-capture', '1');
      s.onload = function () {
        if (window.modernScreenshot && window.modernScreenshot.domToCanvas) {
          resolve(window.modernScreenshot);
        } else {
          reject(new Error('modern-screenshot missing'));
        }
      };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function cssColorForCapture(value, fallback) {
    if (!value || value === 'transparent' || value === 'rgba(0, 0, 0, 0)') return fallback;
    if (value.indexOf('color(srgb') === 0) {
      var m = value.match(
        /color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?/
      );
      if (m) {
        var r = Math.round(parseFloat(m[1]) * 255);
        var g = Math.round(parseFloat(m[2]) * 255);
        var b = Math.round(parseFloat(m[3]) * 255);
        var a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        return a < 1
          ? 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'
          : 'rgb(' + r + ',' + g + ',' + b + ')';
      }
    }
    return value;
  }

  function capturePageCanvas(lib) {
    var scale = Math.min(2, window.devicePixelRatio || 1);
    var bg = cssColorForCapture(
      window.getComputedStyle(document.body).backgroundColor,
      '#ffffff'
    );
    return lib
      .domToCanvas(document.documentElement, {
        scale: scale,
        backgroundColor: bg,
        filter: function (node) {
          return !isBugReportUiNode(node);
        },
      })
      .then(function (canvas) {
        return { canvas: canvas, scale: scale };
      });
  }

  function startCrop() {
    if (!cropOverlay || !cropBox) return;
    syncDraftFromInputs();
    suppressCloseReset = true;
    blockAccidentalSubmit(800);
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
    cropOverlay.hidden = false;
    cropOverlay.setAttribute('aria-hidden', 'false');
    if (cropHint) cropHint.hidden = false;
    cropBox.hidden = true;
    cropState = { dragging: false, x0: 0, y0: 0, x1: 0, y1: 0 };
    document.body.classList.add('sc-bug-report-cropping');
    setTimeout(function () {
      suppressCloseReset = false;
    }, 0);
  }

  function endCrop() {
    if (!cropOverlay || !cropBox) return;
    cropOverlay.hidden = true;
    cropOverlay.setAttribute('aria-hidden', 'true');
    cropBox.hidden = true;
    cropState = null;
    document.body.classList.remove('sc-bug-report-cropping');
    if (cropHint) cropHint.hidden = true;
  }

  function updateCropBox() {
    if (!cropState || !cropBox) return;
    var x = Math.min(cropState.x0, cropState.x1);
    var y = Math.min(cropState.y0, cropState.y1);
    var w = Math.abs(cropState.x1 - cropState.x0);
    var h = Math.abs(cropState.y1 - cropState.y0);
    cropBox.hidden = w < 2 || h < 2;
    cropBox.style.left = x + 'px';
    cropBox.style.top = y + 'px';
    cropBox.style.width = w + 'px';
    cropBox.style.height = h + 'px';
  }

  function resumeAfterCapture() {
    blockAccidentalSubmit(1200);
    // Keep modal from eating the synthetic click; restore preview explicitly.
    suppressCloseReset = true;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    applyDraftToInputs();
    if (imageDataUrl) setPreview(imageDataUrl, t('previewAlt'));
    setTimeout(function () {
      suppressCloseReset = false;
    }, 50);
  }

  function finishCrop() {
    if (!cropState) return;
    var x = Math.min(cropState.x0, cropState.x1);
    var y = Math.min(cropState.y0, cropState.y1);
    var w = Math.abs(cropState.x1 - cropState.x0);
    var h = Math.abs(cropState.y1 - cropState.y0);
    endCrop();
    if (w < 8 || h < 8) {
      resumeAfterCapture();
      setStatus('');
      return;
    }
    setStatus(t('capturing'));
    // Prevent dialog close/cancel from wiping the draft while capture is async.
    blockAccidentalSubmit(2500);
    loadCaptureLib()
      .then(function (lib) {
        return capturePageCanvas(lib);
      })
      .then(function (shot) {
        var scale = shot.scale;
        var canvas = shot.canvas;
        // Selection uses viewport (client) coords; canvas is document-rooted.
        var sx = Math.round((x + window.scrollX) * scale);
        var sy = Math.round((y + window.scrollY) * scale);
        var sw = Math.round(w * scale);
        var sh = Math.round(h * scale);
        if (sx < 0) {
          sw += sx;
          sx = 0;
        }
        if (sy < 0) {
          sh += sy;
          sy = 0;
        }
        sw = Math.min(sw, Math.max(0, canvas.width - sx));
        sh = Math.min(sh, Math.max(0, canvas.height - sy));
        if (sw < 1 || sh < 1) {
          throw new Error('crop out of bounds');
        }
        var out = document.createElement('canvas');
        out.width = sw;
        out.height = sh;
        var ctx = out.getContext('2d');
        ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
        return out;
      })
      .then(function (out) {
        var dataUrl = out.toDataURL('image/png');
        imageDataUrl = dataUrl;
        selection = { x: x, y: y, width: w, height: h };
        resumeAfterCapture();
        setStatus('');
      })
      .catch(function () {
        resumeAfterCapture();
        setStatus(t('errorImage'), true);
      });
  }

  function fileToDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || ''));
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function beginFilePick() {
    syncDraftFromInputs();
    pickingFile = true;
    if (submitBtn) submitBtn.disabled = true;
  }

  function finishFilePick() {
    pickingFile = false;
    blockAccidentalSubmit(900);
  }

  function environmentText() {
    var lines = [
      'Page: ' + window.location.href.slice(0, 500),
      'Locale: ' + uiLocale(),
      'Viewport: ' + Math.round(window.innerWidth) + '×' + Math.round(window.innerHeight),
      'User-Agent: ' + (navigator.userAgent || '—').slice(0, 300),
    ];
    if (selection) {
      lines.push(
        'Selected region (CSS px): x=' + Math.round(selection.x) +
          ', y=' + Math.round(selection.y) +
          ', w=' + Math.round(selection.width) +
          ', h=' + Math.round(selection.height)
      );
    }
    return lines.join('\n');
  }

  /** Pre-filled GitHub form address; the description is shortened if it does not fit. */
  function buildIssueUrl() {
    var title = draft.title.trim();
    // Array.from keeps surrogate pairs whole, so encodeURIComponent never throws.
    var chars = Array.from(draft.description.trim());
    function build(count) {
      var text = chars.slice(0, count).join('');
      if (count < chars.length) text += ' […]';
      return (
        cfg.issueUrl +
        '&title=' + encodeURIComponent('[Bug] ' + title) +
        '&environment=' + encodeURIComponent(environmentText()) +
        '&description=' + encodeURIComponent(text)
      );
    }
    var url = build(chars.length);
    if (url.length <= MAX_ISSUE_URL) return { url: url, shortened: false };
    var low = 0;
    var high = chars.length - 1;
    while (low < high) {
      var mid = Math.ceil((low + high) / 2);
      if (build(mid).length <= MAX_ISSUE_URL) low = mid;
      else high = mid - 1;
    }
    return { url: build(low), shortened: true };
  }

  /** The clipboard only takes PNG, so uploads in other formats are redrawn. */
  function imageAsPngBlob(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext('2d').drawImage(img, 0, 0);
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error('png conversion failed'));
        }, 'image/png');
      };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  function copyImage(dataUrl) {
    try {
      return navigator.clipboard.write([
        new ClipboardItem({ 'image/png': imageAsPngBlob(dataUrl) }),
      ]);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function downloadImage(dataUrl) {
    var ext = (/^data:image\/(\w+)/.exec(dataUrl) || [])[1] || 'png';
    var a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'sacred-chants-report.' + ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /** The link stays visible in case the browser blocks the new tab. */
  function showOpened(url, messages) {
    setStatus(messages.join(' ') + ' ');
    if (!statusEl) return;
    var a = document.createElement('a');
    a.id = 'sc-bug-report-issue-link';
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = t('openLink');
    statusEl.appendChild(a);
  }

  function submitReport() {
    if (isSubmitBlocked()) return;
    syncDraftFromInputs();
    if (!draft.title.trim()) {
      setStatus(t('titleField'), true);
      if (titleInput) titleInput.focus();
      return;
    }
    var issue = buildIssueUrl();
    var messages = [t('opened')];
    if (issue.shortened) messages.push(t('textShortened'));

    // Copy before opening: the clipboard needs this page to be focused.
    var image = imageDataUrl;
    var imageReady = !image
      ? Promise.resolve()
      : copyImage(image).then(
          function () {
            messages.push(t('imageCopied'));
          },
          function () {
            downloadImage(image);
            messages.push(t('imageDownloaded'));
          }
        );
    blockAccidentalSubmit(1500);
    imageReady.then(function () {
      showOpened(issue.url, messages);
      window.open(issue.url, '_blank', 'noopener');
    });
  }

  openBtn.addEventListener('click', function (ev) {
    ev.preventDefault();
    openDialog({ fresh: false });
  });

  var form = document.getElementById('sc-bug-report-form');
  if (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
    });
  }

  if (titleInput) titleInput.addEventListener('input', syncDraftFromInputs);
  if (descInput) descInput.addEventListener('input', syncDraftFromInputs);

  if (closeBtn) {
    closeBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (isDiscardBlocked()) return;
      closeDialog({ discard: true });
    });
  }

  if (cancelBtn) {
    cancelBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (isDiscardBlocked()) return;
      closeDialog({ discard: true });
    });
  }

  dialog.addEventListener('cancel', function (ev) {
    ev.preventDefault();
    if (pickingFile || isDiscardBlocked()) return;
    closeDialog({ discard: true });
  });

  dialog.addEventListener('close', function () {
    if (suppressCloseReset || pickingFile || cropState) return;
    syncDraftFromInputs();
  });

  if (selectBtn) {
    selectBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      startCrop();
    });
  }

  if (uploadBtn && fileInput) {
    uploadBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      beginFilePick();
      fileInput.value = '';
      fileInput.click();
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      finishFilePick();
      if (!file) {
        resumeAfterCapture();
        return;
      }
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
        resumeAfterCapture();
        setStatus(t('errorImage'), true);
        return;
      }
      setStatus(t('capturing') || '');
      fileToDataUrl(file).then(function (dataUrl) {
        imageDataUrl = dataUrl;
        selection = null;
        resumeAfterCapture();
        setStatus('');
      });
    });
  }

  window.addEventListener('focus', function () {
    if (!pickingFile) return;
    setTimeout(function () {
      if (!pickingFile) return;
      if (fileInput && fileInput.files && fileInput.files.length) return;
      finishFilePick();
      resumeAfterCapture();
    }, 400);
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      clearImage();
    });
  }

  if (submitBtn) {
    submitBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (isSubmitBlocked()) return;
      submitReport();
    });
  }

  if (cropOverlay) {
    cropOverlay.addEventListener('pointerdown', function (ev) {
      if (!cropState) return;
      cropState.dragging = true;
      cropState.x0 = cropState.x1 = ev.clientX;
      cropState.y0 = cropState.y1 = ev.clientY;
      updateCropBox();
      try {
        cropOverlay.setPointerCapture(ev.pointerId);
      } catch (e) {}
    });
    cropOverlay.addEventListener('pointermove', function (ev) {
      if (!cropState || !cropState.dragging) return;
      cropState.x1 = ev.clientX;
      cropState.y1 = ev.clientY;
      updateCropBox();
    });
    cropOverlay.addEventListener('pointerup', function (ev) {
      if (!cropState || !cropState.dragging) return;
      cropState.dragging = false;
      cropState.x1 = ev.clientX;
      cropState.y1 = ev.clientY;
      finishCrop();
    });
    cropOverlay.addEventListener('pointercancel', function () {
      endCrop();
      resumeAfterCapture();
    });
  }

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && cropState) {
      endCrop();
      resumeAfterCapture();
    }
  });

})();
