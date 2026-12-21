/** accountSwitcher設定のキー */
const ACCOUNT_SWITCHER_SETTING_KEY = "accountSwitcher";
/** switchAccountsViaPostBoxAvatar設定のキー */
const SWITCH_ACCOUNTS_VIA_POST_BOX_AVATAR_SETTING_KEY =
  "switchAccountsViaPostBoxAvatar";
/** アカウントメニューのセレクタ */
const ACCOUNT_MENU_SELECTOR = '[data-testid="SideNav_AccountSwitcher_Button"]';
const NEW_ACCOUNT_MENU_SELECTOR =
  '[data-app-frame-nav] button[data-slot="xds-menu-trigger"][aria-haspopup="menu"]:has(img)';
const ACCOUNT_MENU_POPUP_SELECTOR = '[role="menu"][data-slot="xds-menu-content"]';
const ACCOUNT_MENU_WRAPPER_SELECTOR = '[role="presentation"][data-side]';
let pendingAccountTrigger = null;
/** アカウントメニュークリック後に表示されるメニューのセレクタ プロフィールホバーで表示される要素もhoverCardParentのためhasを指定 */
const HOVER_CARD_SELECTOR =
  '[data-testid="hoverCardParent"]:has([data-testid="AccountSwitcher_ManageAccounts_Button"])';
// 最後に変更されたaccountSwitcherの状態
let lastAccountSwitcherSetting = false;
// 最後に変更されたswitchAccountsViaPostBoxAvatarの状態
let lastSwitchAccountsViaPostBoxAvatarSetting = false;

/** Observerの定義 */
const hoverCardObserver = new MutationObserver(handleHoverCardMutations);
/** ユーザーアバター用のcssセレクタ */
const USER_AVATAR_SELECTOR = '[data-testid^="UserAvatar-Container-"]';
// 入力欄と同じ行の画像リンクに限定し、添付画像や投稿者リンクを除外する。
const COMPOSER_AVATAR_SELECTOR =
  'main [data-composer] :has(textarea) > a[href]:has(img)';
const HOME_COMPOSER_SELECTOR = "main [data-composer]";
const PROFILE_IMAGE_LINK_SELECTOR = 'a[href]:has(img)';
const PROFILE_PATH_PATTERN = /^\/[a-zA-Z0-9_]{1,15}\/?$/;
/** ホーム上部に存在するポスト入力欄の親要素cssセレクタ */
const POST_INPUT_PARENT_SELECTOR = '[data-testid="tweetTextarea_0"]';
/** css切り替え用定数 */
const ACCOUNT_MENU_POSITION = {
  CENTER: "center",
  COMPOSER: "composer",
};
/** css保存用変数 */
let currentMenuPosition = ACCOUNT_MENU_POSITION.CENTER;
/** タイムアウト管理 */
let hoverCardTimeoutId = null;

// 初期処理
initializeAccountSwitcher();
initializeSwitchAccountsViaPostBoxAvatar();

// accountSwitcherの初期化
async function initializeAccountSwitcher() {
  const accountSwitcherSetting =
    (await getSetting(ACCOUNT_SWITCHER_SETTING_KEY)) === true;
  // true falseで取得できているためそのまま上書き
  lastAccountSwitcherSetting = accountSwitcherSetting;
}
// switchAccountsViaPostBoxAvatarの初期化
async function initializeSwitchAccountsViaPostBoxAvatar() {
  const switchAccountsViaPostBoxAvatarSetting =
    (await getSetting(SWITCH_ACCOUNTS_VIA_POST_BOX_AVATAR_SETTING_KEY)) ===
    true;
  // true falseで取得できているためそのまま上書き
  lastSwitchAccountsViaPostBoxAvatarSetting =
    switchAccountsViaPostBoxAvatarSetting;
}
// chrome.storage.localの変更を監視する関数
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[SETTINGS_STORAGE_KEY]) {
    // accountSwitcherの設定を取得しtrueかfalseに変換
    const newAccountSwitcherValue =
      changes[SETTINGS_STORAGE_KEY].newValue?.[ACCOUNT_SWITCHER_SETTING_KEY] ===
      true;
    // 設定を取得しtrueかfalseに変換
    const newPostBoxAvatarValue =
      changes[SETTINGS_STORAGE_KEY].newValue?.[
        SWITCH_ACCOUNTS_VIA_POST_BOX_AVATAR_SETTING_KEY
      ] === true;
    // 最後に反映した設定値と違う場合は更新
    if (newAccountSwitcherValue !== lastAccountSwitcherSetting) {
      lastAccountSwitcherSetting = newAccountSwitcherValue;
    }
    if (newPostBoxAvatarValue !== lastSwitchAccountsViaPostBoxAvatarSetting) {
      lastSwitchAccountsViaPostBoxAvatarSetting = newPostBoxAvatarValue;
    }
  }
});

// メニューへフォーカスが移っても、開閉に使ったSpaceを項目の選択に使わせない。
let accountSpacePressed = false;
window.addEventListener("keydown", handleAccountShortcut, { capture: true });
window.addEventListener("keyup", handleAccountShortcut, { capture: true });
window.addEventListener("blur", () => {
  accountSpacePressed = false;
});

function handleAccountShortcut(event) {
  if (event.key !== " ") {
    return;
  }
  // Shiftを先に離した場合も、同じSpaceのリピートとキーアップを抑止する。
  if (event.type === "keyup" || event.repeat) {
    if (accountSpacePressed) {
      event.preventDefault();
      event.stopPropagation();
      if (event.type === "keyup") {
        accountSpacePressed = false;
      }
    }
    return;
  }

  if (
    !lastAccountSwitcherSetting ||
    !event.shiftKey ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.target.tagName === "INPUT" ||
    event.target.tagName === "TEXTAREA" ||
    event.target.isContentEditable
  ) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  accountSpacePressed = true;
  clickAccountMenu(ACCOUNT_MENU_POSITION.CENTER);
}

