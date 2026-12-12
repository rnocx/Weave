/* ═══════════════════════════════════════════════════════════════════════════
   Settings dialog
   ═══════════════════════════════════════════════════════════════════════════ */
function openSettings(section) {
  syncSettingsUI();
  if (S.connected && !S.smartFilterBusy) readSmartFilter().catch(() => {});
  renderAbout();
  renderInstallRow();
  const d = $('#settingsDlg');
  if (!d.open) { d.showModal(); overlayOpened(); }
  renderRecentUploads();
  if (settings.uploadBackend === 'jirafeau') testUploadServer();
  if (section === 'uploads') { const body = $('#settingsDlg .dlg-b'); body.scrollTop = $('#setUploads').offsetTop - body.offsetTop; }
  if (section === 'about') $('#aboutSec').scrollIntoView({ block: 'start' });
}

function syncSettingsUI() {
  renderSmartFilterControls();
  $$('#settingsDlg [data-setting]').forEach(el => {
    const k = el.dataset.setting;
    if (k === 'smartFilter') return;   // an older cached Settings form
    if (el.classList.contains('seg')) $$('button', el).forEach(b => b.classList.toggle('on', b.dataset.v === String(settings[k])));
    else if (el.type === 'checkbox') el.checked = !!settings[k];
    else if (el.matches('input, select') && document.activeElement !== el) el.value = settings[k] ?? '';
  });
  const fontSize = $('#fontSize');
  if (fontSize) {
    fontSize.setAttribute('aria-valuetext', settings.fontSize + ' pixels');
    $('#fontSizeValue').value = settings.fontSize + ' px';
  }
  const css = $('#customCssText');
  if (css && document.activeElement !== css) css.value = settings.customCss || '';
  const cnt = $('#customCssCount');
  if (cnt) cnt.textContent = `${(settings.customCss || '').length.toLocaleString()} / ${CUSTOM_CSS_MAX.toLocaleString()} characters`;
  $('#upJirafeau').hidden = settings.uploadBackend !== 'jirafeau';
  $('#upLitterbox').hidden = settings.uploadBackend !== 'litterbox';
  $('#upTmpfiles').hidden = settings.uploadBackend !== 'tmpfiles';
  $('#upFilebin').hidden = settings.uploadBackend !== 'filebin';
  $('#swatches').innerHTML =
    `<button type="button" data-accent="auto" title="Theme's accent" aria-label="Theme's accent" style="--sw:var(--theme-accent)" class="sw-theme${ACCENTS[settings.accent] ? '' : ' on'}">A</button>` +
    Object.entries(ACCENTS).map(([k, v]) =>
      `<button type="button" data-accent="${k}" title="${k}" style="background:${v};--sw:${v}" class="${settings.accent === k ? 'on' : ''}"></button>`).join('');
  for (const mode of ['dark', 'light']) {
    const cur = effectivePalette(mode);
    $('#' + mode + 'Themes').innerHTML = Object.entries(THEMES[mode]).map(([k, name]) =>
      `<button type="button" class="theme-card${k === cur ? ' on' : ''}" data-mode="${mode}" data-palette="${k}" data-theme-pick="${mode}Theme" aria-pressed="${k === cur}">` +
      `<span class="tc-name">${name}</span>` +
      `<span class="tc-dots">${[1, 2, 3, 4, 5, 6].map(i => `<i style="background:var(--a${i})"></i>`).join('')}</span></button>`).join('');
  }
}
async function setSetting(k, v) {
  if (k === 'fontSize') v = normalizeFontSize(v);
  if (k === 'smartFilter') return setSmartFilter(!!v);
  if (k === 'notify' && v) {
    if (!('Notification' in window)) { toast('Notifications are not supported in this browser', { error: true }); v = false; }
    else if (Notification.permission !== 'granted') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { toast('Notification permission was denied', { error: true }); v = false; }
    }
  }
  settings[k] = v;
  if (k === 'notificationSound' && v) { prepareNotificationAudio(); playNotificationTone(); }
  if (k === 'hideJoins' && activeBuf() && S.search) {
    refreshSearchHits(activeBuf());
    updateSearchUI();
  }
  saveSettings();
  if (k === 'saveHistory') saveHistory();
  if (k === 'uploadUrl' || k === 'uploadBackend') { UP.info = null; testUploadServer(); }
  syncSettingsUI();
  applySettings({ rerender: true });
  if (['accent', 'theme', 'darkTheme', 'lightTheme'].includes(k)) updateAppManifest();   // after applySettings: reads the new colours
}
