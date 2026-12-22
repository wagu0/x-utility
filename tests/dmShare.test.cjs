const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

// Xへのアクセスや送信をせず、監視のライフサイクルと送信回数を検証する。
function setup(enabled = true) {
  let onChange;
  function toggle(dmShare) {
    onChange({ settings: { newValue: { dmShare } } }, "local");
  }
  const observers = [];
  const intervals = new Map();
  const timeouts = new Map();
  let timerId = 0;
  let now = 0;
  class Element {
    constructor(kind) {
      this.kind = kind;
      this.children = [];
      this.listeners = new Map();
      this.classes = new Set();
      this.classList = { add: (name) => this.classes.add(name) };
      this.isConnected = true;
      this.visible = true;
      this.clicks = 0;
    }
    getClientRects() { return this.visible ? [{}] : []; }
    setAttribute(name, value) { this[name] = value; }
    closest(selector) {
      if (selector.includes('role="group"')) return this.parentElement;
      if (selector.startsWith(".")) return this.classes.has(selector.slice(1)) ? this : null;
      return null;
    }
    matches(selector) {
      if (selector.includes(":disabled")) return !!this.disabled;
      return selector.includes("conversation-search-existing-") && this.kind === "user";
    }
    querySelectorAll(selector) {
      return this.children.filter((child) => {
        if (selector.includes("tweet")) return child.kind === "tweet";
        if (selector.includes("ポストを共有")) return child.kind === "share";
        if (selector.startsWith(".")) return child.classes.has(selector.slice(1));
        if (selector.includes("conversation-search-existing-")) return child.kind === "user";
        if (selector.includes("dm-composer-send-button")) return child.kind === "send";
        return false;
      });
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    appendChild(child) { child.parentElement = this; this.children.push(child); }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
        this.parentElement = null;
      }
      this.isConnected = false;
    }
    getRootNode() { return this.parentElement?.getRootNode() || this; }
    contains(child) { return this === child || this.children.some((item) => item.contains(child)); }
    addEventListener(type, listener) { this.listeners.set(type, listener); }
    removeEventListener(type, listener) {
      if (this.listeners.get(type) === listener) this.listeners.delete(type);
    }
    click() { this.clicks++; this.onClick?.(); }
  }
  const root = new Element("root");
  const host = new Element("host");
  const menu = new Element("menuitem");
  menu.innerText = "チャット経由で送信";
  const document = {
    body: new Element("body"),
    querySelectorAll(selector) {
      if (selector.includes("xchatEmbedShare")) return [host];
      if (selector.includes("menuitem")) return [menu];
      if (selector.includes("tweet") || selector.startsWith(".")) return [this.body, ...this.body.children].flatMap(node => node.querySelectorAll(selector));
      throw new Error(`Unexpected document query: ${selector}`);
    },
    createElementNS: (_, tag) => new Element(tag),
    createElement: () => new Element("button"),
  };
  const context = vm.createContext({
    document,
    SETTINGS_STORAGE_KEY: "settings",
    chrome: { storage: { onChanged: { addListener(fn) { onChange = fn; } } } },
    getSetting: (key) => {
      assert.equal(key, "dmShare");
      return { then: (fn) => fn(enabled) };
    },
    Node: { ELEMENT_NODE: 1 },
    Date: { now: () => now },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe(target, options) { this.target = target; this.options = options; this.active = true; }
      disconnect() { this.active = false; }
      fire(records = []) { if (this.active) this.callback(records, this); }
    },
    setInterval: (callback) => { intervals.set(++timerId, callback); return timerId; },
    clearInterval: (id) => intervals.delete(id),
    setTimeout: (callback) => { timeouts.set(++timerId, callback); return timerId; },
    clearTimeout: (id) => timeouts.delete(id),
  });
  vm.runInContext(readFileSync(join(__dirname, "../dmShare.js"), "utf8").replace(/\}\)\(\);\s*$/, "") + `
    globalThis.api = {
      startDMShareSession, stopDMShareSession, checkDMShareSession,
      clickNewDMSendButton, clickDMSendButton,
      get session() { return dmShareSession; }
    };
  })();`, context);
  const api = context.api;
  function open() {
    host.shadowRoot = root;
    api.startDMShareSession();
    api.checkDMShareSession(api.session);
    api.checkDMShareSession(api.session);
    return api.session;
  }
  function add(kind) { const node = new Element(kind); root.appendChild(node); return node; }
  function assertStopped() {
    assert.equal(api.session, null);
    assert.equal(observers.filter((item) => item.active).length, 1); // ツイート監視のみ
    assert.equal(intervals.size, 0);
    assert.equal(timeouts.size, 0);
    assert.equal(root.listeners.size, 0);
  }
  return { Element, toggle, document, api, root, host, menu, observers, intervals, timeouts, open, add, assertStopped,
    advance: (ms) => { now += ms; } };
}

test("遅れてattachされたShadow Root、既存ユーザー、追加ユーザー、重複通知", () => {
  const f = setup();
  f.api.startDMShareSession();
  f.api.checkDMShareSession(f.api.session);
  assert.equal(f.menu.clicks, 1);
  f.api.checkDMShareSession(f.api.session);
  assert.equal(f.api.session.root, null);
  const first = f.add("user");
  f.host.shadowRoot = f.root;
  [...f.intervals.values()][0]();
  assert.equal(first.children.length, 1);
  const second = f.add("user");
  f.api.session.userObserver.fire();
  f.api.session.userObserver.fire();
  assert.equal(first.children.length, 1);
  assert.equal(second.children.length, 1);
});

