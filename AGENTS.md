# KomaAwase（コマあわせ）

大学生が時間割を友だちと共有し、重ねて空きコマを探す Web アプリ。SvelteKit（Svelte 5）を Cloudflare Workers で動かし、データは D1（Drizzle ORM）に置く。公開先は https://koma.tomakura.com 。準備と公開の手順は [README.md](README.md)。

## コマンド

```sh
npm run dev     # 開発サーバー
npm run check   # 型チェック
npm test        # テスト（Vitest）
npm run build   # ビルド
```

## 守ること

- アプリで見える変更をする PR は、`src/lib/releases.ts`（更新情報）の先頭に、その PR の番号と出す日（日本時間）で1件足す。文は「〜を追加」「〜に対応」「〜を修正」「〜に変更」「〜を改善」で終わる形で、1行40字くらいまで。「〜ように」で終えない（「〜できるように」→「〜に対応」「〜する機能を追加」）。不具合は「〜不具合を修正」で締め、「〜ことがあるのを修正」は使わない。「箱」「帯」のような作る側の言葉は使わない。同じ機能の直しは1行にまとめる。テスト・docs・運営の画面だけの変更は書かない。バージョンはビルドのときに PR の番号から付く（`scripts/app-version.mjs`）
- 本番に触る操作（D1 のマイグレーション、デプロイ、データの削除）は、持ち主に確認してから。`main` への push はそのまま本番に出る（README の「本番に出すとき」）
- 無料枠で動かす。Worker の CPU は1回10ms、外へのリクエストは1回50件まで（[動かす仕組み](docs/spec/platform.md)）
- 時間割は本人と、許可された相手だけが見られる。メモ・資料・課題・欠席・イベントは友だちにも見せない（[全体像](docs/spec/overview.md#プライバシー)）

## 仕様書

触る機能の仕様書を先に読む。動きや意図を変えたら、同じコミットで仕様書も書き換える。ここに載っているものだけが最新で、変更の経緯は書き足さずに Git に任せる。

| 仕様書 | 中身 |
|---|---|
| [全体像](docs/spec/overview.md) | アプリの目的、大事な決定、画面の一覧、プライバシー |
| [時間割](docs/spec/timetable.md) | はじめの設定、時間割の表示、今日・明日の授業、日程（休み・試験期間）、学期・時限・年度 |
| [授業](docs/spec/course.md) | 授業の追加・詳細・編集、メモ・課題・休講・振替、出欠と単位 |
| [資料のファイル](docs/spec/files.md) | 資料の保存と取り出し、PHP 中継の署名 |
| [予定](docs/spec/plans.md) | 課題とイベントの一覧、試験 |
| [みんなの授業データ](docs/spec/shared-courses.md) | 授業データの共有と同期、変更履歴、みんなの休講、シラバスの取り込み |
| [コマを重ねる](docs/spec/overlay.md) | 友だち・グループとの重ね表示、空きコマ |
| [画像で書き出す](docs/spec/export-image.md) | 時間割の画像の保存と共有 |
| [スクショと CSV から取り込む](docs/spec/import.md) | 見直しの画面、CSV の読み方、AI による読み取り、順番待ち、再挑戦、画像の削除 |
| [友だち・グループ](docs/spec/friends.md) | 申請、招待、時間割の見せ方、グループの管理者、ブロック |
| [ログイン](docs/spec/auth.md) | 登録、パスキー・Google・メール、ログイン中の端末、もう一度ログイン、利用停止時の扱い |
| [在籍確認](docs/spec/verification.md) | 大学メールの確認、使えるようになる機能、期限 |
| [通知](docs/spec/notifications.md) | Web Push、送る時計、授業の前・前の日の20時・課題の締め切りの通知 |
| [オフライン](docs/spec/offline.md) | PWA、Service Worker、通信が悪いときの動き、同期 |
| [画面の移動と動き](docs/spec/navigation.md) | View Transitions、戻る操作、シート |
| [その他の画面と退会](docs/spec/account.md) | 「その他」の項目、データの保存と復元、更新情報、お問い合わせ、退会したときのデータ |
| [ウィジェットとの連携](docs/spec/widget.md) | ホーム画面のウィジェットに渡す API |
| [運営](docs/spec/admin.md) | 運営の画面、通報、警告、利用停止、利用の状況、稼働状況とお知らせ |
| [動かす仕組み](docs/spec/platform.md) | 技術スタック、Worker の入り口、速さ、回数制限、CSP、フォント、秘密の値 |
| [見た目の方針](docs/spec/design.md) | 色、文字、ロゴ、アイコンの色、Google のボタン |
