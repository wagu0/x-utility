// 定数
const RECORD_BUTTON_CLASS = ".record-button";
const SHORTCUT_ITEM_CLASS = ".shortcut-item";
const CLEAR_BUTTON_CLASS = ".clear-button";
const ERROR_CLASS = ".shortcut-error";
const SETTING_ITEM_CLASS = ".setting-item";
const CHECKBOX_CLASS = ".setting-checkbox";
/** 追加しているクラスのため.はなし */
const IS_RECORDING_CLASS = "is-recording";
const KEY_CLASS = ".key";
const SETTINGS_STORAGE_KEY = "settings";
// 初期処理
document.documentElement.lang = chrome.i18n
  .getMessage("@@ui_locale")
  .replace("_", "-");
setUpRecordButton();
setUpClearButton();
setUpSettingCheckboxes();
loadShortcutSettings();
loadSetting();
setI18nElement();
setUpSettingTooltips();

function setUpSettingTooltips() {
  const items = document.querySelectorAll(
    `${SHORTCUT_ITEM_CLASS}, ${SETTING_ITEM_CLASS}`,
  );
  items.forEach((item, index) => {
    const name = item.querySelector(".shortcut-name, .setting-name").textContent.trim();
    const details = item.querySelectorAll(
      ".shortcut-description, .setting-description, .supported-languages-note",
    );
    const tooltip = document.createElement("div");
    for (const detail of details) {
      const text = detail.textContent.trim();
      if (text && text !== name) tooltip.appendChild(detail);
      else detail.remove();
    }
    if (!tooltip.childElementCount) return;

    tooltip.className = "setting-tooltip";
    tooltip.id = `setting-tooltip-${index}`;
    tooltip.setAttribute("role", "tooltip");
    item.appendChild(tooltip);
    item.querySelectorAll("button, input").forEach((control) => {
      control.setAttribute("aria-describedby", tooltip.id);
    });

    // 下端に近い行では説明を上に出し、スクロール領域を広げない。
    item.addEventListener("mouseenter", () => {
      const rect = item.getBoundingClientRect();
      tooltip.classList.toggle(
        "above",
        rect.bottom + tooltip.offsetHeight > document.body.clientHeight,
      );
    });
  });
}