test("独自送信後の遅延生成と連打でも送信は1回、古いcallbackは無効", () => {
  const f = setup();
  const user = f.add("user");
  const session = f.open();
  f.api.clickNewDMSendButton(user, session);
  const sendObserver = session.sendObserver;
  f.api.clickNewDMSendButton(user, session);
  assert.equal(user.clicks, 1);
  const send = f.add("send");
  sendObserver.fire();
  sendObserver.callback();
  f.api.clickNewDMSendButton(user, session);
  assert.equal(send.clicks, 1);
  f.assertStopped();
});

test("選択中に同期生成された送信ボタンを検出", () => {
  const f = setup();
  const user = f.add("user");
  const session = f.open();
  let send;
  user.onClick = () => { send = f.add("send"); };
  f.api.clickNewDMSendButton(user, session);
  assert.equal(send.clicks, 1);
  f.assertStopped();
});

test("既存の非表示・disabled送信ボタンは表示・有効化まで待つ", () => {
  const f = setup();
  const user = f.add("user");
  const send = f.add("send");
  send.disabled = true;
  const session = f.open();
  f.api.clickNewDMSendButton(user, session);
  send.disabled = false;
  send.visible = false;
  session.sendObserver.fire();
  assert.equal(send.clicks, 0);
  send.visible = true;
  session.sendObserver.fire();
  assert.equal(send.clicks, 1);
  f.assertStopped();
});

test("標準操作では自動送信せず、待機中の通常クリック・キー操作も解除", () => {
  for (const type of ["click", "keydown"]) {
    const f = setup();
    const user = f.add("user");
    const session = f.open();
    const send = f.add("send");
    f.api.clickDMSendButton(session);
    assert.equal(send.clicks, 0);
    send.disabled = true;
    f.api.clickNewDMSendButton(user, session);
    f.root.listeners.get(type)({ isTrusted: true, target: user });
    send.disabled = false;
    f.api.clickDMSendButton(session);
    assert.equal(send.clicks, 0);
    assert.equal(session.sendPending, false);
    assert.equal(f.timeouts.size, 0);
  }
});

test("閉じる・非表示・再オープンで監視とボタンを破棄", () => {
  for (const close of ["remove", "hide", "reopen"]) {
    const f = setup();
    const user = f.add("user");
    const session = f.open();
    f.api.clickNewDMSendButton(user, session);
    const sendObserver = session.sendObserver;
    if (close === "remove") session.documentObserver.fire([{ removedNodes: [f.host] }]);
    if (close === "hide") { f.host.visible = false; f.api.checkDMShareSession(session); }
    if (close === "reopen") { f.api.startDMShareSession(); f.api.stopDMShareSession(); }
    const send = f.add("send");
    sendObserver.callback();
    assert.equal(send.clicks, 0);
    assert.equal(user.children.length, 0);
    f.assertStopped();
  }
});

test("画面未検出・送信ボタン未検出時は期限切れで終了", () => {
  const opening = setup();
  opening.api.startDMShareSession();
  opening.advance(30000);
  opening.api.checkDMShareSession(opening.api.session);
  opening.assertStopped();
  const sending = setup();
  const user = sending.add("user");
  const session = sending.open();
  sending.api.clickNewDMSendButton(user, session);
  [...sending.timeouts.values()][0]();
  sending.assertStopped();
});


test("再オープン後は新しい監視だけが有効で古い通知が干渉しない", () => {
  const f = setup();
  const user = f.add("user");
  const oldSession = f.open();
  const newSession = f.open();
  assert.notEqual(oldSession, newSession);
  assert.equal(user.children.length, 1);
  assert.equal(f.observers.filter((item) => item.active).length, 3);
  assert.equal(f.intervals.size, 1);
  oldSession.documentObserver.callback([{ removedNodes: [f.host] }]);
  assert.equal(f.api.session, newSession);
  f.api.stopDMShareSession();
  f.assertStopped();
});

test("初期OFF、ONの重複通知、OFFで送信待機と監視を解除、再ON", () => {
  const f = setup(false);
  const active = () => f.observers.filter((observer) => observer.active).length;
  assert.equal(active(), 0);
  f.toggle(true);
  f.toggle(true);
  assert.equal(active(), 1);
  assert.equal(f.document.body.children.length, 1);
  const user = f.add("user");
  const session = f.open();
  f.api.clickNewDMSendButton(user, session);
  f.toggle(false);
  assert.equal(active(), 0);
  assert.equal(f.api.session, null);
  assert.equal(f.intervals.size + f.timeouts.size, 0);
  assert.equal(f.document.body.children.length + user.children.length, 0);
  f.toggle(true);
  assert.equal(active(), 1);
});

test("表示済みと追加ポストに各1個のボタンを追加し、OFFで標準ボタンだけ残す", () => {
  const f = setup(false);
  function post() {
    const tweet = new f.Element("tweet");
    tweet.nodeType = 1;
    tweet.matches = (selector) => selector.includes("tweet");
    tweet.appendChild(new f.Element("share"));
    f.document.body.appendChild(tweet);
    return tweet;
  }
  const first = post();
  f.toggle(true);
  const second = post();
  f.observers[0].fire([{ addedNodes: [first, second] }]);
  for (const tweet of [first, second]) {
    assert.equal(tweet.children.length, 2);
    assert.equal(tweet.children[1]["aria-label"], "DMで共有");
  }
  f.toggle(false);
  for (const tweet of [first, second]) {
    assert.deepEqual(tweet.children.map(child => child.kind), ["share"]);
  }
});
