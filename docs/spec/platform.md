# 動かす仕組み

## 方針

軽くて速いことを優先する。Cloudflare の無料枠の中で動かせる構成にする。

## 技術スタック

| 役割 | 使うもの |
|---|---|
| 画面 | SvelteKit（Svelte 5）＋ `@sveltejs/adapter-cloudflare` |
| 実行環境 | Cloudflare Workers（静的アセット配信付き）。Pages ではなく Workers にする |
| データベース | D1 ＋ Drizzle ORM |
| ファイル | 資料はシンレンタルサーバー（`relay/files.php`）。R2 は無料枠でもカードの登録が要るので使わない |
| 順番待ち | Queues（`koma-import` と通知の `koma-push`。無料プランは1日10,000操作、保持は24時間） |
| 定期実行 | Cron Triggers（毎日 10:00 JST：スクショの再挑戦、後片付け、運営の数字の記録。1分ごと：通知の時計の確認、毎時30分に止まったスクショの積み直し） |
| 決まった時刻の通知 | Durable Object `MinuteClock` のアラーム（[通知](notifications.md#決まった時刻の通知を送る時計)） |
| スクショ読み取り | Groq（`qwen/qwen3.8-27b`）、予備に Workers AI（`@cf/meta/llama-4-scout-17b-16e-instruct`） |
| パスキー | SimpleWebAuthn |
| Google ログイン | arctic |
| PWA | SvelteKit の Service Worker（`src/service-worker.ts`）とマニフェスト |
| CSS | 素の CSS ＋ CSS 変数 |
| フォント | `@fontsource/zen-kaku-gothic-new`・`@fontsource/zen-maru-gothic`（自分のサイトから配る） |
| お問い合わせのボット対策 | Cloudflare Turnstile（キーがなければ使わない） |
| 授業名の改行 | `Intl.Segmenter`（ブラウザと Workers に最初から入っている） |
| 画像書き出し | ブラウザの Canvas 2D |
| QR コード | uqr（依存なし） |
| テスト | Vitest（計算の部分だけ。`src/lib/*.test.ts`） |

## Worker のエントリーポイント

`@sveltejs/adapter-cloudflare` は `fetch` だけの Worker を、Wrangler の設定の `main` に書き出す。順番待ち（`queue`）と定期実行（`scheduled`）も受けたいので、次のように分けている。

- アダプターは `svelte-kit.wrangler.jsonc` を読み、`.svelte-kit/cloudflare/_worker.js` に書き出す
- デプロイと `wrangler dev` は `wrangler.jsonc` を読む。`main` は `worker/entry.js` で、SvelteKit の Worker を包んで `queue` と `scheduled` を足す
- `queue` と毎日の `scheduled` は、SvelteKit の `/internal/import` と `/internal/daily` を同じ Worker の中で呼ぶ（1分ごとの `scheduled` は、毎時30分に `/internal/hourly` を呼ぶほかは SvelteKit を通さず、[通知の時計](notifications.md#決まった時刻の通知を送る時計)を確かめるだけ）。そのとき `env` に `KOMA_INTERNAL: true` を足して渡す。外からのリクエストの `env` にはこれがないので、`/internal` は外からは 404 になる
- `npm run dev`（Vite）では順番待ちの受け手が動かないので、アップロードした画像はその場で読み取る

## 速さ（Worker の CPU）

無料プランの目安は1回10ms。利用者が少ないうちは多くのリクエストが起きたばかりの isolate に当たるので、起動と最初の1回を軽くしている。

- サーバーでは ICU のデータを読み込むものを作らない。日本語の単語分け（`Intl.Segmenter` の word、8ms以上）は授業名の区切りに要るので、ブラウザで行う（`src/lib/title.ts`）。文字の区切り（grapheme、約9ms）は絵文字などがあるときだけ、日本語の並べ替え（`localeCompare(…, 'ja')`、約7ms）はかなの順に並べる軽い比較（`src/lib/sort.ts`）、日本時間は UTC+9 を足すだけ（`src/lib/time.ts`）
- パスキーのライブラリ（@simplewebauthn/server とその証明書ライブラリ、約600KB）はパスキーの API だけで読み込む。セッションのトークンの base64url は自前（`src/lib/server/base64url.ts`）
- drizzle のインスタンスは D1 のバインディングごとに1つ
- 測り方：`scripts/bench-worker.mjs`（wrangler が作るバンドルを Node で動かし、D1 は node:sqlite で置き換える）。手元の計測では、起きたばかりの isolate の最初の1回は 45〜50ms → 35〜40ms（Node 自体の分を含む）、読み込みは 52ms → 38ms、温まったあとは 1.5〜4ms

## 速さ（D1 を待つ回数）

D1 は APAC のどこかにあり、東京で動く Worker から1回問い合わせると約85ms待つ。ページの待ち時間は、D1 を順番に何回待つかでほぼ決まるので、多くのページで2回（ログインの確認と、ページのデータ）にしている。

- ログインの確認で、今年度の時間割もいっしょに読む（`locals.timetable`、GET のときだけ）。フォームの送信では読まない：アクションが時間割を変えたあと、同じリクエストでページの load が動くことがあるため
- 前の結果の id を使う問い合わせは、id をサブクエリにして同じ batch に入れる（時間割と同期中の共有授業、授業ページと学期・時限、重ねる相手の時間割）
- 在籍確認済みかは EXISTS の列で一覧といっしょに読む（`verifiedColumn`）
- 見てよいかの確認と、相手の id で読むものは並べて読み、確認が通ったときだけ返す
- batch の中では、JOIN で同じ名前の列（`id` など）があると drizzle が値を取り違える。batch に入れる問い合わせは1つの表から読むか、列名が重ならないようにする
- Smart Placement を有効にしている（`wrangler.jsonc` の `placement`）。Cloudflare が速くなると判断すれば Worker を D1 の近くで動かす。アクセスが少ないうちは動かないこともある

## 回数制限

| どこで | 何を | 上限 |
|---|---|---|
| Cloudflare WAF（Rate limiting rules） | `koma.tomakura.com` への `POST /login` と `POST /api/passkey/login/options` | IP ごとに10秒で10回。超えたら10秒ブロック（429） |
| D1 | 同じメールアドレスへのログインリンク | 60秒に1通。未使用のもの（15分で切れる）は3つまで |
| D1 | 在籍確認のリンク | 1人3つまで（1日で切れる）。同じアドレスへは、だれが申し込んでも60秒に1通 |
| D1（`rate_counts`） | ログインと在籍確認のメール（全員あわせて） | 1時間に500通、1日に5,000通（日本時間の0時に戻る）。超えたら送らず、作ったリンクを消す。レンタルサーバーが送信を止める目安（1時間1,500通・1日15,000通）の3分の1 |
| D1 | お問い合わせ | 直近24時間で、全体で50件、1つのアドレスで3件 |
| D1 | スクショの読み取り | 1人1日5回、読み取り中は2件まで |
| D1 | 返事を待っている友だち申請 | 1人30件まで |
| D1 | 不具合・要望 | 1人1日10件まで |
| D1 | 通報 | 1人1日20件まで |
| D1 | グループを作る | 1人1日5つ、持てるのは30まで |
| Workers の Rate Limiting バインディング | 上と同じ画面（IP ごと）と在籍確認のメール | 設定はしているが、本番では動いていなかった（同じ IP・拠点から25回送っても全部 success）。WAF のルールで代わりに守っている |

WAF のルールはダッシュボードで設定していて、リポジトリには入っていない。条件式は次のとおり。ルールに止められると Cloudflare の HTML が返るので、メールのフォームはそれを受けて「しばらく待ってから」と出す。

```text
(http.host eq "koma.tomakura.com" and http.request.uri.path in {"/api/passkey/login/options" "/login"} and http.request.method eq "POST")
```

## セキュリティのヘッダーと CSP

- 応答には、`hooks.server.ts` で次のヘッダーを付ける（`/api/ping` の204は除く）：`X-Frame-Options: DENY`（ほかのサイトの枠に入れない）、`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`Strict-Transport-Security`（1年）、`Permissions-Policy`（カメラ・マイク・位置情報・支払い・USB を使わない）
- ページの Content-Security-Policy は SvelteKit が付ける（`vite.config.ts` の `kit.csp`、`mode: 'auto'`）。SvelteKit 自身のインラインのスクリプトには nonce が付く
  - スクリプトは自分のサイトと、お問い合わせの Turnstile（`challenges.cloudflare.com`）だけ。Turnstile の枠（`frame-src`）も同じ
  - 画像は自分のサイトと `data:`・`blob:`。通信（`connect-src`）・フォント・Service Worker・マニフェストは自分のサイトだけ
  - スタイルはインラインを許す（Svelte のトランジションが `style` を書くため）
  - `object-src 'none'`、`base-uri`・`form-action` は自分のサイト、`frame-ancestors 'none'`
- 資料を見せる応答には、これとは別に `Content-Security-Policy: sandbox` を付ける（[資料のファイル](files.md)）

## フォント

- Zen Kaku Gothic New（400・500・700）と Zen Maru Gothic（500・700）は `@fontsource` から入れ、自分のサイトから配る（`src/routes/+layout.svelte` で CSS を読み込む）。ページを開くときに Google のサーバーへつながらない
- 文字の範囲ごとに分かれた小さいファイルで、ページに出る文字のぶんだけ読み込む
- 形式は woff2 だけ。Fontsource の CSS は woff も並べているが、対応するブラウザはどれも woff2 を読めるので、ビルドで woff の指定を外す（`vite.config.ts` の `woff2Only`）
- Service Worker は、フォントを最初には保存せず、ページが使ったときに保存する（「オフライン（PWA）」の節）

## 設定と秘密の値

| 名前 | 種類 | 中身 |
|---|---|---|
| `RELAY_URL` / `FILES_URL` | vars（`wrangler.jsonc`） | シンの `send.php` と `files.php` |
| `RELAY_SECRET` / `FILES_SECRET` | secret | 中継と資料の HMAC の鍵 |
| `GROQ_API_KEY` | secret | Groq（ないと Workers AI だけで読む） |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | secret | Google ログイン（ないとボタンを出さない） |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | secret | 通知（ないと通知の画面で「まだ使えません」） |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | secret | お問い合わせの Turnstile（両方あるときだけ使う。ないと、ボットよけの確認なしで、隠し欄と件数の制限だけで受ける）。`npx wrangler secret put` で入れる。リポジトリには入れない |
| `STATUS_REPO` | vars | 稼働状況のページのリポジトリ |
| `STATUS_GITHUB_TOKEN` | secret | そのリポジトリの中身だけを読み書きできるトークン（ないと、運営のお知らせはアプリの中にだけ出る） |
| `SUPPORT_URL` | vars（任意） | 「開発を応援する」のリンク（ないと出さない） |
| `IMPORT_QUEUE` | Queues | `npx wrangler queues create koma-import` で作っておく |
| `PUSH_QUEUE` | Queues | `npx wrangler queues create koma-push` で作っておく。1回で送りきれない通知を40台ずつ送る |
| `AI` | Workers AI | 手元でも本物につながる（`remote: true`）。少し無料枠を使う |

## ログ

Workers のログとトレースは `wrangler.jsonc` の `observability` で有効にする。ダッシュボードだけで変えると、デプロイで元に戻る。

## データベース

D1（SQLite）に置いている。定義は `src/lib/server/db/schema.ts`、マイグレーションは `drizzle/`。マイグレーションは自動では当たらない（[README](../../README.md#本番に出すとき)）。各テーブルの説明は、使う機能の仕様書の「データ」にある。

## データ

| テーブル | 主な列 | メモ |
|---|---|---|
| `RATE_COUNTS` | key, n, expires_at | アプリ全体で数える回数。今はメールの送信数だけ（キーは `mail:h:<時間>` と `mail:d:<日本時間の日>`）。`expires_at` を過ぎた行は毎日の Cron で消す |
| `METRICS` | hour, name, n, total_ms | 品質の数字。1時間ごと（UTC）に、件数と合計時間だけを数える（エラー、通知の成否、読み取りの成否と時間、メールの失敗）。だれのものか、どのページかは持たない。30日で消す |