//　すべてのショートカットボタンにイベントを設定する
function setUpRecordButton() {
  const shortcutButtons = document.querySelectorAll(RECORD_BUTTON_CLASS);
  for (const shortcutButton of shortcutButtons) {
    shortcutButton.addEventListener("click", () => {
      const shortcutItem = shortcutButton.closest(SHORTCUT_ITEM_CLASS);
      startRecording(shortcutItem);
      getRecordingShortcutItem();
    });
  }
}
// すべてのクリアボタンにイベントを設定する
function setUpClearButton() {
  const clearButtons = document.querySelectorAll(CLEAR_BUTTON_CLASS);
  for (const clearButton of clearButtons) {
    clearButton.addEventListener("click", () => {
      const shortcutItem = clearButton.closest(SHORTCUT_ITEM_CLASS);
      clearShortcutSetting(shortcutItem);
    });
  }
}
// ショートカットのレコードが開始されたら該当のshortcutItemにis-recordingクラスを追加する
function startRecording(shortcutItem) {
  // すでにrecord中のshortcutItemがある場合は、そちらのrecordを終了する
  const recordingShortcutItem = getRecordingShortcutItem();
  if (recordingShortcutItem) {
    stopRecording(recordingShortcutItem);
  }
  shortcutItem.classList.add("is-recording");
}
// ショートカットのレコードが終了したら該当のshortcutItemからis-recordingクラスを削除する
function stopRecording(shortcutItem) {
  shortcutItem.classList.remove("is-recording");
  hideErrorMessages(shortcutItem);
}
// キーダウンイベント
document.addEventListener("keydown", async (event) => {
  const targetShortcutItem = getRecordingShortcutItem();
  if (!targetShortcutItem) {
    return;
  }
  // ESCキーが押された場合はレコードをキャンセルする
  if (event.key === "Escape") {
    stopRecording(targetShortcutItem);
    return;
  }
  // 修飾キーが押されている場合は無視する
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) {
    return;
  }
  // すでに同じキーが設定されている場合は無視する
  const actionName = await getActionName(event.key.toUpperCase());
  if (actionName) {
    const errorElement = targetShortcutItem.querySelector(ERROR_CLASS);
    errorElement.classList.add("is-visible");

    return;
  }
  hideErrorMessages(targetShortcutItem);
  const keyElement = targetShortcutItem.querySelector(KEY_CLASS);
  // ショートカットの設定を保存する
  saveShortcutSettings(
    targetShortcutItem.dataset.action,
    event.key.toUpperCase(),
  );
  keyElement.textContent = event.key.toUpperCase();
  targetShortcutItem.classList.remove("is-recording");
});
// shortcutItemがrecord中かどうかを判定する関数
function isRecording(shortcutItem) {
  return shortcutItem.classList.contains(IS_RECORDING_CLASS);
}
// record中のshortcutItemを返す関数
function getRecordingShortcutItem() {
  const shortcutItems = document.querySelectorAll(SHORTCUT_ITEM_CLASS);
  for (const shortcutItem of shortcutItems) {
    if (isRecording(shortcutItem)) {
      return shortcutItem;
    }
  }
}
// ショートカットの設定を保存する関数
function saveShortcutSettings(action, key) {
  chrome.storage.local.set({ [action]: key });
}
// ショートカットの設定を取得する関数
function loadShortcutSettings() {
  chrome.storage.local.get(getShortcutActions(), (items) => {
    for (const [action, key] of Object.entries(items)) {
      const shortcutItem = document.querySelector(
        `${SHORTCUT_ITEM_CLASS}[data-action="${action}"]`,
      );
      if (shortcutItem) {
        const keyElement = shortcutItem.querySelector(KEY_CLASS);
        keyElement.textContent = key;
      }
    }
  });
}
// ショートカットの設定をクリアする関数
function clearShortcutSetting(shortcutItem) {
  const targetAction = shortcutItem.dataset.action;
  chrome.storage.local.remove(targetAction);
  const keyElement = shortcutItem.querySelector(KEY_CLASS);
  keyElement.textContent = chrome.i18n.getMessage("shortcutNotSet");
}
// キーからアクション名を取得する関数
async function getActionName(key) {
  const items = await chrome.storage.local.get(getShortcutActions());
  for (const [action, value] of Object.entries(items)) {
    if (value === key) {
      return action;
    }
  }
  return null;
}
// エラーメッセージを非表示にする関数
function hideErrorMessages(shortcutItem) {
  const errorElement = shortcutItem.querySelector(ERROR_CLASS);
  errorElement.classList.remove("is-visible");
}
// action名が入った配列を返す関数
function getShortcutActions() {
  const shortcutItems = document.querySelectorAll(SHORTCUT_ITEM_CLASS);
  const actions = [];
  for (const shortcutItem of shortcutItems) {
    const action = shortcutItem.dataset.action;
    if (action) {
      actions.push(action);
    }
  }
  return actions;
}
// すべてのチェックボックスにイベントを設定する関数
function setUpSettingCheckboxes() {
  const checkboxes = document.querySelectorAll(CHECKBOX_CLASS);
  for (const checkbox of checkboxes) {
    checkbox.addEventListener("change", (event) => {
      saveSetting(checkbox.dataset.setting, checkbox.checked);
    });
  }
}
// chrome.storage.localからチェックボックスの設定をすべて取得する関数
// 存在しない場合は空のオブジェクトを返す
async function getSettings() {
  const storageResult = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  return storageResult[SETTINGS_STORAGE_KEY] || {};
}

// チェックボックスで定義されている設定を保存する関数
async function saveSetting(settingKey, settingValue) {
  const settings = await getSettings();
  settings[settingKey] = settingValue;
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
}

// chrome.storage.localの設定を読み込みチェックボックスに反映する関数
async function loadSetting() {
  const settings = await getSettings();
  const checkboxes = document.querySelectorAll(CHECKBOX_CLASS);
  for (const checkbox of checkboxes) {
    // chrome.storage.localに合わせてチェックボックスの状態を設定する
    // 存在しない場合はfalseにする
    checkbox.checked = Boolean(settings[checkbox.dataset.setting]);
  }
}
// i18n要素のテキストを設定する関数
function setI18nElement() {
  const translateTargets = document.querySelectorAll("[data-i18n]");
  translateTargets.forEach((target) => {
    const key = target.dataset.i18n;
    const message = chrome.i18n.getMessage(key);
    target.textContent = message;
  });
}
