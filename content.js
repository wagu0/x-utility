/** 画像が含まれたツイートを検知するためのセレクタ */
const SHORTCUT_LEGACY_IMAGE_SELECTOR = '[data-testid="tweetPhoto"]';
const SHORTCUT_NEW_IMAGE_SELECTOR =
  'a[data-engagement-action="media"][href*="/photo/"]';
const SHORTCUT_TWEET_IMAGE_SELECTOR =
  `${SHORTCUT_LEGACY_IMAGE_SELECTOR}, ${SHORTCUT_NEW_IMAGE_SELECTOR}`;
const PHOTO_PATH_PATTERN =
  /^\/([a-zA-Z0-9_]+)\/status\/([1-9]\d{0,18})\/photo\/([1-9]\d*)\/?$/;
const TWITTER_EPOCH_MS = 1288834974657n;
const SNOWFLAKE_TIMESTAMP_SHIFT = 22n;
/** ツイートのセレクタ */
const SHORTCUT_TWEET_SELECTOR =
  'article[data-testid="tweet"], [role="article"][data-href*="/status/"]';
/** いいねボタンのセレクタ */
const LIKE_BUTTON_SELECTOR =
  '[data-testid="like"], [data-engagement-action="like"] button';
/** いいね済みボタンのセレクタ */
const LIKED_BUTTON_SELECTOR = '[data-testid="unlike"]';
/** ブックマークボタンのセレクタ */
const BOOKMARK_BUTTON_SELECTOR =
  '[data-testid="bookmark"], [data-engagement-action="bookmark"] button';
/** ブックマーク済みボタンのセレクタ */
const BOOKMARKED_BUTTON_SELECTOR = '[data-testid="removeBookmark"]';
/** リツイートボタンのセレクタ */
const RETWEET_BUTTON_SELECTOR =
  '[data-testid="retweet"], [data-engagement-action="retweet"] button';
/** リツイート済みボタンのセレクタ */
const RETWEETED_BUTTON_SELECTOR = '[data-testid="unretweet"]';
/** ツイート内のプロフィール情報のセレクタ */
const TWEET_PROFILE_SELECTOR = '[data-testid="User-Name"]';
/** ダイレクトメッセージのセレクタ */
const DM_MENU_SELECTOR =
  '[data-testid="AppTabBar_DirectMessage_Link"], ' +
  'nav a[href="/i/chat"]';
/** プロフィールページのセレクタ */
const USER_PROFILE_SELECTOR =
  '[data-testid="AppTabBar_Profile_Link"], ' +
  'nav a[href]:has([data-icon="icon-person"], [data-icon="icon-person-fill"])';
/** ツイートのURLに含まれる文字列 */
const STATUS = "status";
/** ツイートの投稿日時を取得するためのセレクタ */
const TWEET_TIME_TAG = "time";
const TWEET_TIME_DATETIME = "datetime";
/** ツイート要素を保存する変数 */
let hoveredTweet = null;
/** ツイート内の画像要素を保存する変数 */
let hoveredTweetImageElement = null;
// chrome.storage.localに保存されているチェックボックスの設定を取得するためのキー
const SETTINGS_STORAGE_KEY = "settings";

/** トリガーキーと対応するaction名を保持するMap */
const shortcutKeyMap = new Map([]);
/** action名と関数名を保持するMap */
const actionMap = new Map([
  ["saveImage", saveImage],
  ["likeTweet", likeTweet],
  ["bookmarkTweet", bookmarkTweet],
  ["retweetTweet", retweetTweet],
  ["openDirectMessage", openDirectMessage],
  ["openProfilePage", openProfilePage],
]);
// 初期処理
getShortcutKey();

// ショートカットの設定を取得して、shortcutKeyMapに保存する関数
function getShortcutKey() {
  chrome.storage.local.get(Array.from(actionMap.keys()), (items) => {
    for (const [action, key] of Object.entries(items)) {
      shortcutKeyMap.set(key, action);
    }
  });
}
// chrome.storage.localの変更を監視して、shortcutKeyMapを更新する
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local") {
    shortcutKeyMap.clear();
    getShortcutKey();
  }
});
// 設定のvalueを引数で受け取りchrome.storage.localから対象の設定を取得する関数
async function getSetting(settingsKey) {
  const result = await chrome.storage.local.get([SETTINGS_STORAGE_KEY]);
  if (result[SETTINGS_STORAGE_KEY]) {
    const settings = result[SETTINGS_STORAGE_KEY];
    if (settings.hasOwnProperty(settingsKey)) {
      return settings[settingsKey];
    }
    return undefined;
  }
}