function getAccountMenuButton() {
  const legacyButton = document.querySelector(ACCOUNT_MENU_SELECTOR);
  if (legacyButton) {
    return legacyButton;
  }
  const buttons = document.querySelectorAll(NEW_ACCOUNT_MENU_SELECTOR);
  return buttons.length === 1 ? buttons[0] : null;
}

function clickAccountMenu(position, button = getAccountMenuButton()) {
  if (!button || button.disabled) {
    return;
  }
  const legacy = button.matches(ACCOUNT_MENU_SELECTOR);
  const isOpen = legacy
    ? Boolean(document.querySelector(HOVER_CARD_SELECTOR))
    : button.getAttribute("aria-expanded") === "true";
  if (isOpen) {
    stopObservingHoverCard();
  } else {
    currentMenuPosition = position;
    observeHoverCard(legacy ? null : button);
  }
  button.click();
}

// 新UIではボタンが指すメニューだけを対象にし、位置を管理する外枠を取得する。
function getAccountMenuContainer() {
  if (!pendingAccountTrigger) {
    return document.querySelector(HOVER_CARD_SELECTOR);
  }
  const menuId = pendingAccountTrigger.getAttribute("aria-controls");
  const menu = menuId && document.getElementById(menuId);
  if (!menu || !menu.matches(ACCOUNT_MENU_POPUP_SELECTOR)) {
    return null;
  }
  return menu.closest(ACCOUNT_MENU_WRAPPER_SELECTOR);
}

// DOM変更時の処理
function handleHoverCardMutations() {
  const hoverCardElement = getAccountMenuContainer();
  if (!hoverCardElement) {
    return;
  }

  stopObservingHoverCard();
  hoverCardStyle(hoverCardElement);
}

// 監視開始
function observeHoverCard(trigger) {
  stopObservingHoverCard();
  pendingAccountTrigger = trigger;
  if (trigger) {
    hoverCardObserver.observe(trigger, { attributeFilter: ["aria-controls"] });
  }

  hoverCardObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });

  hoverCardTimeoutId = setTimeout(stopObservingHoverCard, 2000);
}

// 監視停止
function stopObservingHoverCard() {
  hoverCardObserver.disconnect();
  pendingAccountTrigger = null;
  clearTimeout(hoverCardTimeoutId);
  hoverCardTimeoutId = null;
}

// アカウントメニュークリック後に表示されるメニューのスタイルを変更する関数
function hoverCardStyle(hoverCardElement) {
  if (currentMenuPosition === ACCOUNT_MENU_POSITION.CENTER) {
    hoverCardElement.dataset.accountMenuPosition = "center";
  }
  if (currentMenuPosition === ACCOUNT_MENU_POSITION.COMPOSER) {
    hoverCardElement.dataset.accountMenuPosition = "composer";
  }
}
// 新UIでは画像リンクの親要素が入力欄を含まない構造もある。
// 添付画像や引用元を拾わないよう、ホームの入力欄内でプロフィール候補が一意の場合だけ補完する。
function isHomeComposerAvatar(link) {
  if (!link.matches(PROFILE_IMAGE_LINK_SELECTOR) || location.pathname !== "/home") {
    return false;
  }
  const composer = link.closest(HOME_COMPOSER_SELECTOR);
  if (!composer?.querySelector("textarea")) {
    return false;
  }
  const candidates = Array.from(composer.querySelectorAll(PROFILE_IMAGE_LINK_SELECTOR))
    .filter((candidate) =>
      candidate.origin === location.origin &&
      PROFILE_PATH_PATTERN.test(candidate.pathname) &&
      !candidate.closest('article, [role="article"]') &&
      candidate.closest(HOME_COMPOSER_SELECTOR) === composer
    );
  return candidates.length === 1 && candidates[0] === link;
}

function getComposerAvatar(event) {
  const link = event.target.closest("a");
  if (!link) {
    return null;
  }
  if (link.matches(COMPOSER_AVATAR_SELECTOR) || isHomeComposerAvatar(link)) {
    // キーボード操作は座標を持たない。ポインター操作ではリンク下部の余白を除く。
    if (event.detail === 0) {
      return link;
    }
    const rect = link.querySelector("img").getBoundingClientRect();
    const insideImage =
      event.clientX >= rect.left && event.clientX < rect.right &&
      event.clientY >= rect.top && event.clientY < rect.bottom;
    return insideImage ? link : null;
  }
  // 旧UIは従来のアバターと投稿入力欄の位置関係で判定する。
  const avatar = link.closest(USER_AVATAR_SELECTOR);
  const container = avatar?.parentElement?.parentElement?.parentElement;
  return container?.querySelector(POST_INPUT_PARENT_SELECTOR) ? avatar : null;
}

// documentのクリックイベントリスナー
document.addEventListener(
  "click",
  (event) => {
    // 最後に参照した設定がfalseの場合は処理を行わない
    if (lastSwitchAccountsViaPostBoxAvatarSetting === false) {
      return;
    }
    const userAvatarElement = getComposerAvatar(event);
    if (!userAvatarElement) {
      return;
    }
    const button = getAccountMenuButton();
    if (!button || button.disabled) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const rect = userAvatarElement.getBoundingClientRect();

    document.documentElement.style.setProperty(
      "--account-menu-top",
      `${rect.bottom + 8}px`,
    );

    document.documentElement.style.setProperty(
      "--account-menu-left",
      `${rect.left - 100}px`,
    );
    clickAccountMenu(ACCOUNT_MENU_POSITION.COMPOSER, button);
  },
  { capture: true },
);
