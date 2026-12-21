/** privateAccountFilter設定のキー */
const PRIVATE_ACCOUNT_FILTER_SETTING_KEY = "privateAccountFilter";
/** プライベートアカウントのセレクタ */
const PRIVATE_ACCOUNT_SELECTOR =
  '[data-testid="icon-lock"], [data-icon="icon-lock-locked"]';
/** ツイートのセレクタ */
const PRIVATE_FILTER_NEW_TWEET_SELECTOR = '[role="article"][data-href*="/status/"]';
const PRIVATE_FILTER_TWEET_SELECTOR =
  `article[data-testid="tweet"], ${PRIVATE_FILTER_NEW_TWEET_SELECTOR}`;
// 新UIではぼかし中のクリックを投稿本体で受け、引用元や画像への遷移を防ぐ。
const privateFilterClickStyle = document.createElement("style");
privateFilterClickStyle.textContent = `
  ${PRIVATE_FILTER_NEW_TWEET_SELECTOR}[data-private-state="blurred"] * {
    pointer-events: none !important;
  }
`;
/** observerの定義 */
const privateTweetObserver = new MutationObserver(handleTweetMutations);
/**  privateAccountFIlterの現在の設定 */
let lastPrivateAccountFilterEnabled = false;
/** 現在のフィルターの状態 */
let isPrivateAccountFilterActive = false;

// 初期処理
initializePrivateAccountFilter();

// 設定の値を取得し設定の値を返す関数
async function initializePrivateAccountFilter() {
  const privateAccountFilterSetting =
    (await getSetting(PRIVATE_ACCOUNT_FILTER_SETTING_KEY)) === true;

  // 最後の設定の状態を保存
  if (privateAccountFilterSetting === true) {
    lastPrivateAccountFilterEnabled = true;
  } else if (privateAccountFilterSetting === false) {
    lastPrivateAccountFilterEnabled = false;
    return;
  }
}
// chrome.storage.localの変更を監視する関数
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[SETTINGS_STORAGE_KEY]) {
    // 設定を取得しtrueかfalseに変換
    const newValue =
      changes[SETTINGS_STORAGE_KEY].newValue?.[
        PRIVATE_ACCOUNT_FILTER_SETTING_KEY
      ] === true;
    // 最後に反映した設定値と同じ場合は処理しない
    if (newValue === lastPrivateAccountFilterEnabled) {
      return;
    }
    if (newValue === true) {
      // 最後に変更された設定の状態を更新
      lastPrivateAccountFilterEnabled = true;
    } else if (newValue === false) {
      if (isPrivateAccountFilterActive === true) {
        disablePrivateAccountFilter();
      }
      // 最後に変更された設定の状態を更新
      lastPrivateAccountFilterEnabled = false;
    }
  }
});
// keydownイベント
document.addEventListener("keydown", (event) => {
  const isShiftP =
    event.key === "P" &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey;

  if (!isShiftP || event.repeat) {
    return;
  }
  // フォームの入力欄（ツイート検索やリプ欄など）でタイピングしている時は動作させないためのガード
  if (
    event.target.tagName === "INPUT" ||
    event.target.tagName === "TEXTAREA" ||
    event.target.isContentEditable
  ) {
    return;
  }
  // 現在の設定がオフの場合はreturn
  if (!lastPrivateAccountFilterEnabled) {
    return;
  }
  event.preventDefault();
  // 状態に合わせてfilterを変更
  if (isPrivateAccountFilterActive === true) {
    disablePrivateAccountFilter();
  } else if (isPrivateAccountFilterActive === false) {
    enablePrivateAccountFilter();
  }
});
// privateAccountFilterをオンにする関数
function enablePrivateAccountFilter() {
  document.head.appendChild(privateFilterClickStyle);
  observeTweets();
  processExistingTweets();
  showNotification(chrome.i18n.getMessage("privateAccountFilterOn"));
  isPrivateAccountFilterActive = true;
}
// privateAccountFilterをオフにする関数
function disablePrivateAccountFilter() {
  stopPrivateTweetObserver();
  resetAllPrivateTweetBlur();
  privateFilterClickStyle.remove();
  showNotification(chrome.i18n.getMessage("privateAccountFilterOff"));
  isPrivateAccountFilterActive = false;
}
// ツイート要素を監視して、プライベートアカウントのアイコンが存在する場合にぼかしを適用する
function observeTweets() {
  privateTweetObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}
// 対象のツイートにぼかしを適用する関数
function handleTweetMutations(mutations) {
  const tweets = new Set();
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return;
      }
      // ポスト本体の描画後に鍵アイコンだけ追加される場合も再判定する。
      const tweet = node.closest(PRIVATE_FILTER_TWEET_SELECTOR);
      if (tweet) {
        tweets.add(tweet);
      }
      node.querySelectorAll(PRIVATE_FILTER_TWEET_SELECTOR).forEach((child) => {
        tweets.add(child);
      });
    });
  });
  tweets.forEach(processPrivateTweet);
}
// tweetElementが対象であるかを判定しapplyPrivateTweetBlurを実行する
function processPrivateTweet(tweetElement) {
  if (tweetElement.dataset.privateState) {
    return;
  }
  const privateAccountIcon = tweetElement.querySelector(
    PRIVATE_ACCOUNT_SELECTOR,
  );
  if (privateAccountIcon) {
    applyPrivateTweetBlur(tweetElement);
  }
}
// すでに表示済みのツイートにぼかしを適用する関数
function processExistingTweets() {
  const tweetElements = document.querySelectorAll(PRIVATE_FILTER_TWEET_SELECTOR);
  tweetElements.forEach((tweetElement) => {
    processPrivateTweet(tweetElement);
  });
}
// ツイートにぼかしを適用する関数
function applyPrivateTweetBlur(tweetElement) {
  tweetElement.style.filter = "blur(5px)";
  tweetElement.dataset.privateState = "blurred"; // ぼかし済みを示すdata属性を付与
  // 新UIでは引用元にクリックが届く前に、最初のクリックをぼかし解除に使う。
  tweetElement.addEventListener("click", handlePrivateTweetClick, {
    capture: tweetElement.matches(PRIVATE_FILTER_NEW_TWEET_SELECTOR),
    once: true,
  });
}
// ツイート要素に付与するためのクリックイベントハンドラ
function handlePrivateTweetClick(event) {
  const tweetElement = event.currentTarget;
  // X側のイベントをキャンセル
  event.preventDefault();
  event.stopPropagation();
  tweetElement.style.removeProperty("filter"); // クリック時にぼかしを解除
  tweetElement.dataset.privateState = "revealed"; // ぼかし解除済みを示すdata属性に変更
}
// observerを停止する関数
function stopPrivateTweetObserver() {
  privateTweetObserver.disconnect();
}
// すでに処理済みのツイートへの変更をすべて解除する
function resetAllPrivateTweetBlur() {
  // 設定したdata属性をセレクタに用いて取得
  const tweetElements = document.querySelectorAll("[data-private-state]");
  tweetElements.forEach((tweetElement) => {
    // ぼかされているツイートに対してぼかしを解除しdata属性を削除
    tweetElement.style.removeProperty("filter");
    delete tweetElement.dataset.privateState;
    tweetElement.removeEventListener("click", handlePrivateTweetClick);
    tweetElement.removeEventListener("click", handlePrivateTweetClick, true);
  });
}