// マウスホバーしているツイートを検出するイベントリスナー
document.addEventListener("mouseover", (event) => {
  // ホバーしているツイートを取得
  const targetTweet = event.target.closest(SHORTCUT_TWEET_SELECTOR);
  // ツイート要素下をホバーしている場合のみ処理
  if (targetTweet) {
    hoveredTweet = targetTweet;
  } else {
    // ツイート要素下をホバーしていない場合はhoveredTweetをnullにする
    hoveredTweet = null;
    return;
  }
  // 画像がホバーされている場合ホバー中の画像を取得する
  const targetImage = event.target.closest(SHORTCUT_TWEET_IMAGE_SELECTOR);
  if (targetImage) {
    hoveredTweetImageElement = targetImage;
  } else {
    // 画像がホバーされていない場合はhoveredTweetImageElementをnullにする
    hoveredTweetImageElement = null;
  }
});
// キーダウンが発生したときの共通処理
document.addEventListener("keydown", (event) => {
  // フォームの入力欄（ツイート検索やリプ欄など）でタイピングしている時は動作させないためのガード
  if (
    event.target.tagName === "INPUT" ||
    event.target.tagName === "TEXTAREA" ||
    event.target.isContentEditable
  ) {
    return;
  }
  // 修飾キーが一緒に押された場合は処理を行わない
  if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) {
    return;
  }
  // リピートされた場合は処理を行わない
  if (event.repeat) {
    return;
  }
  // 押されたキーに対応するactuion名を取得
  const actionName = shortcutKeyMap.get(event.key.toUpperCase());
  // action名に対応する関数を取得
  const action = actionMap.get(actionName);
  if (!action) {
    return;
  }
  event.preventDefault(); // トリガーキーのデフォルトの動作を防止
  action(event); // 対応する関数を実行
});
function getLegacyImageInfo(tweet, image) {
  const userNameElement = tweet.querySelector(TWEET_PROFILE_SELECTOR);
  const time = tweet
    .querySelector(TWEET_TIME_TAG)
    ?.getAttribute(TWEET_TIME_DATETIME);
  const images = Array.from(
    tweet.querySelectorAll(SHORTCUT_LEGACY_IMAGE_SELECTOR),
  );
  return {
    userID: userNameElement ? findUserID(userNameElement) : "UnknownUser",
    date: new Date(time),
    number: images.length > 1 ? images.indexOf(image) + 1 : null,
  };
}

function getNewImageInfo(tweet, image) {
  const match = image.pathname.match(PHOTO_PATH_PATTERN);
  if (!match) {
    return null;
  }
  const [, userID, postId, photoNumber] = match;
  // 引用元の画像が同じポスト内に並ぶため、画像リンクの投稿IDごとに判定する。
  const hasOtherPhotos = Array.from(
    tweet.querySelectorAll(SHORTCUT_NEW_IMAGE_SELECTOR),
  ).some((link) => {
    const photo = link.pathname.match(PHOTO_PATH_PATTERN);
    return photo?.[2] === postId && photo[3] !== photoNumber;
  });

  // 新UIの相対時刻では日付を特定できないため、Snowflakeの上位ビットを使う。
  const offset = BigInt(postId) >> SNOWFLAKE_TIMESTAMP_SHIFT;
  const timestamp = Number(TWITTER_EPOCH_MS + offset);
  const date =
    offset > 0n && timestamp <= Date.now() ? new Date(timestamp) : null;
  return {
    userID,
    date,
    number: hasOtherPhotos || photoNumber !== "1" ? photoNumber : null,
  };
}

// フィルターやスクロールで、最後にホバーした要素がDOMに残ったまま対象外になることがある。
function isActiveHoverTarget(element) {
  return (
    element?.isConnected &&
    element.matches(":hover") &&
    element.getClientRects().length > 0
  );
}

