(() => {
  // 既存DOMと新規に追加されたDOMの監視用セレクタ
  /** 共有ボタンのセレクタ */
  const SHARE_BUTTON_SELECTOR = 'button[aria-label="ポストを共有"]';
  /** 独自DM共有ボタンを追加する、標準共有ボタンの親グループのセレクタ */
  const SHARE_BUTTON_PARENT_SELECTOR = 'div[role="group"]';
  /** ツイートのセレクタ */
  const TWEET_SELECTOR = 'article[data-testid="tweet"]';
  /** 共有メニューのセレクタ */
  const DM_SHARE_MENU_SELECTOR = '[role="menu"]';
  /** 共有メニュー内の項目のセレクタ */
  const DM_SHARE_MENU_ITEM_SELECTOR = '[role="menuitem"]';
  /** DM共有画面を開く標準メニュー項目の表示名 */
  const DM_SHARE_MENU_ITEM_LABEL = "チャット経由で送信";
  /** 新規DMシェアボタンのクラス名とラベルを定数として定義 */
  const NEW_DM_SHARE_BUTTON_CLASS = "x-utility-dm-share-btn";
  const NEW_DM_SHARE_BUTTON_LABEL = "DMで共有";
  /** DM共有画面のShadow Root内にあるユーザーのセレクタ */
  const DM_SHARE_USER_SELECTOR = '[data-testid*="conversation-search-existing-"]';
  /** DM共有画面のopen Shadow Rootを持つホストのセレクタ */
  const DM_SHARE_HOST_SELECTOR = '[data-testid="xchatEmbedShare"]';
  /** DM共有ユーザーの横に追加するボタンのクラス名とラベルを定数として定義 */
  const NEW_DM_SEND_BUTTON_CLASS = "x-utility-dm-send-btn";
  const NEW_DM_SEND_BUTTON_LABEL = "送信";
  // DMメニューはShadow Root内にあるため、同じスタイルを各描画先に配置する。
  const DM_BUTTON_STYLES = `
    .${NEW_DM_SHARE_BUTTON_CLASS}, .${NEW_DM_SEND_BUTTON_CLASS} {
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      font: inherit;
      color: #1d9bf0;
      cursor: pointer;
    }
    .${NEW_DM_SHARE_BUTTON_CLASS} {
      align-self: center;
      width: 34px;
      height: 34px;
      padding: 7px;
      border: 0;
      border-radius: 50%;
      background: transparent;
    }
    .${NEW_DM_SHARE_BUTTON_CLASS} svg {
      width: 20px;
      height: 20px;
      pointer-events: none;
    }
    .${NEW_DM_SEND_BUTTON_CLASS} {
      min-width: 64px;
      min-height: 32px;
      margin-inline-start: 12px;
      padding: 5px 14px;
      border: 1px solid currentColor;
      border-radius: 999px;
      background: rgba(29, 155, 240, 0.08);
      font-size: 14px;
      font-weight: 700;
      line-height: 20px;
      white-space: nowrap;
    }
    .${NEW_DM_SHARE_BUTTON_CLASS}:hover,
    .${NEW_DM_SEND_BUTTON_CLASS}:hover {
      background: rgba(29, 155, 240, 0.18);
    }
    .${NEW_DM_SHARE_BUTTON_CLASS}:focus-visible,
    .${NEW_DM_SEND_BUTTON_CLASS}:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
  `;
  /** DM共有画面のShadow Root内にあるX標準送信ボタンのセレクタ */
  const DM_SEND_BUTTON_SELECTOR = '[data-testid="dm-composer-send-button"]';
  /** Shadow Rootの出現と画面の表示状態を補完確認する間隔（ミリ秒） */
  // attachShadow自体はMutationObserverに通知されないため、定期確認も併用する。
  const DM_SHARE_CHECK_INTERVAL_MS = 100;
  /** メニューとDM共有画面の出現を待つ上限時間（ミリ秒） */
  const DM_SHARE_OPEN_TIMEOUT_MS = 30000;
  /** 独自送信ボタンのクリック後、標準送信ボタンが送信可能になるまで待つ上限時間（ミリ秒） */
  const DM_SEND_TIMEOUT_MS = 10000;
  /** 独自DM共有から開始した画面の監視・送信待機をまとめて管理する状態。未開始・終了時はnull */
  let dmShareSession = null;

  function addDMButtonStyles(root) {
    const style = document.createElement("style");
    style.textContent = DM_BUTTON_STYLES;
    root.appendChild(style);
    return style;
  }


  const SETTING_KEY = "dmShare";
  const BUTTON_SELECTOR = "." + NEW_DM_SHARE_BUTTON_CLASS;
  let pageStyle = null;
  let initialized = false;

  const tweetObserver = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches(TWEET_SELECTOR)) addDMButton(node);
        node.querySelectorAll(TWEET_SELECTOR).forEach(addDMButton);
      }
    }
  });

  function setEnabled(enabled) {
    if (enabled === Boolean(pageStyle)) return;
    if (enabled) {
      pageStyle = addDMButtonStyles(document.body);
      document.querySelectorAll(TWEET_SELECTOR).forEach(addDMButton);
      tweetObserver.observe(document.body, { childList: true, subtree: true });
      return;
    }
    tweetObserver.disconnect();
    stopDMShareSession();
    document.querySelectorAll(BUTTON_SELECTOR).forEach((button) => button.remove());
    pageStyle.remove();
    pageStyle = null;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[SETTINGS_STORAGE_KEY]) return;
    initialized = true;
    setEnabled(changes[SETTINGS_STORAGE_KEY].newValue?.[SETTING_KEY] === true);
  });

  // 初期読み込み中に届いた変更を古い値で上書きしない。
  getSetting(SETTING_KEY).then((value) => {
    if (!initialized) setEnabled(value === true);
  });

  // ツイートにDMシェアボタンを追加する関数
  function addDMButton(tweet) {
    // ツイート内のシェアボタンを取得
    const shareBtn = tweet.querySelector(SHARE_BUTTON_SELECTOR);
    // 共有ボタンが見つからない場合はスキップ
    if (!shareBtn) return;
    // シェアボタンの親要素を取得して、DMシェアボタンを追加
    const group = shareBtn.closest(SHARE_BUTTON_PARENT_SELECTOR);

    if (!group || group.querySelector(BUTTON_SELECTOR)) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.classList.add(NEW_DM_SHARE_BUTTON_CLASS);
    btn.setAttribute("aria-label", NEW_DM_SHARE_BUTTON_LABEL);
    btn.title = NEW_DM_SHARE_BUTTON_LABEL;
    const svgNamespace = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(svgNamespace, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "1.8");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    icon.setAttribute("focusable", "false");
    const envelope = document.createElementNS(svgNamespace, "path");
    envelope.setAttribute("d", "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 1 9 7 9-7M3 18l6-6m6 0 6 6");
    icon.appendChild(envelope);
    btn.appendChild(icon);
    btn.addEventListener("click", clickDMButton);

    group.appendChild(btn);
  }

  // 独自DM共有ボタンから監視を開始し、X標準の共有メニューを開く関数
  function clickDMButton(event) {
    event.preventDefault();
    event.stopPropagation();

    // クリックされたボタンの親要素を取得して共有ボタンをクリックしDM共有のUIを開く
    const parent = event.currentTarget.closest(SHARE_BUTTON_PARENT_SELECTOR);
    if (!parent) return;
    const shareBtn = parent.querySelector(SHARE_BUTTON_SELECTOR);
    if (!shareBtn) return;

    startDMShareSession();
    shareBtn.click();
    checkDMShareSession(dmShareSession);
  }

  // 前回の監視を終了して、今回の共有画面だけを監視する状態を作る関数
  function startDMShareSession() {
    stopDMShareSession();
    const session = {
      host: null,
      root: null,
      menuSelected: false,
      openingDeadline: Date.now() + DM_SHARE_OPEN_TIMEOUT_MS,
      sendPending: false,
      buttons: new Set(),
    };
    dmShareSession = session;
    session.documentObserver = new MutationObserver((mutations) => {
      if (dmShareSession !== session) return;
      // 同じホストが短時間で再挿入されても、閉じた画面の送信待機を引き継がない。
      const hostRemoved =
        session.host &&
        mutations.some((mutation) =>
          Array.from(mutation.removedNodes).some((node) =>
            node.contains(session.host),
          ),
        );
      if (hostRemoved) {
        stopDMShareSession();
        return;
      }
      checkDMShareSession(session);
    });
    session.documentObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "aria-hidden", "style", "class"],
    });
    session.checkTimer = setInterval(
      () => checkDMShareSession(session),
      DM_SHARE_CHECK_INTERVAL_MS,
    );
  }

  // 標準送信ボタンの監視とタイムアウトを解除し、自動送信の待機を取り消す関数
  function stopDMSendWatch(session) {
    session.sendPending = false;
    session.sendObserver?.disconnect();
    session.sendObserver = null;
    clearTimeout(session.sendTimer);
  }

  // 共有画面の監視・タイマー・イベントリスナーと独自送信ボタンをまとめて解除する関数
  function stopDMShareSession() {
    const session = dmShareSession;
    if (!session) return;
    dmShareSession = null;
    stopDMSendWatch(session);
    session.documentObserver.disconnect();
    session.userObserver?.disconnect();
    clearInterval(session.checkTimer);
    session.root?.removeEventListener("click", session.onClick, true);
    session.root?.removeEventListener("keydown", session.onKeyDown, true);
    session.buttons.forEach((button) => button.remove());
    session.style?.remove();
  }

  // 切断・非表示の要素を操作対象から除外するため、DOM接続と表示状態を確認する関数
  function isDMElementVisible(element) {
    return (
      element.isConnected &&
      !element.closest('[hidden], [aria-hidden="true"]') &&
      element.getClientRects().length > 0
    );
  }

  // 共有画面の終了を確認し、Shadow Rootの出現後にユーザー一覧の監視を開始する関数
  function checkDMShareSession(session) {
    if (!session || dmShareSession !== session) return;
    if (session.root) {
      if (
        !isDMElementVisible(session.host) ||
        session.host.shadowRoot !== session.root
      ) {
        stopDMShareSession();
      } else if (session.sendPending) {
        clickDMSendButton(session);
      }
      return;
    }
    if (Date.now() >= session.openingDeadline) {
      stopDMShareSession();
      return;
    }
    if (!session.menuSelected) {
      handleDMShareMenu(session);
      return;
    }
    const host = Array.from(
      document.querySelectorAll(DM_SHARE_HOST_SELECTOR),
    ).find(isDMElementVisible);
    if (!host?.shadowRoot) return;
    session.host = host;
    session.root = host.shadowRoot;
    session.style = addDMButtonStyles(session.root);
    // 通常操作へ切り替えた場合は、待機中の自動送信を取り消す。
    session.onClick = (event) => {
      if (event.target.closest?.(`.${NEW_DM_SEND_BUTTON_CLASS}`)) return;
      if (event.isTrusted) stopDMSendWatch(session);
    };
    session.onKeyDown = (event) => {
      if (event.isTrusted) stopDMSendWatch(session);
    };
    session.root.addEventListener("click", session.onClick, true);
    session.root.addEventListener("keydown", session.onKeyDown, true);
    session.userObserver = new MutationObserver(() =>
      updateDMShareUsers(session),
    );
    session.userObserver.observe(session.root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-testid"],
    });
    updateDMShareUsers(session);
  }

  // 対象メニュー項目の描画を待ち、「チャット経由で送信」を一度だけ選択する関数
  function handleDMShareMenu(session) {
    const menuItems = document.querySelectorAll(
      `${DM_SHARE_MENU_SELECTOR} ${DM_SHARE_MENU_ITEM_SELECTOR}`,
    );
    const item = Array.from(menuItems).find(
      (item) =>
        isDMElementVisible(item) &&
        item.innerText.includes(DM_SHARE_MENU_ITEM_LABEL),
    );
    if (!item) return;
    session.menuSelected = true;
    item.click();
  }

  // 不要になった独自ボタンを除去し、現在のユーザー一覧に不足する送信ボタンを追加する関数
  function updateDMShareUsers(session) {
    if (dmShareSession !== session) return;
    if (!isDMElementVisible(session.host)) {
      stopDMShareSession();
      return;
    }
    session.buttons.forEach((button) => {
      if (
        !session.root.contains(button) ||
        !button.parentElement?.matches(DM_SHARE_USER_SELECTOR)
      ) {
        button.remove();
        session.buttons.delete(button);
      }
    });
    session.root.querySelectorAll(DM_SHARE_USER_SELECTOR).forEach((user) => {
      addDMSendButtonToUser(user, session);
    });
  }

  // DM共有ユーザーの横に、対象行を選択して自動送信を開始する独自ボタンを追加する関数
  function addDMSendButtonToUser(dmShareUser, session) {
    if (dmShareUser.querySelector(`.${NEW_DM_SEND_BUTTON_CLASS}`)) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.classList.add(NEW_DM_SEND_BUTTON_CLASS);
    btn.textContent = NEW_DM_SEND_BUTTON_LABEL;
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      clickNewDMSendButton(dmShareUser, session);
    });
    session.buttons.add(btn);
    dmShareUser.appendChild(btn);
  }

  // 独自送信からの操作だけを送信待機にし、標準送信ボタンの監視を開始してユーザーを選択する関数
  function clickNewDMSendButton(dmShareUser, session) {
    if (dmShareSession !== session || session.sendPending) return;
    if (
      !isDMElementVisible(session.host) ||
      !isDMElementVisible(dmShareUser) ||
      dmShareUser.getRootNode() !== session.root
    ) {
      stopDMShareSession();
      return;
    }
    session.sendPending = true;
    session.sendObserver = new MutationObserver(() => clickDMSendButton(session));
    // 選択時に同期的に生成される場合と、既存ボタンの有効化の両方を検知する。
    session.sendObserver.observe(session.root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "disabled",
        "aria-disabled",
        "hidden",
        "aria-hidden",
        "style",
        "class",
      ],
    });
    session.sendTimer = setTimeout(() => {
      if (dmShareSession === session) stopDMShareSession();
    }, DM_SEND_TIMEOUT_MS);
    dmShareUser.click();
    clickDMSendButton(session);
  }

  // 送信待機中の画面内で、表示・有効化された標準送信ボタンを一度だけクリックする関数
  function clickDMSendButton(session) {
    if (dmShareSession !== session || !session.sendPending) return;
    if (
      !isDMElementVisible(session.host) ||
      session.host.shadowRoot !== session.root
    ) {
      stopDMShareSession();
      return;
    }
    const sendButton = Array.from(
      session.root.querySelectorAll(DM_SEND_BUTTON_SELECTOR),
    ).find(
      (button) =>
        isDMElementVisible(button) &&
        !button.matches(':disabled, [aria-disabled="true"]'),
    );
    if (!sendButton) return;
    // clickによるDOM更新や連打より先に、監視と送信権を破棄する。
    stopDMShareSession();
    sendButton.click();
  }
})();
