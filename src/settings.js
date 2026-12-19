/* ═══════════════════════════════════════════════════════════════════════════
   Settings dialog
   ═══════════════════════════════════════════════════════════════════════════ */
let settingsPage = '';
let settingsAppearance = 'colors';

function openSettings(section) {
  const d = $('#settingsDlg');
  if (!d.open) settingsAppearance = 'colors';
  syncSettingsUI();
  if (S.connected && !S.smartFilterBusy) readSmartFilter().catch(() => {});
  renderAbout();
  renderInstallRow();
  if ($('#settingsSearch')) {
    if (section || !d.open) showSettingsPage(section || (isPhone() ? '' : 'appearance'));
  }
  if (!d.open) { d.showModal(); overlayOpened(); }
  renderRecentUploads();
  if (settings.uploadBackend === 'jirafeau') testUploadServer();
  // Cached pages with the older Settings markup still open these sections.
  if (!$('#settingsSearch')) {
    if (section === 'uploads') $('#setUploads').scrollIntoView({ block: 'start' });
    if (section === 'about') $('#aboutSec').scrollIntoView({ block: 'start' });
  }
}

function showSettingsPage(page) {
  settingsPage = page;
  $('#settingsSearch').value = '';
  renderSettingsNavigation(true);
}

function renderSettingsNavigation(resetScroll = false) {
  const search = $('#settingsSearch');
  if (!search) return;
  const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const phone = isPhone();
  if (!phone && !settingsPage) settingsPage = 'appearance';
  const detail = phone && !!settingsPage && !searching;
  const index = phone && !settingsPage && !searching;
  const dialog = $('#settingsDlg');
  dialog.classList.toggle('settings-detail', detail);
  $('#settingsNav').hidden = phone && !index;
  $('#settingsBack').hidden = !detail;
  $('#settingsSearchLabel').hidden = detail;
  $('#settingsHeading').textContent = detail ? $('#settingsTitle-' + settingsPage).textContent : 'Settings';
  $('#settingsSearchHeading').hidden = !searching;
  const content = $('#settingsContent');
  content.hidden = index;
  for (const button of $$('[data-settings-nav]', dialog)) {
    if (!searching && button.dataset.settingsNav === settingsPage) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  for (const button of $$('[data-settings-appearance]', dialog)) {
    button.parentElement.hidden = searching;
    button.setAttribute('aria-pressed', String(button.dataset.settingsAppearance === settingsAppearance));
  }
  let matches = 0;
  for (const page of $$('[data-settings-page]', content)) {
    page.hidden = !searching && page.dataset.settingsPage !== settingsPage;
    const title = $('.settings-page-title', page).textContent;
    let pageMatches = 0;
    for (const group of $$('.set-sec', page)) {
      if (group.dataset.settingsPane) group.hidden = !searching && group.dataset.settingsPane !== settingsAppearance;
      const context = [title, $('h4', group)?.textContent, group.dataset.settingsKeywords].join(' ');
      let groupMatches = 0;
      for (const row of $$('.set-row', group)) {
        let match = true;
        if (searching) {
          const labels = $$('[aria-label]', row).map(el => el.getAttribute('aria-label')).join(' ');
          const text = [context, row.dataset.settingsKeywords, row.textContent, labels].join(' ').toLowerCase();
          match = !row.closest('[hidden]') && terms.every(term => text.includes(term));
        }
        row.classList.toggle('settings-filtered', !match);
        groupMatches += Number(match);
      }
      group.classList.toggle('settings-filtered', searching && !groupMatches);
      pageMatches += groupMatches;
    }
    if (searching) page.hidden = !pageMatches;
    matches += pageMatches;
  }
  $('#settingsNoResults').hidden = !searching || matches > 0;
  if (resetScroll) content.scrollTop = 0;
}

function initSettingsNavigation() {
  const search = $('#settingsSearch');
  if (!search) return;
  const nav = $('#settingsNav'), back = $('#settingsBack');
  nav.addEventListener('click', event => {
    const button = event.target.closest('[data-settings-nav]');
    if (!button) return;
    showSettingsPage(button.dataset.settingsNav);
    if (isPhone()) back.focus({ preventScroll: true });
  });
  back.addEventListener('click', () => {
    const previous = $('[data-settings-nav="' + settingsPage + '"]', nav);
    showSettingsPage('');
    previous?.focus({ preventScroll: true });
  });
  $('.settings-appearance-tabs').addEventListener('click', event => {
    const button = event.target.closest('[data-settings-appearance]');
    if (!button) return;
    settingsAppearance = button.dataset.settingsAppearance;
    renderSettingsNavigation(true);
  });
  search.addEventListener('input', () => renderSettingsNavigation(true));
  search.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !search.value) return;
    event.preventDefault();
    search.value = '';
    renderSettingsNavigation(true);
  });
}

function syncSettingsUI() {
  renderSmartFilterControls();
  $$('#settingsDlg [data-setting]').forEach(el => {
    const k = el.dataset.setting;
    if (k === 'smartFilter') return;   // an older cached Settings form
    if (el.classList.contains('seg')) $$('button', el).forEach(b => {
      const on = b.dataset.v === String(settings[k]);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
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
  const swatches = $('#swatches');
  if (!swatches.childElementCount) swatches.innerHTML =
    `<button type="button" data-accent="auto" title="Theme's accent" aria-label="Theme's accent" style="--sw:var(--theme-accent)" class="sw-theme"><span>A</span></button>` +
    Object.entries(ACCENTS).map(([k, v]) =>
      `<button type="button" data-accent="${k}" title="${k}" aria-label="${k[0].toUpperCase() + k.slice(1)}" style="background-color:${v};--sw:${v}"></button>`).join('');
  const accent = ACCENTS[settings.accent] ? settings.accent : 'auto';
  for (const button of $$('[data-accent]', swatches)) {
    const on = button.dataset.accent === accent;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
  }
  for (const mode of ['dark', 'light']) {
    const cur = effectivePalette(mode);
    const grid = $('#' + mode + 'Themes');
    if (!grid.childElementCount) grid.innerHTML = Object.entries(THEMES[mode]).map(([k, name]) =>
      `<button type="button" class="theme-card" data-mode="${mode}" data-palette="${k}" data-theme-pick="${mode}Theme">` +
      `<span class="tc-name">${name}</span>` +
      `<span class="tc-dots">${[1, 2, 3, 4, 5, 6].map(i => `<i style="background:var(--a${i})"></i>`).join('')}</span></button>`).join('');
    for (const button of $$('.theme-card', grid)) {
      const on = button.dataset.palette === cur;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    }
  }
  if ($('#settingsSearch')?.value.trim()) renderSettingsNavigation();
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