// 保存トリガーキーが押されたときの処理を定義
function saveImage() {
  if (
    !isActiveHoverTarget(hoveredTweet) ||
    !isActiveHoverTarget(hoveredTweetImageElement)
  ) {
    return;
  }
  if (hoveredTweet.contains(hoveredTweetImageElement)) {
    const info = hoveredTweetImageElement.matches(SHORTCUT_NEW_IMAGE_SELECTOR)
      ? getNewImageInfo(hoveredTweet, hoveredTweetImageElement)
      : getLegacyImageInfo(hoveredTweet, hoveredTweetImageElement);
    if (!info) {
      console.warn("画像リンクから投稿情報を取得できませんでした。");
      return;
    }
    // 画像要素からimgタグ部分を取得
    const targetTweetImage = hoveredTweetImageElement.querySelector("img");

    if (!targetTweetImage) {
      console.warn("保存対象の画像が見つかりませんでした。");
      return;
    }

    // src属性からURLを取得して、URLをそぎ落としてorigを取得する処理をここに追加
    const imgSrc = targetTweetImage.getAttribute("src");
    if (!imgSrc) {
      console.warn("画像のURLが見つかりませんでした。");
      return;
    }
    // 画像URLを加工してすべてorigのURLに変換する処理を追加
    const url = new URL(imgSrc);
    url.searchParams.set("name", "orig");
    const origUrl = url.toString();
    const imageExtension = url.searchParams.get("format");

    if (!imageExtension) {
      console.warn("画像の拡張子がURLから取得できませんでした。");
      return;
    }
    const date =
      info.date && !Number.isNaN(info.date.getTime())
        ? info.date.toLocaleDateString("ja-JP").replace(/\//g, "-")
        : "UnknownDate";
    const suffix = info.number ? `_${info.number}` : "";
    const fileName = `${date}_${info.userID}${suffix}.${imageExtension}`;

    //service_worker.jsに送信するテスト
    try {
      chrome.runtime.sendMessage(
        {
          action: "downloadImage",
          url: origUrl,
          filename: fileName,
        },
        (response) => {
          // service_workerからのエラー処理
          if (chrome.runtime.lastError) {
            console.error(
              "chrome.runtime.sendMessageのエラー:",
              chrome.runtime.lastError,
            );
            return;
          }
          if (response && response.success) {
            showImageSaveNotification(
              chrome.i18n.getMessage("imageSaving"),
              "success",
            );
          } else {
            showImageSaveNotification(
              chrome.i18n.getMessage("imageSavingFailed"),
              "error",
            );
          }
        },
      );
    } catch (error) {
      console.error("chrome.runtime.sendMessageのエラー:", error);
    }
  }
}
// 画像保存時の通知を表示する関数
function showImageSaveNotification(message, type) {
  const containerId = "image-save-notifications";
  let container = document.getElementById(containerId);

  // コンテナが存在しなければ作成
  if (!container) {
    container = document.createElement("div");
    container.id = containerId;

    Object.assign(container.style, {
      position: "fixed",
      top: "75%",
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: "99999",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: "8px",
      pointerEvents: "none",
    });

    document.body.appendChild(container);
  }

  // 通知要素を作成
  const notification = document.createElement("div");

  Object.assign(notification.style, {
    backgroundColor:
      type === "error" ? "rgba(180, 35, 24, 0.95)" : "rgba(0, 0, 0, 0.85)",
    color: "#ffffff",
    padding: "12px 24px",
    borderRadius: "12px",
    boxShadow: "0 0 10px rgba(0, 0, 0, 0.5)",
    fontSize: "18px",
    fontFamily: "sans-serif",
    textAlign: "center",
  });

  notification.textContent = message;
  container.appendChild(notification);

  // 最大3件まで表示
  if (container.children.length > 3) {
    container.firstElementChild.remove();
  }

  // 1.5秒後に通知を削除
  setTimeout(() => {
    notification.remove();

    // 通知がすべて消えたらコンテナも削除
    if (container.children.length === 0) {
      container.remove();
    }
  }, 1500);
}

// ユーザーIDを取得する関数
// 現状aタグのhrefの1個目と2個目が/ユーザー名となっているため1個目のaタグのhrefからユーザーIDを取得する想定
function findUserID(userNameElement) {
  const links = userNameElement.querySelectorAll("a");

  if (links.length > 0) {
    const userID = links[0].getAttribute("href").replace("/", ""); // 最初のaタグのhrefからユーザーIDを抽出
    return userID;
  } else {
    // aタグが見つからない場合の処理
    return "UnknownUser";
  }
}
// いいねボタンのトリガーキーが押されたときの処理を定義
function likeTweet(event) {
  // ツイートが見つからない場合の処理
  if (!isActiveHoverTarget(hoveredTweet)) {
    return;
  }
  const likeButton = hoveredTweet.querySelector(LIKE_BUTTON_SELECTOR);
  if (likeButton) {
    likeButton.click();
    return;
  }
  const likedButton = hoveredTweet.querySelector(LIKED_BUTTON_SELECTOR);
  if (!likedButton) {
    console.warn("いいね関連のボタンが見つかりませんでした。");
    return;
  }
  likedButton.click();
}
// ブックマークボタンのトリガーキーが押されたときの処理を定義
function bookmarkTweet(event) {
  // フォームの入力欄（ツイート検索やリプ欄など）でタイピングしている時は動作させないためのガード
  // ツイートが見つからない場合の処理
  if (!isActiveHoverTarget(hoveredTweet)) {
    return;
  }
  const bookmarkButton = hoveredTweet.querySelector(BOOKMARK_BUTTON_SELECTOR);
  if (bookmarkButton) {
    bookmarkButton.click();
    return;
  }
  const bookmarkedButton = hoveredTweet.querySelector(
    BOOKMARKED_BUTTON_SELECTOR,
  );
  if (!bookmarkedButton) {
    console.warn("ブックマーク関連のボタンが見つかりませんでした。");
    return;
  }
  bookmarkedButton.click();
}
//リツイートボタンのトリガーキーが押されたときの処理を定義
function retweetTweet(event) {
  // ツイートが見つからない場合の処理
  if (!isActiveHoverTarget(hoveredTweet)) {
    return;
  }
  const retweetButton = hoveredTweet.querySelector(RETWEET_BUTTON_SELECTOR);
  if (retweetButton) {
    retweetButton.click();
    return;
  }
  const retweetedButton = hoveredTweet.querySelector(RETWEETED_BUTTON_SELECTOR);
  if (!retweetedButton) {
    console.warn("リツイート済みボタンが見つかりませんでした。");
    return;
  }
  retweetedButton.click();
}
// ダイレクトメッセージのトリガーキーが押されたときの処理を定義
function openDirectMessage(event) {
  const dmButton = document.querySelector(DM_MENU_SELECTOR);
  if (!dmButton) {
    console.warn("ダイレクトメッセージのボタンが見つかりませんでした。");
    return;
  }
  dmButton.click();
}
// プロフィールページを開く関数
function openProfilePage() {
  const profileButton = document.querySelector(USER_PROFILE_SELECTOR);
  if (!profileButton) {
    console.warn("プロフィールページのボタンが見つかりませんでした。");
    return;
  }
  profileButton.click();
  return;
}
// 共通化用通知関数
function showNotification(message) {
  const notificationId = "notification";

  // 前の通知があれば削除
  document.getElementById(notificationId)?.remove();

  const notification = document.createElement("div");
  notification.id = notificationId;

  Object.assign(notification.style, {
    position: "fixed",
    bottom: "8%",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: "99999",
    backgroundColor: "rgba(0, 0, 0, 0.85)",
    color: "#ffffff",
    padding: "12px 24px",
    borderRadius: "12px",
    boxShadow: "0 0 10px rgba(0, 0, 0, 0.5)",
    fontSize: "18px",
    fontFamily: "sans-serif",
    textAlign: "center",
    pointerEvents: "none",
  });

  notification.textContent = message;
  document.body.appendChild(notification);

  // 1.5秒後に、この通知要素だけ削除
  setTimeout(() => {
    notification.remove();
  }, 1500);
}
